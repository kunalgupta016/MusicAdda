// ---------------------------------------------------------------------------
// Room Manager — In-memory state + MongoDB persistence
// ---------------------------------------------------------------------------
// Security hardening applied:
//   • Room ID length increased from 6 → 8 (~852 B combinations)
//   • MAX_ROOMS cap to prevent resource exhaustion
//   • Room TTL — evict rooms with zero connected users for > 30 min
//   • Max 50 users per room
//   • Max 100 items in queue
//   • addedByClientId tracked for permission-checked removal
//   • track-ended debounce to prevent rapid queue drain
//   • Structured logging (never leaks sensitive data)
// ---------------------------------------------------------------------------

import { nanoid, customAlphabet } from "nanoid";
import Room from "../models/Room.js";
import { isDbConnected } from "../config/db.js";
import { deleteFromGridFS } from "./gridfs.js";
import { createLogger } from "./logger.js";
import { sanitizeText } from "./sanitize.js";

const log = createLogger("roomManager");

// ---------------------------------------------------------------------------
// Constants & Limits
// ---------------------------------------------------------------------------

const roomIdAlphabet = "abcdefghijkmnpqrstuvwxyz23456789"; // no ambiguous chars
const ROOM_ID_LENGTH = 8; // was 6 → 31^8 ≈ 852 B combinations
const generateRoomId = customAlphabet(roomIdAlphabet, ROOM_ID_LENGTH);

const MAX_ROOMS         = 1000;
const MAX_USERS_PER_ROOM = 50;
const MAX_QUEUE_SIZE    = 100;
const MAX_HISTORY       = 50;
const MAX_MESSAGES      = 200;
const MAX_REPEAT        = 10;
export const MAX_NOTES_PER_ROOM = 20;
export const MAX_NOTE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB — keeps the free Atlas tier from filling up fast
const ROOM_TTL_MS       = 2 * 60 * 1000;       // 2 min with 0 users
const CLEANUP_INTERVAL  = 30 * 1000;           // check every 30 s
const TRACK_ENDED_DEBOUNCE_MS = 3000;                // 3 s debounce

// In-memory source of truth for active rooms. MongoDB is used only for
// durability (surviving server restarts) — every real-time read/write
// happens against this map so playback stays low-latency.
const rooms = new Map();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function freshPlaybackState() {
  return { isPlaying: false, timestamp: 0, updatedAt: Date.now() };
}

function freshPomodoroState() {
  return {
    mode: "focus",
    durationSec: 1500,
    remainingSec: 1500,
    isRunning: false,
    updatedAt: Date.now(),
  };
}

function normalizePasscode(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);
  return cleaned;
}

function newRoomState(
  roomId,
  roomType = "music",
  { isPublic = false, roomName = "", passcode = "", autoDj = false } = {}
) {
  return {
    roomId,
    roomType,
    isPublic: Boolean(isPublic),
    roomName: typeof roomName === "string" ? (sanitizeText(roomName, 50) ?? "") : "",
    passcode: normalizePasscode(passcode),
    autoDj: Boolean(autoDj),
    hostClientIds: new Set(),
    users: new Map(),               // clientId -> { name, socketId, connected }
    queue: [],
    currentTrack: null,
    playbackState: freshPlaybackState(),
    pomodoro: roomType === "study" ? freshPomodoroState() : null,
    history: [],                    // most-recently-played first, capped at MAX_HISTORY
    messages: [],                   // chat log, capped at MAX_MESSAGES
    notes: [],                      // study rooms only — shared PDFs
    createdAt: Date.now(),
    lastEmptyAt: null,              // timestamp when last user disconnected (for TTL)
    lastTrackEndedAt: 0,            // debounce guard for track-ended events
  };
}

