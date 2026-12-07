/**
 * Exa AI search client.
 * Reuses the same EXA_API_KEY integration pattern as the HELSB CRM portal
 * assistant: one POST, short timeout, single 429 retry, in-memory TTL cache.
 * Only external reference material is fetched here — live telemetry always
 * comes from Supabase and takes precedence in the prompt.
 */
const ENDPOINT = "https://api.exa.ai/search";
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX = 200;

const cache = new Map();

function apiKey() {
  return process.env.EXA_API_KEY || "";
}

function isConfigured() {
  return Boolean(apiKey());
}

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.results;
}

function cacheSet(key, results) {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), results });
}

async function post(payload, timeout) {
  return fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey(),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeout),
  });
}

function normalise(items) {
  const results = [];

  for (const item of items || []) {
    if (!item || typeof item !== "object") continue;

    const url = String(item.url || "");
    if (!url) continue;
    if (/(facebook|twitter|x\.com|instagram|tiktok|pinterest)\./i.test(url)) continue;

    const highlights = Array.isArray(item.highlights)
      ? item.highlights.filter(Boolean).join(" ")
      : "";
    const raw = highlights || String(item.text || "");
    const snippet = raw
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 500);

    if (!snippet) continue;

    results.push({
      title: String(item.title || "Reference").trim().slice(0, 160),
      url,
      snippet,
      published_date: item.publishedDate ? String(item.publishedDate).slice(0, 10) : null,
    });
  }

  return results;
}

/**
 * Look up general operational guidance for a question.
 * Returns [] when Exa is not configured or the call fails.
 */
async function searchReference(query, { limit = 3, timeout = 8000 } = {}) {
  if (!isConfigured()) return [];

  const trimmed = String(query || "").trim();
  if (!trimmed) return [];

  const cacheKey = `${limit}:${trimmed.toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const payload = {
    query: trimmed.slice(0, 300),
    type: "auto",
    numResults: Math.max(1, Math.min(limit, 5)),
    contents: {
      text: { maxCharacters: 1200 },
      highlights: { numSentences: 2, highlightsPerUrl: 1 },
    },
  };

  try {
    let response = await post(payload, timeout);

    if (response.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, 750));
      response = await post(payload, timeout);
    }

    if (!response.ok) {
      console.warn(`Exa search returned ${response.status}`);
      return [];
    }

    const body = await response.json();
    const results = normalise(body.results).slice(0, limit);
    cacheSet(cacheKey, results);
    return results;
  } catch (err) {
    console.warn("Exa search failed:", err.message);
    return [];
  }
}

module.exports = { searchReference, isConfigured };
