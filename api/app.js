/**
 * Goon Shooter — Vercel Serverless API backed by Upstash Redis (via Vercel Storage).
 * Zero external npm dependencies: uses Node built-in crypto, fs, path, and global fetch.
 *
 * Supported environment variables (auto-injected by Vercel Storage → Upstash Redis):
 *   - KV_REST_API_URL / UPSTASH_REDIS_REST_URL
 *   - KV_REST_API_TOKEN / UPSTASH_REDIS_REST_TOKEN
 */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PBKDF2_ITERS = 100000;
const SESSION_COOKIE_NAME = "gs_session";
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 days
const ALLOWED_AUDIO_CATEGORIES = new Set(["buzz", "hit", "miss", "shoot"]);
const ALLOWED_AUDIO_EXTS = new Set([".mp3", ".wav", ".ogg", ".m4a", ".webm"]);

// Redis keys
const KEY_USERS = "gs:users"; // Hash: lower(username) -> JSON user object
const KEY_CONFIG = "gs:config"; // String: JSON game config (levels, face sticker, etc.)
const KEY_AUDIO_CUSTOM = "gs:audio_custom"; // Hash: "cat/filename" -> JSON { category, name, dataUrl, addedAt }
const PREFIX_SESSION = "gs:session:"; // String: JSON { username, role, expiresAt } with EX TTL
const KEY_LB_TOP3_SNAP = "gs:lb_top3_snap"; // String: JSON array of previous top-3 players (for overtake alerts)
const KEY_LB_ANNOUNCEMENTS = "gs:lb_announcements"; // String: JSON array of latest 7 global overtake announcements
const KEY_FEEDBACKS = "gs:feedbacks"; // String: JSON array of player bug reports & feedback (max 200)
const MAX_ANNOUNCEMENTS = 7;
const MAX_FEEDBACKS = 200;
const ALLOWED_FEEDBACK_CATEGORIES = new Set(["bug", "idea", "message"]);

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

const FALLBACK_MANIFEST = {
  buzzFirst: "audio/buzz/buzz1.mp3",
  buzz: [
    "audio/buzz/buzz1.mp3",
    "audio/buzz/buzz2.mp3",
    "audio/buzz/buzz3.mp3",
    "audio/buzz/buzz4.mp3",
    "audio/buzz/buzz5.mp3",
    "audio/buzz/buzz6.mp3",
  ],
  hit: ["audio/hit/hit2.mp3"],
  miss: ["audio/miss/miss1.mp3", "audio/miss/miss2.mp3"],
  shoot: [],
};

// ---------------------------------------------------------
// Upstash Redis REST helpers
// ---------------------------------------------------------
function getRedisConfig() {
  const url = String(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/+$/, "");
  const token = String(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  return { url, token, configured: Boolean(url && token) };
}

async function redisCmd(...args) {
  const { url, token, configured } = getRedisConfig();
  if (!configured) {
    const err = new Error(
      "Shared database is not connected yet. Connect Upstash Redis in Vercel Dashboard (Storage → Create Database → Upstash Redis) and redeploy."
    );
    err.code = "DB_NOT_CONFIGURED";
    err.status = 503;
    throw err;
  }
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  let payload = {};
  try {
    payload = await resp.json();
  } catch (_) {}
  if (!resp.ok || payload.error) {
    const msg = payload.error || `Redis request failed (${resp.status})`;
    throw new Error(msg);
  }
  return payload.result;
}

function parseHGetAll(raw) {
  const out = {};
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length - 1; i += 2) {
      out[String(raw[i])] = raw[i + 1];
    }
    return out;
  }
  if (typeof raw === "object") {
    return raw;
  }
  return out;
}

function safeJsonParse(str, fallback = null) {
  if (str == null) return fallback;
  if (typeof str === "object") return str;
  try {
    return JSON.parse(str);
  } catch (_) {
    return fallback;
  }
}

// ---------------------------------------------------------
// Crypto / password / cookie helpers
// ---------------------------------------------------------
function hashPassword(password, saltHex) {
  const salt = saltHex || crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(String(password), Buffer.from(salt, "hex"), PBKDF2_ITERS, 32, "sha256").toString("hex");
  return { salt, hash };
}

function verifyPassword(password, saltHex, hashHex) {
  try {
    const { hash } = hashPassword(password, saltHex);
    const a = Buffer.from(hash, "hex");
    const b = Buffer.from(String(hashHex || ""), "hex");
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch (_) {
    return false;
  }
}

function tokenHash(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}

function parseCookies(headerVal) {
  const cookies = {};
  if (!headerVal) return cookies;
  for (const part of String(headerVal).split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) cookies[k] = decodeURIComponent(v);
  }
  return cookies;
}

function isHttpsReq(req) {
  const proto = String((req.headers && req.headers["x-forwarded-proto"]) || "").toLowerCase();
  return proto === "https" || process.env.VERCEL === "1";
}

