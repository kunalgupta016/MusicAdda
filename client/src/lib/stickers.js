export const STICKERS = [
  { id: "chai", emoji: "☕", label: "Chai Time", bg: "bg-tapri-mustard/25 border-tapri-mustard/50" },
  { id: "vibe", emoji: "🔥", label: "Vibe Check", bg: "bg-tapri-terracotta/20 border-tapri-terracotta/40" },
  { id: "headphones", emoji: "🎧", label: "In The Zone", bg: "bg-tapri-brown/10 border-tapri-brown/25" },
  { id: "study", emoji: "📚", label: "Padhai Mode", bg: "bg-tapri-green/15 border-tapri-green/40" },
  { id: "dance", emoji: "💃", label: "Nacho!", bg: "bg-tapri-terracotta/20 border-tapri-terracotta/40" },
  { id: "clap", emoji: "👏", label: "Wah Taj!", bg: "bg-tapri-mustard/25 border-tapri-mustard/50" },
  { id: "sleepy", emoji: "😴", label: "Neend...", bg: "bg-tapri-brown/10 border-tapri-brown/25" },
  { id: "rocket", emoji: "🚀", label: "Let's Go!", bg: "bg-tapri-terracotta/20 border-tapri-terracotta/40" },
  { id: "heart", emoji: "❤️", label: "Dil Se", bg: "bg-tapri-red/15 border-tapri-red/35" },
  { id: "sparkle", emoji: "✨", label: "Mast!", bg: "bg-tapri-mustard/25 border-tapri-mustard/50" },
  { id: "music", emoji: "🎵", label: "Sur Taal", bg: "bg-tapri-green/15 border-tapri-green/40" },
  { id: "chill", emoji: "✌️", label: "Chill Karo", bg: "bg-tapri-brown/10 border-tapri-brown/25" },
];

export const STICKER_MAP = Object.fromEntries(STICKERS.map((s) => [s.id, s]));
