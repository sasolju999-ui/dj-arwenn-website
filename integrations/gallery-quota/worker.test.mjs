import test from "node:test";
import assert from "node:assert/strict";
import worker, { GalleryQuota, parseUsage, permissions, recordUsage, resume } from "./worker.mjs";

const now = Date.now();
const empty = { active: [], pending: [], pauseUploads: false, pausePlayback: false };
const sample = percent => ({ percent });
const record = (state, percent) => recordUsage(state, sample(percent), now, () => "notice");
const decisions = (state, time = now) => Object.values(permissions(state, time));

test("states at exact 70, 85, 95 percent and duplicate polls", () => {
  let state = record(empty, 69.99);
  assert.deepEqual(decisions(state), [true, true]);
  state = record(state, 70);
  assert.deepEqual(state.pending.map(n => n.threshold), [70]);
  state = record(state, 84.99);
  assert.equal(state.pending.length, 1);
  state = record(state, 85);
  assert.deepEqual(decisions(state), [false, true]);
  state = record(state, 94.99);
  assert.equal(state.pending.length, 2);
  state = record(state, 95);
  assert.deepEqual(decisions(state), [false, false]);
  assert.deepEqual(record(state, 103).pending.map(n => n.threshold), [70, 85, 95]);
});

test("latches require fresh manual resume below the corresponding threshold", () => {
  let state = record(empty, 95);
  assert.deepEqual(decisions(resume(state, now)), [false, false]);
  state = record(state, 90);
  assert.deepEqual(decisions(state), [false, false]);
  assert.deepEqual(decisions(resume(state, now)), [false, true]);
  state = record(state, 60);
  assert.deepEqual(decisions(state), [false, false]);
  assert.deepEqual(decisions(resume(state, now)), [true, true]);
  assert.deepEqual(decisions(resume(state, now + 7200000), now + 7200000), [false, false]);
  assert.deepEqual(decisions({ ...state, available: false }), [false, false]);
});

test("rearms on separate threshold crossings and rejects other tiers", () => {
  const high = record(empty, 96);
  const low = record(high, 84);
  assert.deepEqual(record(low, 96).pending.map(n => n.threshold), [70, 85, 95, 85, 95]);
  assert.equal(parseUsage({ plan: "Free", credits: { usage: 21.25, limit: 25 } }).percent, 85);
  assert.throws(() => parseUsage({ plan: "Plus", credits: { usage: 5, limit: 25 } }));
  assert.throws(() => parseUsage({ plan: "Free", credits: { usage: null, limit: 25 } }));
});

test("public status discloses only playback and admin requires the token", async () => {
  const token = "test-token".repeat(4);
  const state = record(empty, 85);
  const instance = new GalleryQuota({ storage: { get: async () => state } }, {});
  const env = { GALLERY_ADMIN_TOKEN: token, QUOTA: { idFromName: value => value, get: () => instance } };
  const request = (path, secret) => new Request("https://test.local/" + path,
    { headers: secret ? { Authorization: "Bearer " + secret } : {} });
  assert.equal((await worker.fetch(request("admin"), env)).status, 404);
  assert.deepEqual(await (await worker.fetch(request("status"), env)).json(), { playbackAllowed: true });
  assert.equal((await (await worker.fetch(request("admin", token), env)).json()).uploadsAllowed, false);
});

