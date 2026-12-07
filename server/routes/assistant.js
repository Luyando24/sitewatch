/**
 * /api/assistant — read-only network intelligence endpoints.
 *
 *   GET  /status    which engines are configured
 *   GET  /insights  computed risk watchlist (no model call, safe to poll)
 *   POST /chat      grounded question answering with local fallback
 *
 * Every query is scoped to the caller's sites by `requireAuth`.
 */
const express = require("express");
const { requireAuth } = require("../auth");
const exa = require("../assistant/exa");
const llm = require("../assistant/llm");
const context = require("../assistant/context");
const weather = require("../lib/weather");
const settings = require("../lib/settings");

const router = express.Router();

// Roles with operational responsibility for at least one tower scope.
// `operator` is a legacy dashboard role and is not granted the assistant.
const ASSISTANT_ROLES = new Set(["super_admin", "admin", "vendor", "isp", "org_admin"]);

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 30;
const rateBuckets = new Map();

function requireAssistantAccess(req, res, next) {
  if (!ASSISTANT_ROLES.has(req.auth?.role)) {
    return res.status(403).json({ error: "The intelligence assistant is not available for your role." });
  }
  next();
}

router.use(requireAuth, requireAssistantAccess);

function allowRequest(userId) {
  const now = Date.now();
  const key = userId || "anonymous";
  const bucket = rateBuckets.get(key);

  if (!bucket || now - bucket.startedAt > RATE_WINDOW_MS) {
    rateBuckets.set(key, { startedAt: now, count: 1 });
    return true;
  }

  if (bucket.count >= RATE_MAX) return false;
  bucket.count += 1;
  return true;
}

function publicInsights(dataset) {
  return {
    generated_at: dataset.generated_at,
    portfolio: dataset.portfolio,
    active_alerts: dataset.active_alerts,
    risks: dataset.risks,
    incident_summary: dataset.incident_summary,
    incident_patterns: dataset.incident_patterns,
    event_log: dataset.event_log,
    suggested_questions: dataset.suggested_questions,
  };
}

function wantsReferences(message) {
  if (message.length < 12) return false;
  return /\b(why|how|what causes|cause|troubleshoot|fix|repair|best practice|prevent|optimi[sz]e|configure|battery|solar|microwave|router|switch|antenna|latency|packet loss|signal|generator|inverter|rectifier)\b/i.test(
    message
  );
}

function referenceQuery(message) {
  return `telecom tower site operations maintenance ${message}`.replace(/\s+/g, " ").slice(0, 280);
}

function validateChatBody(body) {
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message) return { error: "A question is required." };
  if (message.length > 2000) return { error: "Question is too long (2000 characters max)." };

  const history = Array.isArray(body?.history)
    ? body.history
        .filter(
          (turn) =>
            turn &&
            (turn.role === "user" || turn.role === "assistant") &&
            typeof turn.content === "string"
        )
        .slice(-10)
        .map((turn) => ({ role: turn.role, content: turn.content.slice(0, 1500) }))
    : [];

  return { message, history };
}

router.get("/status", async (req, res) => {
  res.json({
    role: req.auth.role,
    scope: {
      all_sites: req.auth.siteIds === null,
      site_count: req.auth.siteIds === null ? null : req.auth.siteIds.length,
    },
    ai_configured: llm.isConfigured(),
    references_configured: exa.isConfigured(),
    weather_configured: weather.isConfigured() && (await settings.weatherEnabled()),
    read_only: true,
  });
});

router.get("/insights", async (req, res) => {
  try {
    const dataset = await context.getDataset(req.auth);
    res.json(publicInsights(dataset));
  } catch (err) {
    console.error("Assistant insights failed:", err.message);
    res.status(503).json({ error: "Intelligence data is temporarily unavailable." });
  }
});

router.post("/chat", async (req, res) => {
  const { message, history, error } = validateChatBody(req.body);
  if (error) return res.status(400).json({ error });

  if (!allowRequest(req.auth.user?.id)) {
    return res.status(429).json({ error: "Too many assistant requests. Try again in a few minutes." });
  }

  try {
    const timeoutSeconds = Math.max(10, Number(process.env.ASSISTANT_AI_TIMEOUT_SECONDS || 30));

    // Telemetry and external guidance are independent; fetch them together.
    const [dataset, references] = await Promise.all([
      context.getDataset(req.auth),
      exa.isConfigured() && wantsReferences(message)
        ? exa.searchReference(referenceQuery(message), {
            limit: Math.max(1, Number(process.env.ASSISTANT_EXA_MAX_RESULTS || 3)),
          })
        : Promise.resolve([]),
    ]);

    let result = null;
    if (llm.isConfigured()) {
      const messages = context.buildMessages(message, dataset, references, history, req.auth);
      result = await llm.complete({ messages, timeoutSeconds });
    }

    const reply = result?.text || context.localAnswer(message, dataset);

    res.json({
      reply,
      engine: result ? "ai" : "local",
      model: result?.model || null,
      advisory_only: true,
      generated_at: new Date().toISOString(),
      grounding: {
        sites: dataset.portfolio.total_sites,
        active_alerts: dataset.portfolio.active_alerts,
        incidents_30d: dataset.incident_summary.reduce((sum, item) => sum + item.count_30d, 0),
        telemetry_age_minutes: dataset.portfolio.oldest_feed_minutes,
        references: references.length,
      },
      references,
      suggested_questions: dataset.suggested_questions,
      insights: publicInsights(dataset),
    });
  } catch (err) {
    console.error("Assistant chat failed:", err.message);
    res.status(503).json({
      error: "The intelligence service is temporarily unavailable. Monitoring and alerts are unaffected.",
    });
  }
});

module.exports = router;
