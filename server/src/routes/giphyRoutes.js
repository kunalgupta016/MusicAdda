import { Router } from "express";
import rateLimit from "express-rate-limit";
import { createLogger } from "../utils/logger.js";

const log = createLogger("giphy");
const router = Router();

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const cache = new Map();
let activeKeyIndex = 0;

function getGiphyKeys() {
  const raw = process.env.GIPHY_API_KEY || "";
  return raw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  if (cache.size >= CACHE_MAX_ENTRIES && !cache.has(key)) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

const giphyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many GIF searches. Slow down a bit." },
});

router.get("/search", giphyLimiter, async (req, res) => {
  const keys = getGiphyKeys();
  if (keys.length === 0) {
    return res.status(503).json({ error: "GIPHY_API_KEY is not configured" });
  }

  const kind = req.query.type === "stickers" ? "stickers" : "gifs";
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
  const cacheKey = `${kind}:${q.toLowerCase()}`;

  const cached = getCached(cacheKey);
  if (cached) {
    return res.json({ results: cached });
  }

  const endpoint = q ? "search" : "trending";
  let lastError = null;

  for (let attempt = 0; attempt < keys.length; attempt++) {
    const idx = (activeKeyIndex + attempt) % keys.length;
    const apiKey = keys[idx];
    try {
      const params = new URLSearchParams({
        api_key: apiKey,
        limit: "18",
        rating: "pg-13",
        ...(q ? { q } : {}),
      });
      const url = `https://api.giphy.com/v1/${kind}/${endpoint}?${params.toString()}`;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`GIPHY API returned ${response.status}`);
      }
      const data = await response.json();
      const results = (data.data || [])
        .map((item) => {
          const previewUrl =
            item.images?.fixed_width_small?.url ||
            item.images?.fixed_height_small?.url ||
            item.images?.downsized?.url;
          const fullUrl =
            item.images?.fixed_height?.url ||
            item.images?.downsized_medium?.url ||
            previewUrl;
          if (!previewUrl || !fullUrl) return null;
          return {
            id: item.id,
            title: item.title || "GIF",
            previewUrl,
            url: fullUrl,
          };
        })
        .filter(Boolean);

      activeKeyIndex = idx;
      setCached(cacheKey, results);
      return res.json({ results });
    } catch (err) {
      lastError = err;
      log.warn(`GIPHY key #${idx + 1} failed (${err.message}), trying next key…`);
    }
  }

  log.warn(`All GIPHY keys failed: ${lastError?.message}`);
  res.status(502).json({ error: "Failed to load GIFs from GIPHY" });
});

export default router;
