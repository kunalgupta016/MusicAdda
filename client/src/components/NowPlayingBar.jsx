import { useEffect, useState } from "react";

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export default function NowPlayingBar({ currentTrack, playbackState, duration, isHost, muted, volume = 80, clockOffsetMs = 0, autoDj = false, onToggleAutoDj, onPlay, onPause, onSeekCommit, onSeekBy, onNext, onToggleMute, onStepVolume, onIncrementRepeat }) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const [scrubValue, setScrubValue] = useState(null);

  if (!currentTrack) {
    return (
      <div className="chalkboard rounded-xl p-6 text-center">
        <p className="font-chalk text-lg text-tapri-chalk/90">Nothing's playing yet…</p>
        <p className="mt-1 text-sm text-tapri-chalk/50">
          Paste a link below to get the music going.
        </p>
      </div>
    );
  }

  const { isPlaying, timestamp, updatedAt } = playbackState;
  const elapsed = isPlaying ? timestamp + Math.max(0, now + clockOffsetMs - updatedAt) / 1000 : timestamp;
  const displayValue = scrubValue ?? Math.min(elapsed, duration || elapsed);

  return (
    <div className="chalkboard rounded-xl p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-chalk text-xs tracking-wide text-tapri-mustard">✷ Now Playing ✷</p>
        {isHost ? (
          <button
            type="button"
            onClick={onToggleAutoDj}
            aria-pressed={autoDj}
            title="Automatically queue & play recommended songs when the queue ends"
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
              autoDj
                ? "border-tapri-mustard bg-tapri-mustard text-tapri-brown"
                : "border-tapri-chalk/25 text-tapri-chalk/70 hover:border-tapri-mustard/60"
            }`}
          >
            📻 Auto-DJ {autoDj ? "ON" : "OFF"}
          </button>
        ) : (
          autoDj && (
            <span className="rounded-full border border-tapri-mustard/50 px-2.5 py-0.5 text-[11px] font-semibold text-tapri-mustard">
              📻 Auto-DJ ON
            </span>
          )
        )}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <img
          src={currentTrack.thumbnail}
          alt={`${currentTrack.title} thumbnail`}
          width="64"
          height="64"
          className="h-16 w-16 flex-shrink-0 rounded-lg border-2 border-tapri-chalk/20 object-cover"
        />
        <div className="min-w-[140px] flex-1">
          <p className="chalk-text truncate text-lg text-tapri-chalk">{currentTrack.title}</p>
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm text-tapri-chalk/50">Added by {currentTrack.addedBy}</p>
            <button
              onClick={() => onIncrementRepeat(currentTrack.itemId)}
              title="Play this multiple times in a row before moving on"
              className={`flex-shrink-0 rounded-full border px-2 py-0.5 text-xs ${
                (currentTrack.repeatCount ?? 1) > 1
                  ? "border-tapri-mustard text-tapri-mustard"
                  : "border-tapri-chalk/25 text-tapri-chalk/60 hover:border-tapri-mustard/60"
              }`}
            >
              🔁 ×{currentTrack.repeatCount ?? 1}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isHost ? (
            <>
              <button
                onClick={() => onSeekBy(-10)}
                title="Back 10 seconds"
                className="tapri-btn rounded-full bg-tapri-cream px-3 py-2 text-sm font-semibold text-tapri-brown hover:bg-tapri-mustard/30"
              >
                ⏪ 10
              </button>
              <button
                onClick={isPlaying ? onPause : onPlay}
                className="tapri-btn rounded-full bg-tapri-terracotta px-4 py-2 text-sm font-semibold text-tapri-cream hover:bg-tapri-terracotta-dark"
              >
                {isPlaying ? "Pause" : "Play"}
              </button>
              <button
                onClick={() => onSeekBy(10)}
                title="Forward 10 seconds"
                className="tapri-btn rounded-full bg-tapri-cream px-3 py-2 text-sm font-semibold text-tapri-brown hover:bg-tapri-mustard/30"
              >
                10 ⏩
              </button>
              <button
                onClick={onNext}
                className="tapri-btn rounded-full bg-tapri-mustard px-4 py-2 text-sm font-semibold text-tapri-brown hover:bg-tapri-mustard-dark"
              >
                Skip
              </button>
            </>
          ) : (
            <span className="rounded-full border border-tapri-chalk/25 px-3 py-1 text-xs text-tapri-chalk/70">
              {isPlaying ? "▶ playing" : "⏸ paused"} · synced
            </span>
          )}
          <div className="flex items-center gap-1 rounded-full bg-tapri-cream px-1.5 py-1">
            <button
              type="button"
              onClick={() => onStepVolume?.(-5)}
              disabled={muted ? false : volume <= 0}
              title="Decrease volume by 5%"
              aria-label="Decrease volume by 5%"
              className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-tapri-brown hover:bg-tapri-mustard/40 disabled:opacity-40"
            >
              −
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              title={muted ? "Unmute (just for you)" : "Mute (just for you)"}
              className="flex items-center gap-1 px-1 text-sm leading-none text-tapri-brown hover:opacity-80"
            >
              <span>{muted || volume === 0 ? "🔇" : volume < 40 ? "🔉" : "🔊"}</span>
              <span className="w-8 text-center text-[11px] font-semibold tabular-nums text-tapri-brown-light">
                {muted ? 0 : volume}%
              </span>
            </button>
            <button
              type="button"
              onClick={() => onStepVolume?.(5)}
              disabled={!muted && volume >= 100}
              title="Increase volume by 5%"
              aria-label="Increase volume by 5%"
              className="flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold text-tapri-brown hover:bg-tapri-mustard/40 disabled:opacity-40"
            >
              +
            </button>
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2 text-xs text-tapri-chalk/50">
        <span className="w-10 text-right">{formatTime(displayValue)}</span>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.5}
          value={displayValue || 0}
          disabled={!isHost || !duration}
          onChange={(e) => setScrubValue(Number(e.target.value))}
          onMouseUp={(e) => {
            const value = Number(e.target.value);
            setScrubValue(null);
            onSeekCommit?.(value);
          }}
          onTouchEnd={(e) => {
            const value = Number(e.target.value);
            setScrubValue(null);
            onSeekCommit?.(value);
          }}
          className="h-1 flex-1 cursor-pointer accent-tapri-mustard disabled:cursor-default"
        />
        <span className="w-10">{formatTime(duration)}</span>
      </div>
    </div>
  );
}