function persist(room) {
  if (!isDbConnected()) return;
  const update = {
    roomId: room.roomId,
    roomType: room.roomType,
    isPublic: room.isPublic,
    roomName: room.roomName,
    hasPasscode: Boolean(room.passcode),
    autoDj: Boolean(room.autoDj),
    hostClientIds: Array.from(room.hostClientIds),
    queue: room.queue,
    currentTrack: room.currentTrack,
    playbackState: room.playbackState,
    history: room.history,
    messages: room.messages,
    notes: room.notes,
    lastActiveAt: new Date(),
  };
  if (room.roomType === "study" && room.pomodoro) {
    update.pomodoro = room.pomodoro;
  }
  Room.findOneAndUpdate(
    { roomId: room.roomId },
    update,
    { upsert: true }
  ).catch((err) => log.error(`persist failed for ${room.roomId}:`, err.message));
}

function sortQueueByVotes(room) {
  room.queue.sort((a, b) => b.votes.length - a.votes.length || a.addedAt - b.addedAt);
}

function hasConnectedHost(room) {
  return Array.from(room.hostClientIds).some((id) => room.users.get(id)?.connected);
}

function countConnectedUsers(room) {
  let count = 0;
  for (const u of room.users.values()) if (u.connected) count++;
  return count;
}

// ---------------------------------------------------------------------------
// Room TTL Cleanup (runs every CLEANUP_INTERVAL)
// ---------------------------------------------------------------------------

// Deletes the room doc AND every PDF it was holding in GridFS. Without the
// note cleanup, a study room's files would outlive the room itself forever —
// orphaned bytes nobody can reach, silently eating the free-tier quota.
async function deleteRoomFromDb(roomId, notes) {
  if (!isDbConnected()) return;
  try {
    for (const note of notes) {
      await deleteFromGridFS(note.fileId);
    }
    await Room.deleteOne({ roomId });
  } catch (err) {
    log.error(`DB cleanup failed for ${roomId}:`, err.message);
  }
}

async function cleanupStaleRooms() {
  const now = Date.now();
  for (const [roomId, room] of rooms) {
    if (countConnectedUsers(room) === 0) {
      if (!room.lastEmptyAt) {
        room.lastEmptyAt = now;
      } else if (now - room.lastEmptyAt > ROOM_TTL_MS) {
        rooms.delete(roomId);
        deleteRoomFromDb(roomId, room.notes);
        log.info(`Evicted stale room ${roomId} (no users for ${Math.round(ROOM_TTL_MS / 60000)} min)`);
      }
    } else {
      room.lastEmptyAt = null; // reset — someone is still connected
    }
  }

  // Also sweep stale rooms persisted in MongoDB (e.g. from before a server restart)
  if (isDbConnected()) {
    try {
      const cutoff = new Date(now - ROOM_TTL_MS);
      const staleDocs = await Room.find({ lastActiveAt: { $lt: cutoff } })
        .select("roomId notes")
        .lean();
      for (const doc of staleDocs) {
        const active = rooms.get(doc.roomId);
        if (active && countConnectedUsers(active) > 0) continue;
        rooms.delete(doc.roomId);
        await deleteRoomFromDb(doc.roomId, doc.notes ?? []);
        log.info(`Swept expired DB room ${doc.roomId}`);
      }
    } catch (err) {
      log.error("DB stale room sweep failed:", err.message);
    }
  }
}

const _cleanupTimer = setInterval(cleanupStaleRooms, CLEANUP_INTERVAL);
// Allow the Node process to exit even if the timer is still running.
if (_cleanupTimer.unref) _cleanupTimer.unref();

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function createRoom(roomType = "music", options = {}) {
  // SECURITY: prevent resource exhaustion
  if (rooms.size >= MAX_ROOMS) {
    log.warn(`Room creation rejected — MAX_ROOMS (${MAX_ROOMS}) reached`);
    return null;
  }

  let roomId = generateRoomId();
  while (rooms.has(roomId)) roomId = generateRoomId();

  const type = roomType === "study" ? "study" : "music";
  const room = newRoomState(roomId, type, {
    isPublic: Boolean(options?.isPublic),
    roomName: options?.roomName ?? "",
    passcode: options?.passcode ?? "",
  });
  rooms.set(roomId, room);
  persist(room);
  return roomId;
}

