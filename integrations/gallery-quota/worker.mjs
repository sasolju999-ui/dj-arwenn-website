const thresholds = [70, 85, 95];
const maxAge = 2 * 60 * 60 * 1000;
const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }
});

export function parseUsage(data) {
  const { usage, limit } = data?.credits ?? {};
  if (!["free", "free plan"].includes(String(data?.plan).trim().toLowerCase()) ||
      limit !== 25 || !Number.isFinite(usage) || usage < 0) throw new Error("invalid_usage");
  const breakdown = {};
  for (const key of ["storage", "bandwidth", "transformations", "resources", "derived_resources"]) {
    const value = typeof data[key] === "object" ? data[key]?.usage : data[key];
    if (Number.isFinite(value) && value >= 0) breakdown[key] = value;
  }
  return { percent: usage * 100 / limit, credits: usage, limit, breakdown,
    providerUpdated: data.last_updated ?? null };
}

export function recordUsage(previous, sample, now, newId = () => crypto.randomUUID()) {
  const active = thresholds.filter(value => sample.percent >= value);
  const notices = active.filter(value => !previous.active.includes(value)).map(threshold => ({
    id: newId(), threshold, percent: sample.percent
  }));
  return {
    ...previous, sample, checkedAt: now, available: true, active,
    pauseUploads: previous.pauseUploads || active.includes(85),
    pausePlayback: previous.pausePlayback || active.includes(95),
    pending: [...previous.pending, ...notices]
  };
}

export function permissions(state, now) {
  const fresh = state.available === true && now >= state.checkedAt && now - state.checkedAt < maxAge;
  return { uploadsAllowed: fresh && !state.pauseUploads, playbackAllowed: fresh && !state.pausePlayback };
}

export function resume(state, now) {
  if (!permissions({ ...state, pausePlayback: false }, now).playbackAllowed) return state;
  return {
    ...state,
    pauseUploads: state.sample.percent >= 85,
    pausePlayback: state.sample.percent >= 95
  };
}

class UsageError extends Error {}

async function getUsage(env) {
  const cloud = env.CLOUDINARY_CLOUD_NAME;
  const { CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = env;
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(cloud ?? "") || !key || !secret) throw new UsageError("configuration");
  let response;
  const startedAt = Date.now();
  let phase = "encode_auth";
  let signal;
  try {
    const authorization = "Basic " + btoa(key + ":" + secret);
    phase = "create_timeout";
    signal = AbortSignal.timeout(15000);
    phase = "fetch";
    response = await fetch("https://api.cloudinary.com/v1_1/" + cloud + "/usage", {
      headers: { Authorization: authorization, Accept: "application/json" },
      redirect: "manual", signal
    });
  } catch (error) {
    const name = error?.name;
    const known = ["TypeError", "RangeError", "InvalidCharacterError", "TimeoutError", "AbortError", "NetworkError"];
    const kind = signal?.aborted ? "RequestAborted" : known.includes(name) ? name : "Other";
    console.warn({ event: "gallery_quota_connection_failure", phase, kind, elapsedMs: Math.max(0, Date.now() - startedAt) });
    throw new UsageError("cloudinary_connection");
  }
  if (!response.ok) throw new UsageError("cloudinary_http_" + response.status);
  try {
    return parseUsage(await response.json());
  } catch {
    throw new UsageError("cloudinary_usage_response");
  }
}

function takeToken(request, expected) {
  const provided = request.headers.get("Authorization");
  if (typeof expected !== "string" || expected.length < 32 || provided?.length !== expected.length + 7) return false;
  const accepted = "Bearer " + expected;
  let diff = 0;
  for (let i = 0; i < accepted.length; i++) diff |= accepted.charCodeAt(i) ^ provided.charCodeAt(i);
  return diff === 0;
}

const freshState = () => ({ active: [], pending: [], pauseUploads: false, pausePlayback: false, available: false });

