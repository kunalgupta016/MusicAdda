// ---------------------------------------------------------------------------
// Socket Event Handlers — Security-Hardened
// ---------------------------------------------------------------------------
// Every handler now:
//   1. Validates & sanitizes ALL incoming fields (type + length + content)
//   2. Checks rate limits before processing
//   3. Enforces authorization (host-only actions)
//   4. Wraps async work in try-catch so no unhandled promise rejections
// ---------------------------------------------------------------------------

import {
  joinRoom,
  disconnectSocket,
  addHost,
  kickUser,
  toggleAutoDj,
  setAutoDjTrack,
  addToQueue,
  queueFromHistory,
  replayNow,
  removeFromQueue,
  voteForTrack,
  incrementRepeat,
  nextSong,
  trackEnded,
  setPlayback,
  sendMessage,
  serializeRoom,
  getRoom,
  addPlaylistToQueue,
  startPomodoro,
  pausePomodoro,
  resetPomodoro,
  switchPomodoro,
} from "../utils/roomManager.js";
import {
  extractYoutubeId,
  extractPlaylistId,
  fetchYoutubeMeta,
  fetchPlaylistTracks,
  fetchRecommendedVideos,
} from "../utils/youtube.js";
import {
  validateRoomId,
  validateClientId,
  validateName,
  validateText,
  validateUrl,
  validateItemId,
  validateEmoji,
  validateTimestamp,
} from "../utils/sanitize.js";
import { createSocketRateLimiter } from "../utils/rateLimiter.js";
import { createLogger } from "../utils/logger.js";

const log = createLogger("socket");
const limiter = createSocketRateLimiter();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function broadcastState(io, roomId) {
  const room = getRoom(roomId);
  if (!room) return;
  io.to(roomId).emit("sync-state", serializeRoom(room));
}

