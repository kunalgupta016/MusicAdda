import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createRoom,
  roomExists,
  joinRoom,
  getRoom,
  serializeRoom,
  disconnectSocket,
  addToQueue,
  addPlaylistToQueue,
  voteForTrack,
  nextSong,
  trackEnded,
  isHost,
  kickUser,
  toggleAutoDj,
} from "../src/utils/roomManager.js";

describe("roomManager", () => {
  it("createRoom & roomExists create an 8-char room and report existence", async () => {
    const roomId = await createRoom();
    assert.equal(typeof roomId, "string");
    assert.equal(roomId.length, 8);
    assert.equal(await roomExists(roomId), true);
    assert.equal(await roomExists("nonexistent99"), false);

    const studyId = await createRoom("study");
    assert.equal(getRoom(studyId).roomType, "study");
  });

  it("joinRoom & disconnectSocket manage users and promote next host when host leaves", async () => {
    const roomId = await createRoom();

    await joinRoom(roomId, "client-1", "sock-1", "Alice");
    assert.equal(isHost(roomId, "client-1"), true);

    await joinRoom(roomId, "client-2", "sock-2", "Bob");
    assert.equal(isHost(roomId, "client-2"), false);

    let serialized = serializeRoom(getRoom(roomId));
    assert.equal(serialized.users.length, 2);

    // Mismatched socketId should not disconnect the user
    disconnectSocket(roomId, "client-1", "wrong-sock");
    assert.equal(isHost(roomId, "client-1"), true);

    // Host disconnects -> Bob is promoted to host
    disconnectSocket(roomId, "client-1", "sock-1");
    assert.equal(isHost(roomId, "client-1"), false);
    assert.equal(isHost(roomId, "client-2"), true);

    serialized = serializeRoom(getRoom(roomId));
    assert.equal(serialized.users.length, 1);
    assert.equal(serialized.users[0].clientId, "client-2");
    assert.equal(serialized.users[0].isHost, true);
  });

  it("addToQueue sets currentTrack, queues subsequent tracks, and bumps repeatCount on duplicates", async () => {
    const roomId = await createRoom();
    await joinRoom(roomId, "client-1", "sock-1", "Alice");

    // First track becomes currentTrack
    await addToQueue(roomId, {
      trackId: "vid1",
      title: "Track One",
      thumbnail: "https://example.com/1.jpg",
      addedBy: "Alice",
      addedByClientId: "client-1",
    });

    let room = getRoom(roomId);
    assert.equal(room.currentTrack.trackId, "vid1");
    assert.equal(room.currentTrack.repeatCount, 1);
    assert.equal(room.queue.length, 0);

    // Duplicate of currentTrack bumps repeatCount
    await addToQueue(roomId, {
      trackId: "vid1",
      title: "Track One",
      thumbnail: "https://example.com/1.jpg",
      addedBy: "Alice",
      addedByClientId: "client-1",
    });
    assert.equal(room.currentTrack.repeatCount, 2);
    assert.equal(room.queue.length, 0);

    // Second distinct track goes to queue
    await addToQueue(roomId, {
      trackId: "vid2",
      title: "Track Two",
      thumbnail: "https://example.com/2.jpg",
      addedBy: "Alice",
      addedByClientId: "client-1",
    });
    assert.equal(room.queue.length, 1);
    assert.equal(room.queue[0].repeatCount, 1);

    // Duplicate of queued track bumps its repeatCount
    await addToQueue(roomId, {
      trackId: "vid2",
      title: "Track Two",
      thumbnail: "https://example.com/2.jpg",
      addedBy: "Alice",
      addedByClientId: "client-1",
    });
    assert.equal(room.queue.length, 1);
    assert.equal(room.queue[0].repeatCount, 2);
  });

  it("voteForTrack toggles votes and sorts queue by vote count", async () => {
    const roomId = await createRoom();
    await joinRoom(roomId, "client-1", "sock-1", "Alice");

    await addToQueue(roomId, { trackId: "curr", title: "Current", thumbnail: "", addedBy: "Alice" });
    await addToQueue(roomId, { trackId: "t1", title: "First Queued", thumbnail: "", addedBy: "Alice" });
    await addToQueue(roomId, { trackId: "t2", title: "Second Queued", thumbnail: "", addedBy: "Alice" });

    const room = getRoom(roomId);
    const firstId = room.queue[0].itemId;
    const secondId = room.queue[1].itemId;

    // Vote for the second queued track -> it moves to index 0
    voteForTrack(roomId, secondId, "client-1");
    assert.equal(room.queue[0].itemId, secondId);
    assert.deepEqual(room.queue[0].votes, ["client-1"]);

    // Give first queued track two votes -> it moves back to index 0
    voteForTrack(roomId, firstId, "client-1");
    voteForTrack(roomId, firstId, "client-2");
    assert.equal(room.queue[0].itemId, firstId);
    assert.equal(room.queue[0].votes.length, 2);

    // Toggle vote off
    voteForTrack(roomId, firstId, "client-1");
    assert.deepEqual(room.queue[0].votes, ["client-2"]);
  });

  it("nextSong enforces host permission and advances queue to history", async () => {
    const roomId = await createRoom();
    await joinRoom(roomId, "host-1", "sock-1", "Host");
    await joinRoom(roomId, "guest-1", "sock-2", "Guest");

    await addToQueue(roomId, { trackId: "v1", title: "Song 1", thumbnail: "", addedBy: "Host" });
    await addToQueue(roomId, { trackId: "v2", title: "Song 2", thumbnail: "", addedBy: "Host" });

    // Non-host cannot skip
    assert.equal(nextSong(roomId, "guest-1"), "NOT_HOST");

    // Host skips -> Song 1 moves to history, Song 2 becomes currentTrack
    const room = nextSong(roomId, "host-1");
    assert.equal(room.currentTrack.trackId, "v2");
    assert.equal(room.playbackState.isPlaying, true);
    assert.equal(room.history.length, 1);
    assert.equal(room.history[0].trackId, "v1");
    assert.equal(room.queue.length, 0);

    // Skipping again when queue is empty clears currentTrack
    nextSong(roomId, "host-1");
    assert.equal(room.currentTrack, null);
    assert.equal(room.playbackState.isPlaying, false);
    assert.equal(room.history.length, 2);
  });

  it("trackEnded decrements repeatCount before advancing", async () => {
    const roomId = await createRoom();
    await joinRoom(roomId, "host-1", "sock-1", "Host");

    await addToQueue(roomId, { trackId: "v1", title: "Repeat Song", thumbnail: "", addedBy: "Host" });
    await addToQueue(roomId, { trackId: "v1", title: "Repeat Song", thumbnail: "", addedBy: "Host" });
    await addToQueue(roomId, { trackId: "v2", title: "Next Song", thumbnail: "", addedBy: "Host" });

    const room = getRoom(roomId);
    assert.equal(room.currentTrack.repeatCount, 2);

    trackEnded(roomId);
    assert.equal(room.currentTrack.trackId, "v1");
    assert.equal(room.currentTrack.repeatCount, 1);
    assert.equal(room.history.length, 0);
  });

  it("addPlaylistToQueue batch-adds tracks, skips duplicates, and sets currentTrack", async () => {
    const roomId = await createRoom();
    await joinRoom(roomId, "host-1", "sock-1", "Host");

    const result = await addPlaylistToQueue(
      roomId,
      [
        { videoId: "p1", title: "Track 1", thumbnail: "" },
        { videoId: "p2", title: "Track 2", thumbnail: "" },
        { videoId: "p1", title: "Track 1 Dup", thumbnail: "" },
        { videoId: "p3", title: "Track 3", thumbnail: "" },
      ],
      { addedBy: "Host", addedByClientId: "host-1" }
    );

    assert.equal(result.addedCount, 3);
    assert.equal(result.skippedDuplicates, 1);
    assert.equal(result.room.currentTrack.trackId, "p1");
    assert.equal(result.room.queue.length, 2);
    assert.equal(result.room.queue[0].trackId, "p2");
    assert.equal(result.room.queue[1].trackId, "p3");
  });

  it("enforces room passcode, host kickUser, and toggleAutoDj", async () => {
    const roomId = await createRoom("music", { passcode: "1234" });
    await joinRoom(roomId, "host-1", "sock-1", "Host", "1234");

    assert.equal(await joinRoom(roomId, "guest-1", "sock-2", "Guest", "0000"), "INVALID_PASSCODE");
    const joined = await joinRoom(roomId, "guest-1", "sock-2", "Guest", "1234");
    assert.equal(joined.users.has("guest-1"), true);

    assert.equal(toggleAutoDj(roomId, "guest-1"), "NOT_HOST");
    assert.equal(toggleAutoDj(roomId, "host-1").autoDj, true);

    assert.equal(kickUser(roomId, "guest-1", "host-1"), "NOT_HOST");
    const kicked = kickUser(roomId, "host-1", "guest-1");
    assert.equal(kicked.targetSocketId, "sock-2");
    assert.equal(getRoom(roomId).users.has("guest-1"), false);
  });
});
