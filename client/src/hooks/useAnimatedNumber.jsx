import { useEffect, useRef, useState } from "react";

const DEFAULT_DURATION = 450;

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

// Tween a number toward its latest value so live telemetry reads as movement
// instead of a jump. Restarts from the current displayed value on every change.
export function useAnimatedNumber(value, duration = DEFAULT_DURATION) {
  const target = Number.isFinite(Number(value)) ? Number(value) : 0;
  const [display, setDisplay] = useState(target);
  const displayRef = useRef(target);

  useEffect(() => {
    if (prefersReducedMotion()) {
      displayRef.current = target;
      setDisplay(target);
      return;
    }
    const from = displayRef.current;
    if (from === target) return;

    let raf = 0;
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (target - from) * eased;
      displayRef.current = next;
      setDisplay(next);
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        displayRef.current = target;
        setDisplay(target);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return display;
}

export default function AnimatedNumber({
  value,
  format = (n) => String(Math.round(n)),
  className = "",
}) {
  const display = useAnimatedNumber(value);
  return <span className={className ? `tabular-nums ${className}` : "tabular-nums"}>{format(display)}</span>;
}