export class GalleryQuota {
  constructor(ctx, env) {
    this.storage = ctx.storage;
    this.env = env;
    this.poll = null;
  }

  async load() {
    return (await this.storage.get("quota")) ?? freshState();
  }

  async change(update) {
    return this.storage.transaction(async tx => {
      const current = (await tx.get("quota")) ?? freshState();
      const next = update(current);
      await tx.put("quota", next);
      return next;
    });
  }

  async refresh() {
    let sample;
    try {
      sample = await getUsage(this.env);
    } catch (error) {
      const failure = error instanceof UsageError ? error.message : "quota_read_failed";
      await this.change(state => ({ ...state, available: false, failure }));
      return { ok: false, failure };
    }
    await this.change(state => ({ ...recordUsage(state, sample, Date.now()), failure: null }));
    return { ok: true };
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/check" && request.method === "POST") {
      this.poll ??= this.refresh().finally(() => { this.poll = null; });
      const result = await this.poll;
      return json(result, result.ok ? 200 : 503);
    }
    if (path === "/status" && request.method === "GET") {
      return json({ playbackAllowed: permissions(await this.load(), Date.now()).playbackAllowed });
    }
    if (path === "/resume" && request.method === "POST") {
      const state = await this.change(previous => resume(previous, Date.now()));
      return json(permissions(state, Date.now()), state.available && Date.now() - state.checkedAt < maxAge ? 200 : 503);
    }
    if (path === "/admin" && request.method === "GET") {
      const state = await this.load();
      return json({ ...permissions(state, Date.now()), sample: state.sample ?? null,
        checkedAt: state.checkedAt ?? null, failure: state.failure ?? null, pendingNotices: state.pending.length });
    }
    if (path === "/test-mail" && request.method === "POST") {
      if ((this.env.GALLERY_MAIL_TOKEN?.length ?? 0) < 32) return json({ ok: false }, 503);
      const notice = { id: crypto.randomUUID(), test: true };
      const state = await this.change(previous => previous.pending.some(item => item.test)
        ? previous : { ...previous, pending: [...previous.pending, notice] });
      return json({ ok: true, id: state.pending.find(item => item.test).id }, 202);
    }
    if (path === "/mail-pending" && request.method === "GET") {
      return json({ notices: (await this.load()).pending.slice(0, 10) });
    }
    if (path === "/mail-ack" && request.method === "POST") {
      if (Number(request.headers.get("Content-Length")) > 2048) return json({ ok: false }, 413);
      let ids;
      try {
        const body = await request.text();
        if (body.length > 2048) return json({ ok: false }, 413);
        ids = JSON.parse(body)?.ids;
      } catch { return json({ ok: false }, 400); }
      if (!Array.isArray(ids) || !ids.length || ids.length > 10 ||
          !ids.every(id => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id))) {
        return json({ ok: false }, 400);
      }
      await this.change(state => ({ ...state, pending: state.pending.filter(item => !ids.includes(item.id)) }));
      return json({ ok: true });
    }
    return json({ error: "not_found" }, 404);
  }
}

function quota(env) {
  return env.QUOTA.get(env.QUOTA.idFromName("gallery"));
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === "/status" && request.method === "GET") return quota(env).fetch(request);
    if (path === "/mail-pending" || path === "/mail-ack") {
      if (!takeToken(request, env.GALLERY_MAIL_TOKEN)) return json({ error: "not_found" }, 404);
      return quota(env).fetch(request);
    }
    if (!["/admin", "/resume", "/check", "/test-mail"].includes(path) ||
        !takeToken(request, env.GALLERY_ADMIN_TOKEN)) return json({ error: "not_found" }, 404);
    return quota(env).fetch(request);
  },
  scheduled(_event, env, ctx) {
    ctx.waitUntil(quota(env).fetch("https://quota.internal/check", { method: "POST" }).then(async response => {
      if (!response.ok) {
        const { failure } = await response.json();
        throw new Error(failure || "quota_check_failed");
      }
    }));
  }
};
