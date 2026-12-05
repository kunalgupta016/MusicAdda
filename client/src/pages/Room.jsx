import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useRoomSocket } from "../hooks/useRoomSocket";
import { useWakeLock } from "../hooks/useWakeLock";
import { useMediaSession } from "../hooks/useMediaSession";
import { useTheme } from "../hooks/useTheme";
import { getSavedName, saveName } from "../lib/identity";
import Seo from "../components/Seo";
import YoutubePlayer from "../components/YoutubePlayer";
import ReactionOverlay from "../components/ReactionOverlay";
import ReactionPicker from "../components/ReactionPicker";
import NowPlayingBar from "../components/NowPlayingBar";
import QueueList from "../components/QueueList";
import UserList from "../components/UserList";
import AddTrackForm from "../components/AddTrackForm";
import ChatPanel from "../components/ChatPanel";
import HistoryPanel from "../components/HistoryPanel";
import NotesPanel from "../components/NotesPanel";
import PomodoroTimer from "../components/PomodoroTimer";
import RecommendedVideos from "../components/RecommendedVideos";

function NameGate({ onSubmit }) {
  const [name, setName] = useState(getSavedName());

  function handleSubmit(e) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    saveName(trimmed);
    onSubmit(trimmed);
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={handleSubmit} className="board-frame w-full max-w-sm rounded-2xl bg-tapri-paper px-6 py-8 text-center rotate-1">
        <p className="font-chalk text-tapri-terracotta-dark">Welcome to the adda ☕</p>
        <h1 className="mt-1 font-heading text-2xl font-bold text-tapri-brown">Join the Room</h1>
        <p className="mt-1 text-sm text-tapri-brown-light">Pick a name and grab a seat.</p>
        <input
          autoFocus
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          maxLength={24}
          className="board-frame-sm mt-6 w-full rounded-lg bg-tapri-cream px-3 py-2 text-center text-tapri-brown placeholder-tapri-brown-light/60 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!name.trim()}
          className="tapri-btn mt-4 w-full rounded-lg bg-tapri-terracotta px-4 py-2 font-heading font-semibold text-tapri-cream hover:bg-tapri-terracotta-dark disabled:opacity-50"
        >
          Let's Go
        </button>
      </form>
    </div>
  );
}

export default function Room() {
  const { roomId } = useParams();
  const [name, setName] = useState(getSavedName());

  return (
    <>
      <Seo
        title={`Room ${roomId} | musicAdda`}
        description="A private musicAdda listening room for synchronized YouTube playback, chat, reactions, and queue voting."
        path={`/room/${roomId}`}
        noindex
      />
      {!name ? <NameGate onSubmit={setName} /> : <RoomView roomId={roomId} name={name} />}
    </>
  );
}

function PasscodeGate({ error, onSubmit }) {
  const [pin, setPin] = useState("");

  function handleSubmit(e) {
    e.preventDefault();
    const cleaned = pin.trim();
    if (!cleaned) return;
    onSubmit(cleaned);
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={handleSubmit} className="board-frame w-full max-w-sm rounded-2xl bg-tapri-paper px-6 py-8 text-center">
        <p className="font-chalk text-tapri-terracotta-dark">Private Adda 🔒</p>
        <h1 className="mt-1 font-heading text-2xl font-bold text-tapri-brown">Enter Room PIN</h1>
        <p className="mt-1 text-sm text-tapri-brown-light">This room is protected by a passcode.</p>
        <input
          autoFocus
          type="password"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/[^a-zA-Z0-9]/g, ""))}
          placeholder="Room PIN"
          maxLength={8}
          className="board-frame-sm mt-6 w-full rounded-lg bg-tapri-cream px-3 py-2 text-center text-tapri-brown placeholder-tapri-brown-light/60 focus:outline-none"
        />
        {error && <p className="mt-2 text-xs font-medium text-tapri-red">{error}</p>}
        <button
          type="submit"
          disabled={!pin.trim()}
          className="tapri-btn mt-4 w-full rounded-lg bg-tapri-terracotta px-4 py-2 font-heading font-semibold text-tapri-cream hover:bg-tapri-terracotta-dark disabled:opacity-50"
        >
          Unlock Room
        </button>
      </form>
    </div>
  );
}

