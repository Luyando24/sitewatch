import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";

const API_URL = "https://sitewatch360-api.fly.dev";

const NAV = [
  {
    title: "Getting started",
    items: [
      { id: "overview", label: "Overview" },
      { id: "quickstart", label: "Quickstart" },
      { id: "authentication", label: "Authentication" },
      { id: "roles", label: "Roles & access" },
    ],
  },
  {
    title: "API reference",
    items: [
      { id: "sites", label: "Sites" },
      { id: "readings", label: "Readings" },
      { id: "device-ingest", label: "Device ingest" },
      { id: "alerts", label: "Alerts" },
      { id: "reports", label: "Reports" },
    ],
  },
  {
    title: "Hardware",
    items: [
      { id: "provisioning", label: "Provisioning" },
      { id: "metrics", label: "Metrics" },
      { id: "responses", label: "Response codes" },
    ],
  },
  {
    title: "Platform",
    items: [
      { id: "modules", label: "Modules" },
      { id: "realtime", label: "Realtime events" },
      { id: "data-sources", label: "Data source modes" },
    ],
  },
  {
    title: "Security",
    items: [
      { id: "security", label: "Security model" },
      { id: "faq", label: "FAQ" },
    ],
  },
];

const METHOD_STYLES = {
  GET: "text-emerald-700 bg-emerald-50 border-emerald-100",
  POST: "text-sky-700 bg-sky-50 border-sky-100",
  PATCH: "text-amber-700 bg-amber-50 border-amber-100",
  DELETE: "text-red-600 bg-red-50 border-red-100",
};

const ROLES = [
  ["super_admin", "Platform owner", "Every tower on the platform"],
  ["admin, operator", "Organization admin", "The organization's towers (platform org when none is set)"],
  ["vendor", "Tower vendor", "Towers the organization owns"],
  ["isp", "Tenant ISP", "Towers where the organization holds active tenancy"],
  ["org_admin", "Organization admin", "Scoped like the organization type it manages"],
];

const METRICS = [
  ["power", "power_source", "enum", "0–3", "int"],
  ["power", "grid_voltage", "V", "0–400", "number"],
  ["power", "solar_output", "kW", "0–100", "number"],
  ["fuel", "diesel_level", "%", "0–100", "number"],
  ["fuel", "diesel_litres", "L", "0–200000", "number"],
  ["fuel", "generator_runtime", "h", "0–100000", "number"],
  ["fuel", "burn_rate", "L/h", "0–2000", "number"],
  ["fuel", "theft_anomaly", "bool", "0–1", "int"],
  ["environment", "temperature", "°C", "−40–80", "number"],
  ["environment", "humidity", "%", "0–100", "number"],
  ["environment", "rainfall", "mm/h", "0–500", "number"],
  ["environment", "water_level", "cm", "0–1000", "number"],
  ["environment", "smoke", "ppm", "0–10000", "number"],
  ["environment", "door_open", "bool", "0–1", "int"],
  ["environment", "motion", "bool", "0–1", "int"],
  ["environment", "equipment_fault", "bool", "0–1", "int"],
  ["security", "intrusion", "bool", "0–1", "int"],
  ["security", "motion", "bool", "0–1", "int"],
  ["security", "door_open", "bool", "0–1", "int"],
];

const RESPONSES = [
  ["200", "Accepted", "Body: { success, site_id, accepted }"],
  ["400", "Bad request", "Malformed payload, unknown metric, out-of-range value or bad timestamp"],
  ["401", "Unauthenticated", "Missing or unknown x-device-key"],
  ["403", "Forbidden", "The key belongs to a disabled device"],
  ["409", "Source locked", "Data source is Control center — switch to Hardware in System settings"],
  ["429", "Rate limited", "More than 120 readings per minute from this device"],
];

const EVENTS = [
  ["alert", "A new alert was evaluated and created for a tower"],
  ["reading", "A reading was persisted and accepted into the pipeline"],
  ["site_status", "A tower's derived power or site status changed"],
  ["cctv:frame", "A CCTV still frame relayed for a tower"],
];