export function getPublicRooms() {
  const now = Date.now();
  const result = [];
  for (const room of rooms.values()) {
    if (!room.isPublic) continue;
    const listenerCount = countConnectedUsers(room);
    const recentlyCreated = now - (room.createdAt ?? 0) < 60_000;
    if (listenerCount === 0 && !recentlyCreated) continue;
    result.push({
      roomId: room.roomId,
      roomName: room.roomName || "",
      roomType: room.roomType,
      listenerCount,
      currentTrackTitle: room.currentTrack?.title ?? null,
    });
  }
  return result;
}

function isDocExpired(doc) {
  const lastActive = doc?.lastActiveAt ? new Date(doc.lastActiveAt).getTime() : 0;
  return lastActive > 0 && Date.now() - lastActive > ROOM_TTL_MS;
}

export async function roomExists(roomId) {
  if (rooms.has(roomId)) return true;
  if (isDbConnected()) {
    const doc = await Room.findOne({ roomId }).select("roomId lastActiveAt notes").lean();
    if (!doc) return false;
    if (isDocExpired(doc)) {
      await deleteRoomFromDb(roomId, doc.notes ?? []);
      return false;
    }
    return true;
  }
  return false;
}

async function loadRoom(roomId) {
  if (rooms.has(roomId)) return rooms.get(roomId);

  if (isDbConnected()) {
    const doc = await Room.findOne({ roomId }).lean();
    if (doc) {
      if (isDocExpired(doc)) {
        await deleteRoomFromDb(roomId, doc.notes ?? []);
        return null;
      }
      const room = newRoomState(roomId, doc.roomType, {
        isPublic: doc.isPublic ?? false,
        roomName: doc.roomName ?? "",
        passcode: doc.passcode ?? "",
        autoDj: doc.autoDj ?? false,
      });
      room.hostClientIds = new Set(doc.hostClientIds ?? []);
      room.queue = doc.queue ?? [];
      room.currentTrack = doc.currentTrack ?? null;
      room.playbackState = doc.playbackState ?? freshPlaybackState();
      if (room.roomType === "study") {
        room.pomodoro = doc.pomodoro ?? freshPomodoroState();
      }
      room.history = doc.history ?? [];
      room.messages = doc.messages ?? [];
      room.notes = doc.notes ?? [];
      room.createdAt = doc.createdAt ? new Date(doc.createdAt).getTime() : Date.now();
      rooms.set(roomId, room);
      return room;
    }
  }
  return null;
}

export function serializeRoom(room) {
  const payload = {
    roomId: room.roomId,
    roomType: room.roomType,
    isPublic: room.isPublic,
    roomName: room.roomName,
    hasPasscode: Boolean(room.passcode),
    autoDj: Boolean(room.autoDj),
    hostClientIds: Array.from(room.hostClientIds),
    users: Array.from(room.users.entries())
      .filter(([, u]) => u.connected)
      .map(([clientId, u]) => ({
        clientId,
        name: u.name,
        isHost: room.hostClientIds.has(clientId),
      })),
    queue: room.queue,
    currentTrack: room.currentTrack,
    playbackState: room.playbackState,
    history: room.history,
    notes: room.notes,
    serverTime: Date.now(),
  };
  if (room.roomType === "study") {
    payload.pomodoro = room.pomodoro ?? freshPomodoroState();
  }
  return payload;
}

export async function joinRoom(roomId, clientId, socketId, name, passcode = "") {
  const room = await loadRoom(roomId);
  if (!room) return null;

  const existingUser = room.users.get(clientId);
  const isKnownHost = room.hostClientIds.has(clientId);
  if (room.passcode && !existingUser && !isKnownHost) {
    if (normalizePasscode(passcode) !== room.passcode) {
      return "INVALID_PASSCODE";
    }
  }

  // SECURITY: limit max users per room
  if (!existingUser && countConnectedUsers(room) >= MAX_USERS_PER_ROOM) {
    return "ROOM_FULL";
  }

  const hadNoConnectedUsers = Array.from(room.users.values()).every((u) => !u.connected);

  room.users.set(clientId, { name, socketId, connected: true });
  room.lastEmptyAt = null; // room is active

  if (!hasConnectedHost(room)) {
    room.hostClientIds.add(clientId);
  }

  if (hadNoConnectedUsers) persist(room);
  return room;
}

