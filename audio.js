/**
 * Web Audio engine for Skeeter Sniper.
 * Folder-based audio pools (auto-discovered via directory listing AND manifest.json):
 *   - audio/buzz/  (buzz1.mp3 ALWAYS plays first on game/level start with exact spike sync!)
 *   - audio/hit/   (random clip on every successful hit; non-repeating shuffle bag)
 *   - audio/miss/  (random clip on 2 or 3 continuous misses; non-repeating shuffle bag)
 *   - audio/shoot/ (random clip on every shot; falls back to cartoon pop/pew if empty)
 */
const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|webm|aac|flac)$/i;

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = false;
    this.noiseBuffer = null;

    this.manifestUrl = "audio/manifest.json";
    this.fallbackBuzzUrl = "mosquito-taunt.mp3";
    this.firstBuzzUrl = "audio/buzz/buzz1.mp3";

    // URL pools discovered per folder
    this.pools = {
      buzz: [],
      hit: [],
      miss: [],
      shoot: [],
    };
    // Decoded AudioBuffer cache keyed by URL
    this.bufferCache = new Map();
    this.metaCache = new Map();
    // Shuffle bags so clips don't repeat consecutively
    this.bags = {
      buzz: [],
      hit: [],
      miss: [],
      shoot: [],
    };
    this.lastPicked = {
      buzz: null,
      hit: null,
      miss: null,
      shoot: null,
    };

    this.initPromise = null;
    this.initialized = false;

    // Optional single-file manual upload override from the HUD button
    this.customBuffer = null;
    this.customMeta = null;
    this.customName = null;

    // Active single-encounter buzz playback
    this.activeSource = null;
    this.activePanner = null;
    this.activeGain = null;
    this.activeAudioEl = null;
    this.activeSynth = null;
    this.activeStartTime = 0;
    this.activeDuration = 2.6;
    this.activePeakTime = 1.3;
    this.activeMode = "none"; // "buffer" | "element" | "synth" | "none"
    this.onEndedCallback = null;
    this.activeEnded = true;
    this.synthEndTimer = null;

    // Active miss-streak audio (so Stop can silence it cleanly)
    this.activeMissSource = null;
    // Admin toggle for the synthesized default shoot pew/pop sound
    this.builtinShootEnabled = true;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.9;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this._createNoiseBuffer(0.6);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (!this.initialized && !this.initPromise) {
      this.initFolders();
    }
    return true;
  }

  _createNoiseBuffer(seconds) {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /**
   * Computes duration, normalized RMS envelope, and the main Doppler spike time.
   */
  _analyzeBuffer(buffer) {
    const duration = buffer.duration;
    const channels = buffer.numberOfChannels;
    const sr = buffer.sampleRate;
    const winSamples = Math.max(256, Math.floor(sr * 0.04)); // 40ms window
    const numWins = Math.max(1, Math.floor(buffer.length / winSamples));
    const rms = new Float32Array(numWins);

    let maxRms = 0;
    for (let w = 0; w < numWins; w++) {
      const start = w * winSamples;
      const end = Math.min(buffer.length, start + winSamples);
      let sumSq = 0;
      let count = 0;
      for (let c = 0; c < channels; c++) {
        const data = buffer.getChannelData(c);
        for (let i = start; i < end; i++) {
          sumSq += data[i] * data[i];
        }
        count += end - start;
      }
      const val = count > 0 ? Math.sqrt(sumSq / count) : 0;
      rms[w] = val;
      if (val > maxRms) maxRms = val;
    }

    const smooth = new Float32Array(numWins);
    const halfSpan = 3; // ~280ms smoothing window
    for (let w = 0; w < numWins; w++) {
      let total = 0;
      let cnt = 0;
      for (let k = Math.max(0, w - halfSpan); k <= Math.min(numWins - 1, w + halfSpan); k++) {
        total += rms[k];
        cnt++;
      }
      smooth[w] = maxRms > 0 ? total / cnt / maxRms : 0;
    }

    const lo = Math.floor(numWins * 0.18);
    const hi = Math.max(lo + 1, Math.ceil(numWins * 0.82));
    let peakIdx = Math.floor(numWins * 0.5);
    let peakVal = -1;
    for (let w = lo; w < hi; w++) {
      if (smooth[w] > peakVal) {
        peakVal = smooth[w];
        peakIdx = w;
      }
    }

    let peakTime = ((peakIdx + 0.5) * winSamples) / sr;
    peakTime = Math.max(duration * 0.3, Math.min(duration * 0.72, peakTime));

    return {
      duration,
      peakTime,
      envelope: smooth,
      winSec: winSamples / sr,
    };
  }

  /**
   * Attempts to read an HTML directory listing (e.g. Python http.server) for audio files.
   */
  async _scanFolderListing(folderPath) {
    try {
      const resp = await fetch(`${folderPath}/`, { cache: "no-cache" });
      if (!resp.ok) return [];
      const ct = resp.headers.get("content-type") || "";
      if (!ct.includes("html")) return [];
      const html = await resp.text();
      const doc = new DOMParser().parseFromString(html, "text/html");
      const found = [];
      for (const a of doc.querySelectorAll("a[href]")) {
        const href = a.getAttribute("href") || "";
        if (!href || href.startsWith("?") || href.startsWith("../") || href.endsWith("/")) continue;
        let clean = href.split("?")[0].split("#")[0];
        try { clean = decodeURIComponent(clean); } catch (_) {}
        if (!AUDIO_EXT_RE.test(clean)) continue;
        // Handle both relative filename ("buzz2.mp3") and rooted path ("/audio/buzz/buzz2.mp3")
        const fileName = clean.split("/").pop();
        if (fileName) found.push(`${folderPath}/${fileName}`);
      }
      return found;
    } catch (_) {
      return [];
    }
  }

  async _loadBuffer(url, analyze = false) {
    if (this.bufferCache.has(url)) {
      return {
        buffer: this.bufferCache.get(url),
        meta: this.metaCache.get(url) || null,
      };
    }
    if (!this.ctx) this.unlock();
    if (!this.ctx) return null;
    try {
      let arr;
      if (url.startsWith("local://")) {
        const clipMap = window.GoonAPI?.getLocalAudioClipMap ? await window.GoonAPI.getLocalAudioClipMap() : {};
        const dataUrl = clipMap[url];
        if (!dataUrl) return null;
        const binResp = await fetch(dataUrl);
        arr = await binResp.arrayBuffer();
      } else {
        const resp = await fetch(url, { cache: "no-cache" });
        if (!resp.ok) return null;
        arr = await resp.arrayBuffer();
      }
      const decoded = await this.ctx.decodeAudioData(arr.slice(0));
      this.bufferCache.set(url, decoded);
      let meta = null;
      if (analyze) {
        meta = this._analyzeBuffer(decoded);
        this.metaCache.set(url, meta);
      }
      return { buffer: decoded, meta };
    } catch (err) {
      console.warn(`Could not load audio ${url}:`, err);
      return null;
    }
  }

  /**
   * Discovers audio files from audio/manifest.json + auto-scans audio/{buzz,hit,miss,shoot}/.
   */
  async initFolders() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const sets = {
        buzz: new Set(),
        hit: new Set(),
        miss: new Set(),
        shoot: new Set(),
      };

      // 1. Load live server audio pools from /api/config (includes state packs & disabled default filters!)
      let loadedFromServer = false;
      if (window.GoonAPI?.request) {
        try {
          const cfgData = await window.GoonAPI.request("/api/config", { method: "GET" });
          const srvAudio = cfgData && cfgData.audio;
          if (srvAudio && typeof srvAudio === "object") {
            loadedFromServer = true;
            this.builtinShootEnabled = srvAudio.builtinShootEnabled !== false;
            if (srvAudio.buzzFirst && typeof srvAudio.buzzFirst === "string") {
              this.firstBuzzUrl = srvAudio.buzzFirst;
            }
            for (const key of ["buzz", "hit", "miss", "shoot"]) {
              if (Array.isArray(srvAudio[key])) {
                for (const item of srvAudio[key]) {
                  if (typeof item === "string" && item.trim()) sets[key].add(item.trim());
                }
              }
            }
          }
        } catch (_) {}
      }

      // 2. Fallback to static manifest.json only when server /api/config did not supply pools
      if (!loadedFromServer) {
        try {
          const resp = await fetch(this.manifestUrl, { cache: "no-cache" });
          if (resp.ok) {
            const manifest = await resp.json();
            if (manifest.buzzFirst && typeof manifest.buzzFirst === "string") {
              this.firstBuzzUrl = manifest.buzzFirst;
              sets.buzz.add(manifest.buzzFirst);
            }
            for (const key of ["buzz", "hit", "miss", "shoot"]) {
              if (Array.isArray(manifest[key])) {
                for (const item of manifest[key]) {
                  if (typeof item === "string" && item.trim()) sets[key].add(item.trim());
                }
              }
            }
          }
        } catch (_) {
          // Fine if manifest missing or file://
        }
      }

      // 2. Include any browser-saved local:// clips uploaded in static/Vercel mode
      if (window.GoonAPI?.getLocalAudioClipMap) {
        try {
          const clipMap = await window.GoonAPI.getLocalAudioClipMap();
          for (const keyUrl of Object.keys(clipMap)) {
            const cat = keyUrl.slice("local://".length).split("/")[0];
            if (sets[cat]) sets[cat].add(keyUrl);
          }
        } catch (_) {}
      }

      // 3. Auto-scan folders only when server /api/config wasn't available
      const folderKeys = ["buzz", "hit", "miss", "shoot"];
      if (!loadedFromServer && !window.GoonAPI?.isStaticMode?.()) {
        await Promise.all(
          folderKeys.map(async (key) => {
            const discovered = await this._scanFolderListing(`audio/${key}`);
            for (const url of discovered) sets[key].add(url);
          })
        );
      }

      // Ensure buzz1.mp3 is always included first if available
      if (sets.buzz.size === 0) {
        sets.buzz.add(this.firstBuzzUrl);
      }

      for (const key of folderKeys) {
        this.pools[key] = Array.from(sets[key]).sort();
      }

      // Pre-decode buzz1.mp3 (exact spike timing) + warm small SFX pools in background
      await this._loadBuffer(this.firstBuzzUrl, true).catch(() => {});
      if (!this.bufferCache.has(this.firstBuzzUrl)) {
        await this._loadBuffer(this.fallbackBuzzUrl, true).catch(() => {});
      }

      // Preload other buzz, hit, miss, shoot clips non-blockingly
      for (const url of this.pools.buzz) {
        if (url !== this.firstBuzzUrl) this._loadBuffer(url, true);
      }
      for (const key of ["hit", "miss", "shoot"]) {
        for (const url of this.pools[key]) {
          this._loadBuffer(url, false);
        }
      }

      this.initialized = true;
      return this.getPoolCounts();
    })();
    return this.initPromise;
  }

  getPoolCounts() {
    return {
      buzz: this.pools.buzz.length,
      hit: this.pools.hit.length,
      miss: this.pools.miss.length,
      shoot: this.pools.shoot.length,
    };
  }

  /**
   * Re-scans audio pools after admin uploads/deletes clips (clears stale shuffle bags).
   */
  async reloadFolders() {
    this.initialized = false;
    this.initPromise = null;
    this.bags = { buzz: [], hit: [], miss: [], shoot: [] };
    this.lastPicked = { buzz: null, hit: null, miss: null, shoot: null };
    this.bufferCache.clear();
    this.metaCache.clear();
    return this.initFolders();
  }

  /**
   * Picks a random URL from a folder pool without repeating the previous clip
   * when there are 2+ files in that folder.
   */
  _pickFromPool(key) {
    const pool = this.pools[key];
    if (!pool || pool.length === 0) return null;
    if (pool.length === 1) {
      this.lastPicked[key] = pool[0];
      return pool[0];
    }

    if (!this.bags[key] || this.bags[key].length === 0) {
      // Fisher-Yates shuffle
      const bag = pool.slice();
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = bag[i];
        bag[i] = bag[j];
        bag[j] = tmp;
      }
      // Avoid immediate repeat across bag boundary
      if (bag[bag.length - 1] === this.lastPicked[key]) {
        const tmp = bag[0];
        bag[0] = bag[bag.length - 1];
        bag[bag.length - 1] = tmp;
      }
      this.bags[key] = bag;
    }

    const picked = this.bags[key].pop();
    this.lastPicked[key] = picked;
    return picked;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime, 0.02);
    }
    if (this.activeAudioEl) {
      this.activeAudioEl.muted = this.muted;
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  async loadCustomTaunt(file) {
    this.unlock();
    if (!this.ctx) {
      throw new Error("Web Audio is not supported in this browser.");
    }
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    this.stopMosquitoTaunt();
    this.customBuffer = decoded;
    this.customMeta = this._analyzeBuffer(decoded);
    this.customName = file.name;
    return { name: file.name, meta: this.customMeta };
  }

  clearCustomTaunt() {
    this.stopMosquitoTaunt();
    this.customBuffer = null;
    this.customMeta = null;
    this.customName = null;
  }

  /**
   * Plays ONE mosquito buzz clip from start (no looping) for a single flyby encounter.
   * When `useFirstBuzz` is true, ALWAYS uses buzz1.mp3 (or manual HUD override if set).
   */
  async playSingleTaunt({ fromLeft = true, useFirstBuzz = false, onEnded = null } = {}) {
    this.stopMosquitoTaunt();
    this.unlock();

    this.onEndedCallback = onEnded;
    this.activeEnded = false;

    const startPan = fromLeft ? -0.85 : 0.85;

    if (!this.initialized) {
      await this.initFolders();
    }

    let buffer = null;
    let meta = null;

    if (this.customBuffer && this.customMeta) {
      buffer = this.customBuffer;
      meta = this.customMeta;
    } else {
      let chosenUrl = useFirstBuzz ? this.firstBuzzUrl : this._pickFromPool("buzz");
      if (!chosenUrl) chosenUrl = this.firstBuzzUrl;

      let loaded = await this._loadBuffer(chosenUrl, true);
      if (!loaded) {
        loaded = await this._loadBuffer(this.fallbackBuzzUrl, true);
      }
      if (loaded) {
        buffer = loaded.buffer;
        meta = loaded.meta;
        if (useFirstBuzz) {
          this.lastPicked.buzz = chosenUrl;
        }
      }
    }

    if (buffer && meta && this.ctx) {
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = false;

        const gain = this.ctx.createGain();
        gain.gain.value = 0.95;

        let panner = null;
        if (typeof this.ctx.createStereoPanner === "function") {
          panner = this.ctx.createStereoPanner();
          panner.pan.value = startPan;
          src.connect(panner);
          panner.connect(gain);
        } else {
          src.connect(gain);
        }
        gain.connect(this.masterGain);

        this.activeSource = src;
        this.activePanner = panner;
        this.activeGain = gain;
        this.activeMeta = meta;
        this.activeStartTime = this.ctx.currentTime;
        this.activeDuration = meta.duration;
        this.activePeakTime = meta.peakTime;
        this.activeMode = "buffer";

        src.onended = () => {
          if (this.activeSource === src) {
            this._finishActiveTaunt();
          }
        };

        src.start(0);
        return {
          duration: meta.duration,
          peakTime: meta.peakTime,
          mode: "buffer",
        };
      } catch (err) {
        console.warn("Buffer playback error, falling back to synth:", err);
        this._clearActiveNodes();
      }
    }

    // Fallback: HTMLAudioElement for direct file:// opening
    try {
      const el = new Audio(this.firstBuzzUrl);
      el.muted = this.muted;
      el.volume = 0.9;
      el.preload = "auto";
      this.activeAudioEl = el;
      this.activeMode = "element";

      const duration = await new Promise((resolve) => {
        if (Number.isFinite(el.duration) && el.duration > 0.2) {
          resolve(el.duration);
          return;
        }
        const done = () => resolve(Number.isFinite(el.duration) && el.duration > 0.2 ? el.duration : 2.6);
        el.addEventListener("loadedmetadata", done, { once: true });
        el.addEventListener("error", () => resolve(0), { once: true });
        window.setTimeout(done, 450);
      });

      if (duration > 0.2) {
        this.activeDuration = duration;
        this.activePeakTime = duration * 0.5;
        this.activeStartTime = performance.now() / 1000;
        el.onended = () => {
          if (this.activeAudioEl === el) {
            this._finishActiveTaunt();
          }
        };
        await el.play();
        return {
          duration: this.activeDuration,
          peakTime: this.activePeakTime,
          mode: "element",
        };
      }
    } catch (_) {
      if (this.activeAudioEl) {
        try {
          this.activeAudioEl.pause();
        } catch (__) {}
        this.activeAudioEl = null;
      }
    }

    return this._startSynthDoppler(startPan);
  }

  _startSynthDoppler(startPan) {
    const duration = 2.6;
    const peakTime = 1.3;
    if (!this.ctx) {
      this.activeStartTime = performance.now() / 1000;
      this.activeDuration = duration;
      this.activePeakTime = peakTime;
      this.activeMode = "synth";
      this.synthEndTimer = window.setTimeout(() => this._finishActiveTaunt(), duration * 1000);
      return { duration, peakTime, mode: "synth" };
    }

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    let panner = null;

    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + peakTime * 0.96);
    osc.frequency.exponentialRampToValueAtTime(240, now + duration);

    lfo.type = "sine";
    lfo.frequency.value = 18;
    lfoGain.gain.value = 26;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    filter.type = "bandpass";
    filter.frequency.setValueAtTime(700, now);
    filter.frequency.exponentialRampToValueAtTime(1900, now + peakTime);
    filter.frequency.exponentialRampToValueAtTime(520, now + duration);
    filter.Q.value = 2.8;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.22, now + peakTime);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(filter);
    if (typeof this.ctx.createStereoPanner === "function") {
      panner = this.ctx.createStereoPanner();
      panner.pan.value = startPan;
      filter.connect(panner);
      panner.connect(gain);
    } else {
      filter.connect(gain);
    }
    gain.connect(this.masterGain);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + duration + 0.04);
    lfo.stop(now + duration + 0.04);

    this.activeSynth = { osc, lfo };
    this.activePanner = panner;
    this.activeGain = gain;
    this.activeMeta = null;
    this.activeStartTime = now;
    this.activeDuration = duration;
    this.activePeakTime = peakTime;
    this.activeMode = "synth";

    this.synthEndTimer = window.setTimeout(() => this._finishActiveTaunt(), (duration + 0.05) * 1000);
    return { duration, peakTime, mode: "synth" };
  }

  _finishActiveTaunt() {
    if (this.activeEnded) return;
    this.activeEnded = true;
    const cb = this.onEndedCallback;
    this.onEndedCallback = null;
    this._clearActiveNodes();
    if (typeof cb === "function") cb();
  }

  _clearActiveNodes() {
    if (this.synthEndTimer !== null) {
      window.clearTimeout(this.synthEndTimer);
      this.synthEndTimer = null;
    }
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch (_) {}
      this.activeSource = null;
    }
    if (this.activeSynth) {
      try {
        this.activeSynth.osc.stop();
        this.activeSynth.lfo.stop();
      } catch (_) {}
      this.activeSynth = null;
    }
    if (this.activeAudioEl) {
      try {
        this.activeAudioEl.onended = null;
        this.activeAudioEl.pause();
        this.activeAudioEl.currentTime = 0;
      } catch (_) {}
      this.activeAudioEl = null;
    }
    if (this.activePanner) {
      try {
        this.activePanner.disconnect();
      } catch (_) {}
      this.activePanner = null;
    }
    if (this.activeGain) {
      try {
        this.activeGain.disconnect();
      } catch (_) {}
      this.activeGain = null;
    }
    this.activeMode = "none";
  }

  getTauntTime() {
    if (this.activeEnded || this.activeMode === "none") return this.activeDuration;
    if (this.activeMode === "element" && this.activeAudioEl) {
      return this.activeAudioEl.currentTime;
    }
    if ((this.activeMode === "buffer" || this.activeMode === "synth") && this.ctx) {
      return Math.max(0, this.ctx.currentTime - this.activeStartTime);
    }
    return Math.max(0, performance.now() / 1000 - this.activeStartTime);
  }

  getTauntLevel(timeSec) {
    if (this.activeMeta && this.activeMeta.envelope && this.activeMeta.winSec > 0) {
      const idx = Math.min(this.activeMeta.envelope.length - 1, Math.max(0, Math.floor(timeSec / this.activeMeta.winSec)));
      return this.activeMeta.envelope[idx];
    }
    const d = Math.abs(timeSec - this.activePeakTime);
    return Math.max(0, Math.min(1, Math.exp(-(d * d) / 0.35)));
  }

  setTauntPan(pan) {
    if (!this.activePanner || !this.ctx) return;
    const clamped = Math.max(-1, Math.min(1, pan));
    this.activePanner.pan.setTargetAtTime(clamped, this.ctx.currentTime, 0.025);
  }

  isTauntPlaying() {
    return !this.activeEnded && this.activeMode !== "none";
  }

  stopMosquitoTaunt() {
    this.activeEnded = true;
    this.onEndedCallback = null;
    this._clearActiveNodes();
    if (this.activeMissSource) {
      try {
        this.activeMissSource.stop();
        this.activeMissSource.disconnect();
      } catch (_) {}
      this.activeMissSource = null;
    }
  }

  /**
   * Helper to play a random one-shot buffer from a folder pool.
   */
  _playPoolOneShot(key, volume = 0.9, trackAsMiss = false) {
    if (this.muted || !this.unlock() || !this.ctx) return false;
    const url = this._pickFromPool(key);
    if (!url) return false;

    const cached = this.bufferCache.get(url);
    const trigger = (buffer) => {
      if (!buffer || this.muted || !this.ctx) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const gain = this.ctx.createGain();
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(this.masterGain);
      if (trackAsMiss) {
        if (this.activeMissSource) {
          try {
            this.activeMissSource.stop();
          } catch (_) {}
        }
        this.activeMissSource = src;
        src.onended = () => {
          if (this.activeMissSource === src) this.activeMissSource = null;
        };
      }
      src.start(0);
    };

    if (cached) {
      trigger(cached);
      return true;
    }

    // Load & play if not warmed yet
    this._loadBuffer(url, false).then((loaded) => {
      if (loaded && loaded.buffer) trigger(loaded.buffer);
    });
    return true;
  }

  /**
   * Plays a random audio from audio/shoot/ if present, otherwise built-in cartoon pew/pop!
   */
  playGunShot() {
    if (!this.unlock() || !this.ctx || this.muted) return;
    if (this._playPoolOneShot("shoot", 0.9)) return;
    if (this.builtinShootEnabled === false) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.12);
    oscGain.gain.setValueAtTime(0.45, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);

    const snap = this.ctx.createOscillator();
    const snapGain = this.ctx.createGain();
    snap.type = "square";
    snap.frequency.setValueAtTime(940, now);
    snap.frequency.exponentialRampToValueAtTime(220, now + 0.045);
    snapGain.gain.setValueAtTime(0.14, now);
    snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    snap.connect(snapGain);
    snapGain.connect(this.masterGain);
    snap.start(now);
    snap.stop(now + 0.055);

    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1700, now);
      filter.frequency.exponentialRampToValueAtTime(420, now + 0.09);
      filter.Q.value = 1.6;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.32, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.11);
    }
  }

  /**
   * Plays a random audio from audio/hit/ if present, plus subtle splat/ding feedback.
   */
  playHit() {
    if (!this.unlock() || !this.ctx || this.muted) return;
    const playedCustom = this._playPoolOneShot("hit", 0.95);
    const now = this.ctx.currentTime;

    // Crunchy swat noise
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.setValueAtTime(700, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(playedCustom ? 0.16 : 0.35, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.1);
    }

    if (playedCustom) return;

    const freqs = [660, 990];
    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      const t = now + idx * 0.065;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  /**
   * Plays a celebratory fanfare when completing a level!
   */
  playLevelComplete() {
    if (!this.unlock() || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      const t = now + i * 0.1;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.4);
    });
  }

  /**
   * Subtle low blip when a single mosquito escapes.
   */
  playMissEscape() {
    if (!this.unlock() || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.linearRampToValueAtTime(190, now + 0.16);
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 900;
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  /**
   * Plays a different random audio from audio/miss/ when player misses 2 or 3 in a row!
   */
  playMissStreak() {
    return this._playPoolOneShot("miss", 0.95, true);
  }
}

window.SoundEngine = SoundEngine;
