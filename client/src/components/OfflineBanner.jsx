import { useEffect, useState } from "react";

export default function OfflineBanner() {
  const [offline, setOffline] = useState(!navigator.onLine);

  useEffect(() => {
    const goOnline = () => setOffline(false);
    const goOffline = () => setOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-[100] bg-yellow-400 text-slate-900 px-4 py-1.5 text-xs font-medium flex items-center justify-center gap-2 shadow-[0_-1px_4px_rgba(0,0,0,0.08)]">
      <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M8.111 16.404a5.5 5.5 0 017.778 0M5.343 13.636a9 9 0 011.636-1.03M18.364 13.636a9 9 0 00-2.819-1.594M2 8.82a15 15 0 014.177-2.64m11.646 2.64a15 15 0 00-3.318-2.164M12 20h.01" />
      </svg>
      <span>You're offline — showing cached data. Live monitoring resumes when you reconnect.</span>
    </div>
  );
}
