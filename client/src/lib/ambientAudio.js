// ---------------------------------------------------------------------------
// Procedural Ambient Soundscapes (Web Audio API — zero external assets)
// ---------------------------------------------------------------------------

export const AMBIENT_SOUNDS = [
  { id: "none", label: "None", icon: "🔇" },
  { id: "forest", label: "Forest", icon: "🌲" },
  { id: "water", label: "Water", icon: "💧" },
  { id: "rain", label: "Rain", icon: "🌧️" },
  { id: "fire", label: "Campfire", icon: "🔥" },
];

function createNoiseBuffer(ctx, type = "pink", durationSec = 4) {
  const sampleRate = ctx.sampleRate;
  const length = sampleRate * durationSec;
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const output = buffer.getChannelData(0);

  if (type === "brown") {
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      output[i] = lastOut * 3.2;
    }
  } else {
    // Voss-McCartney / Paul Kellet pink noise approximation
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
    }
  }

  return buffer;
}

export function createAmbientPlayer() {
  let ctx = null;
  let masterGain = null;
  let cleanupNodes = [];
  let timers = [];
  let currentSound = "none";
  let currentVolume = 0.35;

  function clearActiveGraph() {
    for (const id of timers) clearTimeout(id);
    timers = [];
    for (const node of cleanupNodes) {
      try {
        node.stop?.();
      } catch {
        // Ignore already-stopped nodes
      }
      try {
        node.disconnect?.();
      } catch {
        // Ignore disconnect errors
      }
    }
    cleanupNodes = [];
  }

  function ensureContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(currentVolume, ctx.currentTime);
      masterGain.connect(ctx.destination);
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function startNoiseLayer({ type, filterType, frequency, q = 1, gainValue = 0.5, lfoFreq, lfoDepth }) {
    const source = ctx.createBufferSource();
    source.buffer = createNoiseBuffer(ctx, type, 4);
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = frequency;
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.value = gainValue;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    source.start();
    cleanupNodes.push(source, filter, gain);

    if (lfoFreq && lfoDepth) {
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = "sine";
      lfo.frequency.value = lfoFreq;
      lfoGain.gain.value = lfoDepth;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      cleanupNodes.push(lfo, lfoGain);
    }
  }

  function scheduleBirdChirps() {
    if (!ctx || currentSound !== "forest") return;
    const delay = 2200 + Math.random() * 4500;
    const id = setTimeout(() => {
      if (!ctx || currentSound !== "forest") return;
      const now = ctx.currentTime;
      const baseFreq = 2100 + Math.random() * 1400;
      const chirps = Math.random() > 0.45 ? 2 : 1;

      for (let i = 0; i < chirps; i++) {
        const start = now + i * 0.14;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(baseFreq, start);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.25, start + 0.06);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.95, start + 0.11);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.035, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);

        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(start);
        osc.stop(start + 0.13);
      }
      scheduleBirdChirps();
    }, delay);
    timers.push(id);
  }

  function scheduleFireCrackles() {
    if (!ctx || currentSound !== "fire") return;
    const delay = 180 + Math.random() * 750;
    const id = setTimeout(() => {
      if (!ctx || currentSound !== "fire") return;
      const now = ctx.currentTime;
      const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.03), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (data.length * 0.25));
      }

      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1200 + Math.random() * 1800;

      const gain = ctx.createGain();
      gain.gain.value = 0.08 + Math.random() * 0.12;

      src.connect(hp);
      hp.connect(gain);
      gain.connect(masterGain);
      src.start(now);
      scheduleFireCrackles();
    }, delay);
    timers.push(id);
  }

  function start(soundId) {
    if (soundId === "none") {
      stop();
      return;
    }
    if (currentSound === soundId && cleanupNodes.length > 0) return;

    clearActiveGraph();
    currentSound = soundId;
    if (!ensureContext()) return;

    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setValueAtTime(0.001, ctx.currentTime);
    masterGain.gain.linearRampToValueAtTime(currentVolume, ctx.currentTime + 0.6);

    if (soundId === "forest") {
      // Gentle rustling leaves in the wind + occasional birds
      startNoiseLayer({
        type: "pink",
        filterType: "bandpass",
        frequency: 650,
        q: 0.7,
        gainValue: 0.45,
        lfoFreq: 0.12,
        lfoDepth: 280,
      });
      scheduleBirdChirps();
    } else if (soundId === "water") {
      // Flowing river / stream
      startNoiseLayer({
        type: "pink",
        filterType: "bandpass",
        frequency: 950,
        q: 0.9,
        gainValue: 0.55,
        lfoFreq: 0.25,
        lfoDepth: 320,
      });
      startNoiseLayer({
        type: "brown",
        filterType: "lowpass",
        frequency: 360,
        q: 0.7,
        gainValue: 0.45,
      });
    } else if (soundId === "rain") {
      // Steady soft rainfall
      startNoiseLayer({
        type: "pink",
        filterType: "lowpass",
        frequency: 2400,
        q: 0.5,
        gainValue: 0.65,
      });
    } else if (soundId === "fire") {
      // Warm campfire rumble + crackles
      startNoiseLayer({
        type: "brown",
        filterType: "lowpass",
        frequency: 280,
        q: 0.8,
        gainValue: 0.75,
      });
      scheduleFireCrackles();
    }
  }

  function stop() {
    currentSound = "none";
    clearActiveGraph();
  }

  function setVolume(vol) {
    currentVolume = Math.max(0, Math.min(1, vol));
    if (ctx && masterGain) {
      masterGain.gain.setTargetAtTime(currentVolume, ctx.currentTime, 0.08);
    }
  }

  function destroy() {
    stop();
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
      masterGain = null;
    }
  }

  return { start, stop, setVolume, destroy };
}