export function getRoom(roomId) {
  return rooms.get(roomId) ?? null;
}

export function disconnectSocket(roomId, clientId, socketId) {
  const room = rooms.get(roomId);
  if (!room) return null;

  const user = room.users.get(clientId);
  if (!user || user.socketId !== socketId) return room;

  user.connected = false;
  room.hostClientIds.delete(clientId);

  if (!hasConnectedHost(room)) {
    const nextUser = Array.from(room.users.entries()).find(([, u]) => u.connected);
    if (nextUser) room.hostClientIds.add(nextUser[0]);
  }

  // Mark when the room became empty (for TTL cleanup)
  if (countConnectedUsers(room) === 0) {
    room.lastEmptyAt = Date.now();
  }

  return room;
}

export function addHost(roomId, requesterClientId, targetClientId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  if (!room.hostClientIds.has(requesterClientId)) return null;
  if (!room.users.get(targetClientId)?.connected) return null;

  room.hostClientIds.add(targetClientId);
  persist(room);
  return room;
}

export function kickUser(roomId, requesterClientId, targetClientId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  if (!room.hostClientIds.has(requesterClientId)) return "NOT_HOST";
  if (requesterClientId === targetClientId) return "CANNOT_KICK_SELF";
  if (room.hostClientIds.has(targetClientId)) return "CANNOT_KICK_HOST";

  const target = room.users.get(targetClientId);
  if (!target) return null;

  const targetSocketId = target.socketId;
  room.users.delete(targetClientId);
  persist(room);
  return { room, targetSocketId };
}

export function toggleAutoDj(roomId, clientId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  if (!room.hostClientIds.has(clientId)) return "NOT_HOST";
  room.autoDj = !room.autoDj;
  persist(room);
  return room;
}

export function setAutoDjTrack(roomId, track) {
  const room = rooms.get(roomId);
  if (!room || !room.autoDj || room.currentTrack || !track?.videoId) return null;
  room.currentTrack = {
    itemId: nanoid(10),
    source: "youtube",
    trackId: track.videoId,
    title: track.title || "Untitled",
    thumbnail: track.thumbnail || "",
    addedBy: "Auto-DJ 📻",
    addedByClientId: "",
    addedAt: new Date(),
    votes: [],
    repeatCount: 1,
  };
  room.playbackState = { ...freshPlaybackState(), isPlaying: true };
  persist(room);
  return room;
}

export async function addToQueue(roomId, { source = "youtube", trackId, title, thumbnail, addedBy, addedByClientId = "" }) {
  const room = await loadRoom(roomId);
  if (!room) return null;

  if (room.currentTrack?.source === source && room.currentTrack?.trackId === trackId) {
    room.currentTrack.repeatCount = Math.min(MAX_REPEAT, (room.currentTrack.repeatCount ?? 1) + 1);
    persist(room);
    return room;
  }

  const existing = room.queue.find((i) => i.source === source && i.trackId === trackId);
  if (existing) {
    existing.repeatCount = Math.min(MAX_REPEAT, (existing.repeatCount ?? 1) + 1);
    persist(room);
    return room;
  }

  // SECURITY: enforce queue size limit
  if (room.queue.length >= MAX_QUEUE_SIZE) {
    return "QUEUE_FULL";
  }

  const item = {
    itemId: nanoid(10),
    source,
    trackId,
    title,
    thumbnail,
    addedBy,
    addedByClientId,
    addedAt: new Date(),
    votes: [],
    repeatCount: 1,
  };

  if (!room.currentTrack) {
    room.currentTrack = item;
    room.playbackState = freshPlaybackState();
  } else {
    room.queue.push(item);
    sortQueueByVotes(room);
  }

  persist(room);
  return room;
}

