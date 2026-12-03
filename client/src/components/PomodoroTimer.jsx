import { useEffect, useRef, useState } from "react";

function computeRemaining(pomodoro) {
  if (!pomodoro) return 1500;
  if (!pomodoro.isRunning) return Math.max(0, pomodoro.remainingSec ?? 0);
  const elapsed = Math.max(0, Math.floor((Date.now() - pomodoro.updatedAt) / 1000));
  return Math.max(0, (pomodoro.remainingSec ?? 0) - elapsed);
}

function formatMMSS(totalSec) {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5 soft triad
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.16 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.9);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.95);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1800);
  } catch {
    // Ignore audio context errors if browser blocks autoplay before gesture
  }
}

export default function PomodoroTimer({
  pomodoro,
  isHost,
  onStart,
  onPause,
  onReset,
  onSwitch,
}) {
  const [remaining, setRemaining] = useState(() => computeRemaining(pomodoro));
  const prevRemainingRef = useRef(remaining);

  useEffect(() => {
    const next = computeRemaining(pomodoro);
    prevRemainingRef.current = next;
    setRemaining(next);

    if (!pomodoro?.isRunning) return;

    const id = setInterval(() => {
      const updated = computeRemaining(pomodoro);
      if (prevRemainingRef.current > 0 && updated === 0) {
        playGentleChime();
      }
      prevRemainingRef.current = updated;
      setRemaining(updated);
    }, 1000);

    return () => clearInterval(id);
  }, [pomodoro]);

  const mode = pomodoro?.mode === "break" ? "break" : "focus";
  const isRunning = Boolean(pomodoro?.isRunning);
  const isBreak = mode === "break";

  return (
    <div className="board-frame-sm rounded-xl bg-tapri-paper p-4">
      <div className="flex items-center justify-between gap-2">
        <span
          className={`rounded-full px-2.5 py-0.5 font-heading text-xs font-semibold ${
            isBreak
              ? "bg-tapri-green/15 text-tapri-green"
              : "bg-tapri-terracotta/15 text-tapri-terracotta-dark"
          }`}
        >
          {isBreak ? "☕ Break" : "🎯 Focus"}
        </span>
        <span className="font-chalk text-xs text-tapri-brown-light">
          {isRunning ? "Running" : remaining === 0 ? "Time's up!" : "Paused"}
        </span>
      </div>

      <div className="my-3 text-center">
        <p className="font-heading text-4xl font-bold tracking-wider text-tapri-brown tabular-nums">
          {formatMMSS(remaining)}
        </p>
      </div>

      {isHost ? (
        <div className="space-y-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={isRunning ? onPause : onStart}
              className="tapri-btn flex-1 rounded-lg bg-tapri-terracotta px-3 py-1.5 font-heading text-sm font-semibold text-tapri-cream hover:bg-tapri-terracotta-dark"
            >
              {isRunning ? "Pause" : "Start"}
            </button>
            <button
              type="button"
              onClick={onReset}
              className="tapri-btn rounded-lg bg-tapri-cream px-3 py-1.5 font-heading text-sm font-semibold text-tapri-brown hover:bg-tapri-mustard/30"
            >
              Reset
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onSwitch?.("focus", 25)}
              className={`tapri-btn rounded-lg px-2.5 py-1 font-heading text-xs font-semibold ${
                !isBreak
                  ? "bg-tapri-mustard text-tapri-brown"
                  : "bg-tapri-cream text-tapri-brown-light hover:bg-tapri-mustard/30"
              }`}
            >
              Focus (25m)
            </button>
            <button
              type="button"
              onClick={() => onSwitch?.("break", 5)}
              className={`tapri-btn rounded-lg px-2.5 py-1 font-heading text-xs font-semibold ${
                isBreak
                  ? "bg-tapri-mustard text-tapri-brown"
                  : "bg-tapri-cream text-tapri-brown-light hover:bg-tapri-mustard/30"
              }`}
            >
              Break (5m)
            </button>
          </div>
        </div>
      ) : (
        <p className="text-center font-chalk text-xs text-tapri-brown-light">
          Synced with host
        </p>
      )}
    </div>
  );
}
