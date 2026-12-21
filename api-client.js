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
  // Salted PBKDF2-SHA256 hash of default admin credentials (no plaintext password stored)
  const DEFAULT_ADMIN_SALT = "95702233e2c063d9cca4fea07c794076";
  const DEFAULT_ADMIN_HASH = "04b5ddd69bf193fc2028b705449446c4f364a873a2374d2e391f938f2ea6d214";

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
    if (data && Array.isArray(data.users) && data.users.some((u) => u.role === "admin")) {
      return data;
    }
    const seeded = {
      users: [
        {
          username: "admin",
          role: "admin",
          salt: DEFAULT_ADMIN_SALT,
          hash: DEFAULT_ADMIN_HASH,
          bestScore: 0,
          loginCount: 0,
          totalPlays: 0,
          playsByDay: {},
          levelsCompleted: 0,
          highestLevel: 0,
          progress: null,
          createdAt: Math.floor(Date.now() / 1000),
          lastLoginAt: null,
          lastPlayedAt: null,
        },
      ],
    };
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
    if (!u) return null;
    return {
      username: u.username,
      role: u.role || "player",
      bestScore: Number(u.bestScore) || 0,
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
          bestScore: Number(matched.bestScore) || 0,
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
        updatedAt: nowSec,
      };
      const data = ensureStaticUsers();
      const u = data.users.find((x) => x.username.toLowerCase() === me.username.toLowerCase());
      if (u) {
        u.progress = progress;
        if (progress.score > (Number(u.bestScore) || 0)) u.bestScore = progress.score;
        u.lastPlayedAt = nowSec;
        writeLS(LS_USERS, data);
      }
      return { ok: true, progress, bestScore: u ? Number(u.bestScore) || 0 : progress.score, staticMode: true };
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
          u.levelsCompleted = (Number(u.levelsCompleted) || 0) + 1;
          u.highestLevel = Math.max(Number(u.highestLevel) || 0, lvl);
          u.lastPlayedAt = nowSec;
        }
        writeLS(LS_USERS, data);
      }
      return { ok: true, staticMode: true };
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
      const rawName = decodeURIComponent(cleanUrl.slice("/api/admin/users/".length)).trim();
      const data = ensureStaticUsers();
      const target = data.users.find((u) => u.username.toLowerCase() === rawName.toLowerCase());
      if (!target) throw new Error("User not found");
      if (target.role === "admin") throw new Error("Cannot delete admin account");
      data.users = data.users.filter((u) => u !== target);
      writeLS(LS_USERS, data);
      try {
        localStorage.removeItem(`gs_progress_v1_${target.username.toLowerCase()}`);
      } catch (_) {}
      return { ok: true, removed: target.username, staticMode: true };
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
        const fname = decodeURIComponent(parts[1]);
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
        throw new Error(data.error || `Request failed (${resp.status})`);
      }
      return data;
    } catch (err) {
      // Distinguish HTTP auth/validation errors (e.g. 401 Wrong password) from unreachable backend
      if (modeDetected && err && err.message && !/failed to fetch|networkerror/i.test(err.message)) {
        throw err;
      }
      staticMode = true;
      modeDetected = true;
      return handleStatic(method, url, parsedBody);
    }
  }

  window.GoonAPI = {
    request,
    isStaticMode: () => staticMode,
    getLocalAudioClipMap,
  };
})();
