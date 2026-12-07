import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { useSocket } from "../hooks/useSocket";
import useScopedSites from "../hooks/useScopedSites";
import { useAuth } from "../context/AuthContext";
import { alertLabel, tidyMessage } from "../lib/labels";
import { detectFaces, drawFaceBoxes, faceCheckSupported } from "../lib/face";

const MAX_SHOTS = 8;
const MAX_EVENTS = 40;
// A sensor burst sends several readings; the timeline and auto-captures keep
// one entry per burst instead of one per frame.
const EVENT_COOLDOWN_MS = 8000;
const FACE_SCAN_MS = 1500;
// The capture frame is relayed once a second; a viewer treats anything older
// than a few seconds as a dead channel.
const PUBLISH_MS = 1000;
const REMOTE_STALE_MS = 5000;

const SOURCE_LABEL = { intrusion: "Intrusion", motion: "Motion", manual: "Manual" };
const KIND_LAMP = { intrusion: "bg-red-500", motion: "bg-amber-500", alert: "bg-red-500" };

function timeLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("en-GB");
}

export default function Cctv() {
  // Only the platform owner's browser captures. Every other role watches the
  // channel that the owner broadcasts for the selected tower.
  const { isSuperAdmin } = useAuth();
  const { socket, connected, on } = useSocket();
  const { sites, siteIds, siteOptions } = useScopedSites();

  const [siteId, setSiteId] = useState("");
  const [camera, setCamera] = useState("off"); // off | starting | live
  const [cameraError, setCameraError] = useState("");
  const [events, setEvents] = useState([]);
  const [shots, setShots] = useState([]);
  const [remote, setRemote] = useState(null);
  const [flash, setFlash] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  const [faceApiSupported] = useState(faceCheckSupported);
  const [faceCount, setFaceCount] = useState(0);

  const videoRef = useRef(null);
  const overlayRef = useRef(null);
  const streamRef = useRef(null);
  const startingRef = useRef(null);
  const wantedRef = useRef(false);
  const sessionRef = useRef(0);
  const faceBusyRef = useRef(false);
  const faceCountRef = useRef(0);
  const flashTimerRef = useRef(null);
  const lastSensorEventRef = useRef({});
  const lastShotRef = useRef({});

  const site = sites.find((s) => s.id === siteId) || null;
  const siteLabel = site ? `${site.name} · ${site.id}` : siteId || "No tower selected";
  const siteIdsKey = siteIds.join(",");
  const remoteAge = remote ? clock.getTime() - remote.at : Infinity;
  const remoteOnline = Boolean(remote?.image) && remoteAge < REMOTE_STALE_MS;

  useEffect(() => {
    if (siteIds.length && !siteIds.includes(siteId)) setSiteId(siteIds[0]);
  }, [siteIdsKey]);

  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const stopCamera = useCallback(() => {
    wantedRef.current = false;
    sessionRef.current += 1;
    startingRef.current = null;
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) stream.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    const canvas = overlayRef.current;
    if (canvas) canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    setCamera("off");
    setFaceCount(0);
    faceCountRef.current = 0;
  }, []);

  const startCamera = useCallback(() => {
    if (streamRef.current) return Promise.resolve(streamRef.current);
    // A start that survived a re-render (or StrictMode remount) is reused only
    // while it still belongs to the current camera session.
    if (startingRef.current && startingRef.current.session === sessionRef.current) {
      return startingRef.current.promise;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      const message = window.isSecureContext
        ? "This browser does not expose a camera API"
        : "Camera access requires HTTPS or localhost";
      setCameraError(message);
      return Promise.reject(new Error(message));
    }

    const session = sessionRef.current + 1;
    sessionRef.current = session;
    wantedRef.current = true;
    setCamera("starting");
    setCameraError("");

    const promise = navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then(async (stream) => {
        if (session !== sessionRef.current || !wantedRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return null;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          try {
            await video.play();
          } catch {
            // Autoplay can be deferred; the feed starts once playback begins.
          }
        }
        setCamera("live");
        return stream;
      })
      .catch((err) => {
        if (session === sessionRef.current) {
          wantedRef.current = false;
          setCamera("off");
          setCameraError(
            err?.name === "NotAllowedError" || err?.name === "SecurityError"
              ? "Camera permission was blocked — allow camera access and try again"
              : err?.name === "NotFoundError" || err?.name === "OverconstrainedError"
                ? "No camera was found on this device"
                : `Could not start the camera (${err?.name || "unknown error"})`
          );
        }
        throw err;
      })
      .finally(() => {
        if (startingRef.current?.promise === promise) startingRef.current = null;
      });

    startingRef.current = { session, promise };
    return promise;
  }, []);

  // A CCTV screen is a live monitor, so the feed opens on arrival — but only
  // on the platform owner's browser, which is the capture source.
  useEffect(() => {
    if (!isSuperAdmin) return;
    startCamera().catch(() => {});
    return () => stopCamera();
  }, [isSuperAdmin, startCamera, stopCamera]);

  useEffect(
    () => () => {
      clearTimeout(flashTimerRef.current);
    },
    []
  );

  const capture = useCallback(async ({ source = "manual", siteId: shotSite }) => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth) return;
    const width = Math.min(video.videoWidth, 1280);
    const height = Math.round((video.videoHeight / video.videoWidth) * width);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, width, height);

    const faces = await detectFaces(canvas);
    drawFaceBoxes(ctx, faces.boxes);

    const now = new Date();
    setShots((prev) =>
      [
        {
          id: `${now.getTime()}-${Math.random().toString(16).slice(2)}`,
          time: now.toLocaleTimeString("en-GB"),
          at: now.toISOString(),
          source,
          siteId: shotSite || "",
          image: canvas.toDataURL("image/jpeg", 0.82),
        },
        ...prev,
      ].slice(0, MAX_SHOTS)
    );
  }, []);

  const pushEvent = useCallback((event) => {
    setEvents((prev) => [event, ...prev].slice(0, MAX_EVENTS));
    setFlash(true);
    clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setFlash(false), 3000);
  }, []);

  // Sensor hits wake the camera feed: timeline entry plus an evidence frame.
  useEffect(() => {
    on("reading", (r) => {
      if (r.siteId !== siteId) return;
      const intrusion = r.category === "security" && r.metric === "intrusion" && Number(r.value) === 1;
      const motion = r.category === "environment" && r.metric === "motion" && Number(r.value) === 1;
      if (!intrusion && !motion) return;

      const source = intrusion ? "intrusion" : "motion";
      const now = Date.now();
      if (now - (lastSensorEventRef.current[source] || 0) < EVENT_COOLDOWN_MS) return;
      lastSensorEventRef.current[source] = now;

      pushEvent({
        id: `${now}-${source}`,
        kind: source,
        title: intrusion ? "Intrusion detected" : "Motion detected",
        detail: "Sensor triggered on the selected tower",
        time: new Date(now).toISOString(),
        siteId: r.siteId,
      });

      if (now - (lastShotRef.current[source] || 0) >= EVENT_COOLDOWN_MS) {
        lastShotRef.current[source] = now;
        if (isSuperAdmin && streamRef.current) capture({ source, siteId: r.siteId });
      }
    });
    on("alert", (a) => {
      if (a.site_id !== siteId || a.type !== "intrusion") return;
      // The sensor reading above already logged this burst; don't repeat it.
      if (Date.now() - (lastSensorEventRef.current.intrusion || 0) < 5000) return;
      pushEvent({
        id: `alert-${a.id}`,
        kind: "alert",
        title: alertLabel(a.type),
        detail: tidyMessage(a.message || ""),
        time: a.triggered_at || new Date().toISOString(),
        siteId: a.site_id,
      });
    });
  }, [siteId, isSuperAdmin]);

  // Seed the timeline with recorded intrusion alerts for the selected tower.
  useEffect(() => {
    if (!siteId) {
      setEvents([]);
      return;
    }
    let active = true;
    api
      .getAlerts({ site_id: siteId, type: "intrusion", limit: 25 })
      .then((list) => {
        if (!active) return;
        setEvents(
          (list || []).map((a) => ({
            id: `alert-${a.id}`,
            kind: "alert",
            title: alertLabel(a.type),
            detail: tidyMessage(a.message || ""),
            time: a.triggered_at,
            siteId: a.site_id,
          }))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [siteId]);

  // Real-time face overlay: scan the live frame and outline what is seen.
  useEffect(() => {
    if (!isSuperAdmin || camera !== "live" || !faceApiSupported) return;
    let cancelled = false;

    const scan = async () => {
      const video = videoRef.current;
      const canvas = overlayRef.current;
      if (faceBusyRef.current || !video || !canvas || video.readyState < 2 || !video.videoWidth) return;
      faceBusyRef.current = true;
      try {
        const result = await detectFaces(video);
        if (cancelled) return;
        if (result.status === "done") {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext("2d");
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          drawFaceBoxes(ctx, result.boxes);
          faceCountRef.current = result.count;
          setFaceCount(result.count);
        }
      } finally {
        faceBusyRef.current = false;
      }
    };

    const timer = setInterval(scan, FACE_SCAN_MS);
    scan();
    return () => {
      cancelled = true;
      clearInterval(timer);
      const canvas = overlayRef.current;
      if (canvas) canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [isSuperAdmin, camera, faceApiSupported]);

  // The owner's browser is the capture source; it publishes a still frame once
  // a second so tenant screens watch the same channel in near real time.
  useEffect(() => {
    if (!isSuperAdmin || camera !== "live" || !socket || !siteId) return;
    const canvas = document.createElement("canvas");

    const send = () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth) return;
      const width = 640;
      const height = Math.round((video.videoHeight / video.videoWidth) * width);
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(video, 0, 0, width, height);
      socket.emit("cctv:frame", {
        siteId,
        image: canvas.toDataURL("image/jpeg", 0.6),
        faces: faceCountRef.current,
        live: true,
      });
    };

    const timer = setInterval(send, PUBLISH_MS);
    send();
    return () => {
      clearInterval(timer);
      socket.emit("cctv:frame", { siteId, live: false });
    };
  }, [isSuperAdmin, camera, socket, siteId]);

  // Viewer side: subscribe to the channel and show the owner's frames.
  useEffect(() => {
    if (isSuperAdmin || !siteId) {
      setRemote(null);
      return;
    }
    on("cctv:frame", (frame) => {
      if (frame?.siteId !== siteId) return;
      setRemote(frame.live ? frame : { siteId, at: frame.at, image: null, faces: 0 });
    });
    if (socket && connected) socket.emit("cctv:request", { siteId });
  }, [isSuperAdmin, siteId, socket, connected]);

  const toggleCamera = () => {
    if (camera === "off") startCamera().catch(() => {});
    else stopCamera();
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">CCTV</h1>
          <p className="page-sub">
            {isSuperAdmin
              ? "Capture channel for the selected tower; tenant screens watch it live"
              : "Live channel broadcast by the platform operator"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <span className={`status-lamp ${connected ? "bg-emerald-500" : "bg-slate-300"}`} />
            {connected ? "Events live" : "Events offline"}
          </span>
          <select
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            disabled={siteIds.length === 0}
            className="text-xs border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-yellow-500"
          >
            {siteOptions.length === 0 && <option value="">No towers in scope</option>}
            {siteOptions.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
        {/* Live feed */}
        <div className="card overflow-hidden">
          <div className="card-header">
            <div>
              <h2 className="card-title">Channel 1 · Live</h2>
              <p className="text-xs text-slate-500 mt-0.5">{siteLabel}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <span
                  className={`status-lamp ${
                    (isSuperAdmin ? camera === "live" : remoteOnline) ? "bg-emerald-500" : "bg-slate-300"
                  }`}
                />
                {isSuperAdmin
                  ? camera === "live" ? "Streaming" : camera === "starting" ? "Starting" : "Off"
                  : remoteOnline ? "Streaming" : "Offline"}
              </span>
              {isSuperAdmin && (
                <>
                  <button
                    onClick={() => capture({ source: "manual", siteId })}
                    disabled={camera !== "live"}
                    className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium disabled:opacity-50"
                  >
                    Snapshot
                  </button>
                  <button
                    onClick={toggleCamera}
                    disabled={camera === "starting"}
                    className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium disabled:opacity-50"
                  >
                    {camera === "off" ? "Start camera" : "Stop camera"}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="p-4 space-y-3">
            <div
              className={`relative rounded-lg overflow-hidden bg-slate-900 aspect-video transition-shadow ${
                flash ? "ring-2 ring-red-500" : "ring-1 ring-slate-200"
              }`}
            >
              {isSuperAdmin ? (
                <>
                  <video ref={videoRef} className="w-full h-full object-cover" autoPlay muted playsInline />
                  <canvas ref={overlayRef} className="absolute inset-0 w-full h-full pointer-events-none" />

                  {camera === "starting" && (
                    <div className="absolute inset-0 flex items-center justify-center text-xs text-white/70">
                      Starting camera…
                    </div>
                  )}

                  {camera === "off" && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                      <svg className="w-8 h-8 text-white/25" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                      </svg>
                      <p className="text-xs font-medium text-white/70 mt-2">Camera off</p>
                      <button
                        onClick={() => startCamera().catch(() => {})}
                        className="mt-2 text-[11px] font-medium text-slate-900 bg-white/90 hover:bg-white rounded px-2 py-1"
                      >
                        Start camera
                      </button>
                    </div>
                  )}

                  {camera === "live" && (
                    <>
                      <span className="absolute top-2 left-2 inline-flex items-center gap-1.5 text-[10px] font-medium text-white bg-black/55 rounded px-2 py-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                        REC
                      </span>
                      <span className="absolute top-2 right-2 text-[11px] font-mono tabular-nums text-white/80 bg-black/55 rounded px-2 py-1">
                        {clock.toLocaleTimeString("en-GB")} · {clock.toLocaleDateString("en-GB")}
                      </span>
                      <span className="absolute bottom-2 left-2 text-[10px] font-medium text-white/70 bg-black/55 rounded px-2 py-1">
                        {siteLabel}
                      </span>
                      {faceApiSupported && (
                        <span
                          className={`absolute bottom-2 right-2 text-[10px] font-medium rounded px-2 py-1 ${
                            faceCount > 0 ? "text-slate-950 bg-[#FFCC00]" : "text-white/70 bg-black/55"
                          }`}
                        >
                          {faceCount === 0 ? "No faces" : faceCount === 1 ? "1 face" : `${faceCount} faces`}
                        </span>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  {remote?.image && (
                    <img
                      src={remote.image}
                      alt={`Live CCTV channel for ${siteLabel}`}
                      className={`w-full h-full object-cover transition-opacity ${
                        remoteOnline ? "opacity-100" : "opacity-40"
                      }`}
                    />
                  )}

                  {!remoteOnline && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                      <svg className="w-8 h-8 text-white/25" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                      </svg>
                      <p className="text-xs font-medium text-white/70 mt-2">
                        {remote ? "Channel offline" : "Waiting for the platform operator"}
                      </p>
                      <p className="text-[11px] text-white/45 mt-1 max-w-[260px]">
                        {remote
                          ? "No live frames are arriving from the platform operator"
                          : "This tower's channel starts when the platform owner opens it"}
                      </p>
                    </div>
                  )}

                  {remoteOnline && (
                    <>
                      <span className="absolute top-2 left-2 inline-flex items-center gap-1.5 text-[10px] font-medium text-white bg-black/55 rounded px-2 py-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                        LIVE
                      </span>
                      <span className="absolute top-2 right-2 text-[11px] font-mono tabular-nums text-white/80 bg-black/55 rounded px-2 py-1">
                        {new Date(remote.at).toLocaleTimeString("en-GB")} · {new Date(remote.at).toLocaleDateString("en-GB")}
                      </span>
                      <span className="absolute bottom-2 left-2 text-[10px] font-medium text-white/70 bg-black/55 rounded px-2 py-1">
                        {siteLabel}
                      </span>
                      {remote.faces > 0 && (
                        <span className="absolute bottom-2 right-2 text-[10px] font-medium rounded px-2 py-1 text-slate-950 bg-[#FFCC00]">
                          {remote.faces === 1 ? "1 face" : `${remote.faces} faces`}
                        </span>
                      )}
                    </>
                  )}
                </>
              )}
            </div>

            {isSuperAdmin && cameraError && <p className="text-xs text-red-600">{cameraError}</p>}

            <p className="text-[11px] text-slate-500">
              {isSuperAdmin
                ? "This browser's camera is the capture source. Frames stream to tenant screens for the selected tower and are not stored on the server."
                : "Live from the platform operator's camera. Nothing is recorded on this device."}
            </p>
            {isSuperAdmin && !faceApiSupported && camera === "live" && (
              <p className="text-[11px] text-slate-500">
                This browser has no face-detection API, so faces are not outlined on the feed.
              </p>
            )}
          </div>
        </div>

        {/* Events + snapshots */}
        <div className="space-y-4">
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Events</h2>
              <span className="text-xs text-slate-500 tabular-nums">{events.length}</span>
            </div>
            <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto">
              {events.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-slate-500">
                  No intrusion or motion events yet
                </div>
              ) : (
                events.map((event) => (
                  <div key={event.id} className="px-4 py-2.5 flex items-start gap-3">
                    <span className={`status-lamp mt-1 ${KIND_LAMP[event.kind] || "bg-slate-400"}`} />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-slate-800">{event.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">{event.detail}</p>
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums flex-shrink-0">
                      {timeLabel(event.time)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {isSuperAdmin && (
            <div className="card">
              <div className="card-header">
                <h2 className="card-title">Snapshots</h2>
                {shots.length > 0 && (
                  <button onClick={() => setShots([])} className="text-xs text-slate-500 hover:text-slate-800">
                    Clear
                  </button>
                )}
              </div>
              <div className="p-3">
                {shots.length === 0 ? (
                  <p className="px-2 py-6 text-center text-sm text-slate-500">
                    Frames saved on sensor events and manual snapshots appear here
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {shots.map((shot) => (
                      <figure key={shot.id} className="rounded-lg border border-slate-200 overflow-hidden bg-white">
                        <img
                          src={shot.image}
                          alt={`${SOURCE_LABEL[shot.source] || shot.source} snapshot at ${shot.time}`}
                          className="w-full aspect-video object-cover"
                        />
                        <figcaption className="px-2 py-1.5">
                          <p className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-800">
                            <span className="truncate">{SOURCE_LABEL[shot.source] || shot.source}</span>
                            <span className="flex-shrink-0 font-mono tabular-nums text-slate-400">{shot.time}</span>
                          </p>
                          <a
                            href={shot.image}
                            download={`cctv-${shot.siteId || "site"}-${shot.at.replace(/[:.]/g, "-")}.jpg`}
                            className="inline-block text-[10px] text-slate-500 underline decoration-slate-300 hover:decoration-slate-500 mt-0.5"
                          >
                            Download
                          </a>
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
