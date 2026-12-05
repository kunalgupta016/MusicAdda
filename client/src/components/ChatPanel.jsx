import { useCallback, useEffect, useRef, useState } from "react";
import { STICKERS, STICKER_MAP } from "../lib/stickers";

const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:4000";

const TRACK_VIBE_RULES = [
  { keywords: ["lofi", "lo-fi", "study", "chill", "beats", "ambient"], vibe: "lofi chill study" },
  { keywords: ["bhajan", "aarti", "kirtan", "mantra", "shiv", "krishna", "ram", "hanuman", "devotional"], vibe: "peaceful prayer" },
  { keywords: ["party", "dance", "club", "dj", "edm", "punjabi", "remix", "bhangra"], vibe: "dance party" },
  { keywords: ["sad", "breakup", "dard", "judai", "alone", "heartbreak"], vibe: "sad hug" },
  { keywords: ["love", "romantic", "ishq", "pyar", "dil", "mohabbat"], vibe: "love heart" },
  { keywords: ["rock", "metal", "guitar", "punk"], vibe: "rock guitar" },
  { keywords: ["rap", "hip hop", "phonk", "trap", "swag"], vibe: "hip hop swag" },
  { keywords: ["sufi", "ghazal", "acoustic", "unplugged", "classical"], vibe: "music vibe" },
];

function inferVibeFromTrack(track) {
  const title = (track?.title || "").toLowerCase();
  if (!title) return "";
  for (const rule of TRACK_VIBE_RULES) {
    if (rule.keywords.some((kw) => title.includes(kw))) {
      return rule.vibe;
    }
  }
  return "music vibe";
}

function isGifUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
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
    return isKnownGifHost || /\.(gif|webp)$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function extractImgSrcFromHtml(html) {
  if (typeof html !== "string" || !html) return null;
  const match = html.match(/<img[^>]+src=["'](https:\/\/[^"']+)["']/i);
  return match ? match[1] : null;
}

async function detectImageMime(file) {
  if (file.type && file.type.startsWith("image/")) return file.type;
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = String.fromCharCode(...header);
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return "image/webp";
  if (ascii.startsWith("GIF8")) return "image/gif";
  if (header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) {
    return "image/png";
  }
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return "image/jpeg";
  return null;
}

function readFileAsDataUrl(file, overrideMime) {
  return new Promise((resolve, reject) => {
    const blob = overrideMime && file.type !== overrideMime
      ? new Blob([file], { type: overrideMime })
      : file;
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Read failed"));
    reader.readAsDataURL(blob);
  });
}

async function compressPastedSticker(file) {
  const bitmap = await createImageBitmap(file);
  const sizes = [128, 96];
  for (const maxDim of sizes) {
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0, width, height);

    const webp = canvas.toDataURL("image/webp", 0.75);
    if (webp.startsWith("data:image/webp") && webp.length <= 30_000) {
      bitmap.close?.();
      return webp;
    }
    const png = canvas.toDataURL("image/png");
    if (png.length <= 30_000) {
      bitmap.close?.();
      return png;
    }
  }
  bitmap.close?.();
  return null;
}