function buildCookieHeader(rawToken, req, maxAge = SESSION_TTL_SEC) {
  const sec = isHttpsReq(req) ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${sec}`;
}

function sendJson(res, status, obj, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    return req.body.trim() ? JSON.parse(req.body) : {};
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > 4.5 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

// ---------------------------------------------------------
// Storage accessors
// ---------------------------------------------------------
async function ensureAdminUser() {
  const existingAdmin = safeJsonParse(await redisCmd("HGET", KEY_USERS, "admin"), null);
  if (existingAdmin && existingAdmin.salt && existingAdmin.hash) {
    return existingAdmin;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const admin = {
    username: "admin",
    accountId: "admin-default-01",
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
    createdAt: nowSec,
    lastLoginAt: null,
    lastPlayedAt: null,
  };
  await redisCmd("HSET", KEY_USERS, "admin", JSON.stringify(admin));
  return admin;
}

async function getUserByName(username) {
  const key = String(username || "").trim().toLowerCase();
  if (!key) return null;
  if (key === "admin") await ensureAdminUser();
  return safeJsonParse(await redisCmd("HGET", KEY_USERS, key), null);
}

async function saveUser(userObj) {
  const key = String(userObj.username || "").trim().toLowerCase();
  await redisCmd("HSET", KEY_USERS, key, JSON.stringify(userObj));
}

async function getAllUsers() {
  await ensureAdminUser();
  const map = parseHGetAll(await redisCmd("HGETALL", KEY_USERS));
  const users = [];
  for (const val of Object.values(map)) {
    const u = safeJsonParse(val, null);
    if (u && u.username) users.push(u);
  }
  return users;
}

async function getConfig() {
  const cfg = safeJsonParse(await redisCmd("GET", KEY_CONFIG), null);
  if (cfg && typeof cfg === "object") {
    return { ...DEFAULT_CONFIG, ...cfg };
  }
  return { ...DEFAULT_CONFIG };
}

async function saveConfig(cfg) {
  await redisCmd("SET", KEY_CONFIG, JSON.stringify(cfg));
}

function readStaticManifest() {
  try {
    const p = path.join(process.cwd(), "audio", "manifest.json");
    if (fs.existsSync(p)) {
      const m = JSON.parse(fs.readFileSync(p, "utf8"));
      return {
        buzzFirst: m.buzzFirst || FALLBACK_MANIFEST.buzzFirst,
        buzz: Array.isArray(m.buzz) ? m.buzz.slice() : FALLBACK_MANIFEST.buzz.slice(),
        hit: Array.isArray(m.hit) ? m.hit.slice() : FALLBACK_MANIFEST.hit.slice(),
        miss: Array.isArray(m.miss) ? m.miss.slice() : FALLBACK_MANIFEST.miss.slice(),
        shoot: Array.isArray(m.shoot) ? m.shoot.slice() : FALLBACK_MANIFEST.shoot.slice(),
      };
    }
  } catch (_) {}
  return {
    buzzFirst: FALLBACK_MANIFEST.buzzFirst,
    buzz: FALLBACK_MANIFEST.buzz.slice(),
    hit: FALLBACK_MANIFEST.hit.slice(),
    miss: FALLBACK_MANIFEST.miss.slice(),
    shoot: FALLBACK_MANIFEST.shoot.slice(),
  };
}

async function getCombinedAudio() {
  const base = readStaticManifest();
  const pools = {
    buzz: base.buzz.slice(),
    hit: base.hit.slice(),
    miss: base.miss.slice(),
    shoot: base.shoot.slice(),
  };
  try {
    const map = parseHGetAll(await redisCmd("HGETALL", KEY_AUDIO_CUSTOM));
    for (const [k, raw] of Object.entries(map)) {
      const rec = safeJsonParse(raw, null);
      if (!rec || !ALLOWED_AUDIO_CATEGORIES.has(rec.category) || !rec.name) continue;
      const url = `/api/audio/blob/${rec.category}/${encodeURIComponent(rec.name)}`;
      if (!pools[rec.category].includes(url)) {
        pools[rec.category].push(url);
      }
    }
  } catch (_) {}
  return pools;
}

async function getCurrentUser(req) {
  const cookies = parseCookies(req.headers && req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;
  const th = tokenHash(rawToken);
  const sess = safeJsonParse(await redisCmd("GET", `${PREFIX_SESSION}${th}`), null);
  if (!sess || !sess.username) return null;
  if (sess.expiresAt && sess.expiresAt < Date.now()) {
    await redisCmd("DEL", `${PREFIX_SESSION}${th}`).catch(() => {});
    return null;
  }
  const matched = await getUserByName(sess.username);
  if (!matched) return null; // Immediately invalidates deleted users!
  return {
    username: matched.username,
    role: matched.role || "player",
    accountId: matched.accountId || String(matched.createdAt || ""),
    bestScore: Number(matched.bestScore) || 0,
    avatar: matched.avatar || null,
    highestLevel: Number(matched.highestLevel) || 0,
    levelsCompleted: Number(matched.levelsCompleted) || 0,
    progress: matched.progress || null,
  };
}

// ---------------------------------------------------------
// Leaderboard & Match History helpers (identical to server.py)
// ---------------------------------------------------------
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

function computeLbEntry(u) {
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

function getMimeForAudio(filename) {
  const ext = path.extname(String(filename || "")).toLowerCase();
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".wav") return "audio/wav";
  if (ext === ".ogg") return "audio/ogg";
  if (ext === ".m4a") return "audio/mp4";
  if (ext === ".webm") return "audio/webm";
  return "application/octet-stream";
}

function extractRoute(req) {
  if (req.query && req.query.__route) {
    return decodeURIComponent(String(req.query.__route));
  }
  const u = new URL(req.url || "/", "http://localhost");
  const qRoute = u.searchParams.get("__route");
  if (qRoute) return decodeURIComponent(qRoute);
  return decodeURIComponent(u.pathname);
}

const RANK_TITLES = {
  1: "King Sniper",
  2: "Silver Swatter",
  3: "Bronze Clapper",
};
const RANK_ICONS = { 1: "👑", 2: "🥈", 3: "🥉" };

async function getLeaderboardAndAnnouncements(meLower = "", recordOvertakes = true) {
  const users = await getAllUsers();
  // Exclude admin completely from leaderboard rankings & counts!
  const ranked = users
    .filter((u) => (u.role || "player") !== "admin")
    .map(computeLbEntry)
    .filter((x) => x.hasPlayed);
  ranked.sort(
    (a, b) =>
      b.rating - a.rating ||
      b.highestLevel - a.highestLevel ||
      b.accuracy - a.accuracy ||
      b.bestScore - a.bestScore
  );
  let myEntry = null;
  ranked.forEach((item, idx) => {
    item.rank = idx + 1;
    item.isMe = Boolean(meLower && item.username.toLowerCase() === meLower);
    if (item.isMe) myEntry = item;
  });

  let announcements = safeJsonParse(await redisCmd("GET", KEY_LB_ANNOUNCEMENTS), []);
  if (!Array.isArray(announcements)) announcements = [];
  let annsTrimmed = false;
  if (announcements.length > MAX_ANNOUNCEMENTS) {
    announcements = announcements.slice(-MAX_ANNOUNCEMENTS);
    annsTrimmed = true;
  }

  if (recordOvertakes) {
    const prevTop3Raw = safeJsonParse(await redisCmd("GET", KEY_LB_TOP3_SNAP), null);
    const prevTop3 = Array.isArray(prevTop3Raw) ? prevTop3Raw : [];
    const curTop3 = ranked.slice(0, 3).map((x) => ({
      rank: x.rank,
      username: x.username,
      rating: x.rating,
    }));

    // Build previous rank lookup
    const prevRankOf = new Map();
    prevTop3.forEach((p, idx) => {
      if (p && p.username) prevRankOf.set(String(p.username).toLowerCase(), idx + 1);
    });

    const nowSec = Math.floor(Date.now() / 1000);
    const newAnns = [];
    // Only emit overtake alerts if we had a prior snapshot (avoids spam on very first boot)
    if (prevTop3Raw !== null) {
      for (let i = 0; i < curTop3.length; i++) {
        const cur = curTop3[i];
        const prevAtSlot = prevTop3[i];
        const curKey = cur.username.toLowerCase();
        const prevKey = prevAtSlot && prevAtSlot.username ? String(prevAtSlot.username).toLowerCase() : "";
        if (curKey === prevKey) continue;

        const oldRank = prevRankOf.get(curKey) || 99;
        if (oldRank <= cur.rank) continue; // Only celebrate moving UP into a top-3 slot

        // Verify previous occupant still exists in the game (skip rename/delete artifacts)
        const prevStillExists = prevKey && ranked.some((r) => r.username.toLowerCase() === prevKey);
        const title = RANK_TITLES[cur.rank] || `#${cur.rank}`;
        const icon = RANK_ICONS[cur.rank] || "🏆";
        const message = prevStillExists
          ? `${icon} ${cur.username} (${cur.rating.toLocaleString()} pts) overtook ${prevAtSlot.username} to become the new #${cur.rank} ${title}! Congrats! 🎉`
          : `${icon} ${cur.username} (${cur.rating.toLocaleString()} pts) claimed #${cur.rank} ${title}! Congrats! 🎉`;

        newAnns.push({
          id: `ann-${nowSec}-${cur.rank}-${crypto.randomBytes(2).toString("hex")}`,
          at: nowSec,
          type: prevStillExists ? "overtake" : "claim",
          rank: cur.rank,
          winner: cur.username,
          winnerScore: cur.rating,
          overtaken: prevStillExists ? prevAtSlot.username : null,
          message,
        });
      }
    }

    const snapChanged =
      JSON.stringify(prevTop3.map((x) => [x.username, x.rank])) !==
      JSON.stringify(curTop3.map((x) => [x.username, x.rank]));

    if (newAnns.length > 0) {
      announcements = announcements.concat(newAnns).slice(-MAX_ANNOUNCEMENTS);
      await redisCmd("SET", KEY_LB_ANNOUNCEMENTS, JSON.stringify(announcements));
    } else if (annsTrimmed) {
      await redisCmd("SET", KEY_LB_ANNOUNCEMENTS, JSON.stringify(announcements));
    }
    if (prevTop3Raw === null || snapChanged) {
      await redisCmd("SET", KEY_LB_TOP3_SNAP, JSON.stringify(curTop3));
    }
  }

  return {
    ranked,
    leaderboard: ranked.slice(0, 10),
    totalRanked: ranked.length,
    myEntry,
    announcements: announcements.slice().reverse(),
  };
}