function RoomView({ roomId, name }) {
  const [passcode, setPasscode] = useState("");
  const { theme, toggleTheme } = useTheme();
  const { clientId, state, status, error, isHost, chatMessages, clockOffsetMs, typingUsers, actions } = useRoomSocket(roomId, name, passcode);
  const clockOffsetRef = useRef(clockOffsetMs);
  useEffect(() => {
    clockOffsetRef.current = clockOffsetMs;
  }, [clockOffsetMs]);

  const playerRef = useRef(null);
  const [duration, setDuration] = useState(0);
  // Starts muted: browsers block autoplay-with-sound for a player that has
  // never had a genuine click on this page. Starting muted guarantees the
  // very first sync (and every auto-advance after it) actually plays instead
  // of silently failing for anyone who joins and never clicks anything —
  // one click on the mute button is enough to unlock sound for the rest of
  // the session, since that click itself counts as the required gesture.
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(() => {
    try {
      const saved = Number(localStorage.getItem("musicadda_yt_volume"));
      return Number.isFinite(saved) && saved >= 0 && saved <= 100 ? saved : 80;
    } catch {
      return 80;
    }
  });
  const loadedTrackIdRef = useRef(null);
  const [copied, setCopied] = useState(false);
  const [audioOnly, setAudioOnly] = useState(() => {
    try {
      return localStorage.getItem("musicadda_audio_only") === "true";
    } catch {
      return false;
    }
  });
  // Tracks whether the YT iframe has actually finished initializing. On a
  // slow connection this can take a few seconds — long after the socket
  // state (with a currentTrack already playing) has arrived. Without this,
  // the "load track" effect below fires once while playerRef is still null,
  // silently no-ops, and never gets another chance to run since its only
  // other dependency (trackId) hasn't changed — leaving a joiner's player
  // permanently empty even though everyone else's state looks fine.
  const [playerReady, setPlayerReady] = useState(false);
  // Bumped to force the "load track" effect to run again after a transient
  // playback error, even though trackId/playerReady haven't themselves changed.
  const [reloadTick, setReloadTick] = useState(0);
  const [playerError, setPlayerError] = useState(null);
  const retriedTrackIdRef = useRef(null);
  const applyingRemoteSyncRef = useRef(false);
  const remoteSyncTimerRef = useRef(null);
  const lastLocalActionAtRef = useRef(0);

  const markRemoteSync = useCallback(() => {
    applyingRemoteSyncRef.current = true;
    if (remoteSyncTimerRef.current) clearTimeout(remoteSyncTimerRef.current);
    remoteSyncTimerRef.current = setTimeout(() => {
      applyingRemoteSyncRef.current = false;
    }, 700);
  }, []);

  const handlePlayerReady = useCallback((player) => {
    playerRef.current = player;
    player.setVolume?.(volume);
    player.mute();
    setPlayerReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // YouTube error codes: 101/150 mean the video's owner disabled embedding —
  // permanent, retrying changes nothing, so the host skips it automatically.
  // Anything else (2, 5, 100, or an unlabeled "try again later") is usually
  // transient — a network hiccup is enough to trigger it, especially on
  // mobile — so it's worth one automatic retry before giving up.
  const handlePlayerError = useCallback((e) => {
    const track = stateRef.current?.currentTrack;
    if (!track) return;

    if (e?.data === 101 || e?.data === 150) {
      setPlayerError("This video's owner disabled embedding — skipping.");
      setTimeout(() => setPlayerError(null), 5000);
      if (isHostRef.current) actions.nextSong();
      return;
    }

    if (retriedTrackIdRef.current === track.trackId) return; // already retried this one
    retriedTrackIdRef.current = track.trackId;

    setTimeout(() => {
      loadedTrackIdRef.current = null;
      setReloadTick((t) => t + 1);
    }, 1500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // YoutubePlayer registers onStateChange once, at mount, and never again —
  // so this closure is frozen at whatever isHost/state were right then.
  // With multiple hosts now possible mid-session (via "Make host"), isHost
  // can flip long after mount, so it — and state, needed below for repeat
  // count — have to be read through refs instead of the closed-over values,
  // or a newly-promoted host's play/pause/ended events would silently never
  // reach the server.
  const isHostRef = useRef(isHost);
  useEffect(() => {
    isHostRef.current = isHost;
  }, [isHost]);

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const handleStateChange = useCallback((e) => {
    const YT = window.YT;
    if (!YT) return;
    setDuration(playerRef.current?.getDuration() || 0);

    if (!isHostRef.current) return;
    if (applyingRemoteSyncRef.current) return;
    if (e.data === YT.PlayerState.PLAYING) {
      lastLocalActionAtRef.current = Date.now();
      actions.play(playerRef.current.getCurrentTime());
    } else if (e.data === YT.PlayerState.PAUSED) {
      lastLocalActionAtRef.current = Date.now();
      actions.pause(playerRef.current.getCurrentTime());
    } else if (e.data === YT.PlayerState.ENDED) {
      // If this track still has repeats left, restart it locally right away
      // instead of waiting on the server round trip — trackEnded() then
      // updates playbackState (and decrements the count) for everyone else.
      const repeatsLeft = stateRef.current?.currentTrack?.repeatCount ?? 1;
      if (repeatsLeft > 1) {
        playerRef.current.seekTo(0, true);
        playerRef.current.playVideo();
      }
      actions.trackEnded();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load whatever track the server says is current — applies to everyone,
  // host included, since the host also needs the new video loaded when the
  // queue auto-advances.
  useEffect(() => {
    const player = playerRef.current;
    const track = state?.currentTrack;
    if (!player || !player.loadVideoById) return;

    if (!track) {
      loadedTrackIdRef.current = null;
      player.stopVideo?.();
      return;
    }

    if (loadedTrackIdRef.current === track.trackId) return;
    loadedTrackIdRef.current = track.trackId;

    const { isPlaying, timestamp, updatedAt } = state.playbackState;
    const rawStart = isPlaying
      ? timestamp + Math.max(0, Date.now() + clockOffsetRef.current - updatedAt) / 1000
      : timestamp;
    const startSeconds = rawStart < 1 ? 0 : rawStart;

    if (isPlaying) {
      player.loadVideoById({ videoId: track.trackId, startSeconds });
    } else {
      player.cueVideoById({ videoId: track.trackId, startSeconds });
    }
  }, [state?.currentTrack?.trackId, playerReady, reloadTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync playback state across all listeners — including co-hosts and same-user
  // tabs — using server-calibrated clock offset and ignoring buffering states.
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !state?.currentTrack || !player.seekTo) return;
    if (Date.now() - lastLocalActionAtRef.current < 800) return;

    const { isPlaying, timestamp, updatedAt } = state.playbackState;
    const expected = isPlaying
      ? timestamp + Math.max(0, Date.now() + clockOffsetRef.current - updatedAt) / 1000
      : timestamp;
    const current = player.getCurrentTime?.() ?? expected;
    const drift = Math.abs(current - expected);
    const ytState = player.getPlayerState?.();
    const YT = window.YT;

    markRemoteSync();

    if (isPlaying) {
      if (drift > 2.5 && (!YT || ytState !== YT.PlayerState.BUFFERING)) {
        player.seekTo(expected, true);
      }
      if (!YT || (ytState !== YT.PlayerState.PLAYING && ytState !== YT.PlayerState.BUFFERING)) {
        player.playVideo();
      }
    } else {
      // Pause BEFORE seeking so YouTube's seekTo doesn't auto-resume playback
      if (!YT || ytState !== YT.PlayerState.PAUSED) {
        player.pauseVideo();
      }
      if (drift > 2.5) {
        player.seekTo(expected, true);
        player.pauseVideo();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerReady, state?.playbackState?.isPlaying, state?.playbackState?.timestamp, state?.playbackState?.updatedAt]);

  // Periodic drift correction for followers while actively playing (skip while buffering).
  useEffect(() => {
    if (isHost || !state?.playbackState?.isPlaying) return;
    const id = setInterval(() => {
      const player = playerRef.current;
      if (!player || !player.getCurrentTime) return;
      const YT = window.YT;
      const ytState = player.getPlayerState?.();
      if (YT && (ytState === YT.PlayerState.BUFFERING || ytState === YT.PlayerState.UNSTARTED)) {
        return;
      }
      const { timestamp, updatedAt } = state.playbackState;
      const expected = timestamp + Math.max(0, Date.now() + clockOffsetRef.current - updatedAt) / 1000;
      const drift = Math.abs(player.getCurrentTime() - expected);
      if (drift > 2.5) {
        markRemoteSync();
        player.seekTo(expected, true);
      }
    }, 5000);
    return () => clearInterval(id);
  }, [isHost, state?.playbackState, markRemoteSync]);

  function handleCopyLink() {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function handleToggleAudioOnly() {
    setAudioOnly((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("musicadda_audio_only", String(next));
      } catch {
        // Ignore storage errors in private browsing
      }
      return next;
    });
  }

  // Mute is purely local — it only silences this listener's own player and
  // never touches playback state, so it doesn't sync and doesn't pause.
  function handleToggleMute() {
    const player = playerRef.current;
    if (!player) return;
    if (muted) {
      player.unMute();
      player.setVolume?.(volume > 0 ? volume : 50);
      if (volume === 0) setVolume(50);
      setMuted(false);
    } else {
      player.mute();
      setMuted(true);
    }
  }

  function handleStepVolume(delta) {
    const base = muted ? 0 : volume;
    const clamped = Math.max(0, Math.min(100, Math.round(base + delta)));
    setVolume(clamped);
    try {
      localStorage.setItem("musicadda_yt_volume", String(clamped));
    } catch {
      // Ignore storage errors
    }
    const player = playerRef.current;
    if (!player) return;
    player.setVolume?.(clamped);
    if (clamped > 0 && muted) {
      player.unMute?.();
      setMuted(false);
    } else if (clamped === 0 && !muted) {
      player.mute?.();
      setMuted(true);
    }
  }

  // The host pressing Play is a real click, so it doubles as the gesture
  // that unlocks audio for this tab — play first so autoplay isn't blocked,
  // then unmute. Also emit immediately so other tabs/co-hosts sync right away.
  function handleHostPlay() {
    setPlayerError(null);
    lastLocalActionAtRef.current = Date.now();
    const player = playerRef.current;
    player?.playVideo();
    if (muted) handleToggleMute();
    actions.play(player?.getCurrentTime?.() ?? state?.playbackState?.timestamp ?? 0);
  }

  function handleHostPause() {
    lastLocalActionAtRef.current = Date.now();
    const player = playerRef.current;
    player?.pauseVideo();
    actions.pause(player?.getCurrentTime?.() ?? state?.playbackState?.timestamp ?? 0);
  }

  function handleSeekBy(deltaSeconds) {
    const player = playerRef.current;
    if (!player || !player.getCurrentTime) return;
    const target = Math.max(0, player.getCurrentTime() + deltaSeconds);
    const clamped = duration ? Math.min(target, duration) : target;
    player.seekTo(clamped, true);
    actions.seek(clamped);
  }

  // Best-effort background playback support. Neither of these can force a
  // phone's OS to keep a browser tab alive — that's outside what any
  // website's JS can control — they just make it as usable as the platform
  // allows: Wake Lock stops the screen from auto-locking from inactivity
  // while a track is actively playing, and Media Session gives proper
  // lock-screen/notification controls for whenever playback does continue
  // (mainly Android Chrome; iOS Safari suspends background tabs regardless).
  useWakeLock(!!state?.playbackState?.isPlaying);
  useMediaSession({
    track: state?.currentTrack,
    isPlaying: !!state?.playbackState?.isPlaying,
    isHost,
    onPlay: handleHostPlay,
    onPause: handleHostPause,
    onNext: actions.nextSong,
    onToggleMute: handleToggleMute,
  });

  if (status === "passcode") {
    return <PasscodeGate error={error} onSubmit={setPasscode} />;
  }

  if (status === "error") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
        <p className="font-heading text-lg text-tapri-brown">Couldn't find that room.</p>
        <p className="mt-2 text-sm text-tapri-brown-light">{error}</p>
        <a href="/" className="tapri-btn mt-6 rounded-lg bg-tapri-mustard px-4 py-2 font-heading text-sm font-semibold text-tapri-brown">
          Back home
        </a>
      </div>
    );
  }

  if (status !== "joined" || !state) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="font-chalk text-lg text-tapri-brown-light">Brewing your connection…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 py-6 sm:px-8">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/" title="Back to Home" className="transition-opacity hover:opacity-80">
            <h1 className="font-heading text-2xl font-bold text-tapri-brown">
              music<span className="text-tapri-terracotta">Adda</span> <span className="text-lg">☕</span>
            </h1>
          </Link>
          {state.roomName && (
            <span className="rounded-full bg-tapri-paper px-3 py-0.5 font-heading text-sm font-semibold text-tapri-brown board-frame-sm">
              {state.roomName}
            </span>
          )}
          {state.roomType === "study" && (
            <span className="rounded-full bg-tapri-mustard/30 px-2.5 py-0.5 text-xs font-semibold text-tapri-brown-light">
              📚 Study Room
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/"
            className="tapri-btn rounded-full bg-tapri-paper px-3.5 py-1.5 font-heading text-sm font-semibold text-tapri-brown hover:bg-tapri-mustard/30"
          >
            🏠 Home
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === "dark" ? "Switch to Light Mode" : "Switch to Lo-Fi Dark Mode"}
            className="tapri-btn rounded-full bg-tapri-paper px-3 py-1.5 font-heading text-sm font-semibold text-tapri-brown hover:bg-tapri-mustard/30"
          >
            {theme === "dark" ? "☀️" : "🌙"}
          </button>
          <button
            type="button"
            onClick={handleToggleAudioOnly}
            aria-pressed={audioOnly}
            className={`tapri-btn rounded-full px-3.5 py-1.5 font-heading text-sm font-semibold ${
              audioOnly
                ? "bg-tapri-terracotta text-tapri-cream hover:bg-tapri-terracotta-dark"
                : "bg-tapri-paper text-tapri-brown hover:bg-tapri-mustard/30"
            }`}
          >
            {audioOnly ? "📺 Show Video" : "🎧 Audio Only"}
          </button>
          <button
            onClick={handleCopyLink}
            className="tapri-btn rounded-full bg-tapri-mustard px-4 py-1.5 font-heading text-sm font-semibold text-tapri-brown hover:bg-tapri-mustard-dark"
          >
            {copied ? "Link copied!" : `Room #${roomId} · Copy link`}
          </button>
        </div>
      </header>

      <main className="mx-auto mt-6 grid max-w-6xl grid-cols-1 gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="min-w-0 space-y-4">
          <div className="relative">
            <YoutubePlayer
              onPlayerReady={handlePlayerReady}
              onStateChange={handleStateChange}
              onError={handlePlayerError}
              audioOnly={audioOnly}
              trackTitle={state.currentTrack?.title ?? ""}
              isPlaying={Boolean(state.playbackState?.isPlaying)}
            />
            <ReactionOverlay />
          </div>
          {playerError && (
            <p className="rounded-lg bg-tapri-red/10 px-3 py-2 text-xs font-medium text-tapri-red">
              {playerError}
            </p>
          )}
          <ReactionPicker onReact={actions.sendReaction} />
          <NowPlayingBar
            currentTrack={state.currentTrack}
            playbackState={state.playbackState}
            duration={duration}
            isHost={isHost}
            muted={muted}
            volume={volume}
            clockOffsetMs={clockOffsetMs}
            autoDj={Boolean(state.autoDj)}
            onToggleAutoDj={actions.toggleAutoDj}
            onPlay={handleHostPlay}
            onPause={handleHostPause}
            onSeekCommit={(value) => {
              playerRef.current?.seekTo(value, true);
              actions.seek(value);
            }}
            onSeekBy={handleSeekBy}
            onNext={actions.nextSong}
            onToggleMute={handleToggleMute}
            onStepVolume={handleStepVolume}
            onIncrementRepeat={actions.incrementRepeat}
          />

          <div>
            <h2 className="mb-2 font-heading text-sm font-semibold uppercase tracking-wide text-tapri-brown-light">
              Add to Queue
            </h2>
            <AddTrackForm onAdd={actions.addToQueue} onAddPlaylist={actions.addPlaylistToQueue} />
          </div>

          {state.roomType === "study" && (
            <div>
              <h2 className="mb-2 font-heading text-sm font-semibold uppercase tracking-wide text-tapri-brown-light">
                📚 Study Notes
              </h2>
              <NotesPanel roomId={roomId} clientId={clientId} notes={state.notes ?? []} isHost={isHost} />
            </div>
          )}

          <div>
            <h2 className="mb-2 font-heading text-sm font-semibold uppercase tracking-wide text-tapri-brown-light">
              Up Next ({state.queue.length}) <span className="normal-case text-tapri-brown-light/70">· upvote to bump it up</span>
            </h2>
            <QueueList
              queue={state.queue}
              clientId={clientId}
              onRemove={actions.removeFromQueue}
              onVote={actions.voteForTrack}
              onIncrementRepeat={actions.incrementRepeat}
            />
          </div>

          <RecommendedVideos
            currentTrack={state.currentTrack}
            queue={state.queue}
            onAdd={actions.addToQueue}
          />
        </section>

        <aside className="min-w-0 space-y-6">
          {state.roomType === "study" && (
            <div>
              <h2 className="mb-2 font-heading text-sm font-semibold uppercase tracking-wide text-tapri-brown-light">
                ⏱️ Study Pomodoro
              </h2>
              <PomodoroTimer
                pomodoro={state.pomodoro}
                isHost={isHost}
                onStart={actions.pomodoroStart}
                onPause={actions.pomodoroPause}
                onReset={actions.pomodoroReset}
                onSwitch={actions.pomodoroSwitch}
              />
            </div>
          )}

          <div>
            <h2 className="mb-2 font-heading text-sm font-semibold uppercase tracking-wide text-tapri-brown-light">
              In the Adda ({state.users.length})
            </h2>
            <UserList
              users={state.users}
              clientId={clientId}
              isHost={isHost}
              onMakeHost={actions.makeHost}
              onKickUser={actions.kickUser}
            />
          </div>

          <div>
            <h2 className="mb-2 font-heading text-sm font-semibold uppercase tracking-wide text-tapri-brown-light">
              Adda Chat
            </h2>
            <ChatPanel
              messages={chatMessages}
              clientId={clientId}
              currentTrack={state.currentTrack}
              typingUsers={typingUsers}
              onSend={actions.sendMessage}
              onSendSticker={actions.sendSticker}
              onSendPastedSticker={actions.sendPastedSticker}
              onSendGif={actions.sendGif}
              onTyping={actions.sendTyping}
            />
          </div>

          <div>
            <h2 className="mb-2 font-heading text-sm font-semibold uppercase tracking-wide text-tapri-brown-light">
              Played Earlier
            </h2>
            <HistoryPanel
              history={state.history}
              isHost={isHost}
              onReplayNow={actions.replayNow}
              onQueue={actions.queueFromHistory}
            />
          </div>
        </aside>
      </main>
    </div>
  );
}
