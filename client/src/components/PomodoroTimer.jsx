import { useEffect, useRef, useState } from "react";
import { AMBIENT_SOUNDS, createAmbientPlayer } from "../lib/ambientAudio";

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
  const ambientRef = useRef(null);

  const [selectedSound, setSelectedSound] = useState(() => {
    try {
      return localStorage.getItem("musicadda_focus_sound") || "none";
    } catch {
      return "none";
    }
  });
  const [volume, setVolume] = useState(() => {
    try {
      const saved = Number(localStorage.getItem("musicadda_focus_volume"));
      return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.35;
    } catch {
      return 0.35;
    }
  });
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    ambientRef.current = createAmbientPlayer();
    return () => {
      ambientRef.current?.destroy();
      ambientRef.current = null;
    };
  }, []);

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

  const shouldPlayAmbient =
    selectedSound !== "none" && ((isRunning && !isBreak && remaining > 0) || previewing);

  useEffect(() => {
    const player = ambientRef.current;
    if (!player) return;
    player.setVolume(volume);
    if (shouldPlayAmbient) {
      player.start(selectedSound);
    } else {
      player.stop();
    }
  }, [shouldPlayAmbient, selectedSound, volume]);

  function handleSelectSound(soundId) {
    setSelectedSound(soundId);
    if (soundId === "none") setPreviewing(false);
    try {
      localStorage.setItem("musicadda_focus_sound", soundId);
    } catch {
      // Ignore storage errors
    }
  }

  function handleVolumeChange(nextVol) {
    setVolume(nextVol);
    try {
      localStorage.setItem("musicadda_focus_volume", String(nextVol));
    } catch {
      // Ignore storage errors
    }
  }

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

      {/* Focus Ambient Soundscape Selector (personal to each listener) */}
      <div className="mt-4 border-t border-tapri-brown/15 pt-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="font-heading text-xs font-semibold uppercase tracking-wide text-tapri-brown-light">
            🎧 Focus Sound
          </span>
          {selectedSound !== "none" && (!isRunning || isBreak) && (
            <button
              type="button"
              onClick={() => setPreviewing((p) => !p)}
              className="rounded-full bg-tapri-cream px-2 py-0.5 text-[11px] font-semibold text-tapri-brown hover:bg-tapri-mustard/30"
            >
              {previewing ? "⏹ Stop Preview" : "▶ Preview"}
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {AMBIENT_SOUNDS.map((sound) => {
            const active = selectedSound === sound.id;
            return (
              <button
                key={sound.id}
                type="button"
                onClick={() => handleSelectSound(sound.id)}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-tapri-brown text-tapri-cream"
                    : "bg-tapri-cream text-tapri-brown-light hover:bg-tapri-mustard/30 hover:text-tapri-brown"
                }`}
              >
                {sound.icon} {sound.label}
              </button>
            );
          })}
        </div>

        {selectedSound !== "none" && (
          <div className="mt-2.5 flex items-center gap-2">
            <span className="text-xs text-tapri-brown-light">🔉</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="Focus sound volume"
              className="h-1.5 flex-1 cursor-pointer accent-tapri-terracotta"
            />
            <span className="w-8 text-right text-[11px] tabular-nums text-tapri-brown-light">
              {Math.round(volume * 100)}%
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