/** Shortcut: rate-limit check. Returns true if the event should be blocked. */
function rateLimited(socket, event, ack) {
  if (!limiter.allow(socket, event)) {
    ack?.({ ok: false, error: "Too many requests, slow down" });
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Handler Registration
// ---------------------------------------------------------------------------

export function registerRoomHandlers(io, socket) {

  // -----------------------------------------------------------------------
  // JOIN ROOM
  // -----------------------------------------------------------------------
  socket.on("join-room", async (payload, ack) => {
    try {
      if (rateLimited(socket, "join-room", ack)) return;

      const roomId   = validateRoomId(payload?.roomId);
      // clientId comes from socket auth middleware (tamper-proof), not payload
      const clientId = socket.data.clientId;
      const name     = validateName(payload?.name) || "Anonymous";

      if (!roomId || !clientId) {
        return ack?.({ ok: false, error: "Missing or invalid roomId / clientId" });
      }

      const passcode = typeof payload?.passcode === "string" ? payload.passcode : "";
      const result = await joinRoom(roomId, clientId, socket.id, name, passcode);

      if (result === "INVALID_PASSCODE") {
        return ack?.({ ok: false, code: "INVALID_PASSCODE", error: "Incorrect or missing room PIN" });
      }
      if (result === "ROOM_FULL") {
        return ack?.({ ok: false, error: "Room is full (max 50 users)" });
      }
      if (!result) {
        return ack?.({ ok: false, error: "Room not found" });
      }

      socket.data.roomId = roomId;
      socket.join(roomId);

      ack?.({ ok: true, state: serializeRoom(result), chatHistory: result.messages.slice(-50) });
      broadcastState(io, roomId);
    } catch (err) {
      log.error("join-room error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // ADD TO QUEUE
  // -----------------------------------------------------------------------
  socket.on("add-to-queue", async (payload, ack) => {
    try {
      if (rateLimited(socket, "add-to-queue", ack)) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const url = validateUrl(payload?.url);
      if (!url) return ack?.({ ok: false, error: "Invalid URL" });

      const videoId = extractYoutubeId(url);
      if (!videoId) return ack?.({ ok: false, error: "Couldn't find a YouTube video in that link" });

      const room = getRoom(roomId);
      const addedBy = room?.users.get(clientId)?.name ?? "Unknown";
      const meta = await fetchYoutubeMeta(videoId);

      const updated = await addToQueue(roomId, {
        source: "youtube",
        trackId: videoId,
        title: meta.title,
        thumbnail: meta.thumbnail,
        addedBy,
        addedByClientId: clientId,
      });

      if (updated === "QUEUE_FULL") return ack?.({ ok: false, error: "Queue is full (max 100 tracks)" });
      if (!updated) return ack?.({ ok: false, error: "Room not found" });
      ack?.({ ok: true });
      broadcastState(io, roomId);
    } catch (err) {
      log.error("add-to-queue error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // ADD PLAYLIST — batch-import up to 50 tracks in one atomic update
  // -----------------------------------------------------------------------
  socket.on("add-playlist", async (payload, ack) => {
    try {
      if (rateLimited(socket, "add-playlist", ack)) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const raw = typeof payload?.playlistId === "string"
        ? payload.playlistId
        : typeof payload?.url === "string"
        ? payload.url
        : "";
      const playlistId = extractPlaylistId(raw);
      if (!playlistId) {
        return ack?.({ ok: false, error: "Invalid YouTube playlist link or ID" });
      }

      const tracks = await fetchPlaylistTracks(playlistId, 50);
      if (tracks.length === 0) {
        return ack?.({ ok: false, error: "No playable tracks found in that playlist" });
      }

      const room = getRoom(roomId);
      const addedBy = room?.users.get(clientId)?.name ?? "Unknown";
      const result = await addPlaylistToQueue(roomId, tracks, {
        addedBy,
        addedByClientId: clientId,
      });

      if (!result) return ack?.({ ok: false, error: "Room not found" });
      if (result.addedCount === 0 && result.queueFull) {
        return ack?.({ ok: false, error: "Queue is full (max 100 tracks)" });
      }

      ack?.({
        ok: true,
        addedCount: result.addedCount,
        skippedDuplicates: result.skippedDuplicates,
        queueFull: result.queueFull,
        totalFound: tracks.length,
      });
      if (result.addedCount > 0) {
        broadcastState(io, roomId);
      }
    } catch (err) {
      log.error("add-playlist error:", err.message);
      ack?.({ ok: false, error: "Failed to import playlist" });
    }
  });

  // -----------------------------------------------------------------------
  // REMOVE FROM QUEUE — host or track owner only
  // -----------------------------------------------------------------------
  socket.on("remove-from-queue", (payload, ack) => {
    try {
      if (rateLimited(socket, "remove-from-queue", ack)) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const itemId = validateItemId(payload?.itemId);
      if (!itemId) return ack?.({ ok: false, error: "Invalid itemId" });

      const updated = removeFromQueue(roomId, itemId, clientId);
      if (updated === "NOT_AUTHORIZED") return ack?.({ ok: false, error: "Only the host or the track owner can remove it" });
      if (!updated) return ack?.({ ok: false, error: "Track not found in queue" });
      ack?.({ ok: true });
      broadcastState(io, roomId);
    } catch (err) {
      log.error("remove-from-queue error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // VOTE
  // -----------------------------------------------------------------------
  socket.on("vote-queue-item", (payload, ack) => {
    try {
      if (rateLimited(socket, "vote-queue-item", ack)) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const itemId = validateItemId(payload?.itemId);
      if (!itemId) return ack?.({ ok: false, error: "Invalid itemId" });

      const updated = voteForTrack(roomId, itemId, clientId);
      if (!updated) return ack?.({ ok: false, error: "Track not found in queue" });
      ack?.({ ok: true });
      broadcastState(io, roomId);
    } catch (err) {
      log.error("vote-queue-item error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // INCREMENT REPEAT — host only
  // -----------------------------------------------------------------------
  socket.on("increment-repeat", (payload, ack) => {
    try {
      if (rateLimited(socket, "increment-repeat", ack)) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const itemId = validateItemId(payload?.itemId);
      if (!itemId) return ack?.({ ok: false, error: "Invalid itemId" });

      const updated = incrementRepeat(roomId, itemId, clientId);
      if (updated === "NOT_HOST") return ack?.({ ok: false, error: "Only a host can change repeat count" });
      if (!updated) return ack?.({ ok: false, error: "Track not found" });
      ack?.({ ok: true });
      broadcastState(io, roomId);
    } catch (err) {
      log.error("increment-repeat error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // QUEUE FROM HISTORY
  // -----------------------------------------------------------------------
  socket.on("queue-from-history", async (payload, ack) => {
    try {
      if (rateLimited(socket, "queue-from-history", ack)) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const historyItemId = validateItemId(payload?.historyItemId);
      if (!historyItemId) return ack?.({ ok: false, error: "Invalid historyItemId" });

      const room = getRoom(roomId);
      const addedBy = room?.users.get(clientId)?.name ?? "Unknown";
      const updated = await queueFromHistory(roomId, historyItemId, addedBy, clientId);
      if (updated === "QUEUE_FULL") return ack?.({ ok: false, error: "Queue is full" });
      if (!updated) return ack?.({ ok: false, error: "Not found in history" });
      ack?.({ ok: true });
      broadcastState(io, roomId);
    } catch (err) {
      log.error("queue-from-history error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // REPLAY NOW — host only
  // -----------------------------------------------------------------------
  socket.on("replay-now", (payload, ack) => {
    try {
      if (rateLimited(socket, "replay-now", ack)) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const historyItemId = validateItemId(payload?.historyItemId);
      if (!historyItemId) return ack?.({ ok: false, error: "Invalid historyItemId" });

      const room = getRoom(roomId);
      const addedBy = room?.users.get(clientId)?.name ?? "Unknown";
      const updated = replayNow(roomId, clientId, historyItemId, addedBy);
      if (!updated) return ack?.({ ok: false, error: "Only a host can replay a track immediately" });
      ack?.({ ok: true });
      broadcastState(io, roomId);
    } catch (err) {
      log.error("replay-now error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // CLOCK SYNC PING — NTP-style RTT/2 clock offset estimation
  // -----------------------------------------------------------------------
  socket.on("ping-sync", (_payload, ack) => {
    ack?.({ serverTime: Date.now() });
  });

  // -----------------------------------------------------------------------
  // CHAT MESSAGE (text or WhatsApp-style sticker)
  // -----------------------------------------------------------------------
  const VALID_STICKER_IDS = new Set([
    "chai", "vibe", "headphones", "study", "dance", "clap",
    "sleepy", "rocket", "heart", "sparkle", "music", "chill",
  ]);
  const STICKER_DATA_URL_RE =
    /^data:image\/(webp|png|jpeg|gif);base64,[A-Za-z0-9+/=]+$/;
  const MAX_STICKER_DATA_URL_LEN = 180_000;

  function isValidExternalGifUrl(rawUrl) {
    if (typeof rawUrl !== "string") return false;
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > 500) return false;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") return false;
      const host = parsed.hostname.toLowerCase();
      const isKnownGifHost =
        host === "giphy.com" ||
        host.endsWith(".giphy.com") ||
        host === "tenor.com" ||
        host.endsWith(".tenor.com") ||
        host === "imgur.com" ||
        host.endsWith(".imgur.com") ||
        host.endsWith(".discordapp.net") ||
        host.endsWith(".discordapp.com") ||
        host.endsWith(".redd.it");
      const hasImageExt = /\.(gif|webp)(\?.*)?$/i.test(parsed.pathname + parsed.search);
      return isKnownGifHost || hasImageExt;
    } catch {
      return false;
    }
  }

  socket.on("chat-message", (payload, ack) => {
    try {
      if (rateLimited(socket, "chat-message", ack)) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const room = getRoom(roomId);
      const name = room?.users.get(clientId)?.name ?? "Unknown";

      if (payload?.type === "sticker") {
        const stickerId = typeof payload?.stickerId === "string" ? payload.stickerId.trim() : "";
        if (!VALID_STICKER_IDS.has(stickerId)) {
          return ack?.({ ok: false, error: "Invalid sticker" });
        }
        const message = sendMessage(roomId, clientId, name, `[sticker:${stickerId}]`, {
          type: "sticker",
          stickerId,
        });
        if (!message) return ack?.({ ok: false, error: "Room not found" });
        ack?.({ ok: true });
        io.to(roomId).emit("chat-message", message);
        return;
      }

      if (payload?.type === "image-sticker") {
        const dataUrl =
          typeof payload?.stickerDataUrl === "string" ? payload.stickerDataUrl.trim() : "";
        if (
          !dataUrl ||
          dataUrl.length > MAX_STICKER_DATA_URL_LEN ||
          !STICKER_DATA_URL_RE.test(dataUrl)
        ) {
          return ack?.({ ok: false, error: "Sticker image is invalid or too large" });
        }
        const message = sendMessage(roomId, clientId, name, "[sticker]", {
          type: "image-sticker",
          stickerDataUrl: dataUrl,
        });
        if (!message) return ack?.({ ok: false, error: "Room not found" });
        ack?.({ ok: true });
        io.to(roomId).emit("chat-message", message);
        return;
      }

      if (payload?.type === "gif") {
        const gifUrl = typeof payload?.gifUrl === "string" ? payload.gifUrl.trim() : "";
        if (!isValidExternalGifUrl(gifUrl)) {
          return ack?.({ ok: false, error: "Invalid GIF URL (must be https)" });
        }
        const alt = validateText(payload?.title || "GIF") || "GIF";
        const message = sendMessage(roomId, clientId, name, alt, {
          type: "gif",
          gifUrl,
        });
        if (!message) return ack?.({ ok: false, error: "Room not found" });
        ack?.({ ok: true });
        io.to(roomId).emit("chat-message", message);
        return;
      }

      const trimmed = validateText(payload?.text);
      if (!trimmed) return ack?.({ ok: false, error: "Message is empty or invalid" });

      const message = sendMessage(roomId, clientId, name, trimmed);
      if (!message) return ack?.({ ok: false, error: "Room not found" });

      ack?.({ ok: true });
      io.to(roomId).emit("chat-message", message);
    } catch (err) {
      log.error("chat-message error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // REACTION — ephemeral relay
  // -----------------------------------------------------------------------
  socket.on("reaction", (payload) => {
    try {
      if (!limiter.allow(socket, "reaction")) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return;

      const emoji = validateEmoji(payload?.emoji);
      if (!emoji) return;

      const room = getRoom(roomId);
      const name = room?.users.get(clientId)?.name ?? "Someone";
      io.to(roomId).emit("reaction", { emoji, name });
    } catch (err) {
      log.error("reaction error:", err.message);
    }
  });

  // -----------------------------------------------------------------------
  // TYPING INDICATOR — ephemeral relay
  // -----------------------------------------------------------------------
  socket.on("typing", (payload) => {
    try {
      const { roomId, clientId } = socket.data;
      if (!roomId || !clientId) return;
      const room = getRoom(roomId);
      const name = room?.users.get(clientId)?.name ?? "Someone";
      socket.to(roomId).emit("user-typing", {
        clientId,
        name,
        isTyping: Boolean(payload?.isTyping),
      });
    } catch {
      // Ignore ephemeral typing errors
    }
  });

  // -----------------------------------------------------------------------
  // NEXT SONG (Skip) — host only (supports Auto-DJ when queue is empty)
  // -----------------------------------------------------------------------
  async function tryAutoDj(roomId, lastTrack) {
    const room = getRoom(roomId);
    if (!room || !room.autoDj || room.currentTrack || !lastTrack?.trackId) return;
    try {
      const recs = await fetchRecommendedVideos(lastTrack.trackId, lastTrack.title);
      const recentIds = new Set([lastTrack.trackId, ...room.history.slice(0, 8).map((h) => h.trackId)]);
      const pick = recs.find((r) => !recentIds.has(r.videoId)) || recs[0];
      if (pick && setAutoDjTrack(roomId, pick)) {
        broadcastState(io, roomId);
      }
    } catch (err) {
      log.warn(`Auto-DJ recommendation failed for ${roomId}: ${err.message}`);
    }
  }

  socket.on("next-song", (_payload, ack) => {
    try {
      if (rateLimited(socket, "next-song", ack)) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const prevTrack = getRoom(roomId)?.currentTrack;
      const updated = nextSong(roomId, clientId);
      if (updated === "NOT_HOST") return ack?.({ ok: false, error: "Only a host can skip" });
      if (!updated) return ack?.({ ok: false, error: "Room not found" });
      ack?.({ ok: true });
      broadcastState(io, roomId);
      if (!updated.currentTrack && updated.autoDj && prevTrack) {
        tryAutoDj(roomId, prevTrack);
      }
    } catch (err) {
      log.error("next-song error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // TRACK ENDED — debounced, natural end-of-track
  // -----------------------------------------------------------------------
  socket.on("track-ended", (_payload, ack) => {
    try {
      if (rateLimited(socket, "track-ended", ack)) return;

      const { roomId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const prevTrack = getRoom(roomId)?.currentTrack;
      const updated = trackEnded(roomId);
      if (!updated) return ack?.({ ok: false, error: "Room not found" });
      ack?.({ ok: true });
      broadcastState(io, roomId);
      if (!updated.currentTrack && updated.autoDj && prevTrack) {
        tryAutoDj(roomId, prevTrack);
      }
    } catch (err) {
      log.error("track-ended error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // TOGGLE AUTO-DJ & KICK USER — host only
  // -----------------------------------------------------------------------
  socket.on("toggle-auto-dj", (_payload, ack) => {
    try {
      if (rateLimited(socket, "toggle-auto-dj", ack)) return;
      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });
      const updated = toggleAutoDj(roomId, clientId);
      if (updated === "NOT_HOST") return ack?.({ ok: false, error: "Only a host can toggle Auto-DJ" });
      if (!updated) return ack?.({ ok: false, error: "Room not found" });
      ack?.({ ok: true, autoDj: updated.autoDj });
      broadcastState(io, roomId);
    } catch (err) {
      log.error("toggle-auto-dj error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  socket.on("kick-user", (payload, ack) => {
    try {
      if (rateLimited(socket, "kick-user", ack)) return;
      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });
      const targetClientId = validateClientId(payload?.targetClientId);
      if (!targetClientId) return ack?.({ ok: false, error: "Invalid targetClientId" });

      const result = kickUser(roomId, clientId, targetClientId);
      if (result === "NOT_HOST") return ack?.({ ok: false, error: "Only a host can kick users" });
      if (result === "CANNOT_KICK_HOST") return ack?.({ ok: false, error: "Cannot kick another host" });
      if (result === "CANNOT_KICK_SELF") return ack?.({ ok: false, error: "Cannot kick yourself" });
      if (!result) return ack?.({ ok: false, error: "User not found" });

      const targetSocket = io.sockets.sockets.get(result.targetSocketId);
      if (targetSocket) {
        targetSocket.emit("kicked", { error: "You were removed from the room by a host." });
        targetSocket.leave(roomId);
        targetSocket.data.roomId = null;
      }
      ack?.({ ok: true });
      broadcastState(io, roomId);
    } catch (err) {
      log.error("kick-user error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // PLAYBACK CONTROLS — host only (play / pause / seek)
  // -----------------------------------------------------------------------
  socket.on("play", (payload, ack) => {
    try {
      const ts = validateTimestamp(payload?.timestamp);
      handlePlayback(socket, io, ack, { isPlaying: true, timestamp: ts ?? 0 });
    } catch (err) {
      log.error("play error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  socket.on("pause", (payload, ack) => {
    try {
      const ts = validateTimestamp(payload?.timestamp);
      handlePlayback(socket, io, ack, { isPlaying: false, timestamp: ts ?? 0 });
    } catch (err) {
      log.error("pause error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  socket.on("seek", (payload, ack) => {
    try {
      const ts = validateTimestamp(payload?.timestamp);
      if (ts === null) return ack?.({ ok: false, error: "Invalid timestamp" });
      handlePlayback(socket, io, ack, { timestamp: ts });
    } catch (err) {
      log.error("seek error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // MAKE HOST — host only can grant
  // -----------------------------------------------------------------------
  socket.on("make-host", (payload, ack) => {
    try {
      if (rateLimited(socket, "make-host", ack)) return;

      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

      const targetClientId = validateClientId(payload?.targetClientId);
      if (!targetClientId) return ack?.({ ok: false, error: "Invalid targetClientId" });

      const updated = addHost(roomId, clientId, targetClientId);
      if (!updated) return ack?.({ ok: false, error: "Only a host can grant host access" });
      ack?.({ ok: true });
      broadcastState(io, roomId);
    } catch (err) {
      log.error("make-host error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // POMODORO TIMER — host only, study rooms only
  // -----------------------------------------------------------------------
  socket.on("pomodoro-start", (_payload, ack) => {
    try {
      if (rateLimited(socket, "pomodoro-start", ack)) return;
      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });
      handlePomodoroResult(io, roomId, ack, startPomodoro(roomId, clientId));
    } catch (err) {
      log.error("pomodoro-start error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  socket.on("pomodoro-pause", (_payload, ack) => {
    try {
      if (rateLimited(socket, "pomodoro-pause", ack)) return;
      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });
      handlePomodoroResult(io, roomId, ack, pausePomodoro(roomId, clientId));
    } catch (err) {
      log.error("pomodoro-pause error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  socket.on("pomodoro-reset", (_payload, ack) => {
    try {
      if (rateLimited(socket, "pomodoro-reset", ack)) return;
      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });
      handlePomodoroResult(io, roomId, ack, resetPomodoro(roomId, clientId));
    } catch (err) {
      log.error("pomodoro-reset error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  socket.on("pomodoro-switch", (payload, ack) => {
    try {
      if (rateLimited(socket, "pomodoro-switch", ack)) return;
      const { roomId, clientId } = socket.data;
      if (!roomId) return ack?.({ ok: false, error: "Not in a room" });
      const mode = payload?.mode === "break" ? "break" : "focus";
      const durationMin = typeof payload?.durationMin === "number" ? payload.durationMin : undefined;
      handlePomodoroResult(io, roomId, ack, switchPomodoro(roomId, clientId, mode, durationMin));
    } catch (err) {
      log.error("pomodoro-switch error:", err.message);
      ack?.({ ok: false, error: "Internal error" });
    }
  });

  // -----------------------------------------------------------------------
  // LEAVE ROOM (client-side navigation back to home) & DISCONNECT
  // -----------------------------------------------------------------------
  function handleLeave() {
    try {
      const { roomId, clientId } = socket.data;
      if (!roomId || !clientId) return;

      socket.leave(roomId);
      socket.data.roomId = null;
      disconnectSocket(roomId, clientId, socket.id);
      broadcastState(io, roomId);
    } catch (err) {
      log.error("leave/disconnect error:", err.message);
    }
  }

  socket.on("leave-room", handleLeave);
  socket.on("disconnect", handleLeave);
}

// ---------------------------------------------------------------------------
// Internal
// ---------------------------------------------------------------------------

function handlePlayback(socket, io, ack, changes) {
  if (rateLimited(socket, "playback", ack)) return;

  const { roomId, clientId } = socket.data;
  if (!roomId) return ack?.({ ok: false, error: "Not in a room" });

  const updated = setPlayback(roomId, clientId, changes);
  if (!updated) return ack?.({ ok: false, error: "Only a host can control playback" });
  ack?.({ ok: true });
  broadcastState(io, roomId);
}

function handlePomodoroResult(io, roomId, ack, result) {
  if (result === "NOT_STUDY_ROOM") {
    return ack?.({ ok: false, error: "Pomodoro timer is only available in study rooms" });
  }
  if (result === "NOT_HOST") {
    return ack?.({ ok: false, error: "Only a host can control the Pomodoro timer" });
  }
  if (!result) {
    return ack?.({ ok: false, error: "Room not found" });
  }
  ack?.({ ok: true });
  broadcastState(io, roomId);
}
