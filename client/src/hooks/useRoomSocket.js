import { useEffect, useRef, useState, useCallback } from "react";
import { socket } from "../lib/socket";
import { getClientId } from "../lib/identity";
import { requestNotificationPermission, notifyChatMessage } from "../lib/notify";

const DEFAULT_TITLE = "musicAdda ☕";

// Owns the socket connection + shared room state for a room page.
// Server broadcasts the *entire* room state on every change, so the client
// just replaces its local copy each time — no incremental merge logic needed.
export function useRoomSocket(roomId, name) {
  const clientId = useRef(getClientId()).current;
  const [state, setState] = useState(null);
  const [status, setStatus] = useState("connecting"); // connecting | joined | error
  const [error, setError] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  useEffect(() => {
    if (!roomId || !name) return;

    let cancelled = false;
    requestNotificationPermission();
    if (!socket.connected) socket.connect();

    function measureClockOffset() {
      const t0 = Date.now();
      socket.emit("ping-sync", {}, (res) => {
        if (cancelled || !res?.serverTime) return;
        const t1 = Date.now();
        const rtt = t1 - t0;
        setClockOffsetMs(res.serverTime + rtt / 2 - t1);
      });
    }

    function join() {
      socket.emit("join-room", { roomId, clientId, name }, (res) => {
        if (cancelled) return;
        if (res?.ok) {
          if (res.state?.serverTime) {
            setClockOffsetMs(res.state.serverTime - Date.now());
          }
          setState(res.state);
          setChatMessages(res.chatHistory ?? []);
          setStatus("joined");
          measureClockOffset();
        } else {
          setError(res?.error || "Failed to join room");
          setStatus("error");
        }
      });
    }

    const pingInterval = setInterval(() => {
      if (socket.connected) measureClockOffset();
    }, 30_000);

    function onSyncState(nextState) {
      if (!cancelled) setState(nextState);
    }

    // A "notification" here means: you weren't looking at this tab when the
    // message arrived. document.hidden is true whenever the tab is in the
    // background or the window is minimized — that's the signal, not
    // whether the chat panel specifically is scrolled into view.
    function onChatMessage(message) {
      if (cancelled) return;
      setChatMessages((prev) => [...prev, message]);
      if (message.clientId !== clientId && document.hidden) {
        setUnreadCount((prev) => prev + 1);
        notifyChatMessage(message);
      }
    }

    function handleVisibilitySync() {
      if (!document.hidden && !cancelled) {
        if (!socket.connected) socket.connect();
        else join();
      }
    }

    socket.on("connect", join);
    socket.on("sync-state", onSyncState);
    socket.on("chat-message", onChatMessage);
    document.addEventListener("visibilitychange", handleVisibilitySync);

    if (socket.connected) join();

    return () => {
      cancelled = true;
      clearInterval(pingInterval);
      document.removeEventListener("visibilitychange", handleVisibilitySync);
      if (socket.connected) socket.emit("leave-room");
      socket.off("connect", join);
      socket.off("sync-state", onSyncState);
      socket.off("chat-message", onChatMessage);
    };
  }, [roomId, name, clientId]);

  // Clear unread state the moment the tab comes back into view.
  useEffect(() => {
    function handleVisibilityChange() {
      if (!document.hidden) setUnreadCount(0);
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  useEffect(() => {
    document.title = unreadCount > 0 ? `(${unreadCount}) ${DEFAULT_TITLE}` : DEFAULT_TITLE;
    return () => {
      document.title = DEFAULT_TITLE;
    };
  }, [unreadCount]);

  const addToQueue = useCallback((url) => {
    return new Promise((resolve) => socket.emit("add-to-queue", { url }, resolve));
  }, []);

  const addPlaylistToQueue = useCallback((playlistId) => {
    return new Promise((resolve) => socket.emit("add-playlist", { playlistId }, resolve));
  }, []);

  const removeFromQueue = useCallback((itemId) => {
    socket.emit("remove-from-queue", { itemId });
  }, []);

  const voteForTrack = useCallback((itemId) => {
    socket.emit("vote-queue-item", { itemId });
  }, []);

  const incrementRepeat = useCallback((itemId) => {
    socket.emit("increment-repeat", { itemId });
  }, []);

  const queueFromHistory = useCallback((historyItemId) => {
    socket.emit("queue-from-history", { historyItemId });
  }, []);

  const replayNow = useCallback((historyItemId) => {
    socket.emit("replay-now", { historyItemId });
  }, []);

  const nextSong = useCallback(() => {
    socket.emit("next-song", {});
  }, []);

  const trackEnded = useCallback(() => {
    socket.emit("track-ended", {});
  }, []);

  const play = useCallback((timestamp) => {
    socket.emit("play", { timestamp });
  }, []);

  const pause = useCallback((timestamp) => {
    socket.emit("pause", { timestamp });
  }, []);

  const seek = useCallback((timestamp) => {
    socket.emit("seek", { timestamp });
  }, []);

  const makeHost = useCallback((targetClientId) => {
    socket.emit("make-host", { targetClientId });
  }, []);

  const sendMessage = useCallback((text) => {
    return new Promise((resolve) => socket.emit("chat-message", { text }, resolve));
  }, []);

  const sendSticker = useCallback((stickerId) => {
    return new Promise((resolve) =>
      socket.emit("chat-message", { type: "sticker", stickerId }, resolve)
    );
  }, []);

  const sendPastedSticker = useCallback((stickerDataUrl) => {
    return new Promise((resolve) =>
      socket.emit("chat-message", { type: "image-sticker", stickerDataUrl }, resolve)
    );
  }, []);

  const sendGif = useCallback((gifUrl, title) => {
    return new Promise((resolve) =>
      socket.emit("chat-message", { type: "gif", gifUrl, title }, resolve)
    );
  }, []);

  const sendReaction = useCallback((emoji) => {
    socket.emit("reaction", { emoji });
  }, []);

  const pomodoroStart = useCallback(() => {
    socket.emit("pomodoro-start", {});
  }, []);

  const pomodoroPause = useCallback(() => {
    socket.emit("pomodoro-pause", {});
  }, []);

  const pomodoroReset = useCallback(() => {
    socket.emit("pomodoro-reset", {});
  }, []);

  const pomodoroSwitch = useCallback((mode, durationMin) => {
    socket.emit("pomodoro-switch", { mode, durationMin });
  }, []);

  const isHost = state?.hostClientIds?.includes(clientId) ?? false;

  return {
    clientId,
    state,
    status,
    error,
    isHost,
    chatMessages,
    unreadCount,
    clockOffsetMs,
    actions: {
      addToQueue,
      addPlaylistToQueue,
      removeFromQueue,
      voteForTrack,
      incrementRepeat,
      queueFromHistory,
      replayNow,
      nextSong,
      trackEnded,
      play,
      pause,
      seek,
      makeHost,
      sendMessage,
      sendSticker,
      sendPastedSticker,
      sendGif,
      sendReaction,
      pomodoroStart,
      pomodoroPause,
      pomodoroReset,
      pomodoroSwitch,
    },
  };
}
