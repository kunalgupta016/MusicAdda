import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  searchYouTube,
  fetchPlaylistTracks,
  isValidPlaylistId,
} from "../utils/youtube.js";
import { createLogger } from "../utils/logger.js";

const log = createLogger("youtube-routes");
const router = Router();

const searchLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many search requests. Try again in a minute." },
});

const playlistLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many playlist imports. Try again in a minute." },
});

router.get("/search", searchLimiter, async (req, res) => {
  const raw = req.query.q;
  if (typeof raw !== "string") {
    return res.status(400).json({ error: "Search query is required." });
  }
  const q = raw.trim();
  if (!q || q.length > 100) {
    return res
      .status(400)
      .json({ error: "Search query must be between 1 and 100 characters." });
  }

  try {
    const results = await searchYouTube(q);
    res.json({ results });
  } catch (err) {
    log.error(`Search failed for "${q}": ${err.message}`);
    res.status(500).json({ error: "YouTube search failed. Please try again." });
  }
});

router.get("/playlist", playlistLimiter, async (req, res) => {
  const raw = req.query.list;
  const list = typeof raw === "string" ? raw.trim() : "";
  if (!isValidPlaylistId(list)) {
    return res.status(400).json({ error: "Invalid playlist ID." });
  }

  try {
    const tracks = await fetchPlaylistTracks(list);
    res.json({ tracks });
  } catch (err) {
    log.error(`Playlist fetch failed for "${list}": ${err.message}`);
    res
      .status(500)
      .json({ error: "Failed to load playlist. Please try again." });
  }
});

export default router;
