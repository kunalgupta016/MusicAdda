const YOUTUBE_ID_REGEX =
  /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;

export function extractYoutubeId(url) {
  if (typeof url !== "string") return null;
  const match = url.trim().match(YOUTUBE_ID_REGEX);
  return match ? match[1] : null;
}

const PLAYLIST_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export function extractPlaylistId(input) {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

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
    if (!listId || !PLAYLIST_ID_REGEX.test(listId)) return null;
    if (listId.startsWith("RD")) return null;
    return listId;
  } catch {
    return null;
  }
}
