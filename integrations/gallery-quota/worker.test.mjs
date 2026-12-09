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