// ---------------------------------------------------------
// Main Vercel Serverless Handler
// ---------------------------------------------------------
module.exports = async function handler(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  let route = "/api/health";
  try {
    route = extractRoute(req);
  } catch (_) {
    return sendJson(res, 400, { error: "Invalid URL" });
  }

  try {
    // Health check (always reports whether Redis is configured)
    if (route === "/api/health" && method === "GET") {
      const cfg = getRedisConfig();
      if (!cfg.configured) {
        return sendJson(res, 503, {
          ok: false,
          configured: false,
          db: "upstash",
          code: "DB_NOT_CONFIGURED",
          error:
            "Upstash Redis is not connected yet. In Vercel Dashboard go to Storage → Create Database → Upstash Redis, connect it to this project, and redeploy.",
        });
      }
      await redisCmd("PING");
      return sendJson(res, 200, { ok: true, configured: true, db: "upstash" });
    }

    // Config & Audio
    if (route === "/api/config" && method === "GET") {
      const config = await getConfig();
      const audio = await getCombinedAudio();
      return sendJson(res, 200, { config, audio });
    }

    if (route === "/api/config" && method === "PUT") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const body = await readBody(req);
      const cfg = await getConfig();
      if (typeof body.gameTitle === "string" && body.gameTitle.trim()) {
        cfg.gameTitle = body.gameTitle.trim().slice(0, 48);
      }
      if (Array.isArray(body.levels) && body.levels.length > 0) {
        const clean = [];
        for (let i = 0; i < Math.min(50, body.levels.length); i++) {
          const item = body.levels[i] || {};
          clean.push({
            level: Math.max(1, Number(item.level) || i + 1),
            target: Math.max(1, Math.min(100, Number(item.target) || 5)),
          });
        }
        clean.sort((a, b) => a.level - b.level);
        cfg.levels = clean;
      }
      if (body.defaultTargetIncrement != null) {
        cfg.defaultTargetIncrement = Math.max(1, Math.min(25, Number(body.defaultTargetIncrement) || 2));
      }
      if (body.faceScale != null) {
        cfg.faceScale = Math.max(0.5, Math.min(2.0, Number(body.faceScale) || 1.05));
      }
      await saveConfig(cfg);
      return sendJson(res, 200, { ok: true, config: cfg });
    }

    if (route === "/api/audio" && method === "GET") {
      const audio = await getCombinedAudio();
      return sendJson(res, 200, { audio });
    }

    if (route.startsWith("/api/audio/blob/") && method === "GET") {
      const rest = route.slice("/api/audio/blob/".length);
      const parts = rest.split("/");
      if (parts.length !== 2) return sendJson(res, 400, { error: "Invalid audio path" });
      const cat = parts[0];
      const fname = parts[1];
      const rec = safeJsonParse(await redisCmd("HGET", KEY_AUDIO_CUSTOM, `${cat}/${fname}`), null);
      if (!rec || !rec.dataUrl) return sendJson(res, 404, { error: "Audio clip not found" });
      const comma = String(rec.dataUrl).indexOf(",");
      const b64 = comma >= 0 ? rec.dataUrl.slice(comma + 1) : rec.dataUrl;
      const buf = Buffer.from(b64, "base64");
      res.statusCode = 200;
      res.setHeader("Content-Type", getMimeForAudio(fname));
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.end(buf);
      return;
    }

    if (route.startsWith("/api/audio/") && method === "POST") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const cat = route.slice("/api/audio/".length).replace(/^\/+|\/+$/g, "");
      if (!ALLOWED_AUDIO_CATEGORIES.has(cat)) return sendJson(res, 400, { error: "Invalid audio category" });
      const body = await readBody(req);
      const safe = String(body.filename || "clip.mp3").replace(/[^a-zA-Z0-9._-]+/g, "_");
      const ext = path.extname(safe).toLowerCase();
      if (!ALLOWED_AUDIO_EXTS.has(ext)) return sendJson(res, 400, { error: "Unsupported audio format" });
      const dataUrl = String(body.dataBase64 || "");
      if (!dataUrl || dataUrl.length > 3.6 * 1024 * 1024) {
        return sendJson(res, 400, { error: "Audio file too large for serverless upload (keep under ~2.5 MB)." });
      }
      await redisCmd(
        "HSET",
        KEY_AUDIO_CUSTOM,
        `${cat}/${safe}`,
        JSON.stringify({ category: cat, name: safe, dataUrl, addedAt: Date.now() })
      );
      const audio = await getCombinedAudio();
      return sendJson(res, 200, { ok: true, audio });
    }

    if (route.startsWith("/api/audio/") && method === "DELETE") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const rest = route.slice("/api/audio/".length).replace(/^\/+|\/+$/g, "");
      const parts = rest.split("/");
      if (parts.length !== 2) return sendJson(res, 400, { error: "Invalid audio delete path" });
      await redisCmd("HDEL", KEY_AUDIO_CUSTOM, `${parts[0]}/${parts[1]}`);
      const audio = await getCombinedAudio();
      return sendJson(res, 200, { ok: true, audio });
    }

    // Face sticker
    if (route === "/api/face" && method === "POST") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const body = await readBody(req);
      const dataUrl = String(body.dataUrl || "");
      if (!dataUrl.startsWith("data:image/")) return sendJson(res, 400, { error: "Invalid face image" });
      if (dataUrl.length > 1.8 * 1024 * 1024) return sendJson(res, 400, { error: "Face image too large" });
      const cfg = await getConfig();
      cfg.faceSticker = dataUrl;
      cfg.faceVersion = Date.now();
      if (body.faceScale != null) {
        cfg.faceScale = Math.max(0.5, Math.min(2.0, Number(body.faceScale) || 1.05));
      }
      await saveConfig(cfg);
      return sendJson(res, 200, { ok: true, config: cfg });
    }

    if (route === "/api/face" && method === "DELETE") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const cfg = await getConfig();
      cfg.faceSticker = null;
      cfg.faceVersion = Date.now();
      await saveConfig(cfg);
      return sendJson(res, 200, { ok: true, config: cfg });
    }

    // Auth
    if (route === "/api/auth/me" && method === "GET") {
      const user = await getCurrentUser(req);
      return sendJson(res, 200, { user });
    }

    if (route === "/api/auth/login" && method === "POST") {
      const body = await readBody(req);
      const username = String(body.username || "").trim();
      const rawPassword = String(body.password || "");
      const requireAdmin = Boolean(body.requireAdmin);

      if (!username) return sendJson(res, 400, { error: "Nickname is required!" });
      if (username.length > 32) return sendJson(res, 400, { error: "Nickname must be 32 characters or less." });

      let usedDefaultPassword = false;
      let password = rawPassword;
      if (password === "" && !requireAdmin) {
        password = "1234";
        usedDefaultPassword = true;
      } else if (password === "" && requireAdmin) {
        return sendJson(res, 400, { error: "Admin password is required." });
      }

      const nowSec = Math.floor(Date.now() / 1000);
      let matched = await getUserByName(username);
      let created = false;

      if (!matched) {
        if (requireAdmin) return sendJson(res, 401, { error: "Invalid admin credentials." });
        const { salt, hash } = hashPassword(password);
        matched = {
          username,
          accountId: crypto.randomBytes(8).toString("hex"),
          role: "player",
          salt,
          hash,
          algo: `pbkdf2_sha256$${PBKDF2_ITERS}`,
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
        await saveUser(matched);
        created = true;
      } else {
        if (!verifyPassword(password, matched.salt, matched.hash)) {
          return sendJson(res, 401, {
            error: usedDefaultPassword
              ? "Wrong password! (Default password 1234 did not match this nickname.)"
              : "Wrong password for this nickname.",
          });
        }
        if (requireAdmin && matched.role !== "admin") {
          return sendJson(res, 403, { error: "This account is not an admin." });
        }
        matched.lastLoginAt = nowSec;
        matched.loginCount = (Number(matched.loginCount) || 0) + 1;
        await saveUser(matched);
      }

      const rawToken = crypto.randomBytes(32).toString("base64url");
      const th = tokenHash(rawToken);
      await redisCmd(
        "SET",
        `${PREFIX_SESSION}${th}`,
        JSON.stringify({
          username: matched.username,
          role: matched.role || "player",
          createdAt: Date.now(),
          expiresAt: Date.now() + SESSION_TTL_SEC * 1000,
        }),
        "EX",
        String(SESSION_TTL_SEC)
      );

      return sendJson(
        res,
        200,
        {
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
        },
        { "Set-Cookie": buildCookieHeader(rawToken, req) }
      );
    }

    if (route === "/api/auth/logout" && method === "POST") {
      const cookies = parseCookies(req.headers && req.headers.cookie);
      const rawToken = cookies[SESSION_COOKIE_NAME];
      if (rawToken) {
        await redisCmd("DEL", `${PREFIX_SESSION}${tokenHash(rawToken)}`).catch(() => {});
      }
      return sendJson(res, 200, { ok: true }, { "Set-Cookie": buildCookieHeader("", req, 0) });
    }

    if (route === "/api/auth/password" && method === "POST") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const body = await readBody(req);
      const currentPw = String(body.currentPassword || "");
      const newPw = String(body.newPassword || "");
      if (newPw.length < 6) return sendJson(res, 400, { error: "New password must be at least 6 characters" });
      const target = await getUserByName(me.username);
      if (!target || !verifyPassword(currentPw, target.salt, target.hash)) {
        return sendJson(res, 400, { error: "Current password is incorrect" });
      }
      const { salt, hash } = hashPassword(newPw);
      target.salt = salt;
      target.hash = hash;
      await saveUser(target);
      return sendJson(res, 200, { ok: true });
    }

    // Player avatar (small resized data URL stored safely on user record)
    if (route === "/api/player/avatar" && method === "POST") {
      const me = await getCurrentUser(req);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const body = await readBody(req);
      const dataUrl = body.dataUrl ? String(body.dataUrl) : "";
      if (dataUrl && (!dataUrl.startsWith("data:image/") || dataUrl.length > 420 * 1024)) {
        return sendJson(res, 400, { error: "Invalid or oversized profile image (keep under 300 KB)." });
      }
      const u = await getUserByName(me.username);
      if (u) {
        u.avatar = dataUrl || null;
        await saveUser(u);
      }
      return sendJson(res, 200, { ok: true, avatar: dataUrl || null });
    }

    // Player stats & progress
    if (route === "/api/player/score" && method === "POST") {
      const me = await getCurrentUser(req);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const body = await readBody(req);
      const sc = Math.max(0, Math.min(1_000_000, Number(body.score) || 0));
      const u = await getUserByName(me.username);
      if (u && sc > (Number(u.bestScore) || 0)) {
        u.bestScore = sc;
        await saveUser(u);
      }
      return sendJson(res, 200, { bestScore: u ? Number(u.bestScore) || 0 : sc });
    }

    if (route === "/api/player/progress" && method === "POST") {
      const me = await getCurrentUser(req);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const body = await readBody(req);
      const nowSec = Math.floor(Date.now() / 1000);
      const progress = {
        level: Math.max(1, Math.min(999, Number(body.level) || 1)),
        levelHits: Math.max(0, Math.min(9999, Number(body.levelHits) || 0)),
        levelShots: Math.max(0, Math.min(99999, Number(body.levelShots) || 0)),
        levelMissed: Math.max(0, Math.min(99999, Number(body.levelMissed) || 0)),
        score: Math.max(0, Math.min(1_000_000, Number(body.score) || 0)),
        shotsFired: Math.max(0, Math.min(1_000_000, Number(body.shotsFired) || 0)),
        mosquitoesMissed: Math.max(0, Math.min(1_000_000, Number(body.mosquitoesMissed) || 0)),
        inProgress: Boolean(body.inProgress),
        attemptId: String(body.attemptId || "").trim().slice(0, 64),
        accountId: me.accountId || "",
        updatedAt: nowSec,
      };
      const u = await getUserByName(me.username);
      if (u) {
        u.progress = progress;
        if (progress.score > (Number(u.bestScore) || 0)) u.bestScore = progress.score;
        if (progress.score > (Number(u.careerHits) || 0)) u.careerHits = progress.score;
        if (progress.shotsFired > (Number(u.careerShots) || 0)) u.careerShots = progress.shotsFired;
        u.lastPlayedAt = nowSec;
        await saveUser(u);
      }
      return sendJson(res, 200, { ok: true, progress, bestScore: u ? Number(u.bestScore) || 0 : progress.score });
    }

    if (route === "/api/player/activity" && method === "POST") {
      const me = await getCurrentUser(req);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const body = await readBody(req);
      const event = String(body.event || "").trim();
      if (!["start", "level_complete", "level_attempt"].includes(event)) {
        return sendJson(res, 400, { error: "Unknown activity event" });
      }
      const u = await getUserByName(me.username);
      if (!u) return sendJson(res, 401, { error: "Account no longer exists" });

      const nowSec = Math.floor(Date.now() / 1000);
      const today = todayStr();

      if (event === "start") {
        u.totalPlays = (Number(u.totalPlays) || 0) + 1;
        u.playsByDay = u.playsByDay && typeof u.playsByDay === "object" ? u.playsByDay : {};
        u.playsByDay[today] = (Number(u.playsByDay[today]) || 0) + 1;
        const keys = Object.keys(u.playsByDay).sort();
        if (keys.length > 30) {
          for (const oldKey of keys.slice(0, keys.length - 30)) {
            delete u.playsByDay[oldKey];
          }
        }
        u.lastPlayedAt = nowSec;
      } else if (event === "level_complete") {
        const lvl = Math.max(1, Math.min(999, Number(body.level) || 1));
        const stars = Math.max(1, Math.min(3, Number(body.stars) || 1));
        const lvlHits = Math.max(0, Math.min(9999, Number(body.hits) || 0));
        const lvlShots = Math.max(0, Math.min(99999, Number(body.shots) || 0));
        const lvlMissed = Math.max(0, Math.min(99999, Number(body.missed) || 0));
        const attemptId = String(body.attemptId || "").trim().slice(0, 64);
        const runScore = Math.max(0, Math.min(1_000_000, Number(body.score) || 0));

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
          attemptId,
          lvl,
          result: "cleared",
          hits: lvlHits,
          shots: lvlShots,
          mosqMissed: lvlMissed,
          stars,
          score: runScore,
          nowSec,
        });
        u.lastPlayedAt = nowSec;
      } else if (event === "level_attempt") {
        const lvl = Math.max(1, Math.min(999, Number(body.level) || 1));
        const lvlHits = Math.max(0, Math.min(9999, Number(body.hits) || 0));
        const lvlShots = Math.max(0, Math.min(99999, Number(body.shots) || 0));
        const lvlMissed = Math.max(0, Math.min(99999, Number(body.missed) || 0));
        const attemptId = String(body.attemptId || "").trim().slice(0, 64);
        const runScore = Math.max(0, Math.min(1_000_000, Number(body.score) || 0));
        if (lvlShots > 0 || lvlHits > 0 || lvlMissed > 0) {
          upsertAttemptAndLevelStats(u, {
            attemptId,
            lvl,
            result: "stopped",
            hits: lvlHits,
            shots: lvlShots,
            mosqMissed: lvlMissed,
            stars: 0,
            score: runScore,
            nowSec,
          });
        }
        u.lastPlayedAt = nowSec;
      }
      await saveUser(u);
      if (event === "level_complete") {
        await getLeaderboardAndAnnouncements(me.username.toLowerCase(), true).catch(() => {});
      }
      return sendJson(res, 200, { ok: true });
    }

    // Shared global leaderboard (admin excluded; includes live overtake announcements!)
    if (route === "/api/leaderboard" && method === "GET") {
      const me = await getCurrentUser(req);
      const meLower = me ? me.username.toLowerCase() : "";
      const lb = await getLeaderboardAndAnnouncements(meLower, true);
      return sendJson(res, 200, {
        leaderboard: lb.leaderboard,
        totalRanked: lb.totalRanked,
        myEntry: lb.myEntry,
        announcements: lb.announcements,
      });
    }

    if (route.startsWith("/api/leaderboard/player/") && method === "GET") {
      const rawName = decodeURIComponent(route.slice("/api/leaderboard/player/".length)).trim().toLowerCase();
      if (!rawName) return sendJson(res, 400, { error: "Player name required" });
      const me = await getCurrentUser(req);
      const users = await getAllUsers();
      const target = users.find((u) => u.username.toLowerCase() === rawName);
      if (!target) return sendJson(res, 404, { error: "Player not found" });
      // Hide admin profile from non-admin leaderboard lookups
      if ((target.role || "player") === "admin" && (!me || me.role !== "admin")) {
        return sendJson(res, 404, { error: "Player not found" });
      }

      const ranked = users
        .filter((u) => (u.role || "player") !== "admin")
        .map(computeLbEntry)
        .filter((x) => x.hasPlayed);
      ranked.sort(
        (a, b) =>
          b.rating - a.rating ||
          b.highestLevel - a.highestLevel ||
          b.accuracy - a.accuracy ||
          b.bestScore - a.bestScore
      );
      const rankIdx = ranked.findIndex((x) => x.username.toLowerCase() === rawName);
      const summary = computeLbEntry(target);
      summary.rank = rankIdx >= 0 ? rankIdx + 1 : null;
      summary.lastPlayedAt = target.lastPlayedAt || null;
      summary.createdAt = target.createdAt || null;

      const starsMap = target.levelStars && typeof target.levelStars === "object" ? target.levelStars : {};
      const lstats = target.levelStats && typeof target.levelStats === "object" ? target.levelStats : {};
      const lvlSet = new Set(
        [...Object.keys(lstats), ...Object.keys(starsMap)].filter((k) => /^\d+$/.test(k)).map(Number)
      );
      const levels = Array.from(lvlSet)
        .sort((a, b) => a - b)
        .map((lkInt) => {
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
      const attempts = Array.isArray(target.attemptHistory) ? target.attemptHistory.slice().reverse() : [];
      return sendJson(res, 200, {
        player: summary,
        levels,
        attempts,
        playsByDay: target.playsByDay && typeof target.playsByDay === "object" ? target.playsByDay : {},
      });
    }

    // Player feedback & bug reports (stored separately in gs:feedbacks — never touches gs:users!)
    if (route === "/api/feedback" && method === "POST") {
      const me = await getCurrentUser(req);
      if (!me) return sendJson(res, 401, { error: "Please log in first to send feedback." });
      const body = await readBody(req);
      const message = String(body.message || "").trim();
      if (!message) return sendJson(res, 400, { error: "Please type your feedback message." });
      if (message.length > 1000) return sendJson(res, 400, { error: "Feedback must be 1000 characters or less." });
      const rawCat = String(body.category || "message").trim().toLowerCase();
      const category = ALLOWED_FEEDBACK_CATEGORIES.has(rawCat) ? rawCat : "message";
      const lvl = Math.max(1, Math.min(999, Number(body.level) || 1));
      const nowSec = Math.floor(Date.now() / 1000);
      const entry = {
        id: `fb-${nowSec}-${crypto.randomBytes(4).toString("hex")}`,
        username: me.username,
        category,
        message,
        level: lvl,
        at: nowSec,
      };
      let list = safeJsonParse(await redisCmd("GET", KEY_FEEDBACKS), []);
      if (!Array.isArray(list)) list = [];
      list.push(entry);
      if (list.length > MAX_FEEDBACKS) list = list.slice(-MAX_FEEDBACKS);
      await redisCmd("SET", KEY_FEEDBACKS, JSON.stringify(list));
      return sendJson(res, 200, { ok: true, feedback: entry });
    }

    if (route === "/api/admin/feedbacks" && method === "GET") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      let list = safeJsonParse(await redisCmd("GET", KEY_FEEDBACKS), []);
      if (!Array.isArray(list)) list = [];
      const sorted = list.slice().reverse();
      return sendJson(res, 200, { feedbacks: sorted, count: sorted.length });
    }

    if (route.startsWith("/api/admin/feedbacks/") && method === "DELETE") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const fid = decodeURIComponent(route.slice("/api/admin/feedbacks/".length)).trim();
      if (!fid) return sendJson(res, 400, { error: "Feedback id required" });
      let list = safeJsonParse(await redisCmd("GET", KEY_FEEDBACKS), []);
      if (!Array.isArray(list)) list = [];
      const next = list.filter((item) => item && String(item.id) !== fid);
      if (next.length === list.length) return sendJson(res, 404, { error: "Feedback not found" });
      await redisCmd("SET", KEY_FEEDBACKS, JSON.stringify(next));
      return sendJson(res, 200, { ok: true, removed: fid, count: next.length });
    }

    // Admin custom announcement notifications (stored in gs:lb_announcements, capped at 7 FIFO — never touches gs:users!)
    if (route === "/api/admin/notifications" && method === "GET") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      let list = safeJsonParse(await redisCmd("GET", KEY_LB_ANNOUNCEMENTS), []);
      if (!Array.isArray(list)) list = [];
      const capped = list.slice(-MAX_ANNOUNCEMENTS);
      return sendJson(res, 200, { notifications: capped.slice().reverse(), max: MAX_ANNOUNCEMENTS });
    }

    if (route === "/api/admin/notifications" && method === "POST") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const body = await readBody(req);
      const message = String(body.message || "").trim();
      if (!message) return sendJson(res, 400, { error: "Please write an announcement message." });
      if (message.length > 280) return sendJson(res, 400, { error: "Announcement must be 280 characters or less." });
      const nowSec = Math.floor(Date.now() / 1000);
      const entry = {
        id: `ann-admin-${nowSec}-${crypto.randomBytes(3).toString("hex")}`,
        at: nowSec,
        type: "admin",
        rank: 0,
        winner: me.username,
        winnerScore: 0,
        overtaken: null,
        message,
      };
      let list = safeJsonParse(await redisCmd("GET", KEY_LB_ANNOUNCEMENTS), []);
      if (!Array.isArray(list)) list = [];
      list = list.concat([entry]).slice(-MAX_ANNOUNCEMENTS);
      await redisCmd("SET", KEY_LB_ANNOUNCEMENTS, JSON.stringify(list));
      return sendJson(res, 200, {
        ok: true,
        notification: entry,
        notifications: list.slice().reverse(),
      });
    }

    if (route.startsWith("/api/admin/notifications/") && method === "DELETE") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const nid = decodeURIComponent(route.slice("/api/admin/notifications/".length)).trim();
      if (!nid) return sendJson(res, 400, { error: "Notification id required" });
      let list = safeJsonParse(await redisCmd("GET", KEY_LB_ANNOUNCEMENTS), []);
      if (!Array.isArray(list)) list = [];
      const next = list.filter((it) => it && String(it.id) !== nid);
      if (next.length === list.length) return sendJson(res, 404, { error: "Notification not found" });
      await redisCmd("SET", KEY_LB_ANNOUNCEMENTS, JSON.stringify(next));
      return sendJson(res, 200, { ok: true, removed: nid, notifications: next.slice().reverse() });
    }

    // Admin endpoints
    if (route === "/api/admin/users" && method === "GET") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const today = todayStr();
      const all = await getAllUsers();
      let playsTodayTotal = 0;
      let levelsCompletedTotal = 0;
      const users = all.map((u) => {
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
      return sendJson(res, 200, {
        today,
        summary: { totalUsers: users.length, playsTodayTotal, levelsCompletedTotal },
        users,
      });
    }

    if (route.startsWith("/api/admin/users/") && method === "DELETE") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const rawName = decodeURIComponent(route.slice("/api/admin/users/".length)).trim();
      if (!rawName) return sendJson(res, 400, { error: "Username is required" });
      const target = await getUserByName(rawName);
      if (!target) return sendJson(res, 404, { error: "User not found" });
      if (target.role === "admin") return sendJson(res, 400, { error: "Cannot delete admin account" });
      await redisCmd("HDEL", KEY_USERS, target.username.toLowerCase());
      return sendJson(res, 200, { ok: true, removed: target.username });
    }

    if (route === "/api/admin/export" && method === "GET") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const config = await getConfig();
      const users = await getAllUsers();
      return sendJson(res, 200, {
        exportedAt: Math.floor(Date.now() / 1000),
        config,
        users,
      });
    }

    if (route === "/api/admin/import" && method === "POST") {
      const me = await getCurrentUser(req);
      if (!me || me.role !== "admin") return sendJson(res, 403, { error: "Admin access required" });
      const body = await readBody(req);
      let mergedUsers = 0;
      if (Array.isArray(body.users)) {
        for (const inc of body.users) {
          if (!inc || !inc.username || !inc.salt || !inc.hash) continue;
          const cur = await getUserByName(inc.username);
          if (cur) {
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
            cur.totalMosquitoesMissed = Math.max(
              Number(cur.totalMosquitoesMissed) || 0,
              Number(inc.totalMosquitoesMissed) || 0
            );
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
            await saveUser(cur);
          } else {
            if (!inc.accountId) inc.accountId = crypto.randomBytes(8).toString("hex");
            await saveUser(inc);
          }
          mergedUsers += 1;
        }
      }
      if (body.config && typeof body.config === "object") {
        const cfg = await getConfig();
        if (Array.isArray(body.config.levels) && body.config.levels.length) cfg.levels = body.config.levels;
        if (body.config.defaultTargetIncrement != null) {
          cfg.defaultTargetIncrement = Math.max(1, Math.min(25, Number(body.config.defaultTargetIncrement) || 2));
        }
        await saveConfig(cfg);
      }
      return sendJson(res, 200, { ok: true, mergedUsers });
    }

    return sendJson(res, 404, { error: `API route not found: ${method} ${route}` });
  } catch (err) {
    const status = err && err.status ? err.status : 500;
    const code = err && err.code ? err.code : undefined;
    console.error(`[GoonAPI] ${method} ${route} failed:`, err);
    return sendJson(res, status, { error: (err && err.message) || "Server error", ...(code ? { code } : {}) });
  }
};