/**
 * Batch-adds tracks from a playlist into a room in a single operation,
 * skipping duplicates already in currentTrack/queue and stopping at MAX_QUEUE_SIZE.
 */
export async function addPlaylistToQueue(roomId, tracks, { addedBy, addedByClientId = "" }) {
  const room = await loadRoom(roomId);
  if (!room) return null;

  let addedCount = 0;
  let skippedDuplicates = 0;
  let queueFull = false;

  for (const t of tracks) {
    const trackId = t?.videoId;
    if (!trackId) continue;

    if (
      (room.currentTrack?.source === "youtube" && room.currentTrack?.trackId === trackId) ||
      room.queue.some((i) => i.source === "youtube" && i.trackId === trackId)
    ) {
      skippedDuplicates += 1;
      continue;
    }

    if (room.currentTrack && room.queue.length >= MAX_QUEUE_SIZE) {
      queueFull = true;
      break;
    }

    const item = {
      itemId: nanoid(10),
      source: "youtube",
      trackId,
      title: t.title || "Untitled",
      thumbnail: t.thumbnail || "",
      addedBy,
      addedByClientId,
      addedAt: new Date(),
      votes: [],
      repeatCount: 1,
    };

    if (!room.currentTrack) {
      room.currentTrack = item;
      room.playbackState = freshPlaybackState();
    } else {
      room.queue.push(item);
    }
    addedCount += 1;
  }

  if (addedCount > 0) {
    sortQueueByVotes(room);
    persist(room);
  }

  return { room, addedCount, skippedDuplicates, queueFull };
}

// SECURITY: only hosts can change repeat count
export function incrementRepeat(roomId, itemId, clientId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  // Permission: only hosts may change repeat
  if (!room.hostClientIds.has(clientId)) return "NOT_HOST";

  if (room.currentTrack?.itemId === itemId) {
    room.currentTrack.repeatCount = ((room.currentTrack.repeatCount ?? 1) % MAX_REPEAT) + 1;
    persist(room);
    return room;
  }

  const item = room.queue.find((i) => i.itemId === itemId);
  if (!item) return null;
  item.repeatCount = ((item.repeatCount ?? 1) % MAX_REPEAT) + 1;
  persist(room);
  return room;
}

export async function queueFromHistory(roomId, historyItemId, addedBy, addedByClientId = "") {
  const room = rooms.get(roomId);
  if (!room) return null;
  const original = room.history.find((h) => h.itemId === historyItemId);
  if (!original) return null;

  return addToQueue(roomId, {
    source: original.source,
    trackId: original.trackId,
    title: original.title,
    thumbnail: original.thumbnail,
    addedBy,
    addedByClientId,
  });
}

export function replayNow(roomId, clientId, historyItemId, addedBy) {
  const room = rooms.get(roomId);
  if (!room) return null;
  if (!room.hostClientIds.has(clientId)) return null;
  const original = room.history.find((h) => h.itemId === historyItemId);
  if (!original) return null;

  if (room.currentTrack) {
    const { itemId, source, trackId, title, thumbnail, addedBy: prevAddedBy, addedAt } = room.currentTrack;
    room.history.unshift({ itemId, source, trackId, title, thumbnail, addedBy: prevAddedBy, addedAt, playedAt: new Date() });
    if (room.history.length > MAX_HISTORY) room.history.length = MAX_HISTORY;
  }

  room.currentTrack = {
    itemId: nanoid(10),
    source: original.source,
    trackId: original.trackId,
    title: original.title,
    thumbnail: original.thumbnail,
    addedBy,
    addedByClientId: clientId,
    addedAt: new Date(),
    votes: [],
  };
  room.playbackState = { ...freshPlaybackState(), isPlaying: true };

  persist(room);
  return room;
}

