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

async function getUsage(env) {
  const cloud = env.CLOUDINARY_CLOUD_NAME;
  const { CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = env;
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(cloud ?? "") || !key || !secret) throw new Error("configuration");
  const response = await fetch("https://api.cloudinary.com/v1_1/" + cloud + "/usage", {
    headers: { Authorization: "Basic " + btoa(key + ":" + secret), Accept: "application/json" },
    redirect: "error", signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("usage_unavailable");
  return parseUsage(await response.json());
}

function takeToken(request, expected) {
  const provided = request.headers.get("Authorization");
  if (typeof expected !== "string" || expected.length < 32 || provided?.length !== expected.length + 7) return false;
  const accepted = "Bearer " + expected;
  let diff = 0;
  for (let i = 0; i < accepted.length; i++) diff |= accepted.charCodeAt(i) ^ provided.charCodeAt(i);
  return diff === 0;
}

async function sendNotice(env, notice) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(env.GALLERY_MAIL_URL ?? "") ||
      (env.GALLERY_MAIL_TOKEN?.length ?? 0) < 32) return false;
  try {
    const response = await fetch(env.GALLERY_MAIL_URL, {
      method: "POST",
      body: JSON.stringify({ ...notice, token: env.GALLERY_MAIL_TOKEN }),
      signal: AbortSignal.timeout(15000)
    });
    const data = response.ok ? await response.json() : null;
    return data?.ok === true && data.id === notice.id;
  } catch {
    return false;
  }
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
    try {
      const sample = await getUsage(this.env);
      await this.change(state => recordUsage(state, sample, Date.now()));
    } catch {
      await this.change(state => ({ ...state, available: false }));
    }
    const { pending } = await this.load();
    for (const notice of pending.slice(0, 3)) {
      if (!await sendNotice(this.env, notice)) break;
      await this.change(state => ({ ...state, pending: state.pending.filter(item => item.id !== notice.id) }));
    }
    return (await this.load()).available;
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/check" && request.method === "POST") {
      this.poll ??= this.refresh().finally(() => { this.poll = null; });
      const available = await this.poll;
      return json({ ok: available }, available ? 200 : 503);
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
        checkedAt: state.checkedAt ?? null, pendingNotices: state.pending.length });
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
    if (!["/admin", "/resume", "/check", "/test-mail"].includes(path) ||
        !takeToken(request, env.GALLERY_ADMIN_TOKEN)) return json({ error: "not_found" }, 404);
    if (path === "/test-mail" && request.method === "POST") {
      const id = crypto.randomUUID();
      const sent = await sendNotice(env, { id, test: true });
      return json({ ok: sent, id }, sent ? 200 : 503);
    }
    return quota(env).fetch(request);
  },
  scheduled(_event, env, ctx) {
    ctx.waitUntil(quota(env).fetch("https://quota.internal/check", { method: "POST" }).then(response => {
      if (!response.ok) throw new Error("quota_check_failed");
    }));
  }
};
