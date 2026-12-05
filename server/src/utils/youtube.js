import ytSearch from "yt-search";
import { createLogger } from "./logger.js";

const log = createLogger("youtube");

const YOUTUBE_ID_REGEX =
  /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const PLAYLIST_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CACHE_MAX_ENTRIES = 200;
const cache = new Map();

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
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

function formatTrack(videoId, title, channel, thumbnail) {
  return {
    videoId,
    title: title || "Untitled",
    channel: channel || "",
    thumbnail: thumbnail || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export function isValidPlaylistId(playlistId) {
  return typeof playlistId === "string" && PLAYLIST_ID_REGEX.test(playlistId.trim());
}

export function extractPlaylistId(input) {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (PLAYLIST_ID_REGEX.test(trimmed) && !trimmed.startsWith("RD")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const isYoutubeHost =
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com" ||
      host === "youtu.be";
    if (!isYoutubeHost) return null;
    const listId = parsed.searchParams.get("list");
    if (!listId || !PLAYLIST_ID_REGEX.test(listId) || listId.startsWith("RD")) return null;
    return listId;
  } catch {
    return null;
  }
}

export function extractYoutubeId(url) {
  if (typeof url !== "string") return null;
  const match = url.trim().match(YOUTUBE_ID_REGEX);
  return match ? match[1] : null;
}

// Uses YouTube's public oEmbed endpoint to fetch title/thumbnail without needing an API key.
export async function fetchYoutubeMeta(videoId) {
  // SECURITY: defence-in-depth — validate videoId is exactly 11 alphanumeric chars
  // to prevent SSRF via a crafted value.
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    log.warn(`Invalid videoId rejected: ${videoId}`);
    return { title: "Untitled", thumbnail: "" };
  }

  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${videoId}`
  )}&format=json`;

  try {
    const res = await fetch(oembedUrl);
    if (!res.ok) throw new Error(`oEmbed request failed: ${res.status}`);
    const data = await res.json();
    return {
      title: data.title ?? "Untitled",
      thumbnail: data.thumbnail_url ?? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    };
  } catch (err) {
    log.warn(`oEmbed fetch failed for ${videoId}: ${err.message}`);
    return {
      title: "Untitled",
      thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    };
  }
}

export async function searchYouTube(query) {
  const trimmed = typeof query === "string" ? query.trim() : "";
  if (!trimmed) return [];

  const cacheKey = `search:${trimmed.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (apiKey) {
    try {
      const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=8&q=${encodeURIComponent(
        trimmed
      )}&key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`YouTube Data API returned ${res.status}`);
      }
      const data = await res.json();
      const results = (data.items || [])
        .map((item) => {
          const videoId = item.id?.videoId;
          if (!VIDEO_ID_REGEX.test(videoId)) return null;
          const thumb =
            item.snippet?.thumbnails?.medium?.url ||
            item.snippet?.thumbnails?.default?.url;
          return formatTrack(
            videoId,
            item.snippet?.title,
            item.snippet?.channelTitle,
            thumb
          );
        })
        .filter(Boolean);

      setCached(cacheKey, results);
      return results;
    } catch (err) {
      log.warn(`YouTube API search failed, falling back to yt-search: ${err.message}`);
    }
  }

  const r = await ytSearch(trimmed);
  const results = (r?.videos || [])
    .slice(0, 8)
    .filter((v) => VIDEO_ID_REGEX.test(v.videoId))
    .map((v) => formatTrack(v.videoId, v.title, v.author?.name, v.thumbnail));

  setCached(cacheKey, results);
  return results;
}

export async function fetchPlaylistTracks(playlistId, limit = 50) {
  const trimmed = typeof playlistId === "string" ? playlistId.trim() : "";
  if (!isValidPlaylistId(trimmed)) {
    log.warn(`Invalid playlistId rejected: ${playlistId}`);
    return [];
  }

  const maxItems = Math.min(50, Math.max(1, limit));
  const cacheKey = `playlist:${trimmed}:${maxItems}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const isUnavailableTitle = (title) =>
    title === "Private video" || title === "Deleted video";

  const apiKey = process.env.YOUTUBE_API_KEY;
  if (apiKey) {
    try {
      const url = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=${maxItems}&playlistId=${encodeURIComponent(
        trimmed
      )}&key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`YouTube Data API returned ${res.status}`);
      }
      const data = await res.json();
      const tracks = (data.items || [])
        .map((item) => {
          const videoId = item.snippet?.resourceId?.videoId;
          const title = item.snippet?.title;
          if (!VIDEO_ID_REGEX.test(videoId) || isUnavailableTitle(title)) return null;
          const thumb =
            item.snippet?.thumbnails?.medium?.url ||
            item.snippet?.thumbnails?.default?.url;
          return formatTrack(
            videoId,
            title,
            item.snippet?.videoOwnerChannelTitle || item.snippet?.channelTitle,
            thumb
          );
        })
        .filter(Boolean);

      setCached(cacheKey, tracks);
      return tracks;
    } catch (err) {
      log.warn(`YouTube API playlist fetch failed, falling back to yt-search: ${err.message}`);
    }
  }

  const list = await ytSearch({ listId: trimmed });
  const tracks = (list?.videos || [])
    .slice(0, maxItems)
    .filter((v) => VIDEO_ID_REGEX.test(v.videoId) && !isUnavailableTitle(v.title))
    .map((v) => formatTrack(v.videoId, v.title, v.author?.name, v.thumbnail));

  setCached(cacheKey, tracks);
  return tracks;
}

