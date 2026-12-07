import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { detectFaces, drawFaceBoxes, faceCheckSupported } from "../lib/face";

const MAX_CAPTURES = 6;
// One sensor burst can emit several readings; a single frame per burst is
// enough evidence, so repeats within this window are ignored.
const TRIGGER_COOLDOWN_MS = 8000;

const SOURCE_LABEL = {
  intrusion: "Intrusion sensor",
  motion: "Motion sensor",
  alert: "Intrusion alert",
  manual: "Manual capture",
};

const IntrusionCamera = forwardRef(function IntrusionCamera({ siteName }, ref) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const startingRef = useRef(null);
  const pendingRef = useRef(null);
  const lastTriggerRef = useRef({});
  const wantedRef = useRef(false);

  const [armed, setArmed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [lastEvent, setLastEvent] = useState(null);
  const [captures, setCaptures] = useState([]);
  const [facesSupported] = useState(faceCheckSupported);

  const stopCamera = useCallback(() => {
    wantedRef.current = false;
    pendingRef.current = null;
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) stream.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    setArmed(false);
    setStarting(false);
  }, []);

  const startCamera = useCallback(() => {
    if (streamRef.current) return Promise.resolve(streamRef.current);
    if (startingRef.current) return startingRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      const message = window.isSecureContext
        ? "This browser does not expose a camera API"
        : "Camera access requires HTTPS or localhost";
      setError(message);
      return Promise.reject(new Error(message));
    }

    setStarting(true);
    setError("");
    wantedRef.current = true;
    const promise = navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then(async (stream) => {
        if (!wantedRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return stream;
        }
        streamRef.current = stream;
        setArmed(true);
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          try {
            await video.play();
          } catch {
            // Autoplay can be deferred; the frame is captured once playback starts.
          }
        }
        return stream;
      })
      .catch((err) => {
        stopCamera();
        setError(
          err?.name === "NotAllowedError" || err?.name === "SecurityError"
            ? "Camera permission was blocked — allow camera access and try again"
            : err?.name === "NotFoundError" || err?.name === "OverconstrainedError"
              ? "No camera was found on this device"
              : `Could not start the camera (${err?.name || "unknown error"})`
        );
        throw err;
      })
      .finally(() => {
        startingRef.current = null;
        setStarting(false);
      });

    startingRef.current = promise;
    return promise;
  }, [stopCamera]);

  const capture = useCallback(async ({ source, siteId }) => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth) {
      // Camera still warming up — capture as soon as the first frame lands.
      pendingRef.current = { source, siteId };
      return;
    }

    const width = Math.min(video.videoWidth, 960);
    const height = Math.round((video.videoHeight / video.videoWidth) * width);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, width, height);

    const faces = await detectFaces(canvas);
    drawFaceBoxes(ctx, faces.boxes);

    const now = new Date();
    const entry = {
      id: `${now.getTime()}-${Math.random().toString(16).slice(2)}`,
      time: now.toLocaleTimeString("en-GB"),
      at: now.toISOString(),
      source,
      siteId: siteId || "",
      image: canvas.toDataURL("image/jpeg", 0.82),
      faces,
    };
    setCaptures((prev) => [entry, ...prev].slice(0, MAX_CAPTURES));
  }, []);

  const trigger = useCallback(
    ({ source, siteId, manual = false }) => {
      const now = Date.now();
      if (!manual && now - (lastTriggerRef.current[source] || 0) < TRIGGER_COOLDOWN_MS) return;
      lastTriggerRef.current[source] = now;
      setLastEvent({ source, time: new Date().toLocaleTimeString("en-GB") });

      const run = () => capture({ source, siteId });
      if (streamRef.current) {
        run();
      } else {
        startCamera().then(run).catch(() => {});
      }
    },
    [capture, startCamera]
  );

  useImperativeHandle(ref, () => ({ trigger }), [trigger]);

  // A trigger that arrives before the first frame is queued and flushed here.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const flush = () => {
      if (pendingRef.current && video.readyState >= 2 && video.videoWidth) {
        const pending = pendingRef.current;
        pendingRef.current = null;
        capture(pending);
      }
    };
    video.addEventListener("loadeddata", flush);
    video.addEventListener("playing", flush);
    return () => {
      video.removeEventListener("loadeddata", flush);
      video.removeEventListener("playing", flush);
    };
  }, [capture]);

  useEffect(
    () => () => {
      const stream = streamRef.current;
      if (stream) stream.getTracks().forEach((track) => track.stop());
    },
    []
  );

  const toggleCamera = () => {
    if (armed) stopCamera();
    else startCamera().catch(() => {});
  };

  const faceSummary = (faces) => {
    if (faces.status === "unsupported") return "Face check unavailable";
    if (faces.status === "error") return "Face check failed";
    if (faces.count === 0) return "No faces detected";
    return faces.count === 1 ? "1 face detected" : `${faces.count} faces detected`;
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">Intrusion camera</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            This browser's webcam — starts when the intrusion or motion sensor fires
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <span className={`status-lamp ${armed ? "bg-emerald-500" : "bg-slate-300"}`} />
            {starting ? "Starting" : armed ? "Watching" : "Off"}
          </span>
          {armed && (
            <button
              onClick={() => trigger({ source: "manual", manual: true })}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium"
            >
              Capture
            </button>
          )}
          <button
            onClick={toggleCamera}
            disabled={starting}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium disabled:opacity-50"
          >
            {armed ? "Stop camera" : "Start camera"}
          </button>
        </div>
      </div>

      <div className="p-4 space-y-3">
        <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-900 aspect-video">
          <video ref={videoRef} className="w-full h-full object-cover" autoPlay muted playsInline />
          {!armed && !starting && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
              <svg className="w-8 h-8 text-white/25" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
              <p className="text-xs font-medium text-white/70 mt-2">Camera off</p>
              <p className="text-[11px] text-white/45 mt-0.5">
                Arms automatically on an intrusion or motion trigger
              </p>
            </div>
          )}
          {starting && (
            <div className="absolute inset-0 flex items-center justify-center text-xs text-white/70">
              Starting camera…
            </div>
          )}
          {armed && lastEvent && (
            <span className="absolute top-2 left-2 inline-flex items-center gap-1.5 text-[10px] font-medium text-white bg-red-600/90 rounded px-1.5 py-0.5">
              {SOURCE_LABEL[lastEvent.source] || lastEvent.source} · {lastEvent.time}
            </span>
          )}
          {armed && (
            <span className="absolute bottom-2 left-2 text-[10px] font-medium text-white/60 bg-white/10 rounded px-1.5 py-0.5">
              {siteName || "Selected tower"}
            </span>
          )}
        </div>

        {error && <p className="text-xs text-red-600">{error}</p>}
        {!facesSupported && (
          <p className="text-[11px] text-slate-500">
            This browser has no face-detection API, so captures are kept without face boxes.
            Captures stay in this browser and are never uploaded.
          </p>
        )}

        {captures.length > 0 && (
          <div>
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Recent captures</p>
              <button onClick={() => setCaptures([])} className="text-xs text-slate-500 hover:text-slate-800">
                Clear
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-1.5">
              {captures.map((shot) => (
                <figure key={shot.id} className="rounded-lg border border-slate-200 overflow-hidden bg-white">
                  <img
                    src={shot.image}
                    alt={`${SOURCE_LABEL[shot.source] || shot.source} capture at ${shot.time}`}
                    className="w-full aspect-video object-cover"
                  />
                  <figcaption className="px-2 py-1.5">
                    <p className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-800">
                      <span className="truncate">{SOURCE_LABEL[shot.source] || shot.source}</span>
                      <span className="flex-shrink-0 font-mono tabular-nums text-slate-400">{shot.time}</span>
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      {shot.siteId ? `${shot.siteId} · ` : ""}
                      {faceSummary(shot.faces)}
                    </p>
                    <a
                      href={shot.image}
                      download={`intrusion-${shot.siteId || "site"}-${shot.at.replace(/[:.]/g, "-")}.jpg`}
                      className="inline-block text-[10px] text-slate-500 underline decoration-slate-300 hover:decoration-slate-500 mt-0.5"
                    >
                      Download
                    </a>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export default IntrusionCamera;
