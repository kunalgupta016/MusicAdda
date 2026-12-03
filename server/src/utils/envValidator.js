// ---------------------------------------------------------------------------
// Environment Variable Validation
// ---------------------------------------------------------------------------
// Runs once at startup to catch misconfiguration early. Warns on missing
// optional vars, crashes on invalid required vars so the app never runs
// in a silently broken state.
// ---------------------------------------------------------------------------

import { createLogger } from "./logger.js";
const log = createLogger("env");

export function validateEnv() {
  const errors = [];

  // -- PORT (optional, defaults to 4000) --
  if (process.env.PORT) {
    const port = Number(process.env.PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      errors.push(`PORT must be an integer between 1 and 65535 (got "${process.env.PORT}")`);
    }
  }

  // -- CLIENT_ORIGIN (optional, defaults to localhost) --
  if (process.env.CLIENT_ORIGIN) {
    try {
      new URL(process.env.CLIENT_ORIGIN);
    } catch {
      errors.push(`CLIENT_ORIGIN must be a valid URL (got "${process.env.CLIENT_ORIGIN}")`);
    }
  }

  // -- MONGODB_URI (optional, but validated if present) --
  if (process.env.MONGODB_URI) {
    if (!process.env.MONGODB_URI.startsWith("mongodb")) {
      errors.push(`MONGODB_URI must start with "mongodb" (got "${process.env.MONGODB_URI.slice(0, 10)}…")`);
    }
  } else {
    log.warn("MONGODB_URI not set — running without persistence (rooms live in memory only)");
  }

  // -- YOUTUBE_API_KEY (optional, falls back to yt-search) --
  if (!process.env.YOUTUBE_API_KEY) {
    log.info("YOUTUBE_API_KEY not set — YouTube search will fall back to yt-search");
  }

  // -- REDIS_URL (optional, enables Socket.io Redis adapter) --
  if (process.env.REDIS_URL) {
    if (!process.env.REDIS_URL.startsWith("redis://") && !process.env.REDIS_URL.startsWith("rediss://")) {
      errors.push(`REDIS_URL must start with "redis://" or "rediss://" (got "${process.env.REDIS_URL.slice(0, 10)}…")`);
    }
  } else {
    log.info("REDIS_URL not set — running single-instance Socket.io without Redis adapter");
  }

  if (errors.length > 0) {
    for (const msg of errors) log.error(msg);
    log.error("Fix the environment variables above and restart.");
    process.exit(1);
  }

  log.info("Environment variables validated OK");
}