const MODULES = [
  ["Overview", "Portfolio-wide uptime, active alarms and live power mix across every tower."],
  ["Sites", "Per-tower detail: metrics, history, configuration and hardware devices."],
  ["Power", "Grid, solar and generator switching timelines with load-break visualisation."],
  ["Fuel & Gen", "Diesel levels, burn rate and theft anomalies with runtime charts."],
  ["Security", "Intrusion, motion and door-contact events with operator acknowledgement."],
  ["CCTV", "Relayed camera stills per tower, scoped to the operator's estate."],
  ["Environment", "Temperature, humidity, rainfall, smoke and water-level telemetry."],
  ["Commercial", "Tenant capacity, equipment loads and revenue optimisation flags."],
  ["Reports", "SLA compliance, alert history and predictive maintenance assessments."],
  ["Intelligence", "Grounded assistant that answers questions from live telemetry."],
];

function CodeBlock({ code }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <div className="relative group rounded-xl border border-slate-200 bg-slate-900 overflow-hidden my-3">
      <button
        type="button"
        onClick={copy}
        className="absolute top-2 right-2 text-[10px] font-medium text-slate-300 bg-white/10 hover:bg-white/20 rounded px-2 py-1 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
      >
        {copied ? "Copied" : "Copy"}
      </button>
      <pre className="p-4 overflow-x-auto text-[12px] leading-relaxed text-slate-100 font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Endpoint({ method, path, children }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 my-2">
      <div className="flex items-center gap-2 flex-wrap">
        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${METHOD_STYLES[method]}`}>
          {method}
        </span>
        <code className="text-[12px] font-mono text-slate-800 break-all">{path}</code>
      </div>
      {children && <p className="text-xs text-slate-500 mt-1.5">{children}</p>}
    </div>
  );
}

function Section({ id, title, children }) {
  return (
    <section id={id} className="scroll-mt-24 pb-10 mb-8 border-b border-slate-200 last:border-0 last:mb-0 last:pb-0">
      <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mb-3">{title}</h2>
      <div className="space-y-3 text-sm text-slate-600 leading-relaxed">{children}</div>
    </section>
  );
}

function Sub({ children }) {
  return <h3 className="text-sm font-semibold text-slate-900 pt-2">{children}</h3>;
}

function Table({ head, rows }) {
  return (
    <div className="my-3 overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-xs">
        <thead>
          <tr className="bg-slate-50 text-left text-slate-500">
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-slate-100 align-top">
              {row.map((cell, j) => (
                <td key={j} className={`px-3 py-2 ${j === 0 ? "font-mono text-slate-800 whitespace-nowrap" : "text-slate-600"}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Models sometimes wrap a whole answer in a fenced block; unwrap that so it is
// not rendered as a code sample.
function normaliseReply(raw) {
  const text = String(raw || "").trim();
  const fenced = text.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n?```$/);
  return fenced ? fenced[1].trim() : text;
}

const INLINE_RE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g;

function renderInline(text) {
  const nodes = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE_RE)) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("**")) {
      nodes.push(<strong key={key++} className="font-semibold text-slate-900">{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      nodes.push(
        <code key={key++} className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800">
          {token.slice(1, -1)}
        </code>
      );
    } else {
      const link = token.match(/^\[([^\]]+)\]\((https?:[^)]+)\)$/);
      nodes.push(
        <a
          key={key++}
          href={link[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 text-slate-700 hover:text-slate-900"
        >
          {link[1]}
        </a>
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

// Minimal markdown for assistant replies: paragraphs, headings, bullet and
// numbered lists, fenced code, plus inline bold, code and links.
function Markdown({ text }) {
  const blocks = [];
  let paragraph = [];
  let list = null;
  let fence = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push({ type: "p", text: paragraph.join(" ") });
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    blocks.push({ type: "list", ordered: list.ordered, items: list.items });
    list = null;
  };
  const flush = () => { flushParagraph(); flushList(); };

  for (const raw of String(text || "").split("\n")) {
    const line = raw.trimEnd();

    if (fence !== null) {
      if (line.trim().startsWith("```")) {
        blocks.push({ type: "code", text: fence.join("\n") });
        fence = null;
      } else {
        fence.push(raw);
      }
      continue;
    }
    if (line.trim().startsWith("```")) { flush(); fence = []; continue; }
    if (!line.trim()) { flushParagraph(); continue; }

    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) { flush(); blocks.push({ type: "h", text: heading[1] }); continue; }

    const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (ordered || bullet) {
      flushParagraph();
      if (!list || list.ordered !== Boolean(ordered)) {
        flushList();
        list = { ordered: Boolean(ordered), items: [] };
      }
      list.items.push(ordered ? ordered[1] : bullet[1]);
      continue;
    }

    flushList();
    paragraph.push(line.trim());
  }
  if (fence !== null) blocks.push({ type: "code", text: fence.join("\n") });
  flush();

  if (!blocks.length) return null;

  return (
    <div className="space-y-2">
      {blocks.map((block, i) => {
        if (block.type === "p") return <p key={i}>{renderInline(block.text)}</p>;
        if (block.type === "h") {
          return <p key={i} className="font-semibold text-slate-900">{renderInline(block.text)}</p>;
        }
        if (block.type === "code") {
          return (
            <pre key={i} className="overflow-x-auto rounded-md border border-slate-200 bg-slate-100 px-2 py-1.5 font-mono text-[11px] leading-relaxed text-slate-800">
              {block.text}
            </pre>
          );
        }
        const Tag = block.ordered ? "ol" : "ul";
        return (
          <Tag key={i} className={`${block.ordered ? "list-decimal" : "list-disc"} space-y-1 pl-4 marker:text-slate-400`}>
            {block.items.map((item, j) => (
              <li key={j}>{renderInline(item)}</li>
            ))}
          </Tag>
        );
      })}
    </div>
  );
}

