import { useEffect, useRef, useState } from "react";
import { STICKERS, STICKER_MAP } from "../lib/stickers";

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

export default function ChatPanel({ messages, clientId, onSend, onSendSticker, onSendPastedSticker }) {
  const [text, setText] = useState("");
  const [showStickers, setShowStickers] = useState(false);
  const [pasteError, setPasteError] = useState(null);
  const listRef = useRef(null);
  const pickerRef = useRef(null);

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
    setText("");
  }

  function handlePickSticker(stickerId) {
    setPasteError(null);
    onSendSticker?.(stickerId);
    setShowStickers(false);
  }

  async function handlePaste(e) {
    const items = Array.from(e.clipboardData?.items || []);
    const imageItem = items.find((item) => item.type.startsWith("image/"));
    if (!imageItem) return;

    e.preventDefault();
    setPasteError(null);
    const file = imageItem.getAsFile();
    if (!file) return;

    try {
      const dataUrl = await compressPastedSticker(file);
      if (!dataUrl) {
        setPasteError("Sticker image is too large to send.");
        return;
      }
      const res = await onSendPastedSticker?.(dataUrl);
      if (res && !res.ok) {
        setPasteError(res.error || "Couldn't send pasted sticker.");
      }
    } catch {
      setPasteError("Couldn't read pasted sticker.");
    }
  }

  return (
    <div ref={pickerRef} className="board-frame-sm relative flex h-80 flex-col rounded-lg bg-tapri-paper">
      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto p-3">
        {messages.length === 0 && (
          <p className="font-chalk text-sm text-tapri-brown-light">Say something to the adda…</p>
        )}
        {messages.map((m) => {
          const isMe = m.clientId === clientId;
          const sticker = m.type === "sticker" ? STICKER_MAP[m.stickerId] : null;
          const isImageSticker = m.type === "image-sticker" && m.stickerDataUrl;
          return (
            <div key={m.id} className={isMe ? "text-right" : ""}>
              <p className="text-xs text-tapri-brown-light">{isMe ? "You" : m.name}</p>
              {isImageSticker ? (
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
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-heading text-xs font-semibold uppercase tracking-wide text-tapri-brown-light">
              Tapri Stickers
            </span>
            <button
              type="button"
              onClick={() => setShowStickers(false)}
              className="text-xs font-semibold text-tapri-brown-light hover:text-tapri-brown"
            >
              ✕
            </button>
          </div>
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
        </div>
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
            setText(e.target.value);
            if (pasteError) setPasteError(null);
          }}
          onPaste={handlePaste}
          placeholder="Message or paste sticker…"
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
