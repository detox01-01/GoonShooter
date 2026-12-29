/**
 * Goon Shooter — Dual-mode API Client.
 * - Uses the real Python backend (`server.py` / `/api/*`) whenever available.
 * - Automatically falls back to a local browser store (localStorage + IndexedDB)
 *   when deployed to a static host like Vercel / GitHub Pages / Netlify where
 *   `/api/*` returns HTTP 404 or 405 — completely eliminating 404 login errors!
 */
(() => {
  "use strict";

  const LS_USERS = "gs_static_users_v1";
  const LS_CONFIG = "gs_static_config_v1";
  const LS_SESSION = "gs_static_session_v1";
  const IDB_NAME = "GoonShooterMediaDB";
  const IDB_STORE = "audioClips";

  const PBKDF2_ITERS = 100000;
  // Admin credentials & hashes are NEVER stored in client-side code!
  // Admin authenticates strictly server-side via /admin-portal → /api/admin/login.

  const DEFAULT_CONFIG = {
    gameTitle: "Goon Shooter",
    levels: [
      { level: 1, target: 5 },
      { level: 2, target: 7 },
      { level: 3, target: 9 },
      { level: 4, target: 11 },
      { level: 5, target: 13 },
    ],
    defaultTargetIncrement: 2,
    faceSticker: null,
    faceVersion: 0,
    faceScale: 1.05,
  };

  function safeDecode(s) {
    try {
      return decodeURIComponent(String(s || ""));
    } catch (_) {
      return String(s || "");
    }
  }

  let staticMode = false;
  let modeDetected = false;

  // ---------------------------------------------------------
  // Byte & Web Crypto PBKDF2 helpers
  // ---------------------------------------------------------
  function bytesToHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function hexToBytes(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function randomSaltHex() {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return bytesToHex(arr);
  }

  async function hashPassword(password, saltHex) {
    const salt = saltHex || randomSaltHex();
    if (window.crypto && window.crypto.subtle) {
      const enc = new TextEncoder();
      const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          salt: hexToBytes(salt),
          iterations: PBKDF2_ITERS,
          hash: "SHA-256",
        },
        key,
        256
      );
      return { salt, hash: bytesToHex(new Uint8Array(bits)) };
    }
    // Ultra-rare insecure HTTP fallback hash
    let h = 2166136261;
    const str = `${salt}:${password}`;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return { salt, hash: `fnv_${(h >>> 0).toString(16)}` };
  }

  async function verifyPassword(password, saltHex, hashHex) {
    if (hashHex.startsWith("fnv_")) {
      let h = 2166136261;
      const str = `${saltHex}:${password}`;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return `fnv_${(h >>> 0).toString(16)}` === hashHex;
    }
    const { hash } = await hashPassword(password, saltHex);
    return hash === hashHex;
  }

  // ---------------------------------------------------------
  // localStorage JSON helpers for Static / Vercel mode
  // ---------------------------------------------------------
  function readLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeLS(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      console.warn("localStorage write failed:", err);
    }
  }

  function ensureStaticUsers() {
    const data = readLS(LS_USERS, null);
    if (data && Array.isArray(data.users)) {
      return data;
    }
    const seeded = { users: [] };
    writeLS(LS_USERS, seeded);
    return seeded;
  }

  function getStaticConfig() {
    const cfg = readLS(LS_CONFIG, null);
    if (cfg && typeof cfg === "object") {
      return { ...DEFAULT_CONFIG, ...cfg };
    }
    return { ...DEFAULT_CONFIG };
  }

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getStaticSessionUser() {
    const sess = readLS(LS_SESSION, null);
    if (!sess || !sess.username) return null;
    const data = ensureStaticUsers();
    const u = data.users.find((x) => x.username.toLowerCase() === sess.username.toLowerCase());
    if (!u) {
      try {
        localStorage.removeItem(LS_SESSION);
      } catch (_) {}
      return null;
    }
    return {
      username: u.username,
      role: u.role || "player",
      accountId: u.accountId || String(u.createdAt || ""),
      bestScore: Number(u.bestScore) || 0,
      avatar: u.avatar || null,
      customFace: u.customFace || null,
      customFaceScale: Number(u.customFaceScale) || 1.05,
      highestLevel: Number(u.highestLevel) || 0,
      levelsCompleted: Number(u.levelsCompleted) || 0,
      progress: u.progress || null,
    };
  }

  // ---------------------------------------------------------
  // IndexedDB helpers for custom audio uploads in Static / Vercel mode
  // ---------------------------------------------------------
  function openMediaDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB error"));
    });
  }

  async function idbPutAudio(category, filename, dataUrl) {
    const db = await openMediaDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const safe = String(filename).replace(/[^a-zA-Z0-9._-]+/g, "_");
      const key = `${category}/${safe}`;
      tx.objectStore(IDB_STORE).put({ key, category, name: safe, dataUrl, addedAt: Date.now() });
      tx.oncomplete = () => resolve({ key, name: safe });
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDeleteAudio(category, filename) {
    const db = await openMediaDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(`${category}/${filename}`);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbListAudio(category) {
    try {
      const db = await openMediaDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          resolve(category ? rows.filter((r) => r.category === category) : rows);
        };
        req.onerror = () => resolve([]);
      });
    } catch (_) {
      return [];
    }
  }

  async function getCombinedStaticAudio() {
    const pools = { buzz: [], hit: [], miss: [], shoot: [] };
    try {
      const resp = await fetch("audio/manifest.json", { cache: "no-cache" });
      if (resp.ok) {
        const m = await resp.json();
        for (const k of ["buzz", "hit", "miss", "shoot"]) {
          if (Array.isArray(m[k])) pools[k] = m[k].slice();
        }
      }
    } catch (_) {}
    const localRows = await idbListAudio(null);
    for (const row of localRows) {
      if (pools[row.category]) {
        const label = `local://${row.category}/${row.name}`;
        if (!pools[row.category].includes(label)) pools[row.category].push(label);
      }
    }
    return pools;
  }

  async function getLocalAudioClipMap() {
    const rows = await idbListAudio(null);
    const map = {};
    for (const row of rows) {
      map[`local://${row.category}/${row.name}`] = row.dataUrl;
    }
    return map;
  }

  // ---------------------------------------------------------
  // Static Mode Request Router (handles every /api/* endpoint!)
  // ---------------------------------------------------------
  async function handleStatic(method, url, body) {
    const m = method.toUpperCase();
    const cleanUrl = url.split("?")[0];

    if (cleanUrl === "/api/health") return { ok: true, staticMode: true };

    if (cleanUrl === "/api/config" && m === "GET") {
      const cfg = getStaticConfig();
      const audio = await getCombinedStaticAudio();
      return { config: cfg, audio, staticMode: true };
    }

    if (cleanUrl === "/api/config" && m === "PUT") {
      const me = getStaticSessionUser();
      if (!me) throw new Error("Login required");
      if (me.role !== "admin") throw new Error("Admin access required");
      const cfg = getStaticConfig();
      if (body.gameTitle) cfg.gameTitle = String(body.gameTitle).trim().slice(0, 40) || cfg.gameTitle;
      if (body.defaultTargetIncrement != null) {
        cfg.defaultTargetIncrement = Math.max(1, Math.min(25, Number(body.defaultTargetIncrement) || 2));
      }
      if (Array.isArray(body.levels) && body.levels.length > 0) {
        cfg.levels = body.levels.slice(0, 50).map((it, i) => ({
          level: i + 1,
          target: Math.max(1, Math.min(200, Number(typeof it === "object" ? it.target : it) || 5)),
        }));
      }
      if (body.faceScale != null) {
        cfg.faceScale = Math.max(0.5, Math.min(2.0, Number(body.faceScale) || 1.05));
      }
      writeLS(LS_CONFIG, cfg);
      return { config: cfg, staticMode: true };
    }

    if (cleanUrl === "/api/auth/me" && m === "GET") {
      return { user: getStaticSessionUser(), staticMode: true };
    }

    if (cleanUrl === "/api/auth/login" && m === "POST") {
      const username = String(body.username || "").trim();
      const rawPw = String(body.password || "");
      const requireAdmin = Boolean(body.requireAdmin);
      if (!username) throw new Error("Nickname is required!");
      if (username.length > 32) throw new Error("Nickname must be 32 characters or less.");

      let usedDefaultPassword = false;
      let password = rawPw;
      if (password === "" && !requireAdmin) {
        password = "1234";
        usedDefaultPassword = true;
      } else if (password === "" && requireAdmin) {
        throw new Error("Admin password is required.");
      }

      const data = ensureStaticUsers();
      let matched = data.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
      let created = false;
      const nowSec = Math.floor(Date.now() / 1000);

      if (!matched) {
        if (requireAdmin) throw new Error("Invalid admin credentials.");
        const { salt, hash } = await hashPassword(password);
        matched = {
          username,
          accountId: randomSaltHex().slice(0, 16),
          role: "player",
          salt,
          hash,
          bestScore: 0,
          loginCount: 1,
          totalPlays: 0,
          playsByDay: {},
          levelsCompleted: 0,
          highestLevel: 0,
          progress: null,
          createdAt: nowSec,
          lastLoginAt: nowSec,
          lastPlayedAt: null,
        };
        data.users.push(matched);
        created = true;
      } else {
        const ok = await verifyPassword(password, matched.salt, matched.hash);
        if (!ok) {
          throw new Error(
            usedDefaultPassword
              ? "Wrong password! (Default password 1234 did not match this nickname.)"
              : "Wrong password for this nickname."
          );
        }
        if (requireAdmin && matched.role !== "admin") throw new Error("This account is not an admin.");
        matched.lastLoginAt = nowSec;
        matched.loginCount = (Number(matched.loginCount) || 0) + 1;
      }

      writeLS(LS_USERS, data);
      writeLS(LS_SESSION, { username: matched.username });
      return {
        user: {
          username: matched.username,
          role: matched.role || "player",
          accountId: matched.accountId || String(matched.createdAt || ""),
          bestScore: Number(matched.bestScore) || 0,
          avatar: matched.avatar || null,
          highestLevel: Number(matched.highestLevel) || 0,
          levelsCompleted: Number(matched.levelsCompleted) || 0,
          progress: matched.progress || null,
        },
        created,
        usedDefaultPassword,
        staticMode: true,
      };
    }

    if (cleanUrl === "/api/auth/logout" && m === "POST") {
      localStorage.removeItem(LS_SESSION);
      return { ok: true, staticMode: true };
    }

    if (cleanUrl === "/api/auth/password" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const currentPw = String(body.currentPassword || "");
      const newPw = String(body.newPassword || "");
      if (newPw.length < 6) throw new Error("New password must be at least 6 characters");
      const data = ensureStaticUsers();
      const target = data.users.find((u) => u.username.toLowerCase() === me.username.toLowerCase());
      if (!target || !(await verifyPassword(currentPw, target.salt, target.hash))) {
        throw new Error("Current password is incorrect");
      }
      const { salt, hash } = await hashPassword(newPw);
      target.salt = salt;
      target.hash = hash;
      writeLS(LS_USERS, data);
      return { ok: true, staticMode: true };
    }

    if (cleanUrl === "/api/player/location" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me) throw new Error("Login required");
      const data = ensureStaticUsers();
      const u = data.users.find((x) => x.username.toLowerCase() === me.username.toLowerCase());
      if (u) {
        u.location = {
          city: String(body.city || "").trim().slice(0, 64),
          region: String(body.region || "").trim().slice(0, 64),
          country: String(body.country || "").trim().slice(0, 64),
          source: "ip-fallback",
          updatedAt: Math.floor(Date.now() / 1000),
        };
        writeLS(LS_USERS, data);
      }
      return { ok: true, staticMode: true };
    }

    if (cleanUrl === "/api/player/face" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me) throw new Error("Login required");
      const dataUrl = String(body.dataUrl || "");
      const scale = Math.max(0.5, Math.min(2.0, Number(body.faceScale) || 1.05));
      const data = ensureStaticUsers();
      const u = data.users.find((x) => x.username.toLowerCase() === me.username.toLowerCase());
      if (u) {
        u.customFace = dataUrl;
        u.customFaceScale = scale;
        writeLS(LS_USERS, data);
      }
      return { ok: true, customFace: dataUrl, customFaceScale: scale, staticMode: true };
    }

    if (cleanUrl === "/api/player/face" && m === "DELETE") {
      const me = getStaticSessionUser();
      if (!me) throw new Error("Login required");
      const data = ensureStaticUsers();
      const u = data.users.find((x) => x.username.toLowerCase() === me.username.toLowerCase());
      if (u) {
        u.customFace = null;
        u.customFaceScale = 1.05;
        writeLS(LS_USERS, data);
      }
      return { ok: true, customFace: null, staticMode: true };
    }

    if (cleanUrl === "/api/player/avatar" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me) throw new Error("Login required");
      const dataUrl = body.dataUrl ? String(body.dataUrl) : "";
      const data = ensureStaticUsers();
      const u = data.users.find((x) => x.username.toLowerCase() === me.username.toLowerCase());
      if (u) {
        u.avatar = dataUrl || null;
        writeLS(LS_USERS, data);
      }
      return { ok: true, avatar: dataUrl || null, staticMode: true };
    }

    if (cleanUrl === "/api/player/score" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me) return { bestScore: Number(body.score) || 0, staticMode: true };
      const sc = Math.max(0, Number(body.score) || 0);
      const data = ensureStaticUsers();
      const u = data.users.find((x) => x.username.toLowerCase() === me.username.toLowerCase());
      if (u && sc > (Number(u.bestScore) || 0)) {
        u.bestScore = sc;
        writeLS(LS_USERS, data);
      }
      return { bestScore: u ? Number(u.bestScore) || 0 : sc, staticMode: true };
    }

    if (cleanUrl === "/api/player/progress" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me) return { ok: false, staticMode: true };
      const nowSec = Math.floor(Date.now() / 1000);
      const progress = {
        level: Math.max(1, Number(body.level) || 1),
        levelHits: Math.max(0, Number(body.levelHits) || 0),
        levelShots: Math.max(0, Number(body.levelShots) || 0),
        levelMissed: Math.max(0, Number(body.levelMissed) || 0),
        score: Math.max(0, Number(body.score) || 0),
        shotsFired: Math.max(0, Number(body.shotsFired) || 0),
        mosquitoesMissed: Math.max(0, Number(body.mosquitoesMissed) || 0),
        inProgress: Boolean(body.inProgress),
        attemptId: String(body.attemptId || "").trim().slice(0, 64),
        accountId: me.accountId || "",
        updatedAt: nowSec,
      };
      const data = ensureStaticUsers();
      const u = data.users.find((x) => x.username.toLowerCase() === me.username.toLowerCase());
      if (u) {
        u.progress = progress;
        if (progress.score > (Number(u.bestScore) || 0)) u.bestScore = progress.score;
        if (progress.score > (Number(u.careerHits) || 0)) u.careerHits = progress.score;
        if (progress.shotsFired > (Number(u.careerShots) || 0)) u.careerShots = progress.shotsFired;
        u.lastPlayedAt = nowSec;
        writeLS(LS_USERS, data);
      }
      return { ok: true, progress, bestScore: u ? Number(u.bestScore) || 0 : progress.score, staticMode: true };
    }

    function upsertAttemptAndLevelStats(u, { attemptId, lvl, result, hits, shots, mosqMissed, stars, score, nowSec }) {
      const h = Math.max(0, Number(hits) || 0);
      const s = Math.max(h, Number(shots) || 0);
      const bMiss = Math.max(0, s - h);
      const mMiss = Math.max(0, Number(mosqMissed) || 0);
      const acc = s > 0 ? Math.round((h / s) * 100) : 0;

      const history = Array.isArray(u.attemptHistory) ? u.attemptHistory : [];
      const entry = {
        id: attemptId || `${nowSec}-${lvl}-${history.length}`,
        at: nowSec,
        level: lvl,
        result,
        hits: h,
        shots: s,
        bulletsMissed: bMiss,
        mosquitoesMissed: mMiss,
        accuracy: acc,
        stars,
        score,
      };
      let replaced = false;
      if (attemptId) {
        for (let i = history.length - 1; i >= 0; i--) {
          if (history[i] && history[i].id === attemptId) {
            history[i] = entry;
            replaced = true;
            break;
          }
        }
      }
      if (!replaced) history.push(entry);
      u.attemptHistory = history.length > 120 ? history.slice(-120) : history;

      const lstats = u.levelStats && typeof u.levelStats === "object" ? u.levelStats : {};
      const lk = String(lvl);
      const lvlAttempts = u.attemptHistory.filter((x) => x && Number(x.level) === lvl);
      if (lvlAttempts.length > 0) {
        const curSt = lstats[lk] && typeof lstats[lk] === "object" ? lstats[lk] : {};
        lstats[lk] = {
          plays: replaced ? lvlAttempts.length : Math.max(lvlAttempts.length, Number(curSt.plays) || 0),
          clears: lvlAttempts.filter((x) => x.result === "cleared").length,
          bestStars: Math.max(Number(curSt.bestStars) || 0, ...lvlAttempts.map((x) => Number(x.stars) || 0)),
          hits: lvlAttempts.reduce((sum, x) => sum + (Number(x.hits) || 0), 0),
          shots: lvlAttempts.reduce((sum, x) => sum + (Number(x.shots) || 0), 0),
          bulletsMissed: lvlAttempts.reduce((sum, x) => sum + (Number(x.bulletsMissed) || 0), 0),
          mosquitoesMissed: lvlAttempts.reduce((sum, x) => sum + (Number(x.mosquitoesMissed) || 0), 0),
          bestScore: Math.max(Number(curSt.bestScore) || 0, ...lvlAttempts.map((x) => Number(x.score) || 0)),
        };
        u.levelStats = lstats;
      }
    }

    function computeStaticLbEntry(u) {
      const prog = u.progress && typeof u.progress === "object" ? u.progress : {};
      const bestScore = Number(u.bestScore) || 0;
      const levelsCompleted = Number(u.levelsCompleted) || 0;
      const highestLevel = Math.max(
        Number(u.highestLevel) || 0,
        Math.max(0, (Number(prog.level) || 1) - (prog.inProgress ? 0 : 1))
      );
      const hits = Number(u.lbHits) || Number(u.careerHits) || Math.max(bestScore, Number(prog.score) || 0);
      const shots = Number(u.lbShots) || Number(u.careerShots) || Number(prog.shotsFired) || 0;
      const bulletsMissed = Math.max(0, shots - hits);
      const mosquitoesMissed = Number(u.totalMosquitoesMissed) || Number(prog.mosquitoesMissed) || 0;
      const accRatio = shots > 0 ? Math.min(1, hits / shots) : 0;
      const accuracy = Math.round(accRatio * 100);
      const starsMap = u.levelStars && typeof u.levelStars === "object" ? u.levelStars : null;
      const uniqueStars = starsMap
        ? Object.values(starsMap).reduce((s, v) => s + (Number(v) || 0), 0)
        : Number(u.totalStars) || 0;
      const confidence = shots > 0 ? Math.min(1, shots / 15) : 0;
      const accuracyBonus = Math.round(accRatio * 600 * confidence);
      const rating = Math.max(
        0,
        bestScore * 20 + highestLevel * 200 + levelsCompleted * 100 + accuracyBonus + uniqueStars * 50
      );
      const hasPlayed = bestScore > 0 || levelsCompleted > 0 || (Number(u.totalPlays) || 0) > 0 || shots > 0;
      return {
        username: u.username,
        rating,
        highestLevel,
        levelsCompleted,
        totalPlays: Number(u.totalPlays) || 0,
        accuracy,
        bestScore,
        totalStars: uniqueStars,
        totalHits: hits,
        totalShots: shots,
        bulletsMissed,
        mosquitoesMissed,
        avatar: u.avatar || null,
        hasPlayed,
      };
    }

    if (cleanUrl === "/api/player/activity" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me) return { ok: false, staticMode: true };
      const data = ensureStaticUsers();
      const u = data.users.find((x) => x.username.toLowerCase() === me.username.toLowerCase());
      const nowSec = Math.floor(Date.now() / 1000);
      const today = todayStr();
      if (u) {
        if (body.event === "start") {
          u.totalPlays = (Number(u.totalPlays) || 0) + 1;
          u.playsByDay = u.playsByDay || {};
          u.playsByDay[today] = (Number(u.playsByDay[today]) || 0) + 1;
          u.lastPlayedAt = nowSec;
        } else if (body.event === "level_complete") {
          const lvl = Math.max(1, Number(body.level) || 1);
          const stars = Math.max(1, Math.min(3, Number(body.stars) || 1));
          const lvlHits = Math.max(0, Number(body.hits) || 0);
          const lvlShots = Math.max(0, Number(body.shots) || 0);
          const lvlMissed = Math.max(0, Number(body.missed) || 0);
          const attemptId = String(body.attemptId || "").trim().slice(0, 64);
          const runScore = Math.max(0, Number(body.score) || 0);
          u.levelsCompleted = (Number(u.levelsCompleted) || 0) + 1;
          u.highestLevel = Math.max(Number(u.highestLevel) || 0, lvl);
          u.totalStars = (Number(u.totalStars) || 0) + stars;
          u.levelStars = u.levelStars && typeof u.levelStars === "object" ? u.levelStars : {};
          const lk = String(lvl);
          u.levelStars[lk] = Math.max(Number(u.levelStars[lk]) || 0, stars);
          if (lvlShots > 0) {
            u.lbHits = (Number(u.lbHits) || 0) + lvlHits;
            u.lbShots = (Number(u.lbShots) || 0) + lvlShots;
          }
          if (lvlMissed > 0) {
            u.totalMosquitoesMissed = (Number(u.totalMosquitoesMissed) || 0) + lvlMissed;
          }
          upsertAttemptAndLevelStats(u, {
            attemptId, lvl, result: "cleared", hits: lvlHits, shots: lvlShots, mosqMissed: lvlMissed, stars, score: runScore, nowSec,
          });
          u.lastPlayedAt = nowSec;
        } else if (body.event === "level_attempt") {
          const lvl = Math.max(1, Number(body.level) || 1);
          const lvlHits = Math.max(0, Number(body.hits) || 0);
          const lvlShots = Math.max(0, Number(body.shots) || 0);
          const lvlMissed = Math.max(0, Number(body.missed) || 0);
          const attemptId = String(body.attemptId || "").trim().slice(0, 64);
          const runScore = Math.max(0, Number(body.score) || 0);
          if (lvlShots > 0 || lvlHits > 0 || lvlMissed > 0) {
            upsertAttemptAndLevelStats(u, {
              attemptId, lvl, result: "stopped", hits: lvlHits, shots: lvlShots, mosqMissed: lvlMissed, stars: 0, score: runScore, nowSec,
            });
          }
          u.lastPlayedAt = nowSec;
        }
        writeLS(LS_USERS, data);
      }
      return { ok: true, staticMode: true };
    }

    if (cleanUrl === "/api/leaderboard" && m === "GET") {
      const me = getStaticSessionUser();
      const meLower = me ? me.username.toLowerCase() : "";
      const data = ensureStaticUsers();
      const ranked = data.users
        .filter((u) => (u.role || "player") !== "admin")
        .map(computeStaticLbEntry)
        .filter((x) => x.hasPlayed);
      ranked.sort((a, b) => b.rating - a.rating || b.highestLevel - a.highestLevel || b.accuracy - a.accuracy || b.bestScore - a.bestScore);
      let myEntry = null;
      ranked.forEach((item, idx) => {
        item.rank = idx + 1;
        item.isMe = Boolean(meLower && item.username.toLowerCase() === meLower);
        if (item.isMe) myEntry = item;
      });
      const annState = readLS("gs_lb_ann_v1", { prevTop3: null, announcements: [] });
      const prevTop3 = Array.isArray(annState.prevTop3) ? annState.prevTop3 : null;
      const anns = Array.isArray(annState.announcements) ? annState.announcements.slice() : [];
      const curTop3 = ranked.slice(0, 3).map((x) => ({ rank: x.rank, username: x.username, rating: x.rating }));
      const rankTitles = { 1: "King Sniper", 2: "Silver Swatter", 3: "Bronze Clapper" };
      const rankIcons = { 1: "👑", 2: "🥈", 3: "🥉" };
      const nowSec = Math.floor(Date.now() / 1000);
      let changed = false;
      if (prevTop3) {
        const prevRankOf = new Map(prevTop3.map((p, idx) => [String(p.username || "").toLowerCase(), idx + 1]));
        for (let i = 0; i < curTop3.length; i++) {
          const cur = curTop3[i];
          const prevSlot = prevTop3[i];
          const ck = cur.username.toLowerCase();
          const pk = prevSlot && prevSlot.username ? String(prevSlot.username).toLowerCase() : "";
          if (ck === pk || (prevRankOf.get(ck) || 99) <= cur.rank) continue;
          const prevExists = Boolean(pk && ranked.some((r) => r.username.toLowerCase() === pk));
          const title = rankTitles[cur.rank] || `#${cur.rank}`;
          const icon = rankIcons[cur.rank] || "🏆";
          anns.push({
            id: `ann-${nowSec}-${cur.rank}-${randomSaltHex().slice(0, 4)}`,
            at: nowSec,
            type: prevExists ? "overtake" : "claim",
            rank: cur.rank,
            winner: cur.username,
            winnerScore: cur.rating,
            overtaken: prevExists ? prevSlot.username : null,
            message: prevExists
              ? `${icon} ${cur.username} (${cur.rating.toLocaleString()} pts) overtook ${prevSlot.username} to become the new #${cur.rank} ${title}! Congrats! 🎉`
              : `${icon} ${cur.username} (${cur.rating.toLocaleString()} pts) claimed #${cur.rank} ${title}! Congrats! 🎉`,
          });
          changed = true;
        }
      }
      const snapChanged =
        !prevTop3 ||
        JSON.stringify(prevTop3.map((x) => [x.username, x.rank])) !== JSON.stringify(curTop3.map((x) => [x.username, x.rank]));
      const trimmed = anns.length > 7;
      const cappedAnns = anns.slice(-7);
      if (changed || snapChanged || trimmed) {
        writeLS("gs_lb_ann_v1", { prevTop3: curTop3, announcements: cappedAnns });
      }
      return {
        leaderboard: ranked.slice(0, 10),
        totalRanked: ranked.length,
        myEntry,
        announcements: cappedAnns.slice().reverse(),
        staticMode: true,
      };
    }

    if (cleanUrl.startsWith("/api/leaderboard/player/") && m === "GET") {
      const rawName = safeDecode(cleanUrl.slice("/api/leaderboard/player/".length)).trim().toLowerCase();
      if (!rawName) throw new Error("Player name required");
      const me = getStaticSessionUser();
      const data = ensureStaticUsers();
      const target = data.users.find((u) => u.username.toLowerCase() === rawName);
      if (!target) throw new Error("Player not found");
      if ((target.role || "player") === "admin" && (!me || me.role !== "admin")) {
        throw new Error("Player not found");
      }
      const ranked = data.users
        .filter((u) => (u.role || "player") !== "admin")
        .map(computeStaticLbEntry)
        .filter((x) => x.hasPlayed);
      ranked.sort((a, b) => b.rating - a.rating || b.highestLevel - a.highestLevel || b.accuracy - a.accuracy || b.bestScore - a.bestScore);
      const rankIdx = ranked.findIndex((x) => x.username.toLowerCase() === rawName);
      const summary = computeStaticLbEntry(target);
      summary.rank = rankIdx >= 0 ? rankIdx + 1 : null;
      summary.lastPlayedAt = target.lastPlayedAt || null;
      summary.createdAt = target.createdAt || null;

      const starsMap = target.levelStars && typeof target.levelStars === "object" ? target.levelStars : {};
      const lstats = target.levelStats && typeof target.levelStats === "object" ? target.levelStats : {};
      const lvlSet = new Set(
        [...Object.keys(lstats), ...Object.keys(starsMap)].filter((k) => /^\d+$/.test(k)).map(Number)
      );
      const levels = Array.from(lvlSet).sort((a, b) => a - b).map((lkInt) => {
        const lk = String(lkInt);
        const st = lstats[lk] && typeof lstats[lk] === "object" ? lstats[lk] : {};
        const lh = Number(st.hits) || 0;
        const ls = Number(st.shots) || 0;
        const lbm = st.bulletsMissed != null ? Number(st.bulletsMissed) || 0 : Math.max(0, ls - lh);
        const lmm = Number(st.mosquitoesMissed) || 0;
        return {
          level: lkInt,
          plays: Number(st.plays) || (starsMap[lk] ? 1 : 0),
          clears: Number(st.clears) || (starsMap[lk] ? 1 : 0),
          bestStars: Math.max(Number(st.bestStars) || 0, Number(starsMap[lk]) || 0),
          hits: lh,
          shots: ls,
          bulletsMissed: lbm,
          mosquitoesMissed: lmm,
          accuracy: ls > 0 ? Math.round((lh / ls) * 100) : 0,
          bestScore: Number(st.bestScore) || 0,
        };
      });
      const history = Array.isArray(target.attemptHistory) ? target.attemptHistory.slice().reverse() : [];
      return {
        player: summary,
        levels,
        attempts: history,
        playsByDay: target.playsByDay && typeof target.playsByDay === "object" ? target.playsByDay : {},
        staticMode: true,
      };
    }

    if (cleanUrl === "/api/feedback" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me) throw new Error("Please log in first to send feedback.");
      const message = String(body.message || "").trim();
      if (!message) throw new Error("Please type your feedback message.");
      if (message.length > 1000) throw new Error("Feedback must be 1000 characters or less.");
      const rawCat = String(body.category || "message").trim().toLowerCase();
      const category = ["bug", "idea", "message"].includes(rawCat) ? rawCat : "message";
      const nowSec = Math.floor(Date.now() / 1000);
      const entry = {
        id: `fb-${nowSec}-${randomSaltHex().slice(0, 8)}`,
        username: me.username,
        category,
        message,
        level: Math.max(1, Math.min(999, Number(body.level) || 1)),
        at: nowSec,
      };
      const arr = readLS("gs_static_feedbacks_v1", []);
      const list = Array.isArray(arr) ? arr.slice() : [];
      list.push(entry);
      writeLS("gs_static_feedbacks_v1", list.slice(-200));
      return { ok: true, feedback: entry, staticMode: true };
    }

    if (cleanUrl === "/api/admin/feedbacks" && m === "GET") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const arr = readLS("gs_static_feedbacks_v1", []);
      const sorted = Array.isArray(arr) ? arr.slice().reverse() : [];
      return { feedbacks: sorted, count: sorted.length, staticMode: true };
    }

    if (cleanUrl.startsWith("/api/admin/feedbacks/") && m === "DELETE") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const fid = safeDecode(cleanUrl.slice("/api/admin/feedbacks/".length)).trim();
      const arr = readLS("gs_static_feedbacks_v1", []);
      const list = Array.isArray(arr) ? arr : [];
      const next = list.filter((it) => it && String(it.id) !== fid);
      writeLS("gs_static_feedbacks_v1", next);
      return { ok: true, removed: fid, count: next.length, staticMode: true };
    }

    if (cleanUrl === "/api/admin/notifications" && m === "GET") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const annState = readLS("gs_lb_ann_v1", { prevTop3: null, announcements: [] });
      const capped = Array.isArray(annState.announcements) ? annState.announcements.slice(-7) : [];
      return { notifications: capped.slice().reverse(), max: 7, staticMode: true };
    }

    if (cleanUrl === "/api/admin/notifications" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const message = String(body.message || "").trim();
      if (!message) throw new Error("Please write an announcement message.");
      if (message.length > 280) throw new Error("Announcement must be 280 characters or less.");
      const nowSec = Math.floor(Date.now() / 1000);
      const entry = {
        id: `ann-admin-${nowSec}-${randomSaltHex().slice(0, 6)}`,
        at: nowSec,
        type: "admin",
        rank: 0,
        winner: me.username,
        winnerScore: 0,
        overtaken: null,
        message,
      };
      const annState = readLS("gs_lb_ann_v1", { prevTop3: null, announcements: [] });
      const anns = Array.isArray(annState.announcements) ? annState.announcements.slice() : [];
      const capped = anns.concat([entry]).slice(-7);
      writeLS("gs_lb_ann_v1", { prevTop3: annState.prevTop3 ?? null, announcements: capped });
      return { ok: true, notification: entry, notifications: capped.slice().reverse(), staticMode: true };
    }

    if (cleanUrl.startsWith("/api/admin/notifications/") && m === "DELETE") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const nid = safeDecode(cleanUrl.slice("/api/admin/notifications/".length)).trim();
      const annState = readLS("gs_lb_ann_v1", { prevTop3: null, announcements: [] });
      const anns = Array.isArray(annState.announcements) ? annState.announcements : [];
      const next = anns.filter((it) => it && String(it.id) !== nid);
      writeLS("gs_lb_ann_v1", { prevTop3: annState.prevTop3 ?? null, announcements: next });
      return { ok: true, removed: nid, notifications: next.slice().reverse(), staticMode: true };
    }

    if (cleanUrl === "/api/admin/export" && m === "GET") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      return {
        exportedAt: Math.floor(Date.now() / 1000),
        config: getStaticConfig(),
        users: ensureStaticUsers().users,
        staticMode: true,
      };
    }

    if (cleanUrl === "/api/admin/import" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      let mergedUsers = 0;
      if (Array.isArray(body.users)) {
        const data = ensureStaticUsers();
        const byName = new Map(data.users.map((u) => [u.username.toLowerCase(), u]));
        for (const inc of body.users) {
          if (!inc || !inc.username || !inc.salt || !inc.hash) continue;
          const k = String(inc.username).toLowerCase();
          if (byName.has(k)) {
            const cur = byName.get(k);
            if (cur.role === "admin") continue;
            cur.bestScore = Math.max(Number(cur.bestScore) || 0, Number(inc.bestScore) || 0);
            cur.levelsCompleted = Math.max(Number(cur.levelsCompleted) || 0, Number(inc.levelsCompleted) || 0);
            cur.highestLevel = Math.max(Number(cur.highestLevel) || 0, Number(inc.highestLevel) || 0);
            cur.totalPlays = Math.max(Number(cur.totalPlays) || 0, Number(inc.totalPlays) || 0);
            cur.totalStars = Math.max(Number(cur.totalStars) || 0, Number(inc.totalStars) || 0);
            cur.careerHits = Math.max(Number(cur.careerHits) || 0, Number(inc.careerHits) || 0);
            cur.careerShots = Math.max(Number(cur.careerShots) || 0, Number(inc.careerShots) || 0);
            cur.lbHits = Math.max(Number(cur.lbHits) || 0, Number(inc.lbHits) || 0);
            cur.lbShots = Math.max(Number(cur.lbShots) || 0, Number(inc.lbShots) || 0);
            cur.totalMosquitoesMissed = Math.max(Number(cur.totalMosquitoesMissed) || 0, Number(inc.totalMosquitoesMissed) || 0);
            if (inc.levelStars && typeof inc.levelStars === "object") {
              cur.levelStars = cur.levelStars && typeof cur.levelStars === "object" ? cur.levelStars : {};
              for (const [lk, lv] of Object.entries(inc.levelStars)) {
                cur.levelStars[lk] = Math.max(Number(cur.levelStars[lk]) || 0, Number(lv) || 0);
              }
            }
            if (Array.isArray(inc.attemptHistory)) {
              const curHist = Array.isArray(cur.attemptHistory) ? cur.attemptHistory : [];
              const seenIds = new Set(curHist.filter((h) => h && h.id).map((h) => h.id));
              for (const h of inc.attemptHistory) {
                if (h && !seenIds.has(h.id)) {
                  curHist.push(h);
                  if (h.id) seenIds.add(h.id);
                }
              }
              curHist.sort((a, b) => (Number((a || {}).at) || 0) - (Number((b || {}).at) || 0));
              cur.attemptHistory = curHist.slice(-120);
            }
            if (inc.levelStats && typeof inc.levelStats === "object") {
              cur.levelStats = cur.levelStats && typeof cur.levelStats === "object" ? cur.levelStats : {};
              for (const [lk, st] of Object.entries(inc.levelStats)) {
                if (st && typeof st === "object") {
                  const prev = cur.levelStats[lk] && typeof cur.levelStats[lk] === "object" ? cur.levelStats[lk] : {};
                  cur.levelStats[lk] = {
                    plays: Math.max(Number(prev.plays) || 0, Number(st.plays) || 0),
                    clears: Math.max(Number(prev.clears) || 0, Number(st.clears) || 0),
                    bestStars: Math.max(Number(prev.bestStars) || 0, Number(st.bestStars) || 0),
                    hits: Math.max(Number(prev.hits) || 0, Number(st.hits) || 0),
                    shots: Math.max(Number(prev.shots) || 0, Number(st.shots) || 0),
                    bulletsMissed: Math.max(Number(prev.bulletsMissed) || 0, Number(st.bulletsMissed) || 0),
                    mosquitoesMissed: Math.max(Number(prev.mosquitoesMissed) || 0, Number(st.mosquitoesMissed) || 0),
                    bestScore: Math.max(Number(prev.bestScore) || 0, Number(st.bestScore) || 0),
                  };
                }
              }
            }
          } else {
            data.users.push(inc);
            byName.set(k, inc);
          }
          mergedUsers += 1;
        }
        writeLS(LS_USERS, data);
      }
      if (body.config && typeof body.config === "object") {
        const cfg = getStaticConfig();
        if (Array.isArray(body.config.levels) && body.config.levels.length) cfg.levels = body.config.levels;
        if (body.config.defaultTargetIncrement != null) cfg.defaultTargetIncrement = Math.max(1, Math.min(25, Number(body.config.defaultTargetIncrement) || 2));
        writeLS(LS_CONFIG, cfg);
      }
      return { ok: true, mergedUsers, staticMode: true };
    }

    if (cleanUrl === "/api/admin/users" && m === "GET") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const today = todayStr();
      const data = ensureStaticUsers();
      let playsTodayTotal = 0;
      let levelsCompletedTotal = 0;
      const users = data.users.map((u) => {
        const pbd = u.playsByDay && typeof u.playsByDay === "object" ? u.playsByDay : {};
        const playsToday = Number(pbd[today]) || 0;
        const levelsDone = Number(u.levelsCompleted) || 0;
        playsTodayTotal += playsToday;
        levelsCompletedTotal += levelsDone;
        return {
          username: u.username,
          role: u.role || "player",
          createdAt: u.createdAt,
          lastLoginAt: u.lastLoginAt || u.createdAt,
          lastPlayedAt: u.lastPlayedAt,
          loginCount: Number(u.loginCount) || 0,
          playsToday,
          playsByDay: pbd,
          totalPlays: Number(u.totalPlays) || 0,
          levelsCompleted: levelsDone,
          highestLevel: Number(u.highestLevel) || 0,
          currentLevel: Number((u.progress || {}).level) || 1,
          bestScore: Number(u.bestScore) || 0,
          location: u.location && typeof u.location === "object" ? u.location : null,
        };
      });
      users.sort((a, b) => (b.lastLoginAt || 0) - (a.lastLoginAt || 0));
      return {
        today,
        summary: { totalUsers: users.length, playsTodayTotal, levelsCompletedTotal },
        users,
        staticMode: true,
      };
    }

    if (cleanUrl.startsWith("/api/admin/users/") && m === "DELETE") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const rawName = safeDecode(cleanUrl.slice("/api/admin/users/".length)).trim();
      const data = ensureStaticUsers();
      const target = data.users.find((u) => u.username.toLowerCase() === rawName.toLowerCase());
      if (!target) throw new Error("User not found");
      if (target.role === "admin") throw new Error("Cannot delete admin account");
      data.users = data.users.filter((u) => u !== target);
      writeLS(LS_USERS, data);
      try {
        localStorage.removeItem(`gs_progress_v1_${target.username.toLowerCase()}`);
        const sess = readLS(LS_SESSION, null);
        if (sess && sess.username && sess.username.toLowerCase() === target.username.toLowerCase()) {
          localStorage.removeItem(LS_SESSION);
        }
      } catch (_) {}
      return { ok: true, removed: target.username, staticMode: true };
    }

    if (cleanUrl === "/api/audio/default-toggle" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const cfg = getStaticConfig();
      const set = new Set(Array.isArray(cfg.disabledDefaultAudio) ? cfg.disabledDefaultAudio : []);
      if (body.disabled) set.add(String(body.path || ""));
      else set.delete(String(body.path || ""));
      cfg.disabledDefaultAudio = Array.from(set);
      writeLS(LS_CONFIG, cfg);
      const audio = await getCombinedStaticAudio();
      return { ok: true, config: cfg, audio: { ...audio, disabledDefaultAudio: cfg.disabledDefaultAudio, builtinShootEnabled: !set.has("builtin://shoot"), defaultPools: audio, statePools: {}, audioStates: [] }, staticMode: true };
    }

    if (cleanUrl.startsWith("/api/audio/") && m === "POST") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const cat = cleanUrl.slice("/api/audio/".length).replace(/^\/|\/$/g, "");
      await idbPutAudio(cat, body.filename, body.dataBase64);
      const audio = await getCombinedStaticAudio();
      return { ok: true, audio, staticMode: true };
    }

    if (cleanUrl.startsWith("/api/audio/") && m === "DELETE") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const parts = cleanUrl.slice("/api/audio/".length).split("/");
      if (parts.length === 2) {
        const cat = parts[0];
        const fname = safeDecode(parts[1]);
        await idbDeleteAudio(cat, fname);
      }
      const audio = await getCombinedStaticAudio();
      return { ok: true, audio, staticMode: true };
    }

    if (cleanUrl === "/api/face" && m === "POST") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const cfg = getStaticConfig();
      cfg.faceSticker = body.dataUrl;
      cfg.faceVersion = Date.now();
      if (body.faceScale != null) cfg.faceScale = Math.max(0.5, Math.min(2.0, Number(body.faceScale) || 1.05));
      writeLS(LS_CONFIG, cfg);
      return { ok: true, config: cfg, staticMode: true };
    }

    if (cleanUrl === "/api/face" && m === "DELETE") {
      const me = getStaticSessionUser();
      if (!me || me.role !== "admin") throw new Error("Admin access required");
      const cfg = getStaticConfig();
      cfg.faceSticker = null;
      cfg.faceVersion = Date.now();
      writeLS(LS_CONFIG, cfg);
      return { ok: true, config: cfg, staticMode: true };
    }

    throw new Error(`Unsupported endpoint in static mode: ${m} ${cleanUrl}`);
  }

  // ---------------------------------------------------------
  // Unified Request Function (tries real server first, falls back cleanly on 404/405/offline)
  // ---------------------------------------------------------
  async function request(url, opts = {}) {
    const method = (opts.method || "GET").toUpperCase();
    let parsedBody = {};
    if (opts.body && typeof opts.body === "string") {
      try {
        parsedBody = JSON.parse(opts.body);
      } catch (_) {}
    } else if (opts.body && typeof opts.body === "object") {
      parsedBody = opts.body;
    }

    if (staticMode) {
      return handleStatic(method, url, parsedBody);
    }

    try {
      const resp = await fetch(url, {
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(opts.headers || {}),
        },
        ...opts,
      });

      // Vercel / static hosting returns 404 or 405 for /api/* routes -> seamlessly switch to local store!
      if (resp.status === 404 || resp.status === 405) {
        staticMode = true;
        modeDetected = true;
        return handleStatic(method, url, parsedBody);
      }

      // Some static hosts rewrite unknown paths to index.html (200 HTML instead of JSON)
      const ct = (resp.headers.get("content-type") || "").toLowerCase();
      if (resp.ok && !ct.includes("application/json")) {
        staticMode = true;
        modeDetected = true;
        return handleStatic(method, url, parsedBody);
      }

      let data = {};
      try {
        data = await resp.json();
      } catch (_) {}

      modeDetected = true;
      if (!resp.ok) {
        // NEVER silently fall back to fake per-browser localStorage if the real backend returned
        // an error (e.g. 401 Wrong Password, 403 Forbidden, 503 DB_NOT_CONFIGURED)!
        const apiErr = new Error(data.error || `Request failed (${resp.status})`);
        apiErr.status = resp.status;
        apiErr.data = data;
        throw apiErr;
      }
      return data;
    } catch (err) {
      // Distinguish HTTP / DB configuration errors from truly offline static hosting
      if (modeDetected && err && err.message && !/failed to fetch|networkerror/i.test(err.message)) {
        throw err;
      }
      staticMode = true;
      modeDetected = true;
      return handleStatic(method, url, parsedBody);
    }
  }

  let adminScriptPromise = null;
  function ensureAdminScript() {
    if (window.GoonAdmin) return Promise.resolve(window.GoonAdmin);
    if (adminScriptPromise) return adminScriptPromise;
    adminScriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "/admin.js?v=14";
      s.async = true;
      s.onload = () => resolve(window.GoonAdmin || null);
      s.onerror = () => {
        adminScriptPromise = null;
        reject(new Error("Could not load admin panel script"));
      };
      document.body.appendChild(s);
    });
    return adminScriptPromise;
  }

  window.GoonAPI = {
    request,
    isStaticMode: () => staticMode,
    getLocalAudioClipMap,
    ensureAdminScript,
  };
})();