// SECURITY: only host OR the track owner can remove
export function removeFromQueue(roomId, itemId, clientId) {
  const room = rooms.get(roomId);
  if (!room) return null;

  const item = room.queue.find((i) => i.itemId === itemId);
  if (!item) return null;

  // Permission: host or the person who added the track
  const isHostUser = room.hostClientIds.has(clientId);
  const isOwner = item.addedByClientId && item.addedByClientId === clientId;
  if (!isHostUser && !isOwner) return "NOT_AUTHORIZED";

  room.queue = room.queue.filter((i) => i.itemId !== itemId);
  persist(room);
  return room;
}

export function voteForTrack(roomId, itemId, clientId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  const item = room.queue.find((i) => i.itemId === itemId);
  if (!item) return null;

  const idx = item.votes.indexOf(clientId);
  if (idx === -1) item.votes.push(clientId);
  else item.votes.splice(idx, 1);

  sortQueueByVotes(room);
  persist(room);
  return room;
}

// SECURITY: only hosts can skip
export function nextSong(roomId, clientId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  // Permission: only hosts may skip
  if (clientId && !room.hostClientIds.has(clientId)) return "NOT_HOST";

  if (room.currentTrack) {
    const { itemId, source, trackId, title, thumbnail, addedBy, addedAt } = room.currentTrack;
    room.history.unshift({ itemId, source, trackId, title, thumbnail, addedBy, addedAt, playedAt: new Date() });
    if (room.history.length > MAX_HISTORY) room.history.length = MAX_HISTORY;
  }

  room.currentTrack = room.queue.shift() ?? null;
  room.playbackState = { ...freshPlaybackState(), isPlaying: !!room.currentTrack };
  persist(room);
  return room;
}

// SECURITY: debounced — only process if 3 s since last track-ended for this room
export function trackEnded(roomId) {
  const room = rooms.get(roomId);
  if (!room) return null;

  const now = Date.now();
  if (now - room.lastTrackEndedAt < TRACK_ENDED_DEBOUNCE_MS) {
    return room; // debounce — ignore duplicate
  }
  room.lastTrackEndedAt = now;

  if (room.currentTrack && (room.currentTrack.repeatCount ?? 1) > 1) {
    room.currentTrack.repeatCount -= 1;
    room.playbackState = { ...freshPlaybackState(), isPlaying: true };
    persist(room);
    return room;
  }

  // Advance to next — no clientId check here since track-ended is a natural
  // end-of-playback event, not a user-initiated skip.
  return nextSong(roomId, null);
}

// Study rooms only. The actual PDF bytes live in GridFS — this just tracks
// the metadata (and permission-checked ownership, same pattern as queue
// items) in the room's synced state.
export function addNote(roomId, note) {
  const room = rooms.get(roomId);
  if (!room) return null;
  if (room.notes.length >= MAX_NOTES_PER_ROOM) return "NOTES_FULL";

  room.notes.push(note);
  persist(room);
  return room;
}

// SECURITY: only host or the person who uploaded it can remove
export function removeNote(roomId, noteId, clientId) {
  const room = rooms.get(roomId);
  if (!room) return null;

  const note = room.notes.find((n) => n.noteId === noteId);
  if (!note) return null;

  const isHostUser = room.hostClientIds.has(clientId);
  const isOwner = note.uploadedByClientId && note.uploadedByClientId === clientId;
  if (!isHostUser && !isOwner) return "NOT_AUTHORIZED";

  room.notes = room.notes.filter((n) => n.noteId !== noteId);
  persist(room);
  return { room, deletedFileId: note.fileId };
}

export function findNote(roomId, noteId) {
  const room = rooms.get(roomId);
  return room?.notes.find((n) => n.noteId === noteId) ?? null;
}

