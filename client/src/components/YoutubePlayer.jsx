import { useEffect, useRef } from "react";
import { loadYoutubeIframeApi } from "../lib/loadYoutubeIframeApi";

export default function YoutubePlayer({
  onPlayerReady,
  onStateChange,
  onError,
  audioOnly = false,
  trackTitle = "",
  isPlaying = false,
}) {
  const containerRef = useRef(null);
  const playerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;

    loadYoutubeIframeApi().then((YT) => {
      if (cancelled || !containerRef.current) return;
      playerRef.current = new YT.Player(containerRef.current, {
        height: "100%",
        width: "100%",
        playerVars: {
          controls: 0,
          disablekb: 1,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: () => onPlayerReady?.(playerRef.current),
          onStateChange: (e) => onStateChange?.(e),
          onError: (e) => onError?.(e),
        },
      });
    });

    return () => {
      cancelled = true;
      playerRef.current?.destroy?.();
      playerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <div
        className={
          audioOnly
            ? "pointer-events-none h-0 w-0 overflow-hidden opacity-0"
            : "aspect-video w-full overflow-hidden rounded-xl bg-black shadow-lg"
        }
        aria-hidden={audioOnly}
      >
        <div ref={containerRef} />
      </div>

      {audioOnly && (
        <div className="chalkboard flex items-center justify-between gap-4 rounded-xl px-5 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-9 shrink-0 items-end gap-1 rounded-lg bg-tapri-brown/40 px-2.5 py-2">
              <span
                className={`w-1 rounded-full bg-tapri-mustard ${
                  isPlaying ? "h-5 animate-pulse" : "h-2 opacity-60"
                }`}
              />
              <span
                className={`w-1 rounded-full bg-tapri-terracotta ${
                  isPlaying ? "h-3.5 animate-pulse [animation-delay:150ms]" : "h-3 opacity-60"
                }`}
              />
              <span
                className={`w-1 rounded-full bg-tapri-mustard ${
                  isPlaying ? "h-6 animate-pulse [animation-delay:300ms]" : "h-2 opacity-60"
                }`}
              />
              <span
                className={`w-1 rounded-full bg-tapri-cream ${
                  isPlaying ? "h-4 animate-pulse [animation-delay:450ms]" : "h-2.5 opacity-60"
                }`}
              />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-heading text-xs font-semibold uppercase tracking-wider text-tapri-mustard">
                  Audio-Only Mode
                </span>
                <span className="rounded-full bg-tapri-green/30 px-2 py-0.5 text-[11px] font-semibold text-tapri-chalk">
                  Low-Bandwidth
                </span>
              </div>
              <p className="mt-0.5 truncate text-sm font-medium text-tapri-chalk">
                {trackTitle || "Waiting for a track…"}
              </p>
            </div>
          </div>

          <span className="hidden shrink-0 font-chalk text-xs text-tapri-chalk/70 sm:inline">
            {isPlaying ? "Streaming audio" : "Paused"}
          </span>
        </div>
      )}
    </>
  );
}
