import { useEffect, useState } from "react";

const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:4000";

export default function RecommendedVideos({ currentTrack, queue = [], onAdd }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [addingId, setAddingId] = useState(null);

  const videoId = currentTrack?.trackId;
  const title = currentTrack?.title || "";

  useEffect(() => {
    if (!videoId) {
      setItems([]);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const params = new URLSearchParams({ videoId, title });
    fetch(`${SERVER_URL}/api/youtube/recommendations?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : { results: [] }))
      .then((data) => {
        if (!cancelled) setItems(data.results || []);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [videoId, title]);

  if (!videoId) return null;

  const queuedIds = new Set(queue.map((q) => q.trackId));
  const visibleItems = items.filter((item) => item.videoId !== videoId);

  async function handleQueue(item) {
    setAddingId(item.videoId);
    await onAdd?.(item.url);
    setAddingId(null);
  }

  return (
    <div>
      <h2 className="mb-2 font-heading text-sm font-semibold uppercase tracking-wide text-tapri-brown-light">
        ✨ Recommended Next
      </h2>
      {loading ? (
        <div className="board-frame-sm rounded-xl bg-tapri-paper p-4 text-center">
          <p className="font-chalk text-sm text-tapri-brown-light">Finding similar vibes…</p>
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="board-frame-sm rounded-xl bg-tapri-paper p-4 text-center">
          <p className="font-chalk text-sm text-tapri-brown-light">No recommendations right now.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {visibleItems.map((item) => {
            const inQueue = queuedIds.has(item.videoId);
            const isAdding = addingId === item.videoId;
            return (
              <div
                key={item.videoId}
                className="board-frame-sm flex items-center gap-2.5 rounded-xl bg-tapri-paper p-2"
              >
                <img
                  src={item.thumbnail}
                  alt={item.title}
                  loading="lazy"
                  className="h-12 w-20 flex-shrink-0 rounded-lg object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-tapri-brown" title={item.title}>
                    {item.title}
                  </p>
                  {item.channel && (
                    <p className="truncate text-[11px] text-tapri-brown-light">{item.channel}</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={inQueue || isAdding}
                  onClick={() => handleQueue(item)}
                  className="tapri-btn flex-shrink-0 rounded-lg bg-tapri-mustard px-2.5 py-1 text-xs font-heading font-semibold text-tapri-brown hover:bg-tapri-mustard-dark disabled:opacity-50"
                >
                  {inQueue ? "Queued ✓" : isAdding ? "…" : "+ Queue"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
