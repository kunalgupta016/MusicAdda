import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Seo from "../components/Seo";
import { getSiteUrl } from "../lib/site";

const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:4000";

export default function Home() {
  const navigate = useNavigate();
  const siteUrl = getSiteUrl();
  const [mode, setMode] = useState("music"); // "music" | "study"
  const [roomName, setRoomName] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(null);

  const [publicRooms, setPublicRooms] = useState([]);
  const [loadingPublic, setLoadingPublic] = useState(true);
  const [publicError, setPublicError] = useState(null);

  const fetchPublicRooms = useCallback(async () => {
    setLoadingPublic(true);
    setPublicError(null);
    try {
      const res = await fetch(`${SERVER_URL}/api/rooms/public`);
      if (!res.ok) throw new Error("Failed to load public tapris");
      const data = await res.json();
      setPublicRooms(Array.isArray(data?.rooms) ? data.rooms : []);
    } catch (err) {
      setPublicError(err.message);
    } finally {
      setLoadingPublic(false);
    }
  }, []);

  useEffect(() => {
    fetchPublicRooms();
  }, [fetchPublicRooms]);

  async function handleCreateRoom() {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`${SERVER_URL}/api/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomType: mode,
          isPublic,
          roomName: roomName.trim(),
        }),
      });
      if (!res.ok) throw new Error("Failed to create room");
      const { roomId } = await res.json();
      navigate(`/room/${roomId}`);
    } catch (err) {
      setError(err.message);
      setCreating(false);
    }
  }

  function handleJoinRoom(e) {
    e.preventDefault();
    const code = joinCode.trim().toLowerCase();
    if (code) navigate(`/room/${code}`);
  }

  const isStudy = mode === "study";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10 text-center">
      <Seo
        title="musicAdda | Listen to YouTube together in sync"
        description="Create a musicAdda room to listen to YouTube together in sync, or a study room to watch lecture videos and share notes together."
        schema={{
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              name: "musicAdda",
              url: `${siteUrl}/`,
              logo: `${siteUrl}/favicon.png`,
            },
            {
              "@type": "WebSite",
              name: "musicAdda",
              url: `${siteUrl}/`,
              description: "Listen to YouTube together in sync, or study together with shared videos and notes.",
            },
          ],
        }}
      />
      <div className="bunting mb-4 w-full max-w-md">
        {Array.from({ length: 15 }).map((_, i) => (
          <span key={i} />
        ))}
      </div>

      <div className="board-frame w-full max-w-md rounded-2xl bg-tapri-paper px-8 py-10 -rotate-1">
        <p className="font-chalk text-sm tracking-wide text-tapri-terracotta-dark">
          your very own chai-tapri
        </p>
        <h1 className="mt-1 font-heading text-5xl font-bold text-tapri-brown">
          music<span className="text-tapri-terracotta">Adda</span>
          <span className="ml-2 inline-block rotate-6">☕</span>
        </h1>

        <p className="mx-auto mt-3 max-w-sm text-sm text-tapri-brown-light">
          Kya karna hai aaj?
        </p>

        <div className="mx-auto mt-3 grid max-w-xs grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode("music")}
            className={`tapri-btn rounded-xl px-4 py-3 font-heading text-sm font-semibold ${
              mode === "music"
                ? "bg-tapri-terracotta text-tapri-cream"
                : "bg-tapri-cream text-tapri-brown hover:bg-tapri-mustard/30"
            }`}
          >
            🎵 Music sunni hai
          </button>
          <button
            type="button"
            onClick={() => setMode("study")}
            className={`tapri-btn rounded-xl px-4 py-3 font-heading text-sm font-semibold ${
              mode === "study"
                ? "bg-tapri-terracotta text-tapri-cream"
                : "bg-tapri-cream text-tapri-brown hover:bg-tapri-mustard/30"
            }`}
          >
            📚 Study karni hai
          </button>
        </div>

        <p className="mx-auto mt-4 max-w-sm text-sm text-tapri-brown-light">
          {isStudy
            ? "Ek room banao, lecture video dekho, aur PDFs/notes share karo — sab saath mein, apni apni speed se."
            : "Pull up a chair, share the link, and listen together — perfectly in sync, no login needed."}
        </p>

        <div className="mt-4 space-y-3 text-left">
          <input
            type="text"
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            maxLength={50}
            placeholder={isStudy ? "Room name (e.g. DSA Study Group)" : "Room name (e.g. Late Night Lo-Fi)"}
            className="board-frame-sm w-full rounded-lg bg-tapri-cream px-3 py-2 text-center text-sm text-tapri-brown placeholder-tapri-brown-light/60 focus:outline-none"
          />

          <div className="flex items-center justify-between gap-2 rounded-lg bg-tapri-cream/70 px-3 py-2">
            <span className="font-heading text-xs font-semibold text-tapri-brown">
              Visibility
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setIsPublic(false)}
                className={`rounded-md px-2.5 py-1 font-heading text-xs font-semibold transition ${
                  !isPublic
                    ? "bg-tapri-brown text-tapri-cream"
                    : "bg-tapri-paper text-tapri-brown-light hover:bg-tapri-mustard/30"
                }`}
              >
                🔒 Private
              </button>
              <button
                type="button"
                onClick={() => setIsPublic(true)}
                className={`rounded-md px-2.5 py-1 font-heading text-xs font-semibold transition ${
                  isPublic
                    ? "bg-tapri-green text-tapri-cream"
                    : "bg-tapri-paper text-tapri-brown-light hover:bg-tapri-mustard/30"
                }`}
              >
                🌐 Public
              </button>
            </div>
          </div>
        </div>

        <button
          onClick={handleCreateRoom}
          disabled={creating}
          className="tapri-btn mt-5 w-full rounded-xl bg-tapri-terracotta px-8 py-3 font-heading text-lg font-semibold text-tapri-cream hover:bg-tapri-terracotta-dark disabled:opacity-60"
        >
          {creating ? "Setting up your adda…" : isStudy ? "Start a Study Room" : "Start a Room"}
        </button>

        <div className="mt-6 flex items-center gap-3 text-tapri-brown-light">
          <div className="h-px flex-1 bg-tapri-brown/25" />
          <span className="font-heading text-xs uppercase tracking-widest">or</span>
          <div className="h-px flex-1 bg-tapri-brown/25" />
        </div>

        <form onSubmit={handleJoinRoom} className="mt-5 flex gap-2">
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            placeholder="Enter room code"
            className="board-frame-sm flex-1 rounded-lg bg-tapri-cream px-3 py-2 text-center text-sm text-tapri-brown placeholder-tapri-brown-light/60 focus:outline-none"
          />
          <button
            type="submit"
            className="tapri-btn rounded-lg bg-tapri-mustard px-4 py-2 font-heading text-sm font-semibold text-tapri-brown hover:bg-tapri-mustard-dark"
          >
            Join
          </button>
        </form>

        {error && <p className="mt-4 text-sm text-tapri-red">{error}</p>}
      </div>

      <section className="mt-8 w-full max-w-md text-left">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-heading text-lg font-bold text-tapri-brown">
            Live Public Tapris ☕
          </h2>
          <button
            type="button"
            onClick={fetchPublicRooms}
            disabled={loadingPublic}
            className="tapri-btn rounded-lg bg-tapri-paper px-3 py-1 font-heading text-xs font-semibold text-tapri-brown hover:bg-tapri-mustard/40 disabled:opacity-60"
          >
            {loadingPublic ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        {publicError ? (
          <div className="board-frame-sm rounded-xl bg-tapri-paper px-4 py-4 text-center text-sm text-tapri-red">
            {publicError}
          </div>
        ) : loadingPublic && publicRooms.length === 0 ? (
          <div className="board-frame-sm rounded-xl bg-tapri-paper px-4 py-5 text-center font-chalk text-sm text-tapri-brown-light">
            Scanning for live tapris…
          </div>
        ) : publicRooms.length === 0 ? (
          <div className="board-frame-sm rounded-xl bg-tapri-paper px-4 py-5 text-center font-chalk text-sm text-tapri-brown-light">
            No public tapris open right now — start one above!
          </div>
        ) : (
          <div className="space-y-3">
            {publicRooms.map((room) => (
              <button
                key={room.roomId}
                type="button"
                onClick={() => navigate(`/room/${room.roomId}`)}
                className="board-frame-sm tapri-btn block w-full rounded-xl bg-tapri-paper p-4 text-left hover:bg-tapri-mustard/20"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-heading text-base font-bold text-tapri-brown">
                      {room.roomName || room.roomId}
                    </p>
                    {room.roomName && (
                      <p className="font-chalk text-xs text-tapri-brown-light">
                        #{room.roomId}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 font-heading text-xs font-semibold ${
                        room.roomType === "study"
                          ? "bg-tapri-mustard/40 text-tapri-brown"
                          : "bg-tapri-terracotta/15 text-tapri-terracotta-dark"
                      }`}
                    >
                      {room.roomType === "study" ? "📚 Study" : "🎵 Music"}
                    </span>
                    <span className="rounded-full bg-tapri-cream px-2 py-0.5 font-heading text-xs font-semibold text-tapri-brown">
                      👥 {room.listenerCount}
                    </span>
                  </div>
                </div>
                {room.currentTrackTitle && (
                  <p className="mt-2 truncate text-xs text-tapri-brown-light">
                    ▶ {room.currentTrackTitle}
                  </p>
                )}
              </button>
            ))}
          </div>
        )}
      </section>

      <p className="mt-6 font-chalk text-sm text-tapri-brown-light">
        no login, no hassle — just a name and good vibes ☕
      </p>
    </main>
  );
}