export function sendMessage(roomId, clientId, name, text, extra = {}) {
  const room = rooms.get(roomId);
  if (!room) return null;

  const type =
    extra?.type === "sticker" || extra?.type === "image-sticker" || extra?.type === "gif"
      ? extra.type
      : "text";
  const stickerId = type === "sticker" && typeof extra?.stickerId === "string" ? extra.stickerId : "";
  const stickerDataUrl =
    type === "image-sticker" && typeof extra?.stickerDataUrl === "string"
      ? extra.stickerDataUrl
      : "";
  const gifUrl = type === "gif" && typeof extra?.gifUrl === "string" ? extra.gifUrl : "";
  const message = {
    id: nanoid(10),
    clientId,
    name,
    type,
    stickerId,
    stickerDataUrl,
    gifUrl,
    text,
    sentAt: Date.now(),
  };
  room.messages.push(message);
  if (room.messages.length > MAX_MESSAGES) room.messages.shift();

  persist(room);
  return message;
}

export function setPlayback(roomId, clientId, { isPlaying, timestamp }) {
  const room = rooms.get(roomId);
  if (!room) return null;
  if (!room.hostClientIds.has(clientId)) return null;

  room.playbackState = {
    isPlaying: isPlaying ?? room.playbackState.isPlaying,
    timestamp: typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp >= 0
      ? timestamp
      : room.playbackState.timestamp,
    updatedAt: Date.now(),
  };
  persist(room);
  return room;
}

export function isHost(roomId, clientId) {
  const room = rooms.get(roomId);
  return !!room && room.hostClientIds.has(clientId);
}

// ---------------------------------------------------------------------------
// Pomodoro Timer (study rooms only, host only)
// ---------------------------------------------------------------------------

function getStudyRoomAsHost(roomId, clientId) {
  const room = rooms.get(roomId);
  if (!room) return { error: null };
  if (room.roomType !== "study") return { error: "NOT_STUDY_ROOM" };
  if (!room.hostClientIds.has(clientId)) return { error: "NOT_HOST" };
  if (!room.pomodoro) room.pomodoro = freshPomodoroState();
  return { room };
}

function computeRemainingSec(pomodoro, now = Date.now()) {
  if (!pomodoro.isRunning) return pomodoro.remainingSec;
  const elapsedSec = Math.max(0, Math.floor((now - pomodoro.updatedAt) / 1000));
  return Math.max(0, pomodoro.remainingSec - elapsedSec);
}

export function startPomodoro(roomId, clientId) {
  const { room, error } = getStudyRoomAsHost(roomId, clientId);
  if (!room) return error;

  if (!room.pomodoro.isRunning) {
    if (room.pomodoro.remainingSec <= 0) {
      room.pomodoro.remainingSec = room.pomodoro.durationSec;
    }
    room.pomodoro.isRunning = true;
    room.pomodoro.updatedAt = Date.now();
    persist(room);
  }
  return room;
}

export function pausePomodoro(roomId, clientId) {
  const { room, error } = getStudyRoomAsHost(roomId, clientId);
  if (!room) return error;

  const now = Date.now();
  room.pomodoro.remainingSec = computeRemainingSec(room.pomodoro, now);
  room.pomodoro.isRunning = false;
  room.pomodoro.updatedAt = now;
  persist(room);
  return room;
}

export function resetPomodoro(roomId, clientId) {
  const { room, error } = getStudyRoomAsHost(roomId, clientId);
  if (!room) return error;

  room.pomodoro.remainingSec = room.pomodoro.durationSec;
  room.pomodoro.isRunning = false;
  room.pomodoro.updatedAt = Date.now();
  persist(room);
  return room;
}

export function switchPomodoro(roomId, clientId, mode, durationMin) {
  const { room, error } = getStudyRoomAsHost(roomId, clientId);
  if (!room) return error;

  const nextMode = mode === "break" ? "break" : "focus";
  const defaultMin = nextMode === "break" ? 5 : 25;
  const mins =
    typeof durationMin === "number" && Number.isFinite(durationMin) && durationMin > 0
      ? Math.min(180, Math.max(1, durationMin))
      : defaultMin;
  const durationSec = Math.round(mins * 60);

  room.pomodoro = {
    mode: nextMode,
    durationSec,
    remainingSec: durationSec,
    isRunning: false,
    updatedAt: Date.now(),
  };
  persist(room);
  return room;
}
