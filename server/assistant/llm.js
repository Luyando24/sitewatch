/**
 * Groq chat completion client.
 * Mirrors the HELSB CRM assistant: primary model with a lighter fallback,
 * one retry on 429 when the retry hint is short, and an overall deadline so a
 * degraded provider can never hold a request open.
 */
const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";

function apiKey() {
  return process.env.GROQ_API_KEY || "";
}

function isConfigured() {
  return Boolean(apiKey());
}

function models() {
  return [...new Set(
    [
      process.env.ASSISTANT_AI_MODEL,
      process.env.ASSISTANT_AI_MODEL_FALLBACK,
    ].filter(Boolean)
  )];
}

function retryAfterSeconds(response, body) {
  const message = String(body?.error?.message || "");
  const match = message.match(/try again in ([\d.]+)s/i);
  if (match) return Number(match[1]);

  const header = response.headers.get("retry-after");
  if (header && !Number.isNaN(Number(header))) return Number(header);

  return null;
}

async function request(model, messages, maxTokens, remainingMs) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const budget = Math.min(20000, Math.max(6000, remainingMs()));
    if (budget < 3000) return null;

    const payload = {
      model,
      messages,
      max_tokens: maxTokens,
      temperature: 0.2,
    };

    // Reasoning models spend completion budget on hidden tokens.
    if (model.startsWith("openai/gpt-oss")) payload.reasoning_effort = "low";

    let response;
    try {
      response = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(budget),
      });
    } catch (err) {
      console.warn(`Groq request failed for ${model}:`, err.message);
      return null;
    }

    if (response.ok) {
      const body = await response.json().catch(() => null);
      const text = String(body?.choices?.[0]?.message?.content || "").trim();
      return text || null;
    }

    const body = await response.json().catch(() => null);
    console.warn(`Groq returned ${response.status} for ${model}`);

    if (response.status !== 429) return null;

    const wait = retryAfterSeconds(response, body);
    if (attempt === 2 || wait === null || wait > 3) return null;

    await new Promise((resolve) => setTimeout(resolve, Math.max(500, wait * 1000)));
  }

  return null;
}

/**
 * @param {{messages: Array<{role: string, content: string}>, timeoutSeconds?: number}} options
 * @returns {Promise<{text: string, model: string} | null>}
 */
async function complete({ messages, timeoutSeconds = 30 }) {
  if (!isConfigured()) return null;

  const candidates = models();
  if (!candidates.length) return null;

  const maxTokens = Math.max(300, Number(process.env.ASSISTANT_AI_MAX_TOKENS || 900));
  const deadline = Date.now() + Math.max(10, timeoutSeconds) * 1000;
  const remainingMs = () => deadline - Date.now();

  for (const model of candidates) {
    const text = await request(model, messages, maxTokens, remainingMs);
    if (text) return { text, model };
    if (remainingMs() < 3000) break;
  }

  return null;
}

module.exports = { complete, isConfigured };
