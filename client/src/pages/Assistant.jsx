import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useSocket } from "../hooks/useSocket";
import { useAuth } from "../context/AuthContext";

const CHAT_KEY = "sw360_assistant_chat_v1";

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const DEFAULT_PROMPTS = [
  "Give me a summary of the current network health.",
  "Which towers require immediate attention?",
  "Predict which towers are at risk of downtime.",
  "Analyse the latest network logs and recurring failures.",
  "What preventive maintenance should we schedule?",
  "Which unresolved incidents are most critical?",
];

const LEVEL_LAMP = {
  critical: "bg-red-500",
  high: "bg-orange-500",
  medium: "bg-amber-400",
  low: "bg-[#8f8c83]",
};

function loadStoredMessages(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-40) : [];
  } catch {
    return [];
  }
}

function saveMessages(key, messages) {
  try {
    localStorage.setItem(key, JSON.stringify(messages.slice(-40)));
  } catch {
    /* Private mode can block storage; the chat still works in memory. */
  }
}

function renderInline(text) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={index} className="font-semibold text-[#F0EEE6]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={index} className="rounded bg-white/10 px-1 py-0.5 text-[15px] text-[#E8E6DF]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function splitTableRow(line) {
  return line
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparator(line) {
  if (!line.startsWith("|")) return false;
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function Markdown({ text }) {
  const lines = text.split(/\r?\n/);
  const nodes = [];
  let list = null;
  let key = 0;

  const flush = () => {
    if (!list) return;
    const items = list.items.map((item, index) => (
      <li key={index} className="text-[15px] leading-relaxed text-[#D9D6CD]">
        {renderInline(item)}
      </li>
    ));
    nodes.push(
      list.type === "ol" ? (
        <ol key={`list-${key++}`} className="my-1.5 list-decimal space-y-1 pl-5 marker:text-[#8F8C83]">
          {items}
        </ol>
      ) : (
        <ul key={`list-${key++}`} className="my-1.5 list-disc space-y-1 pl-5 marker:text-[#8F8C83]">
          {items}
        </ul>
      )
    );
    list = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (line.startsWith("|") && isTableSeparator((lines[i + 1] || "").trim())) {
      flush();
      const header = splitTableRow(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(splitTableRow(lines[i].trim()));
        i += 1;
      }
      i -= 1;

      nodes.push(
        <div key={`t-${key++}`} className="my-2 overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>
                {header.map((cell, index) => (
                  <th
                    key={index}
                    className="whitespace-nowrap border-b border-white/10 py-1.5 pr-3 text-left text-[12px] font-medium text-[#8F8C83] last:pr-0"
                  >
                    {renderInline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="align-top">
                  {row.map((cell, cellIndex) => (
                    <td
                      key={cellIndex}
                      className={`py-2 pr-3 leading-snug last:pr-0 ${
                        cellIndex === 0 ? "whitespace-nowrap font-medium text-[#F0EEE6]" : "text-[#D9D6CD]"
                      } ${rowIndex === rows.length - 1 ? "" : "border-b border-white/10"}`}
                    >
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    const bullet = line.match(/^[-*]\s+(.*)$/);
    if (bullet) {
      if (!list || list.type !== "ul") flush();
      list = list || { type: "ul", items: [] };
      list.items.push(bullet[1]);
      continue;
    }

    const ordered = line.match(/^(\d+)[.)]\s+(.*)$/);
    if (ordered) {
      if (!list || list.type !== "ol") flush();
      list = list || { type: "ol", items: [] };
      list.items.push(ordered[2]);
      continue;
    }

    flush();

    if (!line) continue;

    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      nodes.push(
        <p key={`h-${key++}`} className="mt-2 text-[15px] font-semibold text-[#F0EEE6]">
          {renderInline(heading[1])}
        </p>
      );
      continue;
    }

    nodes.push(
      <p key={`p-${key++}`} className="text-[15px] leading-relaxed text-[#D9D6CD]">
        {renderInline(line)}
      </p>
    );
  }

  flush();
  return <div className="space-y-1">{nodes}</div>;
}

function ageLabel(minutes) {
  if (minutes === null || minutes === undefined) return "unknown age";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} d ago`;
}

export default function Assistant() {
  const { user, roleLabel, orgName } = useAuth();
  const chatKey = `${CHAT_KEY}:${user?.id || "anon"}`;
  const [messages, setMessages] = useState(() => loadStoredMessages(chatKey));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [insights, setInsights] = useState(null);
  const [error, setError] = useState(null);
  const [suggestions, setSuggestions] = useState(DEFAULT_PROMPTS);
  const [typing, setTyping] = useState(null); // { id, shown } for the reply being revealed
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { on } = useSocket();

  const listRef = useRef(null);
  const inputRef = useRef(null);
  const loadingRef = useRef(false);

  useEffect(() => {
    saveMessages(chatKey, messages);
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, chatKey]);

  // Reveal a new assistant reply progressively, like streamed generation.
  useEffect(() => {
    if (!typing) return;
    const message = messages.find((item) => item.id === typing.id);
    if (!message) {
      setTyping(null);
      return;
    }

    const total = message.content.length;
    if (typing.shown >= total) {
      const done = window.setTimeout(() => setTyping(null), 220);
      return () => window.clearTimeout(done);
    }

    const step = Math.max(4, Math.ceil(total / 160));
    const timer = window.setTimeout(() => {
      setTyping((current) =>
        current?.id === typing.id
          ? { ...current, shown: Math.min(total, current.shown + step) }
          : current
      );
    }, 16);
    return () => window.clearTimeout(timer);
  }, [typing, messages]);

  useEffect(() => {
    if (!typing) return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [typing?.shown]);

  useEffect(() => {
    if (window.matchMedia?.("(min-width: 1024px)").matches) inputRef.current?.focus();
  }, []);

  const loadInsights = async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const data = await api.getAssistantInsights();
      setInsights(data);
      setError(null);
      if (data.suggested_questions?.length) setSuggestions(data.suggested_questions);
    } catch (err) {
      setError(err.message || "Intelligence data is unavailable.");
    } finally {
      loadingRef.current = false;
    }
  };

  useEffect(() => {
    try {
      localStorage.removeItem(CHAT_KEY); // drop the pre-scoping shared transcript
    } catch {
      /* storage can be unavailable; nothing to remove */
    }
    loadInsights();

    const timer = window.setInterval(loadInsights, 60000);
    on("alert", () => loadInsights());
    return () => window.clearInterval(timer);
  }, []);

  const ask = async (text) => {
    const question = String(text || "").trim();
    if (!question || busy) return;

    setInput("");
    setError(null);
    const userMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: question,
      at: new Date().toISOString(),
    };
    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    setBusy(true);

    try {
      const history = nextMessages
        .filter((message) => !message.failed)
        .slice(-6)
        .map(({ role, content }) => ({ role, content }));

      const response = await api.askAssistant({ message: question, history });

      const replyId = `a-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        {
          id: replyId,
          role: "assistant",
          content: response.reply,
          at: response.generated_at || new Date().toISOString(),
          references: response.references || [],
          grounding: response.grounding,
          engine: response.engine,
        },
      ]);
      if (response.reply && !prefersReducedMotion()) {
        setTyping({ id: replyId, shown: 0 });
      }

      if (response.insights) setInsights(response.insights);
      if (response.suggested_questions?.length) setSuggestions(response.suggested_questions);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content:
            err.message ||
            "The intelligence service is temporarily unavailable. Monitoring, alerts and email notifications are unaffected.",
          at: new Date().toISOString(),
          failed: true,
        },
      ]);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      ask(input);
    }
  };

  const clearChat = () => {
    setMessages([]);
    setSuggestions(insights?.suggested_questions || DEFAULT_PROMPTS);
    saveMessages(chatKey, []);
  };

  const newChat = () => {
    clearChat();
    setSidebarOpen(false);
    setInput("");
    inputRef.current?.focus();
  };

  const watchlist = (insights?.risks || []).filter((risk) => risk.score > 0);
  const portfolio = insights?.portfolio;
  const patterns = insights?.incident_patterns || [];
  const prompts = suggestions.length ? suggestions : DEFAULT_PROMPTS;

  return (
    <div className="flex h-screen overflow-hidden bg-[#262624] text-[#E8E6DF]" style={{ colorScheme: "dark" }}>
      {/* ── Mobile backdrop ──────────────────────────────────────────────── */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* ── Sidebar ──────────────────────────────────────────────────────── */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-white/10 bg-[#1f1f1e] transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-white/10 px-4">
          <img src="/photos/sitewatch360-logo-thick.svg" alt="SiteWatch 360" className="h-7 w-7 invert" />
          <span className="text-[15px] font-semibold leading-none text-[#F0EEE6]">
            SiteWatch <span className="text-[#FFCC00]">360</span>
          </span>
          <button
            onClick={() => setSidebarOpen(false)}
            className="ml-auto p-1 text-[#8F8C83] transition-colors hover:text-[#D9D6CD] lg:hidden"
            title="Close menu"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="px-3 pt-3">
          <button
            onClick={newChat}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[15px] font-medium text-[#D9D6CD] transition-colors hover:bg-white/5"
          >
            <svg className="h-4 w-4 text-[#8F8C83]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
            </svg>
            New chat
          </button>
        </div>

        <div className="dark-scroll flex-1 overflow-y-auto px-3 py-4">
          <div className="flex items-center justify-between px-2">
            <p className="text-[13px] font-medium text-[#8F8C83]">Watchlist</p>
            <button onClick={loadInsights} className="text-[13px] text-[#8F8C83] transition-colors hover:text-[#E8E6DF]">
              Refresh
            </button>
          </div>

          <div className="mt-1 space-y-0.5">
            {watchlist.length === 0 && (
              <p className="px-2 py-3 text-[13px] leading-snug text-[#8F8C83]">
                No risk factors are currently elevated.
              </p>
            )}
            {watchlist.slice(0, 6).map((risk) => (
              <button
                key={risk.site_id}
                onClick={() => ask(`Assess downtime risk for ${risk.site_id} and tell me what to fix first.`)}
                disabled={busy}
                title={risk.headline}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/5 disabled:opacity-50"
              >
                <span className={`status-lamp ${LEVEL_LAMP[risk.level] || LEVEL_LAMP.low}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-[#E8E6DF]">{risk.site_id}</span>
                  <span className="block truncate text-[13px] text-[#8F8C83]">{risk.site_name}</span>
                </span>
                <span className="shrink-0 text-[13px] tabular-nums text-[#8F8C83]">{risk.score}</span>
              </button>
            ))}
          </div>

          {portfolio && (
            <div className="mt-4 border-t border-white/10 pt-3">
              <p className="px-2 text-[13px] font-medium text-[#8F8C83]">Portfolio</p>
              <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-2.5 px-2">
                <div>
                  <dt className="text-[13px] text-[#8F8C83]">Sites up</dt>
                  <dd className="text-[15px] font-medium tabular-nums text-[#F0EEE6]">
                    {portfolio.sites_up}/{portfolio.total_sites}
                  </dd>
                </div>
                <div>
                  <dt className="text-[13px] text-[#8F8C83]">Active alerts</dt>
                  <dd
                    className={`text-[15px] font-medium tabular-nums ${
                      portfolio.critical_alerts > 0 ? "text-red-400" : "text-[#F0EEE6]"
                    }`}
                  >
                    {portfolio.active_alerts}
                  </dd>
                </div>
                <div>
                  <dt className="text-[13px] text-[#8F8C83]">Oldest feed</dt>
                  <dd className="text-[15px] font-medium tabular-nums text-[#F0EEE6]">
                    {ageLabel(portfolio.oldest_feed_minutes)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[13px] text-[#8F8C83]">Sequences</dt>
                  <dd className="text-[15px] font-medium tabular-nums text-[#F0EEE6]">{patterns.length}</dd>
                </div>
              </dl>
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-white/10 px-3 py-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <Link
              to="/dashboard"
              className="inline-flex shrink-0 items-center gap-1 text-[15px] font-medium text-[#D9D6CD] transition-colors hover:text-[#F0EEE6]"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0 7-7m-7 7h18" />
              </svg>
              Dashboard
            </Link>
            <span className="truncate text-[13px] text-[#8F8C83]" title={orgName || roleLabel}>
              {roleLabel}
              {orgName ? ` · ${orgName}` : ""}
            </span>
          </div>
        </div>
      </aside>

      {/* ── Chat column ──────────────────────────────────────────────────── */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/10 px-4 sm:px-6">
          <button
            onClick={() => setSidebarOpen(true)}
            className="-ml-1 p-1 text-[#8F8C83] transition-colors hover:text-[#F0EEE6] lg:hidden"
            title="Open menu"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold text-[#F0EEE6]">Network intelligence</h1>
            <p className="truncate text-[12px] text-[#8F8C83]">
              {insights
                ? `${insights.portfolio.total_sites} towers in scope · ${insights.portfolio.active_alerts} active alerts`
                : "Reading your tower scope"}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-4 text-[12px] text-[#8F8C83]">
            <button
              onClick={newChat}
              className="p-1 text-[#8F8C83] transition-colors hover:text-[#F0EEE6]"
              title="New chat"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </div>
        </header>

        {error && (
          <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-[#30302e] px-4 py-2 text-[12px] text-[#D9D6CD] sm:px-6">
            <span className="status-lamp bg-amber-400" />
            {error}
            <button onClick={loadInsights} className="ml-auto font-medium text-[#E8E6DF] hover:underline">
              Retry
            </button>
          </div>
        )}

        <div ref={listRef} className="dark-scroll flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-6 sm:px-6 sm:py-8">
            {messages.length === 0 ? (
              <div className="flex flex-1 flex-col justify-center py-6">
                <h2 className="text-2xl font-semibold tracking-tight text-[#F0EEE6]">
                  What do you need to check?
                </h2>
                <p className="mt-1.5 max-w-lg text-[15px] leading-relaxed text-[#8F8C83]">
                  Ask about tower health, predictions, logged failures or what to fix next. Answers use your live
                  readings and 30 days of alert history.
                </p>

                <div className="mt-6 grid gap-2 sm:grid-cols-2">
                  {prompts.slice(0, 4).map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => ask(prompt)}
                      className="group flex items-start justify-between gap-3 rounded-2xl border border-white/10 px-3.5 py-3 text-left transition-colors hover:border-white/20 hover:bg-white/5"
                    >
                      <span className="text-[15px] leading-snug text-[#D9D6CD] group-hover:text-[#F0EEE6]">
                        {prompt}
                      </span>
                      <svg
                        viewBox="0 0 16 16"
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#D9D6CD] transition-colors group-hover:text-[#8F8C83]"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="m6 3.5 4.5 4.5-4.5 4.5" />
                      </svg>
                    </button>
                  ))}
                </div>

                <p className="mt-5 text-[12px] text-[#8F8C83]">
                  Read-only advisory. The assistant cannot change device settings.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {messages.map((message) => {
                  const isTyping = typing?.id === message.id;
                  const visibleContent = isTyping ? message.content.slice(0, typing.shown) : message.content;

                  return (
                    <div key={message.id} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                      {message.role === "user" ? (
                        <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#3a3936] px-3.5 py-2.5 text-[15px] leading-relaxed text-[#F0EEE6]">
                          {message.content}
                        </div>
                      ) : (
                        <div className="w-full">
                          <div className="mb-1.5 flex items-center gap-2 text-[12px] text-[#8F8C83]">
                            <span className={`status-lamp ${message.failed ? "bg-amber-400" : "bg-emerald-500"}`} />
                            <span>{message.failed ? "Assistant unavailable" : "Assistant"}</span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {new Date(message.at).toLocaleTimeString("en-GB", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                            {message.engine === "local" && <span>· rule-based summary</span>}
                          </div>
                          <div className="max-w-[70ch]">
                            <Markdown text={visibleContent} />
                            {isTyping && (
                              <span className="typing-caret" aria-hidden="true">
                                ▍
                              </span>
                            )}

                            {!isTyping && message.references?.length > 0 && (
                              <div className="mt-3 border-t border-white/10 pt-2.5">
                                <p className="text-[12px] font-medium text-[#8F8C83]">References</p>
                                <ul className="mt-1 space-y-1">
                                  {message.references.map((reference) => (
                                    <li key={reference.url} className="text-[13px] leading-snug">
                                      <a
                                        href={reference.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-[#D9D6CD] underline decoration-white/20 underline-offset-2 hover:text-[#F0EEE6]"
                                      >
                                        {reference.title}
                                      </a>
                                      {reference.published_date && (
                                        <span className="ml-1 tabular-nums text-[#8F8C83]">
                                          {reference.published_date}
                                        </span>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {!isTyping && message.grounding && (
                              <p className="mt-3 border-t border-white/10 pt-2.5 text-[12px] tabular-nums text-[#8F8C83]">
                                Grounded in {message.grounding.sites} towers · {message.grounding.active_alerts} active
                                alerts · {message.grounding.incidents_30d} alerts in 30 days · oldest feed{" "}
                                {ageLabel(message.grounding.telemetry_age_minutes)}
                                {message.grounding.references ? ` · ${message.grounding.references} references` : ""}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {busy && (
                  <div className="flex items-center gap-2 text-[13px] text-[#8F8C83]" role="status">
                    <span className="status-lamp bg-[#8f8c83]" />
                    <span>Reading telemetry, alerts and event history</span>
                    <span className="inline-flex items-end gap-1" aria-hidden="true">
                      {[0, 1, 2].map((index) => (
                        <span
                          key={index}
                          className="typing-dot h-1 w-1 rounded-full bg-[#8f8c83]"
                          style={{ animationDelay: `${index * 160}ms` }}
                        />
                      ))}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0 border-t border-white/10 bg-[#262624]">
          <div className="mx-auto w-full max-w-3xl px-4 pb-4 pt-3 sm:px-6">
            {messages.length > 0 && prompts.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {prompts.slice(0, 3).map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => ask(prompt)}
                    disabled={busy}
                    title={prompt}
                    className="max-w-[260px] truncate rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[12px] text-[#8F8C83] transition-colors hover:border-white/20 hover:text-[#F0EEE6] disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2 rounded-3xl border border-white/10 bg-[#30302e] py-1.5 pl-3.5 pr-1.5 transition-colors focus-within:border-white/25">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                rows={1}
                maxLength={2000}
                placeholder="Ask about a tower, an alert or a failure pattern"
                className="max-h-32 min-h-[34px] flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-relaxed text-[#F0EEE6] placeholder:text-[#8F8C83] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => ask(input)}
                disabled={!input.trim() || busy}
                aria-label={busy ? "Working" : "Send"}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#FFCC00] text-slate-950 transition-colors hover:bg-[#FFD200] disabled:bg-white/10 disabled:text-[#8F8C83]"
              >
                <svg
                  viewBox="0 0 16 16"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M8 13V3M3.75 7.25 8 3l4.25 4.25" />
                </svg>
              </button>
            </div>
            <p className="mt-2 text-center text-[12px] text-[#8F8C83]">
              Read-only advisory · scoped to your towers · never used to change configuration
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