test("hourly check records one threshold notice and fails closed when provider read fails", async t => {
  const values = new Map();
  const storage = {
    get: async key => values.get(key),
    put: async (key, value) => values.set(key, value),
    transaction: fn => fn(storage)
  };
  let providerCalls = 0;
  let providerStatus = 200;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "https://api.cloudinary.com/v1_1/example/usage") {
      providerCalls++;
      assert.equal(options.headers.Authorization, "Basic " + btoa("test-key:test-secret"));
      assert.equal(options.redirect, "manual");
      if (providerStatus === 302) return Response.redirect("https://example.test/other",302);
      if (providerStatus !== 200) return Response.json({}, { status: providerStatus });
      return Response.json({
        plan: "Free", credits: { usage: 18, limit: 25 }, storage: { usage: 123 },
        bandwidth: { usage: 456 }, transformations: { usage: 0 }
      });
    }
    assert.fail("Unexpected upstream request: " + url);
  });
  const instance = new GalleryQuota({ storage }, {
    CLOUDINARY_CLOUD_NAME: "example",
    CLOUDINARY_API_KEY: "test-key",
    CLOUDINARY_API_SECRET: "test-secret",
  });
  const check = () => instance.fetch(new Request("https://quota.internal/check", { method: "POST" }));
  const admin = () => instance.fetch(new Request("https://quota.internal/admin")).then(r => r.json());
  const simultaneous = await Promise.all([check(), check()]);
  assert.deepEqual(simultaneous.map(result => result.status), [200, 200]);
  assert.equal(providerCalls, 1);
  await check();
  const queued = await instance.fetch(new Request("https://quota.internal/mail-pending")).then(r => r.json());
  assert.deepEqual(queued.notices.map(item => item.threshold), [70]);
  assert.deepEqual((await admin()).sample.breakdown, { storage: 123, bandwidth: 456, transformations: 0 });
  assert.equal((await admin()).pendingNotices, 1);

  providerStatus = 503;
  const failed = await check();
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { ok: false, failure: "cloudinary_http_503" });
  assert.equal((await admin()).failure, "cloudinary_http_503");
  const status = () => instance.fetch(new Request("https://quota.internal/status")).then(r => r.json());
  assert.deepEqual(await status(), { playbackAllowed: false });
  assert.equal((await admin()).uploadsAllowed, false);
  assert.equal((await admin()).playbackAllowed, false);
  providerStatus = 302;
  assert.equal((await check()).status, 503);
  assert.equal((await admin()).failure, "cloudinary_http_302");
  assert.deepEqual(await status(), { playbackAllowed: false });
  providerStatus = 200;
  assert.equal((await check()).status, 200);
  assert.equal((await admin()).failure, null);
});

test("an admin queues one test and only the mail token can read and acknowledge it", async () => {
  const values = new Map();
  const storage = {
    get: async key => values.get(key),
    put: async (key, value) => values.set(key, value),
    transaction: fn => fn(storage)
  };
  const env = {
    GALLERY_ADMIN_TOKEN: "test-admin".repeat(4),
    GALLERY_MAIL_TOKEN: "test-mail".repeat(4)
  };
  const instance = new GalleryQuota({ storage }, env);
  env.QUOTA = { idFromName: value => value, get: () => instance };
  const request = (path, token, method = "GET", data = undefined) => new Request("https://test.local/" + path, {
    method, headers: token ? { Authorization: "Bearer " + token } : {},
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  const call = (path, token, method, data) => worker.fetch(request(path, token, method, data), env);
  assert.equal((await call("test-mail", env.GALLERY_MAIL_TOKEN, "POST")).status, 404);
  assert.equal((await call("mail-pending", env.GALLERY_ADMIN_TOKEN)).status, 404);
  const added = await call("test-mail", env.GALLERY_ADMIN_TOKEN, "POST");
  assert.equal(added.status, 202);
  const { id } = await added.json();
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal((await (await call("test-mail", env.GALLERY_ADMIN_TOKEN, "POST")).json()).id, id);
  const { notices } = await (await call("mail-pending", env.GALLERY_MAIL_TOKEN)).json();
  assert.deepEqual(notices, [{ id, test:true }]);
  assert.equal((await call("mail-ack", env.GALLERY_MAIL_TOKEN, "POST", { ids: ["invalid"] })).status, 400);
  assert.equal((await call("mail-ack", env.GALLERY_MAIL_TOKEN, "POST", { ids: [id] })).status, 200);
  assert.deepEqual((await (await call("mail-pending", env.GALLERY_MAIL_TOKEN)).json()).notices, []);
  assert.deepEqual((await (await call("status")).json()), { playbackAllowed:false });
});
