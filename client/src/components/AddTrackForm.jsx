import { useEffect, useRef, useState } from "react";
import { extractPlaylistId, extractYoutubeId } from "../lib/youtube";

const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:4000";

export default function AddTrackForm({ onAdd, onAddPlaylist }) {
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [error, setError] = useState(null);
  const [status, setStatus] = useState(null);
  const containerRef = useRef(null);

  const trimmed = input.trim();
  const videoId = extractYoutubeId(trimmed);
  const playlistId = extractPlaylistId(trimmed);
  const looksLikeUrl =
    /^https?:\/\//i.test(trimmed) ||
    trimmed.includes("youtube.com") ||
    trimmed.includes("youtu.be");

  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  async function addSingleUrl(url) {
    setPending(true);
    const res = await onAdd(url);
    setPending(false);

    if (res?.ok) {
      setInput("");
      setResults([]);
      setShowDropdown(false);
    } else {
      setError(res?.error || "Couldn't add that track, try again.");
    }
  }

  async function importPlaylist(listId) {
    setError(null);
    setStatus(null);
    setPending(true);

    try {
      if (onAddPlaylist) {
        const res = await onAddPlaylist(listId);
        if (!res?.ok) {
          setError(res?.error || "Couldn't import that playlist.");
          return;
        }
        setInput("");
        const parts = [`Added ${res.addedCount} ${res.addedCount === 1 ? "track" : "tracks"}`];
        if (res.skippedDuplicates > 0) parts.push(`${res.skippedDuplicates} already in queue`);
        if (res.queueFull) parts.push("queue limit reached");
        setStatus(`${parts.join(" · ")}.`);
        return;
      }

      const res = await fetch(
        `${SERVER_URL}/api/youtube/playlist?list=${encodeURIComponent(listId)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Couldn't load that playlist.");
        return;
      }

      const tracks = (data.tracks || []).slice(0, 50);
      if (tracks.length === 0) {
        setError("No tracks found in that playlist.");
        return;
      }

      let addedCount = 0;
      for (const track of tracks) {
        const result = await onAdd(track.url);
        if (result?.ok) addedCount += 1;
      }

      if (addedCount > 0) {
        setInput("");
        setStatus(
          `Added ${addedCount} ${addedCount === 1 ? "track" : "tracks"} from playlist.`
        );
      } else {
        setError("Couldn't add tracks from that playlist.");
      }
    } catch {
      setError("Failed to import playlist. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function runSearch(query) {
    setError(null);
    setStatus(null);
    setSearching(true);

    try {
      const res = await fetch(
        `${SERVER_URL}/api/youtube/search?q=${encodeURIComponent(query)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Search failed. Try again.");
        setResults([]);
        setShowDropdown(false);
        return;
      }

      const items = data.results || [];
      setResults(items);
      setShowDropdown(true);
      if (items.length === 0) {
        setError("No videos found for that search.");
      }
    } catch {
      setError("Search failed. Try again.");
      setResults([]);
      setShowDropdown(false);
    } finally {
      setSearching(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setStatus(null);

    if (!trimmed) return;

    // Flow a: Direct YouTube video URL
    if (videoId) {
      await addSingleUrl(trimmed);
      return;
    }

    // Flow b: YouTube playlist URL
    if (playlistId) {
      await importPlaylist(playlistId);
      return;
    }

    if (looksLikeUrl) {
      setError("That doesn't look like a valid YouTube link.");
      return;
    }

    // Flow c: Search query
    if (trimmed.length < 2) {
      setError("Enter at least 2 characters to search.");
      return;
    }

    await runSearch(trimmed);
  }

  async function handleSelectResult(result) {
    setError(null);
    setStatus(null);
    setShowDropdown(false);
    setResults([]);
    setInput("");
    await addSingleUrl(result.url);
  }

  const isBusy = pending || searching;
  const buttonLabel = pending
    ? playlistId && !videoId
      ? "Importing…"
      : "Adding…"
    : searching
    ? "Searching…"
    : videoId
    ? "Add"
    : playlistId
    ? "Import"
    : !looksLikeUrl && trimmed.length >= 2
    ? "Search"
    : "Add";

  return (
    <div ref={containerRef} className="relative">
      <form onSubmit={handleSubmit}>
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (error) setError(null);
              if (status) setStatus(null);
              if (!e.target.value.trim()) {
                setResults([]);
                setShowDropdown(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setShowDropdown(false);
            }}
            onFocus={() => {
              if (results.length > 0) setShowDropdown(true);
            }}
            placeholder="Paste a YouTube link, playlist, or search…"
            className="board-frame-sm min-w-0 flex-1 rounded-lg bg-tapri-cream px-3 py-2 text-sm text-tapri-brown placeholder-tapri-brown-light/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isBusy || !trimmed}
            className="tapri-btn flex-shrink-0 rounded-lg bg-tapri-terracotta px-4 py-2 text-sm font-heading font-semibold text-tapri-cream hover:bg-tapri-terracotta-dark disabled:opacity-50"
          >
            {buttonLabel}
          </button>
        </div>

        {videoId && playlistId && !isBusy && (
          <div className="mt-1.5 flex items-center justify-between text-xs text-tapri-brown-light">
            <span>Link includes a playlist.</span>
            <button
              type="button"
              onClick={() => importPlaylist(playlistId)}
              className="font-semibold text-tapri-terracotta hover:underline"
            >
              Import Playlist
            </button>
          </div>
        )}

        {error && <p className="mt-1 text-xs text-tapri-red">{error}</p>}
        {status && <p className="mt-1 text-xs text-tapri-brown-light">{status}</p>}
      </form>

      {showDropdown && results.length > 0 && (
        <ul className="board-frame-sm absolute left-0 right-0 z-30 mt-1.5 max-h-72 overflow-y-auto rounded-lg bg-tapri-cream p-1 shadow-lg">
          {results.map((item) => (
            <li key={item.videoId}>
              <button
                type="button"
                disabled={pending}
                onClick={() => handleSelectResult(item)}
                className="flex w-full items-center gap-2.5 rounded-md p-1.5 text-left transition-colors hover:bg-tapri-brown/10 disabled:opacity-50"
              >
                <img
                  src={item.thumbnail}
                  alt=""
                  className="h-9 w-14 flex-shrink-0 rounded object-cover"
                  loading="lazy"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-tapri-brown">
                    {item.title}
                  </p>
                  {item.channel && (
                    <p className="truncate text-xs text-tapri-brown-light">
                      {item.channel}
                    </p>
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
