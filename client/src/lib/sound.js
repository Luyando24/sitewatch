/**
 * Alert tones via Web Audio. Browsers suspend audio until a gesture, so
 * unlockAudio() is wired to the first pointer interaction in the shell.
 */
let ctx = null;

function context() {
  if (ctx) return ctx;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
}

export function soundEnabled() {
  return localStorage.getItem("sw360_sound") !== "off";
}

export function unlockAudio() {
  const ac = context();
  if (ac && ac.state === "suspended") ac.resume().catch(() => {});
}

export function playAlertTone(severity = "high") {
  if (!soundEnabled()) return;
  const ac = context();
  if (!ac) return;
  if (ac.state === "suspended") ac.resume().catch(() => {});

  const tones = severity === "critical" ? [880, 660, 880] : [740];
  const startAt = ac.currentTime + 0.02;

  tones.forEach((freq, i) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    const start = startAt + i * 0.18;
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
    osc.connect(gain).connect(ac.destination);
    osc.start(start);
    osc.stop(start + 0.16);
  });
}