// Reveals the answer word by word so replies feel generated rather than pasted.
function Typewriter({ text, onDone, onGrow }) {
  const [end, setEnd] = useState(0);
  const doneRef = useRef(onDone);
  const growRef = useRef(onGrow);
  doneRef.current = onDone;
  growRef.current = onGrow;

  useEffect(() => { setEnd(0); }, [text]);

  useEffect(() => {
    if (end >= text.length) {
      doneRef.current?.();
      return;
    }
    const match = text.slice(end).match(/^\s*\S+/);
    const chunk = match ? match[0] : text.slice(end);
    const sentenceEnd = /[.!?:]$/.test(chunk.trim());
    const timer = setTimeout(() => {
      setEnd((value) => Math.min(text.length, value + chunk.length));
      growRef.current?.();
    }, sentenceEnd ? 150 : 45);
    return () => clearTimeout(timer);
  }, [end, text]);

  return <Markdown text={text.slice(0, end)} />;
}

function DocsChat({ getContext }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: "greeting",
      role: "assistant",
      content:
        "Ask about the API, device ingestion, roles or any module. I answer from this documentation first, then the web.",
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const endRef = useRef(null);
  const bodyRef = useRef(null);
  const inputRef = useRef(null);
  const typedRef = useRef(new Set());

  const scrollEnd = (force = false) => {
    const el = bodyRef.current;
    if (!el) return;
    if (!force && el.scrollHeight - el.scrollTop - el.clientHeight > 120) return;
    el.scrollTop = el.scrollHeight;
  };

  useEffect(() => {
    if (!open) return;
    scrollEnd(true);
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    inputRef.current?.focus();
  }, [open, messages, busy]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const send = async (e) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setError(null);
    const history = messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({ role: m.role, content: m.content }));
    const userId = `u-${Date.now().toString(36)}`;
    setMessages((prev) => [...prev, { id: userId, role: "user", content: text }]);
    setInput("");
    setBusy(true);
    try {
      const res = await api.docsChat({ message: text, history, context: getContext() });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now().toString(36)}`,
          role: "assistant",
          content: normaliseReply(res.reply),
          references: res.references || [],
          animate: true,
        },
      ]);
    } catch (err) {
      setError(err.message || "The assistant is unavailable right now.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 bg-[#FFCC00] text-slate-950 font-semibold text-sm rounded-full pl-3 pr-4 py-2.5 shadow-lg hover:bg-[#FFD633] transition-colors"
          aria-label="Open documentation assistant"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M21 12a9 9 0 01-9 9 9.9 9.9 0 01-4.255-.949L3 21l1.4-3.6A9 9 0 1121 12z" />
          </svg>
          Ask the docs
        </button>
      )}

      {open && (
        <div className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm h-[70vh] max-h-[560px] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          <header className="flex items-start justify-between gap-3 px-4 py-3 border-b border-slate-200">
            <div>
              <p className="text-sm font-semibold text-slate-900">SiteWatch Assistant</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-slate-400 hover:text-slate-700 p-1 -mr-1"
              aria-label="Close assistant"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>

          <div ref={bodyRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
            {messages.map((m) => (
              <div key={m.id} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={`max-w-[88%] min-w-0 rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                    m.role === "user"
                      ? "bg-slate-900 text-white rounded-br-md whitespace-pre-wrap break-words"
                      : "bg-slate-50 text-slate-700 border border-slate-200 rounded-bl-md"
                  }`}
                >
                  {m.role === "user" ? (
                    m.content
                  ) : m.animate && !typedRef.current.has(m.id) ? (
                    <Typewriter
                      text={m.content}
                      onDone={() => typedRef.current.add(m.id)}
                      onGrow={() => scrollEnd()}
                    />
                  ) : (
                    <Markdown text={m.content} />
                  )}
                  {m.references?.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-slate-200 space-y-1">
                      <p className="text-[10px] font-medium text-slate-500">Web references</p>
                      {m.references.map((r, ri) => (
                        <a
                          key={ri}
                          href={r.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block text-[11px] text-slate-600 hover:text-slate-900 underline underline-offset-2 break-words"
                        >
                          {r.title}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {busy && (
              <div className="flex justify-start">
                <div className="flex items-center gap-1 rounded-2xl rounded-bl-md border border-slate-200 bg-slate-50 px-3 py-2.5">
                  <span className="h-1 w-1 animate-pulse rounded-full bg-slate-400" />
                  <span className="h-1 w-1 animate-pulse rounded-full bg-slate-400 [animation-delay:150ms]" />
                  <span className="h-1 w-1 animate-pulse rounded-full bg-slate-400 [animation-delay:300ms]" />
                </div>
              </div>
            )}

            {error && (
              <p className="text-[11px] text-red-600 bg-red-50 border border-red-100 rounded-lg px-2.5 py-2">{error}</p>
            )}
            <div ref={endRef} />
          </div>

          <form onSubmit={send} className="border-t border-slate-200 p-3 flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) send(e);
              }}
              rows={1}
              maxLength={1200}
              placeholder="Ask about the API, devices, or a module"
              className="flex-1 resize-none text-xs border border-slate-200 rounded-xl px-3 py-2 text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300 max-h-24"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="bg-slate-950 hover:bg-slate-800 text-white text-xs font-medium rounded-xl px-3 py-2 disabled:opacity-40 flex-shrink-0"
            >
              Send
            </button>
          </form>
          <p className="px-3 pb-2 -mt-1 text-[10px] text-slate-400">AI can be wrong — verify critical details.</p>
        </div>
      )}
    </>
  );
}

export default function Docs() {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState("overview");
  const mainRef = useRef(null);

  useEffect(() => {
    const ids = NAV.flatMap((g) => g.items.map((i) => i.id));
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActive(entry.target.id);
        });
      },
      { rootMargin: "-96px 0px -65% 0px", threshold: 0 }
    );
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  const q = query.trim().toLowerCase();
  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter(
      (i) => !q || i.label.toLowerCase().includes(q) || g.title.toLowerCase().includes(q)
    ),
  })).filter((g) => g.items.length);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <style>{`html{scroll-behavior:smooth}`}</style>

      {/* Top bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/" className="flex items-center gap-2.5 min-w-0">
              <img src="/photos/sitewatch360-logo-thick.svg" alt="SiteWatch 360" className="w-8 h-8" />
              <span className="font-bold text-slate-900 text-sm whitespace-nowrap">SiteWatch 360</span>
            </Link>
            <span className="text-slate-300">/</span>
            <span className="text-sm font-medium text-slate-600">Docs</span>
            <span className="hidden sm:inline text-[10px] font-medium text-slate-500 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5">
              v1
            </span>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <Link to="/" className="hidden sm:block text-sm font-medium text-slate-600 hover:text-slate-900">
              Product
            </Link>
            <Link to="/login" className="hidden sm:block text-sm font-medium text-slate-600 hover:text-slate-900">
              Sign in
            </Link>
            <Link
              to="/login"
              className="bg-slate-950 hover:bg-slate-800 text-white text-sm font-medium px-4 py-2 rounded-full transition-colors"
            >
              Dashboard
            </Link>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 flex gap-10 py-8 sm:py-10">
        {/* Sidebar */}
        <aside className="hidden lg:block w-64 flex-shrink-0">
          <div className="sticky top-24">
            <label className="block">
              <span className="sr-only">Search documentation</span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search docs"
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300"
              />
            </label>

            <nav className="mt-5 space-y-5">
              {groups.length === 0 && (
                <p className="text-xs text-slate-400">No sections match “{query}”.</p>
              )}
              {groups.map((group) => (
                <div key={group.title}>
                  <p className="text-[11px] font-semibold text-slate-400 mb-1.5 px-3">{group.title}</p>
                  <ul className="space-y-0.5">
                    {group.items.map((item) => (
                      <li key={item.id}>
                        <a
                          href={`#${item.id}`}
                          className={`block text-sm pl-3 py-1.5 border-l-2 -ml-px transition-colors ${
                            active === item.id
                              ? "border-[#FFCC00] text-slate-900 font-medium"
                              : "border-transparent text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {item.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
        </aside>

        {/* Content */}
        <main ref={mainRef} className="flex-1 min-w-0 max-w-3xl">
          <div className="mb-8">
            <h1 className="text-3xl sm:text-4xl font-black text-slate-950 tracking-tight">Documentation</h1>
            <p className="text-sm sm:text-base text-slate-600 mt-3 leading-relaxed max-w-2xl">
              Reference for the SiteWatch 360 platform: the REST API, hardware telemetry ingest,
              realtime events, roles and the security model behind the operator console.
            </p>
          </div>

          <Section id="overview" title="Overview">
            <p>
              SiteWatch 360 unifies power, fuel, security, environmental and tenancy telemetry for
              telecom tower estates into one console. The platform is a React dashboard backed by a
              REST API and a Socket.IO event stream; everything the console shows is available over
              the same public API.
            </p>
            <p>
              Readings arrive from physical nodes (Arduino, ESP32 or any HTTP-capable board) or from
              the built-in simulator, flow through one ingestion pipeline, are persisted, evaluated
              against alert thresholds, and broadcast to dashboards in real time.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {["REST over HTTPS", "Socket.IO realtime", "Supabase auth", "Row-scoped tenancy"].map((t) => (
                <span key={t} className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-full px-3 py-1">
                  {t}
                </span>
              ))}
            </div>
          </Section>

          <Section id="quickstart" title="Quickstart">
            <p>Check the API is reachable, then call a scoped endpoint with a Supabase access token.</p>
            <CodeBlock
              code={`# Health check — no auth required
curl -s ${API_URL}/api/health

# List towers in your scope
curl -s ${API_URL}/api/sites \\
  -H "Authorization: Bearer $ACCESS_TOKEN"`}
            />
            <Sub>Base URL</Sub>
            <p>
              All endpoints are served from <code className="font-mono text-slate-800">{API_URL}</code>.
              Requests and responses are JSON; send <code className="font-mono text-slate-800">Content-Type: application/json</code> on writes.
            </p>
          </Section>

          <Section id="authentication" title="Authentication">
            <p>
              The API uses Supabase-issued JWTs. Obtain a token from Supabase Auth (email and password,
              or a magic link), then send it on every request:
            </p>
            <CodeBlock code={`Authorization: Bearer <supabase_access_token>`} />
            <p>
              The server verifies each token with Supabase and caches the result for 30 seconds, so
              revoked tokens and role changes stop working shortly after they happen. Authorization
              data lives in <code className="font-mono text-slate-800">app_metadata</code> — never user-editable metadata.
            </p>
            <Table
              head={["Status", "Meaning"]}
              rows={[
                ["401", "Missing, invalid or expired token"],
                ["403", "Account awaiting approval, or insufficient privileges"],
              ]}
            />
            <p>
              Devices authenticate separately with their own key — see{" "}
              <a href="#device-ingest" className="text-slate-900 underline underline-offset-2">Device ingest</a>.
            </p>
          </Section>

          <Section id="roles" title="Roles & access">
            <p>
              Every request is scoped to the towers the caller is allowed to see. Roles are assigned
              by the platform owner and carried in the token's app metadata.
            </p>
            <Table head={["Role", "Name", "Sees"]} rows={ROLES} />
            <p>
              A caller outside its scope receives <code className="font-mono text-slate-800">403</code>.
              Only <code className="font-mono text-slate-800">admin</code> and{" "}
              <code className="font-mono text-slate-800">super_admin</code> reach administrative endpoints.
            </p>
          </Section>

          <Section id="sites" title="Sites">
            <Endpoint method="GET" path="/api/sites">All towers in the caller's scope.</Endpoint>
            <Endpoint method="GET" path="/api/sites/:id">One tower with its configuration and address.</Endpoint>
            <Endpoint method="GET" path="/api/sites/:id/uptime?days=30">Uptime series for the period.</Endpoint>
            <Endpoint method="POST" path="/api/sites">Create a tower (operator and above).</Endpoint>
            <Endpoint method="PATCH" path="/api/sites/:id">Update name, address or configuration.</Endpoint>
            <Endpoint method="DELETE" path="/api/sites/:id">Delete a tower (platform owner only).</Endpoint>
          </Section>

          <Section id="readings" title="Readings">
            <Endpoint method="GET" path="/api/readings?site_id=&from=&to=">Historical readings for a tower.</Endpoint>
            <Endpoint method="GET" path="/api/readings/latest?site_id=">Most recent value per metric.</Endpoint>
            <Endpoint method="GET" path="/api/readings/power-source-timeline?site_id=">Grid, solar and generator switching timeline.</Endpoint>
            <Endpoint method="GET" path="/api/readings/power-utilization?site_id=&period=">Power utilisation for a period.</Endpoint>
            <Endpoint method="GET" path="/api/readings/flood-risk">Flood-risk assessment across the estate.</Endpoint>
            <Endpoint method="POST" path="/api/readings/submit">Device ingest with an x-device-key header.</Endpoint>
          </Section>

          <Section id="device-ingest" title="Device ingest">
            <p>
              A node authenticates with its own key and can only write to the tower it is registered
              to. The server derives the tower from the key, so a node never needs to know its tower
              ID.
            </p>
            <CodeBlock
              code={`POST ${API_URL}/api/readings/submit
Content-Type: application/json
x-device-key: swd_your_key_here

{
  "readings": [
    { "category": "power",       "metric": "grid_voltage", "value": 231 },
    { "category": "environment", "metric": "temperature",  "value": 27.4 }
  ]
}`}
            />
            <p>
              Send a single reading object or a batch of up to 50. Each reading accepts
              <code className="font-mono text-slate-800"> category</code>,
              <code className="font-mono text-slate-800"> metric</code>,
              <code className="font-mono text-slate-800"> value</code>, an optional
              <code className="font-mono text-slate-800"> unit</code>, and an optional ISO-8601
              <code className="font-mono text-slate-800"> timestamp</code> (arrival time is used when omitted;
              timestamps may not be more than 5 minutes in the future).
            </p>
            <p>
              An optional top-level <code className="font-mono text-slate-800">site_id</code> is checked
              against the device's tower and rejected on a mismatch — the device's registration always
              wins.
            </p>
          </Section>

          <Section id="alerts" title="Alerts">
            <Endpoint method="GET" path="/api/alerts?site_id=&severity=&status=">Alert history with filters.</Endpoint>
            <Endpoint method="GET" path="/api/alerts/summary">Counts by severity and status.</Endpoint>
            <Endpoint method="PATCH" path="/api/alerts/:id/acknowledge">Acknowledge an alert as an operator.</Endpoint>
            <Endpoint method="PATCH" path="/api/alerts/:id/resolve">Resolve an alert.</Endpoint>
            <p>
              Alerts are raised by threshold evaluation, fuel-theft detection and flood risk. Critical
              and high alerts also broadcast over the realtime stream and route to the organization's
              alert email recipients.
            </p>
          </Section>

          <Section id="reports" title="Reports">
            <Endpoint method="GET" path="/api/reports/executive">Executive summary across the estate.</Endpoint>
            <Endpoint method="GET" path="/api/reports/sla?from=&to=">SLA compliance against targets.</Endpoint>
            <Endpoint method="GET" path="/api/reports/sla/csv">The same report as a CSV download.</Endpoint>
            <Endpoint method="GET" path="/api/reports/predictive?refresh=1&ai=1">Predictive maintenance assessments. <code className="font-mono text-slate-800">refresh</code> bypasses cache; <code className="font-mono text-slate-800">ai</code> adds grounded guidance.</Endpoint>
          </Section>

          <Section id="provisioning" title="Provisioning">
            <p>A tower operator registers a device, then flashes its one-time key onto the board.</p>
            <ol className="list-decimal pl-5 space-y-1.5">
              <li>In System settings, set Data source to Hardware.</li>
              <li>Open Sites → (tower) → Devices.</li>
              <li>Enter a name such as Cabin node 1 and add the device.</li>
              <li>
                Copy the key immediately — it starts with <code className="font-mono text-slate-800">swd_</code> and is shown only once.
              </li>
              <li>Paste the key and your API URL into the sketch, then flash the board.</li>
            </ol>
            <p>
              Rotating a key issues a new one and invalidates the old one at once. Disabling a device
              stops its key from being accepted without deleting its history.
            </p>
          </Section>

          <Section id="metrics" title="Metrics">
            <p>Values are validated against a fixed catalog. Whole numbers are used for flags and enums.</p>
            <Table head={["Category", "Metric", "Unit", "Range", "Kind"]} rows={METRICS} />
            <p>
              <code className="font-mono text-slate-800">power_source</code>: 1 grid, 2 solar, 3 generator.
            </p>
          </Section>

          <Section id="responses" title="Response codes">
            <Table head={["Status", "Meaning", "Detail"]} rows={RESPONSES} />
            <p>
              Ingest is limited to 120 readings per minute per device. There is a 30 second settings
              cache, so switching to Hardware can take up to 30 seconds to reach the ingest endpoint.
            </p>
          </Section>

          <Section id="modules" title="Modules">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {MODULES.map(([title, desc]) => (
                <div key={title} className="rounded-lg border border-slate-200 bg-white p-3">
                  <p className="text-sm font-semibold text-slate-900">{title}</p>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">{desc}</p>
                </div>
              ))}
            </div>
          </Section>

          <Section id="realtime" title="Realtime events">
            <p>
              Dashboards subscribe over Socket.IO with the same access token. Each socket joins a room
              per tower in its scope; the platform owner joins a single platform room so towers created
              later still deliver events.
            </p>
            <Table head={["Event", "Payload"]} rows={EVENTS} />
            <p>Rooms: <code className="font-mono text-slate-800">site:&lt;id&gt;</code> per tower, and <code className="font-mono text-slate-800">scope:platform</code> for the platform owner.</p>
          </Section>

          <Section id="data-sources" title="Data source modes">
            <p>
              Only one telemetry source is active at a time. In <strong>Control center</strong> mode the
              console and demo controls write readings; in <strong>Hardware</strong> mode those manual
              controls are read-only and the API rejects manual injections with
              <code className="font-mono text-slate-800"> 409</code>.
            </p>
            <p>
              The mode is set in System settings and is cached for 30 seconds by the ingest endpoint.
            </p>
          </Section>

          <Section id="security" title="Security model">
            <ul className="list-disc pl-5 space-y-1.5">
              <li>Device keys are hashed at rest (SHA-256); only a short prefix is stored for display.</li>
              <li>Authorization reads <code className="font-mono text-slate-800">app_metadata</code>, never user-editable metadata.</li>
              <li>Service-role credentials are server-only and never shipped to the browser.</li>
              <li>All traffic uses HTTPS; pin the server certificate for production nodes.</li>
              <li>Rotate a key when a node is replaced, lost or suspected compromised; disable rather than delete to keep the audit trail.</li>
            </ul>
          </Section>

          <Section id="faq" title="FAQ">
            <div className="space-y-4">
              {[
                ["Can real IoT hardware connect?", "Yes. Any HTTP-capable gateway can POST to /api/readings/submit with a device key. MQTT and Modbus gateways work through an HTTP bridge."],
                ["How is fuel theft detected?", "The pipeline tracks the rate of change of diesel level. A drop faster than the generator's rated burn rate raises a critical fuel-theft alert."],
                ["Can the dashboard run on low bandwidth?", "Yes. Realtime events are small JSON payloads and the console is a Vite bundle suited to field laptops on 3G."],
                ["How is each tower kept isolated?", "Every request resolves to the towers in the caller's organization scope. ISP tenants see only towers where they hold active tenancy."],
              ].map(([q, a]) => (
                <details key={q} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 group">
                  <summary className="cursor-pointer select-none text-sm font-medium text-slate-900 flex items-center justify-between gap-3">
                    {q}
                    <span className="text-slate-400 group-open:rotate-45 transition-transform">+</span>
                  </summary>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">{a}</p>
                </details>
              ))}
            </div>
          </Section>

          <footer className="mt-10 pt-6 border-t border-slate-200 text-xs text-slate-500 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <span>© 2026 SiteWatch 360</span>
            <div className="flex gap-4">
              <Link to="/" className="hover:text-slate-900">Product</Link>
              <Link to="/login" className="hover:text-slate-900">Sign in</Link>
              <a href="#overview" className="hover:text-slate-900">Back to top</a>
            </div>
          </footer>
        </main>
      </div>

      <DocsChat getContext={() => (mainRef.current?.textContent || "").slice(0, 12000)} />
    </div>
  );
}
