/**
 * In-memory stale-while-revalidate cache for screen payloads.
 *
 * The API runs on a single Fly machine (`auto_stop_machines = false`), so this
 * process is the only writer; write routes call `invalidateAfter*` next to
 * their socket emits. Reads served from a stale entry return immediately and
 * refresh in the background, so a screen never waits on Supabase twice for the
 * same data. Entries older than `maxStale` are refreshed synchronously.
 */
const DEFAULT_TTL = 30 * 1000;
const DEFAULT_MAX_STALE = 2 * 60 * 1000;

const store = new Map(); // key -> { value, at }
const inflight = new Map();
const refreshing = new Set();

// Cache keys are scoped by role/organization/site set, never by user id: two
// callers with the same visibility get the same site-scoped payloads.
function scopeKey(auth) {
  const sites = auth?.siteIds === null ? "*" : (auth?.siteIds || []).join(",");
  return `${auth?.role || "-"}:${auth?.orgId || "-"}:${sites}`;
}

function startLoad(key, loader) {
  const existing = inflight.get(key);
  if (existing) return existing;

  const promise = Promise.resolve()
    .then(loader)
    .then((value) => {
      store.set(key, { value, at: Date.now() });
      return value;
    })
    .finally(() => {
      inflight.delete(key);
      refreshing.delete(key);
    });

  inflight.set(key, promise);
  return promise;
}

/**
 * @returns {Promise<{value: any, cache: "hit"|"stale"|"miss"|"refresh", ms: number}>}
 */
async function cached(key, loader, { ttl = DEFAULT_TTL, maxStale = DEFAULT_MAX_STALE } = {}) {
  const entry = store.get(key);
  const age = entry ? Date.now() - entry.at : Infinity;

  if (entry && age < ttl) return { value: entry.value, cache: "hit", ms: 0 };

  if (entry && age < maxStale) {
    if (!inflight.has(key)) {
      refreshing.add(key);
      startLoad(key, loader).catch((err) => console.error(`cache refresh ${key}:`, err.message));
    }
    return { value: entry.value, cache: "stale", ms: 0 };
  }

  const started = Date.now();
  const value = await startLoad(key, loader);
  return { value, cache: entry ? "refresh" : "miss", ms: Date.now() - started };
}

function invalidate(...prefixes) {
  let removed = 0;
  for (const key of [...store.keys()]) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) {
      store.delete(key);
      removed += 1;
    }
  }
  return removed;
}

// Write-path invalidations. Every read namespace an injected reading can move:
// the per-site latest/env views and every scope-wide aggregate.
function invalidateAfterReading(siteId) {
  return invalidate(
    "latest|site:" + siteId,
    "env|site:" + siteId + "|",
    "sites|",
    "overview|",
    "exec|",
    "flood|",
    "alerts|"
  );
}

function invalidateAfterAlert() {
  return invalidate("alerts|", "sites|", "overview|", "exec|", "env|");
}

function invalidateAfterSiteChange(siteId) {
  const removed = invalidate("sites|", "overview|", "exec|", "flood|");
  return siteId
    ? removed + invalidate("env|site:" + siteId + "|", "latest|site:" + siteId)
    : removed;
}

function invalidateAfterTenancyChange() {
  return invalidate("overview|", "exec|", "sites|");
}

function timing(res, result) {
  res.set("Server-Timing", `cache;desc="${result.cache}", upstream;dur=${result.ms}`);
}

function stats() {
  return { size: store.size, inflight: inflight.size, refreshing: refreshing.size };
}

module.exports = {
  cached,
  invalidate,
  invalidateAfterReading,
  invalidateAfterAlert,
  invalidateAfterSiteChange,
  invalidateAfterTenancyChange,
  scopeKey,
  timing,
  stats,
};
