import mongoose from "mongoose";

const QueueItemSchema = new mongoose.Schema(
  {
    itemId: { type: String, required: true },
    source: { type: String, enum: ["youtube"], default: "youtube" },
    trackId: { type: String, required: true },
    title: { type: String, default: "Untitled" },
    thumbnail: { type: String, default: "" },
    addedBy: { type: String, default: "Unknown" },
    // SECURITY: Track which clientId added the track so permission checks
    // for removal can verify ownership (not just the display name).
    addedByClientId: { type: String, default: "" },
    addedAt: { type: Date, default: Date.now },
    votes: { type: [String], default: [] },
    repeatCount: { type: Number, default: 1 },
  },
  { _id: false }
);

const HistoryItemSchema = new mongoose.Schema(
  {
    itemId: { type: String, required: true },
    source: { type: String, enum: ["youtube"], default: "youtube" },
    trackId: { type: String, required: true },
    title: { type: String, default: "Untitled" },
    thumbnail: { type: String, default: "" },
    addedBy: { type: String, default: "Unknown" },
    addedAt: { type: Date, default: Date.now },
    playedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const NoteSchema = new mongoose.Schema(
  {
    noteId: { type: String, required: true },
    fileId: { type: mongoose.Schema.Types.ObjectId, required: true }, // GridFS file _id
    filename: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    uploadedBy: { type: String, default: "Unknown" },
    uploadedByClientId: { type: String, default: "" },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const MessageSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    clientId: { type: String, required: true },
    name: { type: String, default: "Unknown" },
    type: { type: String, enum: ["text", "sticker", "image-sticker", "gif"], default: "text" },
    stickerId: { type: String, default: "" },
    stickerDataUrl: { type: String, default: "" },
    gifUrl: { type: String, default: "" },
    text: { type: String, required: true },
    sentAt: { type: Number, required: true },
  },
  { _id: false }
);

const PlaybackStateSchema = new mongoose.Schema(
  {
    isPlaying: { type: Boolean, default: false },
    timestamp: { type: Number, default: 0 },
    updatedAt: { type: Number, default: () => Date.now() },
  },
  { _id: false }
);

const PomodoroSchema = new mongoose.Schema(
  {
    mode: { type: String, enum: ["focus", "break"], default: "focus" },
    durationSec: { type: Number, default: 1500 },
    remainingSec: { type: Number, default: 1500 },
    isRunning: { type: Boolean, default: false },
    updatedAt: { type: Number, default: () => Date.now() },
  },
  { _id: false }
);

const RoomSchema = new mongoose.Schema({
  roomId: { type: String, required: true, unique: true, index: true },
  roomType: { type: String, enum: ["music", "study"], default: "music" },
  isPublic: { type: Boolean, default: false },
  roomName: { type: String, default: "" },
  passcode: { type: String, default: "" },
  autoDj: { type: Boolean, default: false },
  hostClientIds: { type: [String], default: [] },
  queue: { type: [QueueItemSchema], default: [] },
  currentTrack: { type: QueueItemSchema, default: null },
  playbackState: { type: PlaybackStateSchema, default: () => ({}) },
  pomodoro: { type: PomodoroSchema, default: () => ({}) },
  history: { type: [HistoryItemSchema], default: [] },
  messages: { type: [MessageSchema], default: [] },
  notes: { type: [NoteSchema], default: [] }, // study rooms only — shared PDFs
  createdAt: { type: Date, default: Date.now },
  lastActiveAt: { type: Date, default: Date.now },
});

export default mongoose.model("Room", RoomSchema);