export default function ChatPanel({
  messages,
  clientId,
  currentTrack,
  typingUsers = [],
  onSend,
  onSendSticker,
  onSendPastedSticker,
  onSendGif,
  onTyping,
}) {
  const [text, setText] = useState("");
  const [showStickers, setShowStickers] = useState(false);
  const [pickerTab, setPickerTab] = useState("tapri"); // tapri | gifs | stickers
  const [giphyQuery, setGiphyQuery] = useState("");
  const [giphyResults, setGiphyResults] = useState([]);
  const [giphyLoading, setGiphyLoading] = useState(false);
  const [giphyError, setGiphyError] = useState(null);
  const [pasteError, setPasteError] = useState(null);
  const listRef = useRef(null);
  const pickerRef = useRef(null);
  const lastTypingEmitRef = useRef(0);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (pickerRef.current && !pickerRef.current.contains(e.target)) {
        setShowStickers(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  function handleSubmit(e) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    onTyping?.(false);
    setText("");
  }

  const fetchGiphy = useCallback(async (tab, query) => {
    if (tab !== "gifs" && tab !== "stickers") return;
    setGiphyLoading(true);
    setGiphyError(null);
    try {
      const params = new URLSearchParams({
        type: tab,
        ...(query.trim() ? { q: query.trim() } : {}),
      });
      const res = await fetch(`${SERVER_URL}/api/giphy/search?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setGiphyError(data?.error || "Failed to load GIPHY");
        setGiphyResults([]);
        return;
      }
      setGiphyResults(data.results || []);
    } catch {
      setGiphyError("Failed to load GIPHY");
      setGiphyResults([]);
    } finally {
      setGiphyLoading(false);
    }
  }, []);

  const trackVibe = inferVibeFromTrack(currentTrack);

  useEffect(() => {
    if (!showStickers || pickerTab === "tapri") return;
    const effectiveQuery = giphyQuery.trim() || trackVibe;
    const timer = setTimeout(() => {
      fetchGiphy(pickerTab, effectiveQuery);
    }, giphyQuery ? 300 : 0);
    return () => clearTimeout(timer);
  }, [showStickers, pickerTab, giphyQuery, trackVibe, fetchGiphy]);

  function handlePickGif(item) {
    setPasteError(null);
    onSendGif?.(item.url, item.title);
    setShowStickers(false);
  }

  function handlePickSticker(stickerId) {
    setPasteError(null);
    onSendSticker?.(stickerId);
    setShowStickers(false);
  }

  async function sendStickerFile(file) {
    setPasteError(null);
    try {
      const mime = await detectImageMime(file);
      if (!mime) {
        setPasteError("Unsupported clipboard file — copy a sticker, GIF, or image.");
        return;
      }

      // Preserve animation for WebP & GIF stickers up to 130 KB
      if ((mime === "image/webp" || mime === "image/gif") && file.size <= 130_000) {
        const rawDataUrl = await readFileAsDataUrl(file, mime);
        if (rawDataUrl.length <= 180_000) {
          const res = await onSendPastedSticker?.(rawDataUrl);
          if (res && !res.ok) setPasteError(res.error || "Couldn't send pasted sticker.");
          return;
        }
      }

      const dataUrl = await compressPastedSticker(file);
      if (!dataUrl) {
        setPasteError("Sticker/GIF image is too large. Try pasting its link instead.");
        return;
      }
      const res = await onSendPastedSticker?.(dataUrl);
      if (res && !res.ok) {
        setPasteError(res.error || "Couldn't send pasted sticker.");
      }
    } catch {
      setPasteError("Couldn't read pasted sticker or GIF.");
    }
  }

  async function handlePaste(e) {
    const html = e.clipboardData?.getData("text/html") || "";
    const plain = e.clipboardData?.getData("text/plain")?.trim() || "";

    // 1. Direct GIF URL pasted as plain text (e.g. Tenor, GIPHY, Discord, .gif)
    if (isGifUrl(plain)) {
      e.preventDefault();
      setPasteError(null);
      const res = await onSendGif?.(plain, "GIF");
      if (res && !res.ok) setPasteError(res.error || "Couldn't send pasted GIF.");
      return;
    }

    // 2. HTML <img> copied from browser ("Copy image" on a GIF in Tenor/GIPHY/Google)
    const htmlSrc = extractImgSrcFromHtml(html);
    if (htmlSrc && isGifUrl(htmlSrc)) {
      e.preventDefault();
      setPasteError(null);
      const res = await onSendGif?.(htmlSrc, "GIF");
      if (res && !res.ok) setPasteError(res.error || "Couldn't send pasted GIF.");
      return;
    }

    // 3. Binary image / WebP / GIF from clipboard (check both files & items, including octet-stream)
    const files = Array.from(e.clipboardData?.files || []);
    if (files.length > 0) {
      e.preventDefault();
      await sendStickerFile(files[0]);
      return;
    }

    const items = Array.from(e.clipboardData?.items || []);
    const fileItem = items.find((item) => item.kind === "file");
    if (!fileItem) return;

    const file = fileItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    await sendStickerFile(file);
  }

  async function handleDrop(e) {
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length === 0) return;
    e.preventDefault();
    await sendStickerFile(files[0]);
  }

  return (
    <div
      ref={pickerRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      className="board-frame-sm relative flex h-80 flex-col rounded-lg bg-tapri-paper"
    >
      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto p-3">
        {messages.length === 0 && (
          <p className="font-chalk text-sm text-tapri-brown-light">Say something to the adda…</p>
        )}
        {messages.map((m) => {
          const isMe = m.clientId === clientId;
          const sticker = m.type === "sticker" ? STICKER_MAP[m.stickerId] : null;
          const isImageSticker = m.type === "image-sticker" && m.stickerDataUrl;
          const isGif = m.type === "gif" && m.gifUrl;
          return (
            <div key={m.id} className={isMe ? "text-right" : ""}>
              <p className="text-xs text-tapri-brown-light">{isMe ? "You" : m.name}</p>
              {isGif ? (
                <img
                  src={m.gifUrl}
                  alt={m.text || "GIF"}
                  loading="lazy"
                  className="inline-block max-h-36 max-w-[200px] rounded-xl object-contain"
                />
              ) : isImageSticker ? (
                <img
                  src={m.stickerDataUrl}
                  alt="Sticker"
                  className="inline-block h-24 w-24 rounded-xl object-contain"
                />
              ) : sticker ? (
                <div
                  className={`inline-flex flex-col items-center rounded-2xl border-2 px-3.5 py-2 shadow-sm ${sticker.bg}`}
                >
                  <span className="text-4xl leading-none">{sticker.emoji}</span>
                  <span className="mt-1 font-heading text-[11px] font-bold text-tapri-brown">
                    {sticker.label}
                  </span>
                </div>
              ) : (
                <p
                  className={`inline-block max-w-[90%] break-words rounded-lg px-2 py-1 text-sm ${
                    isMe
                      ? "bg-tapri-terracotta text-tapri-cream"
                      : "bg-tapri-cream text-tapri-brown"
                  }`}
                >
                  {m.text}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {showStickers && (
        <div className="board-frame-sm absolute bottom-14 left-2 right-2 z-20 rounded-xl bg-tapri-cream p-2.5 shadow-lg">
          <div className="mb-2 flex items-center justify-between gap-1">
            <div className="flex gap-1">
              {[
                { id: "tapri", label: "Tapri" },
                { id: "gifs", label: "GIFs" },
                { id: "stickers", label: "Stickers" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPickerTab(tab.id)}
                  className={`rounded-full px-2.5 py-0.5 font-heading text-xs font-semibold ${
                    pickerTab === tab.id
                      ? "bg-tapri-terracotta text-tapri-cream"
                      : "bg-tapri-paper text-tapri-brown-light hover:text-tapri-brown"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowStickers(false)}
              className="text-xs font-semibold text-tapri-brown-light hover:text-tapri-brown"
            >
              ✕
            </button>
          </div>

          {pickerTab === "tapri" ? (
            <div className="grid grid-cols-4 gap-1.5">
              {STICKERS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handlePickSticker(s.id)}
                  className={`flex flex-col items-center rounded-lg border px-1.5 py-2 transition-transform hover:scale-105 ${s.bg}`}
                >
                  <span className="text-2xl leading-none">{s.emoji}</span>
                  <span className="mt-1 truncate text-[10px] font-semibold text-tapri-brown">
                    {s.label}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div>
              <input
                type="text"
                value={giphyQuery}
                onChange={(e) => setGiphyQuery(e.target.value)}
                placeholder={`Search GIPHY ${pickerTab}…`}
                maxLength={80}
                className="mb-1.5 w-full rounded-lg border border-tapri-brown/20 bg-tapri-paper px-2.5 py-1 text-xs text-tapri-brown placeholder-tapri-brown-light/60 focus:outline-none"
              />
              {!giphyQuery.trim() && trackVibe && (
                <p className="mb-1.5 font-chalk text-[11px] text-tapri-terracotta-dark">
                  🎵 Suggested for song vibe: <span className="font-semibold">{trackVibe}</span>
                </p>
              )}
              {giphyLoading ? (
                <p className="py-6 text-center font-chalk text-xs text-tapri-brown-light">
                  Loading from GIPHY…
                </p>
              ) : giphyError ? (
                <p className="py-4 text-center text-xs text-tapri-red">{giphyError}</p>
              ) : giphyResults.length === 0 ? (
                <p className="py-6 text-center font-chalk text-xs text-tapri-brown-light">
                  No results found.
                </p>
              ) : (
                <div className="grid max-h-48 grid-cols-3 gap-1.5 overflow-y-auto">
                  {giphyResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handlePickGif(item)}
                      className="overflow-hidden rounded-lg bg-tapri-paper p-0.5 hover:ring-2 hover:ring-tapri-terracotta"
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.title}
                        loading="lazy"
                        className="h-16 w-full rounded object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-1 text-right text-[10px] text-tapri-brown-light/70">
                Powered by GIPHY
              </p>
            </div>
          )}
        </div>
      )}

      {typingUsers.length > 0 && (
        <p className="border-t border-tapri-brown/10 px-3 py-1 font-chalk text-[11px] text-tapri-brown-light">
          {typingUsers.length === 1
            ? `${typingUsers[0].name} is typing…`
            : `${typingUsers.map((u) => u.name).slice(0, 2).join(", ")} ${
                typingUsers.length > 2 ? `& ${typingUsers.length - 2} more ` : ""
              }are typing…`}
        </p>
      )}

      {pasteError && (
        <p className="border-t border-tapri-brown/15 px-3 py-1 text-xs text-tapri-red">
          {pasteError}
        </p>
      )}

      <form onSubmit={handleSubmit} className="flex gap-1.5 border-t-2 border-tapri-brown p-2">
        <button
          type="button"
          onClick={() => setShowStickers((prev) => !prev)}
          title="Send a sticker"
          aria-label="Toggle stickers"
          className={`tapri-btn flex-shrink-0 rounded-lg px-2.5 py-1.5 text-base leading-none ${
            showStickers
              ? "bg-tapri-terracotta text-tapri-cream"
              : "bg-tapri-cream text-tapri-brown hover:bg-tapri-mustard/30"
          }`}
        >
          😊
        </button>
        <input
          type="text"
          value={text}
          onChange={(e) => {
            const nextVal = e.target.value;
            setText(nextVal);
            if (pasteError) setPasteError(null);
            if (!nextVal.trim()) {
              onTyping?.(false);
            } else if (Date.now() - lastTypingEmitRef.current > 1500) {
              lastTypingEmitRef.current = Date.now();
              onTyping?.(true);
            }
          }}
          onBlur={() => onTyping?.(false)}
          onPaste={handlePaste}
          placeholder="Message or paste sticker / GIF…"
          maxLength={500}
          className="min-w-0 flex-1 rounded-lg bg-tapri-cream px-2 py-1.5 text-sm text-tapri-brown placeholder-tapri-brown-light/60 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          className="tapri-btn flex-shrink-0 rounded-lg bg-tapri-mustard px-3 py-1.5 text-sm font-heading font-semibold text-tapri-brown hover:bg-tapri-mustard-dark disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </div>
  );
}