const GENRE_KEYWORDS = [
  "lofi", "lo-fi", "bollywood", "bhajan", "punjabi", "indie", "rock", "hip hop",
  "rap", "edm", "chill", "acoustic", "jazz", "classical", "devotional", "sufi",
  "ghazal", "sad", "romantic", "workout", "study", "anime", "gaming", "podcast",
  "coding", "phonk", "retro", "90s", "pop", "synthwave", "instrumental", "qawwali",
];

function normalizeWords(text) {
  if (typeof text !== "string") return [];
  return text
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !["official", "video", "audio", "lyrics", "full", "song", "hd", "4k", "mv", "slowed", "reverb", "remix", "cover", "live", "version"].includes(w));
}

function isSameSongTitle(candidateTitle, currentTitle) {
  const currentWords = normalizeWords(currentTitle);
  const candidateWords = new Set(normalizeWords(candidateTitle));
  if (currentWords.length === 0) return false;
  let matches = 0;
  for (const w of currentWords) {
    if (candidateWords.has(w)) matches += 1;
  }
  return matches / currentWords.length >= 0.6;
}

function buildGenreQuery({ title, channelTitle, tags = [], categoryId }) {
  const combined = `${title} ${tags.join(" ")}`.toLowerCase();
  const matchedGenres = GENRE_KEYWORDS.filter((g) => combined.includes(g));

  // If "Artist - Song Name" format, recommend other songs by the same artist/vibe
  const dashParts = title.split(/\s[-–|]\s/);
  if (dashParts.length >= 2 && dashParts[0].trim().length >= 2 && dashParts[0].trim().length <= 35) {
    const artist = dashParts[0].trim();
    const genreSuffix = matchedGenres[0] ? `${matchedGenres[0]} songs` : "hit songs";
    return `${artist} ${genreSuffix}`;
  }

  // Prefer matched genre/mood keywords + channel or "songs mix"
  if (matchedGenres.length > 0) {
    const isMusic = !categoryId || categoryId === "10";
    return `${matchedGenres.slice(0, 2).join(" ")} ${isMusic ? "songs playlist" : "videos"}`;
  }

  // Use video tags that aren't just the exact song title
  const titleWordSet = new Set(normalizeWords(title));
  const usefulTags = tags
    .filter((t) => {
      const words = normalizeWords(t);
      return words.length > 0 && words.some((w) => !titleWordSet.has(w));
    })
    .slice(0, 2);

  if (usefulTags.length > 0) {
    return `${usefulTags.join(" ")} songs`;
  }

  if (channelTitle && !/vevo|topic|records|music$/i.test(channelTitle)) {
    return `${channelTitle} songs`;
  }

  const core = normalizeWords(title).slice(0, 3).join(" ");
  return core ? `${core} similar songs mix` : "trending music mix";
}

export async function fetchRecommendedVideos(videoId, title = "") {
  if (!VIDEO_ID_REGEX.test(videoId)) return [];

  const cacheKey = `rec:v2:${videoId}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  let resolvedTitle = typeof title === "string" ? title.trim() : "";
  let channelTitle = "";
  let tags = [];
  let categoryId = "";
  const apiKey = process.env.YOUTUBE_API_KEY;

  if (apiKey) {
    try {
      const metaRes = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(
          videoId
        )}&key=${encodeURIComponent(apiKey)}`
      );
      if (metaRes.ok) {
        const metaData = await metaRes.json();
        const snippet = metaData.items?.[0]?.snippet;
        if (snippet) {
          resolvedTitle = resolvedTitle || snippet.title || "";
          channelTitle = snippet.channelTitle || "";
          tags = Array.isArray(snippet.tags) ? snippet.tags : [];
          categoryId = snippet.categoryId || "";
        }
      }
    } catch {
      // Fallback below
    }
  }

  if (!resolvedTitle) {
    const meta = await fetchYoutubeMeta(videoId);
    resolvedTitle = meta.title || "";
  }
  if (!resolvedTitle || resolvedTitle === "Untitled") return [];

  const query = buildGenreQuery({
    title: resolvedTitle,
    channelTitle,
    tags,
    categoryId,
  });

  const searchResults = await searchYouTube(query);
  const recommendations = searchResults
    .filter((item) => item.videoId !== videoId && !isSameSongTitle(item.title, resolvedTitle))
    .slice(0, 6);

  setCached(cacheKey, recommendations);
  return recommendations;
}
