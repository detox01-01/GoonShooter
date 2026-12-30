/**
 * Goon Shooter — Vercel Serverless API backed by Upstash Redis (via Vercel Storage).
 * Zero external npm dependencies: uses Node built-in crypto, fs, path, and global fetch.
 *
 * Performance & Security architecture:
 *   - Separate hardened Admin auth (`gs_admin` HMAC cookie, dedicated `/api/admin/login`,
 *     RFC 6238 TOTP 2FA, brute-force IP lockout, Origin/CSRF checks, capped audit log).
 *   - Stateless HMAC-signed player session cookies (`gs_session`) with backward compatibility
 *     for existing Redis session tokens + instant revocation map (`gs:revoked_users`).
 *   - Split heavy blobs out of `gs:users` (`gs:face:<u`, `gs:avatar:<u`, `gs:hist:<u`) with
 *     100% backward-compatible lazy read fallbacks so zero existing player data is lost.
 *   - Tiny audio metadata index (`gs:audio_meta`) so `/api/config` NEVER runs HGETALL on blobs.
 *   - Precomputed Edge-cached leaderboard (`gs:lb_cache`, `s-maxage=30, stale-while-revalidate=60`).
 *   - Optional Google Sign-In (`GOOGLE_CLIENT_ID` env var, server-side token verification).
 */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PBKDF2_ITERS = 100000;
const SESSION_COOKIE_NAME = "gs_session";
const ADMIN_COOKIE_NAME = "gs_admin";
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 days for players
const ADMIN_TTL_SEC = 60 * 60 * 8; // 8 hours for admin
const ALLOWED_AUDIO_CATEGORIES = new Set(["buzz", "hit", "miss", "shoot"]);
const ALLOWED_AUDIO_EXTS = new Set([".mp3", ".wav", ".ogg", ".m4a", ".webm"]);
const ALLOWED_FEEDBACK_CATEGORIES = new Set(["bug", "idea", "message", "report"]);

// Redis keys (100% compatible with existing Upstash Redis data)
const KEY_USERS = "gs:users"; // Hash: lower(username) -> lean JSON user object
const KEY_CONFIG = "gs:config"; // String: JSON game config
const KEY_SITE_CONTENT = "gs:site_content"; // String: JSON editable page content (Home, How to Play, Privacy, Terms)
const KEY_AUDIO_CUSTOM = "gs:audio_custom"; // Hash: key -> JSON { category, region, name, dataUrl, addedAt }
const KEY_AUDIO_META = "gs:audio_meta"; // String: lightweight JSON URL index (no base64 blobs!)
const PREFIX_SESSION = "gs:session:"; // Legacy Redis sessions (read fallback only)
const PREFIX_FACE = "gs:face:"; // String: JSON { dataUrl, faceScale, updatedAt }
const PREFIX_AVATAR = "gs:avatar:"; // String: dataUrl
const PREFIX_MEDIA = "gs:site_media:"; // String: dataUrl for admin-customized website branding/images
const ALLOWED_MEDIA_SLOTS = new Set(["logo", "heroArt", "bgDesktop", "bgMobile", "ogCover"]);
const PREFIX_HIST = "gs:hist:"; // String: JSON { attemptHistory, levelStats }
const KEY_LB_CACHE = "gs:lb_cache"; // String: precomputed Top 50 + announcements + builtAt
const KEY_LB_TOP3_SNAP = "gs:lb_top3_snap";
const KEY_LB_ANNOUNCEMENTS = "gs:lb_announcements";
const KEY_PLAYER_NOTIFS = "gs:player_notifs"; // Private @mention admin notifications (NEVER in public lb_cache!)
const MAX_PLAYER_NOTIFS = 50;
const KEY_FEEDBACKS = "gs:feedbacks";
const KEY_ADMIN_2FA = "gs:admin_2fa"; // String: JSON { enabled, secret, enabledAt }
const KEY_ADMIN_2FA_PENDING = "gs:admin_totp_pending"; // String (EX 600): { secret, createdAt }
const KEY_ADMIN_AUDIT = "gs:admin_audit"; // String: capped JSON array (max 100)
const KEY_REVOKED = "gs:revoked_users"; // String: JSON map { lower(username): { revokedAt, accountId } }
const PREFIX_ADMIN_RL = "gs:admin_rl:"; // String (EX 900): JSON { count, lockedUntil }
const KEY_GOOGLE_SUBS = "gs:google_subs"; // Hash: googleSub -> lower(username) (O(1) Google login!)
const KEY_GOOGLE_EMAILS = "gs:google_emails"; // Hash: lower(email) -> lower(username)

const MAX_ANNOUNCEMENTS = 7;
const MAX_FEEDBACKS = 200;
const MAX_AUDIT = 100;
const ADMIN_RL_MAX_FAILS = 5;
const ADMIN_RL_LOCK_SEC = 15 * 60;
const LB_CACHE_TTL_MS = 25 * 1000;
const LB_REBUILD_MIN_GAP_MS = 20 * 1000; // Throttle full HGETALL rebuilds during spikes

// In-memory warm-instance micro-caches (saves Redis commands during traffic spikes)
const memCache = {
  revoked: { data: null, exp: 0 },
  audioMeta: { data: null, exp: 0 },
  config: { data: null, exp: 0 },
  siteContent: { data: null, exp: 0 },
  lbCache: { data: null, exp: 0 },
  playerNotifs: { data: null, exp: 0 },
  lbRebuildAt: 0,
  rate: new Map(),
};

// Backward-compatible bootstrap fallback (only used if Redis has no admin user AND env vars are unset).
// Set ADMIN_USERNAME, ADMIN_PASSWORD_SALT, ADMIN_PASSWORD_HASH in Vercel env vars to override completely!
const FALLBACK_ADMIN_SALT = "95702233e2c063d9cca4fea07c794076";
const FALLBACK_ADMIN_HASH = "04b5ddd69bf193fc2028b705449446c4f364a873a2374d2e391f938f2ea6d214";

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
    throw new Error(payload.error || `Redis request failed (${resp.status})`);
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
  return typeof raw === "object" ? raw : out;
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
// Secrets, HMAC Cookies, Password Hashing & RFC 6238 TOTP 2FA
// ---------------------------------------------------------
function getPlayerSecret() {
  const explicit = String(process.env.SESSION_SECRET || "").trim();
  if (explicit) return explicit;
  const seed = String(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "gs-local-dev");
  return crypto.createHmac("sha256", seed).update("goon-shooter-player-session-v2").digest("hex");
}

function getAdminSecret() {
  const explicit = String(process.env.ADMIN_SESSION_SECRET || "").trim();
  if (explicit) return explicit;
  const seed = String(process.env.ADMIN_PASSWORD_HASH || process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "gs-local-admin");
  return crypto.createHmac("sha256", seed).update("goon-shooter-admin-session-v2").digest("hex");
}

function getAdminUsername() {
  return String(process.env.ADMIN_USERNAME || "admin").trim() || "admin";
}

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

function b64urlEncode(bufOrStr) {
  return Buffer.from(bufOrStr).toString("base64url");
}

function b64urlDecode(str) {
  return Buffer.from(String(str || ""), "base64url");
}

function signToken(payload, secret) {
  const body = b64urlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `v2.${body}.${sig}`;
}

function verifySignedToken(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v2") return null;
  const [, body, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  } catch (_) {
    return null;
  }
  const payload = safeJsonParse(b64urlDecode(body).toString("utf8"), null);
  if (!payload || (payload.exp && payload.exp < Date.now())) return null;
  return payload;
}

// Pure-Node RFC 3548 Base32 + RFC 6238 TOTP (Google Authenticator / Apple Passwords / Authy)
const BASE32_ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function generateBase32Secret(byteLen = 20) {
  const bytes = crypto.randomBytes(byteLen);
  let bits = 0;
  let value = 0;
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHA[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHA[(value << (5 - bits)) & 31];
  return out;
}

function base32ToBuffer(b32) {
  const clean = String(b32 || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHA.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function totpAtStep(secretB32, step) {
  const key = base32ToBuffer(secretB32);
  if (key.length < 10) return "";
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac("sha1", key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1000000;
  return String(code).padStart(6, "0");
}

function verifyTotp(secretB32, inputCode, windowSteps = 1) {
  const code = String(inputCode || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return false;
  const curStep = Math.floor(Date.now() / 30000);
  const inputBuf = Buffer.from(code);
  for (let w = -windowSteps; w <= windowSteps; w++) {
    const expected = totpAtStep(secretB32, curStep + w);
    if (expected && expected.length === 6) {
      if (crypto.timingSafeEqual(inputBuf, Buffer.from(expected))) return true;
    }
  }
  return false;
}

function buildOtpAuthUri(account, secret) {
  const issuer = "Goon Shooter Admin";
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
}

// ---------------------------------------------------------
// Cookie / Header / CSRF / IP / Rate-limit helpers
// ---------------------------------------------------------
function parseCookies(headerVal) {
  const cookies = {};
  if (!headerVal) return cookies;
  for (const part of String(headerVal).split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        cookies[k] = decodeURIComponent(v);
      } catch (_) {
        cookies[k] = v;
      }
    }
  }
  return cookies;
}

function isHttpsReq(req) {
  const proto = String((req.headers && req.headers["x-forwarded-proto"]) || "").toLowerCase();
  return proto === "https" || process.env.VERCEL === "1";
}

function buildPlayerCookie(rawToken, req, maxAge = SESSION_TTL_SEC) {
  const sec = isHttpsReq(req) ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${sec}`;
}

function buildAdminCookie(rawToken, req, maxAge = ADMIN_TTL_SEC) {
  const sec = isHttpsReq(req) ? "; Secure" : "";
  return `${ADMIN_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${sec}`;
}

async function appendClearAdminCookieIfPresent(req, cookieList, reason) {
  const list = Array.isArray(cookieList) ? cookieList : [cookieList];
  const cookies = parseCookies(req.headers && req.headers.cookie);
  if (cookies[ADMIN_COOKIE_NAME]) {
    const adminSess = await getAdminSession(req).catch(() => null);
    if (adminSess) {
      await logAdminEvent("admin_logout", reason || "Locked admin session", req);
    }
    list.push(buildAdminCookie("", req, 0));
  }
  return list.length === 1 ? list[0] : list;
}

function getClientIp(req) {
  const fwd = String((req.headers && req.headers["x-forwarded-for"]) || "").split(",")[0].trim();
  const real = String((req.headers && req.headers["x-real-ip"]) || "").trim();
  return fwd || real || (req.socket && req.socket.remoteAddress) || "unknown";
}

function isValidOrigin(req) {
  const origin = String((req.headers && req.headers.origin) || "").trim();
  if (!origin) return true; // same-origin non-CORS or server tool
  const host = String((req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "").trim().toLowerCase();
  if (!host) return false;
  try {
    const oHost = new URL(origin).host.toLowerCase();
    return oHost === host;
  } catch (_) {
    return false;
  }
}

function checkMemRateLimit(bucket, ip, maxHits, windowMs) {
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const entry = memCache.rate.get(key);
  if (!entry || entry.resetAt <= now) {
    memCache.rate.set(key, { count: 1, resetAt: now + windowMs });
    if (memCache.rate.size > 4000) {
      for (const [k, v] of memCache.rate.entries()) {
        if (v.resetAt <= now) memCache.rate.delete(k);
      }
    }
    return true;
  }
  entry.count += 1;
  return entry.count <= maxHits;
}

function sendJson(res, status, obj, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (!Object.prototype.hasOwnProperty.call(extraHeaders, "Cache-Control")) {
    res.setHeader("Cache-Control", "no-store, max-age=0");
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try {
      return req.body.trim() ? JSON.parse(req.body) : {};
    } catch (_) {
      const e = new Error("Invalid JSON body");
      e.status = 400;
      throw e;
    }
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > 4.5 * 1024 * 1024) {
        const e = new Error("Payload too large");
        e.status = 413;
        reject(e);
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
      } catch (_) {
        const e = new Error("Invalid JSON body");
        e.status = 400;
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

// ---------------------------------------------------------
// Revocation, Admin Audit Log & 2FA state
// ---------------------------------------------------------
async function getRevokedMap() {
  if (memCache.revoked.data && memCache.revoked.exp > Date.now()) {
    return memCache.revoked.data;
  }
  const map = safeJsonParse(await redisCmd("GET", KEY_REVOKED).catch(() => null), {}) || {};
  memCache.revoked = { data: map, exp: Date.now() + 15000 };
  return map;
}

async function revokeUsername(lowerName, accountId = "") {
  const map = { ...(await getRevokedMap()) };
  map[lowerName] = { revokedAt: Date.now(), accountId };
  // Keep map compact (drop entries older than 31 days — cookies expire in 30 days)
  const cutoff = Date.now() - 31 * 24 * 3600 * 1000;
  for (const [k, v] of Object.entries(map)) {
    if (!v || (Number(v.revokedAt) || 0) < cutoff) delete map[k];
  }
  await redisCmd("SET", KEY_REVOKED, JSON.stringify(map));
  memCache.revoked = { data: map, exp: Date.now() + 15000 };
}

async function getAdmin2faState() {
  const envSecret = String(process.env.ADMIN_TOTP_SECRET || "").trim();
  if (envSecret) {
    return { enabled: true, secret: envSecret, source: "env" };
  }
  const stored = safeJsonParse(await redisCmd("GET", KEY_ADMIN_2FA).catch(() => null), null);
  if (stored && stored.enabled && stored.secret) {
    return { enabled: true, secret: stored.secret, source: "redis", enabledAt: stored.enabledAt || null };
  }
  return { enabled: false, secret: "", source: "none" };
}

async function logAdminEvent(action, detail, req) {
  try {
    const ipHash = tokenHash(getClientIp(req)).slice(0, 10);
    const entry = {
      at: Math.floor(Date.now() / 1000),
      action: String(action || "").slice(0, 48),
      detail: String(detail || "").slice(0, 180),
      ip: ipHash,
    };
    let list = safeJsonParse(await redisCmd("GET", KEY_ADMIN_AUDIT).catch(() => null), []);
    if (!Array.isArray(list)) list = [];
    list.push(entry);
    if (list.length > MAX_AUDIT) list = list.slice(-MAX_AUDIT);
    await redisCmd("SET", KEY_ADMIN_AUDIT, JSON.stringify(list));
  } catch (_) {}
}

async function checkAdminRateLimit(req) {
  const ipHash = tokenHash(getClientIp(req)).slice(0, 16);
  const key = `${PREFIX_ADMIN_RL}${ipHash}`;
  const state = safeJsonParse(await redisCmd("GET", key).catch(() => null), null);
  const now = Date.now();
  if (state && state.lockedUntil && state.lockedUntil > now) {
    return { blocked: true, retryAfterSec: Math.ceil((state.lockedUntil - now) / 1000), key };
  }
  return { blocked: false, count: state ? Number(state.count) || 0 : 0, key };
}

async function recordAdminFail(rlKey) {
  const state = safeJsonParse(await redisCmd("GET", rlKey).catch(() => null), null) || { count: 0 };
  const nextCount = (Number(state.count) || 0) + 1;
  const lockedUntil = nextCount >= ADMIN_RL_MAX_FAILS ? Date.now() + ADMIN_RL_LOCK_SEC * 1000 : 0;
  await redisCmd("SET", rlKey, JSON.stringify({ count: nextCount, lockedUntil }), "EX", String(ADMIN_RL_LOCK_SEC)).catch(() => {});
  return { count: nextCount, locked: Boolean(lockedUntil) };
}

async function clearAdminFail(rlKey) {
  await redisCmd("DEL", rlKey).catch(() => {});
}

// Separate hardened Admin session check (independent of player session!)
async function getAdminSession(req) {
  const cookies = parseCookies(req.headers && req.headers.cookie);
  const raw = cookies[ADMIN_COOKIE_NAME];
  if (!raw) return null;
  const payload = verifySignedToken(raw, getAdminSecret());
  if (!payload || payload.role !== "admin") return null;
  return { username: payload.u || getAdminUsername(), role: "admin", iat: payload.iat || 0, exp: payload.exp || 0 };
}

async function requireAdminAuth(req, res, mutating = false) {
  if (mutating && !isValidOrigin(req)) {
    sendJson(res, 403, { error: "Invalid request origin (CSRF blocked)." });
    return null;
  }
  const sess = await getAdminSession(req);
  if (!sess) {
    sendJson(res, 403, { error: "Unauthorized." });
    return null;
  }
  return sess;
}

// ---------------------------------------------------------
// Storage Accessors (with zero-loss split-blob migration)
// ---------------------------------------------------------
async function getAdminCredentialRecord() {
  const envSalt = String(process.env.ADMIN_PASSWORD_SALT || "").trim();
  const envHash = String(process.env.ADMIN_PASSWORD_HASH || "").trim();
  const envUser = getAdminUsername();
  if (envSalt && envHash) {
    return { username: envUser, salt: envSalt, hash: envHash, source: "env" };
  }
  const existing = safeJsonParse(await redisCmd("HGET", KEY_USERS, "admin"), null);
  if (existing && existing.salt && existing.hash) {
    return { username: existing.username || "admin", salt: existing.salt, hash: existing.hash, source: "redis" };
  }
  return { username: envUser, salt: FALLBACK_ADMIN_SALT, hash: FALLBACK_ADMIN_HASH, source: "bootstrap" };
}

async function ensureAdminUser() {
  const existing = safeJsonParse(await redisCmd("HGET", KEY_USERS, "admin"), null);
  if (existing && existing.salt && existing.hash) return existing;
  const nowSec = Math.floor(Date.now() / 1000);
  const creds = await getAdminCredentialRecord();
  const admin = {
    username: creds.username,
    accountId: "admin-default-01",
    role: "admin",
    salt: creds.salt,
    hash: creds.hash,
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

// Strip heavy blobs from user object before writing to `gs:users`
async function saveUser(userObj, opts = {}) {
  const createOnly = Boolean(opts && opts.createOnly);
  const lower = String(userObj.username || "").trim().toLowerCase();
  if (!lower) return false;
  const lean = { ...userObj };

  if (createOnly) {
    const inserted = await redisCmd("HSETNX", KEY_USERS, lower, JSON.stringify(lean));
    return Number(inserted) === 1;
  }

  if (lean.customFace && String(lean.customFace).startsWith("data:")) {
    await redisCmd(
      "SET",
      `${PREFIX_FACE}${lower}`,
      JSON.stringify({ dataUrl: lean.customFace, faceScale: Number(lean.customFaceScale) || 1.05, updatedAt: Date.now() })
    );
    lean.hasCustomFace = true;
    delete lean.customFace;
  }

  if (lean.avatar && String(lean.avatar).startsWith("data:")) {
    await redisCmd("SET", `${PREFIX_AVATAR}${lower}`, String(lean.avatar));
    lean.avatarVer = lean.avatarVer || Date.now();
    lean.avatar = `/api/avatar/${encodeURIComponent(lower)}?v=${lean.avatarVer}`;
  }

  if (Array.isArray(lean.attemptHistory) || (lean.levelStats && typeof lean.levelStats === "object")) {
    await redisCmd(
      "SET",
      `${PREFIX_HIST}${lower}`,
      JSON.stringify({
        attemptHistory: Array.isArray(lean.attemptHistory) ? lean.attemptHistory : [],
        levelStats: lean.levelStats && typeof lean.levelStats === "object" ? lean.levelStats : {},
      })
    );
    delete lean.attemptHistory;
    delete lean.levelStats;
  }

  await redisCmd("HSET", KEY_USERS, lower, JSON.stringify(lean));
  return true;
}

async function getUserByName(username) {
  const key = String(username || "").trim().toLowerCase();
  if (!key) return null;
  if (key === "admin") await ensureAdminUser();
  return safeJsonParse(await redisCmd("HGET", KEY_USERS, key), null);
}

async function getUserFace(username, fallbackObj = null) {
  const lower = String(username || "").trim().toLowerCase();
  const split = safeJsonParse(await redisCmd("GET", `${PREFIX_FACE}${lower}`).catch(() => null), null);
  if (split && split.dataUrl) {
    return { customFace: split.dataUrl, customFaceScale: Number(split.faceScale) || 1.05 };
  }
  if (fallbackObj && fallbackObj.customFace) {
    return { customFace: fallbackObj.customFace, customFaceScale: Number(fallbackObj.customFaceScale) || 1.05 };
  }
  return { customFace: null, customFaceScale: 1.05 };
}

async function getUserHistory(username, fallbackObj = null) {
  const lower = String(username || "").trim().toLowerCase();
  const split = safeJsonParse(await redisCmd("GET", `${PREFIX_HIST}${lower}`).catch(() => null), null);
  if (split && typeof split === "object") {
    return {
      attemptHistory: Array.isArray(split.attemptHistory) ? split.attemptHistory : [],
      levelStats: split.levelStats && typeof split.levelStats === "object" ? split.levelStats : {},
    };
  }
  return {
    attemptHistory: fallbackObj && Array.isArray(fallbackObj.attemptHistory) ? fallbackObj.attemptHistory : [],
    levelStats: fallbackObj && fallbackObj.levelStats && typeof fallbackObj.levelStats === "object" ? fallbackObj.levelStats : {},
  };
}

async function getAllUsers() {
  const map = parseHGetAll(await redisCmd("HGETALL", KEY_USERS));
  const users = [];
  for (const val of Object.values(map)) {
    const u = safeJsonParse(val, null);
    if (u && u.username) users.push(u);
  }
  return users;
}

async function getConfig(useCache = false) {
  if (useCache && memCache.config.data && memCache.config.exp > Date.now()) {
    return memCache.config.data;
  }
  const cfg = safeJsonParse(await redisCmd("GET", KEY_CONFIG), null);
  const out = cfg && typeof cfg === "object" ? { ...DEFAULT_CONFIG, ...cfg } : { ...DEFAULT_CONFIG };
  memCache.config = { data: out, exp: Date.now() + 20000 };
  return out;
}

async function saveConfig(cfg) {
  await redisCmd("SET", KEY_CONFIG, JSON.stringify(cfg));
  memCache.config = { data: { ...DEFAULT_CONFIG, ...cfg }, exp: Date.now() + 20000 };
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

const STATE_ALIASES = {
  kerala: "KL", kl: "KL",
  "tamil nadu": "TN", tn: "TN",
  karnataka: "KA", ka: "KA",
  maharashtra: "MH", mh: "MH",
  "andhra pradesh": "AP", ap: "AP",
  telangana: "TS", tg: "TS", ts: "TS",
  delhi: "DL", dl: "DL",
  goa: "GA", ga: "GA",
  "west bengal": "WB", wb: "WB",
  gujarat: "GJ", gj: "GJ",
  rajasthan: "RJ", rj: "RJ",
  "uttar pradesh": "UP", up: "UP",
  punjab: "PB", pb: "PB",
  haryana: "HR", hr: "HR",
  bihar: "BR", br: "BR",
  odisha: "OR", orissa: "OR", or: "OR", od: "OR",
  "madhya pradesh": "MP", mp: "MP",
  assam: "AS", as: "AS",
};

function normalizeRegionCode(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s || s === "default" || s === "all") return "default";
  if (STATE_ALIASES[s]) return STATE_ALIASES[s];
  return String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, "_").slice(0, 24) || "default";
}

// Tiny audio metadata index (ZERO base64 blobs downloaded on /api/config!)
async function rebuildAudioMeta() {
  const rawMap = parseHGetAll(await redisCmd("HGETALL", KEY_AUDIO_CUSTOM).catch(() => ({})));
  const items = [];
  for (const [key, raw] of Object.entries(rawMap)) {
    const rec = safeJsonParse(raw, null);
    if (!rec || !ALLOWED_AUDIO_CATEGORIES.has(rec.category) || !rec.name) continue;
    items.push({
      key,
      category: rec.category,
      region: normalizeRegionCode(rec.region || "default"),
      name: rec.name,
      addedAt: Number(rec.addedAt) || 0,
    });
  }
  const meta = { items, updatedAt: Date.now() };
  await redisCmd("SET", KEY_AUDIO_META, JSON.stringify(meta));
  memCache.audioMeta = { data: meta, exp: Date.now() + 30000 };
  return meta;
}

async function getAudioMeta(forceFresh = false) {
  if (!forceFresh && memCache.audioMeta.data && memCache.audioMeta.exp > Date.now()) {
    return memCache.audioMeta.data;
  }
  const existing = safeJsonParse(await redisCmd("GET", KEY_AUDIO_META).catch(() => null), null);
  if (existing && Array.isArray(existing.items)) {
    memCache.audioMeta = { data: existing, exp: Date.now() + 30000 };
    return existing;
  }
  return rebuildAudioMeta();
}

function buildAudioPoolsFromMeta(meta) {
  const defaultPools = { buzz: [], hit: [], miss: [], shoot: [] };
  const statePools = {};
  for (const rec of (meta && Array.isArray(meta.items) ? meta.items : [])) {
    const reg = normalizeRegionCode(rec.region || "default");
    const ver = rec.addedAt ? `?v=${rec.addedAt}` : "";
    const url =
      reg === "default"
        ? `/api/audio/blob/${rec.category}/${encodeURIComponent(rec.name)}${ver}`
        : `/api/audio/blob-state/${encodeURIComponent(reg)}/${rec.category}/${encodeURIComponent(rec.name)}${ver}`;
    if (reg === "default") {
      if (!defaultPools[rec.category].includes(url)) defaultPools[rec.category].push(url);
    } else {
      if (!statePools[reg]) statePools[reg] = { buzz: [], hit: [], miss: [], shoot: [] };
      if (!statePools[reg][rec.category].includes(url)) statePools[reg][rec.category].push(url);
    }
  }
  return { defaultPools, statePools };
}

async function getCombinedAudio(playerRegionRaw = "default", cfgOverride = null, includeAllPacks = false) {
  const cfg = cfgOverride || (await getConfig(true));
  const disabledSet = new Set(Array.isArray(cfg.disabledDefaultAudio) ? cfg.disabledDefaultAudio : []);
  const base = readStaticManifest();
  const meta = await getAudioMeta(includeAllPacks);
  const { defaultPools, statePools } = buildAudioPoolsFromMeta(meta);

  const effectiveDefault = { buzz: [], hit: [], miss: [], shoot: [] };
  for (const cat of ["buzz", "hit", "miss", "shoot"]) {
    const merged = [...base[cat], ...defaultPools[cat]];
    effectiveDefault[cat] = merged.filter((u) => !disabledSet.has(u) && !disabledSet.has(u.split("?")[0]));
  }

  const pReg = normalizeRegionCode(playerRegionRaw);
  const stPack = pReg !== "default" ? statePools[pReg] : null;
  const activePools = { buzz: [], hit: [], miss: [], shoot: [] };
  for (const cat of ["buzz", "hit", "miss", "shoot"]) {
    activePools[cat] = stPack && stPack[cat].length > 0 ? stPack[cat].slice() : effectiveDefault[cat].slice();
  }

  const out = {
    buzz: activePools.buzz,
    hit: activePools.hit,
    miss: activePools.miss,
    shoot: activePools.shoot,
    builtinShootEnabled: !disabledSet.has("builtin://shoot"),
    disabledDefaultAudio: Array.from(disabledSet),
    activeRegion: pReg,
  };

  if (includeAllPacks) {
    out.defaultPools = {
      buzz: [...base.buzz, ...defaultPools.buzz],
      hit: [...base.hit, ...defaultPools.hit],
      miss: [...base.miss, ...defaultPools.miss],
      shoot: [...base.shoot, ...defaultPools.shoot],
    };
    out.statePools = statePools;
    out.audioStates = Array.from(
      new Set([...(Array.isArray(cfg.audioStates) ? cfg.audioStates.map(normalizeRegionCode) : []), ...Object.keys(statePools)])
    ).filter((x) => x && x !== "default");
    out.audioStateLabels = cfg.audioStateLabels && typeof cfg.audioStateLabels === "object" ? cfg.audioStateLabels : {};
  }
  return out;
}

// ---------------------------------------------------------
// Player Auth (stateless HMAC v2 cookie + legacy Redis fallback)
// ---------------------------------------------------------
async function getCurrentUser(req, includeFull = false) {
  const cookies = parseCookies(req.headers && req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  let username = null;
  let accountId = "";
  let tokenIat = 0;

  if (rawToken.startsWith("v2.")) {
    const payload = verifySignedToken(rawToken, getPlayerSecret());
    if (!payload || !payload.u) return null;
    username = payload.u;
    accountId = payload.aid || "";
    tokenIat = Number(payload.iat) || 0;

    // Clock-skew-proof revocation check (exact accountId match; timestamp fallback for legacy tokens)
    const revoked = await getRevokedMap();
    const revEntry = revoked[username.toLowerCase()];
    if (revEntry) {
      if (revEntry.accountId && accountId) {
        if (revEntry.accountId === accountId) return null;
      } else if (Number(revEntry.revokedAt) > tokenIat) {
        return null;
      }
    }
  } else {
    // Legacy random token fallback (zero disruption for already-logged-in players!)
    const th = tokenHash(rawToken);
    const sess = safeJsonParse(await redisCmd("GET", `${PREFIX_SESSION}${th}`), null);
    if (!sess || !sess.username) return null;
    if (sess.expiresAt && sess.expiresAt < Date.now()) {
      await redisCmd("DEL", `${PREFIX_SESSION}${th}`).catch(() => {});
      return null;
    }
    username = sess.username;
  }

  if (!includeFull) {
    return { username, accountId };
  }

  const matched = await getUserByName(username);
  if (!matched) return null;
  if (accountId && matched.accountId && matched.accountId !== accountId) return null;

  const face = await getUserFace(matched.username, matched);
  const avatarUrl =
    matched.avatar && String(matched.avatar).startsWith("data:")
      ? `/api/avatar/${encodeURIComponent(matched.username.toLowerCase())}`
      : matched.avatar || null;

  return {
    username: matched.username,
    role: matched.role || "player",
    accountId: matched.accountId || String(matched.createdAt || ""),
    bestScore: Number(matched.bestScore) || 0,
    avatar: avatarUrl,
    customFace: face.customFace,
    customFaceScale: face.customFaceScale,
    highestLevel: Number(matched.highestLevel) || 0,
    levelsCompleted: Number(matched.levelsCompleted) || 0,
    progress: matched.progress || null,
    locationRegion: matched.location && matched.location.region ? matched.location.region : "default",
    googleLinked: Boolean(matched.googleSub),
    googleEmail: matched.googleEmail || "",
  };
}

function buildPlayerSessionPayload(userObj) {
  return {
    u: userObj.username,
    aid: userObj.accountId || "",
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_SEC * 1000,
  };
}

// ---------------------------------------------------------
// Leaderboard, Match History & Edge Cache (`gs:lb_cache`)
// ---------------------------------------------------------
function upsertAttemptAndLevelStats(histObj, { attemptId, lvl, result, hits, shots, mosqMissed, stars, score, nowSec }) {
  const h = Math.max(0, Number(hits) || 0);
  const s = Math.max(h, Number(shots) || 0);
  const bMiss = Math.max(0, s - h);
  const mMiss = Math.max(0, Number(mosqMissed) || 0);
  const acc = s > 0 ? Math.round((h / s) * 100) : 0;

  const history = Array.isArray(histObj.attemptHistory) ? histObj.attemptHistory : [];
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
  histObj.attemptHistory = history.length > 120 ? history.slice(-120) : history;

  const lstats = histObj.levelStats && typeof histObj.levelStats === "object" ? histObj.levelStats : {};
  const lk = String(lvl);
  const lvlAttempts = histObj.attemptHistory.filter((x) => x && Number(x.level) === lvl);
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
    histObj.levelStats = lstats;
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
  const avatarUrl =
    u.avatar && String(u.avatar).startsWith("data:")
      ? `/api/avatar/${encodeURIComponent(String(u.username || "").toLowerCase())}`
      : u.avatar || null;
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
    avatar: avatarUrl,
    hasPlayed,
  };
}

const RANK_TITLES = { 1: "King Sniper", 2: "Silver Swatter", 3: "Bronze Clapper" };
const RANK_ICONS = { 1: "👑", 2: "🥈", 3: "🥉" };

async function indexGoogleAccount(userObj) {
  if (!userObj || !userObj.username) return;
  const lower = String(userObj.username).trim().toLowerCase();
  if (userObj.googleSub) {
    await redisCmd("HSET", KEY_GOOGLE_SUBS, String(userObj.googleSub), lower).catch(() => {});
  }
  if (userObj.googleEmail) {
    await redisCmd("HSET", KEY_GOOGLE_EMAILS, String(userObj.googleEmail).trim().toLowerCase(), lower).catch(() => {});
  }
}

async function unindexGoogleAccount(userObj) {
  if (!userObj) return;
  if (userObj.googleSub) {
    await redisCmd("HDEL", KEY_GOOGLE_SUBS, String(userObj.googleSub)).catch(() => {});
  }
  if (userObj.googleEmail) {
    await redisCmd("HDEL", KEY_GOOGLE_EMAILS, String(userObj.googleEmail).trim().toLowerCase()).catch(() => {});
  }
}

async function rebuildLeaderboardCache(recordOvertakes = true, force = false) {
  const nowMs = Date.now();
  if (!force && memCache.lbCache.data && nowMs - memCache.lbRebuildAt < LB_REBUILD_MIN_GAP_MS) {
    memCache.lbDirty = true;
    return memCache.lbCache.data;
  }
  memCache.lbRebuildAt = nowMs;
  memCache.lbDirty = false;
  const users = await getAllUsers();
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
  ranked.forEach((item, idx) => {
    item.rank = idx + 1;
  });

  let announcements = safeJsonParse(await redisCmd("GET", KEY_LB_ANNOUNCEMENTS), []);
  if (!Array.isArray(announcements)) announcements = [];
  if (announcements.length > MAX_ANNOUNCEMENTS) {
    announcements = announcements.slice(-MAX_ANNOUNCEMENTS);
    await redisCmd("SET", KEY_LB_ANNOUNCEMENTS, JSON.stringify(announcements));
  }

  if (recordOvertakes) {
    const prevTop3Raw = safeJsonParse(await redisCmd("GET", KEY_LB_TOP3_SNAP), null);
    const prevTop3 = Array.isArray(prevTop3Raw) ? prevTop3Raw : [];
    const curTop3 = ranked.slice(0, 3).map((x) => ({ rank: x.rank, username: x.username, rating: x.rating }));
    const prevRankOf = new Map();
    prevTop3.forEach((p, idx) => {
      if (p && p.username) prevRankOf.set(String(p.username).toLowerCase(), idx + 1);
    });
    const nowSec = Math.floor(Date.now() / 1000);
    const newAnns = [];
    if (prevTop3Raw !== null) {
      for (let i = 0; i < curTop3.length; i++) {
        const cur = curTop3[i];
        const prevAtSlot = prevTop3[i];
        const curKey = cur.username.toLowerCase();
        const prevKey = prevAtSlot && prevAtSlot.username ? String(prevAtSlot.username).toLowerCase() : "";
        if (curKey === prevKey) continue;
        const oldRank = prevRankOf.get(curKey) || 99;
        if (oldRank <= cur.rank) continue;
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
    }
    if (prevTop3Raw === null || snapChanged) {
      await redisCmd("SET", KEY_LB_TOP3_SNAP, JSON.stringify(curTop3));
    }
  }

  const cacheObj = {
    builtAt: Date.now(),
    totalRanked: ranked.length,
    top50: ranked.slice(0, 50),
    announcements: announcements.slice().reverse(),
  };
  await redisCmd("SET", KEY_LB_CACHE, JSON.stringify(cacheObj));
  memCache.lbCache = { data: cacheObj, exp: Date.now() + 15000 };
  return cacheObj;
}

async function getLeaderboardCache(maxAgeMs = LB_CACHE_TTL_MS) {
  const nowMs = Date.now();
  if (memCache.lbDirty && nowMs - memCache.lbRebuildAt >= LB_REBUILD_MIN_GAP_MS) {
    return rebuildLeaderboardCache(true, true);
  }
  if (memCache.lbCache.data && memCache.lbCache.exp > nowMs) {
    return memCache.lbCache.data;
  }
  const cached = safeJsonParse(await redisCmd("GET", KEY_LB_CACHE).catch(() => null), null);
  if (cached && Array.isArray(cached.top50) && nowMs - (Number(cached.builtAt) || 0) < maxAgeMs) {
    memCache.lbCache = { data: cached, exp: nowMs + 15000 };
    return cached;
  }
  return rebuildLeaderboardCache(true, false);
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

const ALLOWED_IMAGE_DATA_PREFIXES = [
  "data:image/png;base64,",
  "data:image/jpeg;base64,",
  "data:image/webp;base64,",
];
const SAFE_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);
const RESERVED_USERNAMES = new Set(["admin", "__proto__", "constructor", "prototype", "tostring", "valueof"]);

// Instagram-style username rules for NEW accounts (3-10 chars, A-Z a-z 0-9 _, no leading/trailing _, no __)
const NEW_USERNAME_RE = /^(?!_)(?!.*_$)(?!.*__)[A-Za-z0-9_]{3,10}$/;
const SUGGEST_WORD1 = ["3AM", "Dark", "Fast", "Wild", "Late", "Pro", "Hot", "Mad", "Raw", "Top", "Sly", "Bad", "Ice", "Big", "Low"];
const SUGGEST_WORD2 = ["Aim", "Shot", "Zap", "Clap", "Swat", "Hand", "King", "Buzz", "Ace", "Goon", "Hero", "Sniper", "Ninja", "Boss", "Snap"];
const SUGGEST_SHORT1 = ["3AM", "Pro", "Hot", "Mad", "Raw", "Top", "Sly", "Bad", "Ice", "Big", "Low"];
const SUGGEST_SHORT2 = ["Aim", "Zap", "Ace", "Shot", "Clap", "Buzz", "Swat"];
const SUGGEST_FALLBACK = ["Sniper", "Tissue", "Buzz", "Coil", "Flash", "Swat", "Ninja", "Clap", "Shadow", "Killer"];

function validateNewUsername(rawName) {
  const name = String(rawName || "").trim();
  if (!name) return { valid: false, error: "Username is required." };
  if (/\s/.test(name)) return { valid: false, error: "No spaces allowed in username." };
  if (name.length < 3) return { valid: false, error: "Username must be at least 3 characters." };
  if (name.length > 10) return { valid: false, error: "Username must be 10 characters or less." };
  if (!/^[A-Za-z0-9_]+$/.test(name)) return { valid: false, error: "Only letters, numbers, and _ are allowed." };
  if (name.startsWith("_") || name.endsWith("_")) return { valid: false, error: "Username cannot start or end with _." };
  if (name.includes("__")) return { valid: false, error: "No double underscores (__) allowed." };
  if (!NEW_USERNAME_RE.test(name)) return { valid: false, error: "Use 3–10 characters: letters, numbers, and _." };
  return { valid: true, username: name };
}

function isReservedUsername(name) {
  const lower = String(name || "").trim().toLowerCase();
  return RESERVED_USERNAMES.has(lower) || lower === getAdminUsername().toLowerCase();
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomDigits(len) {
  let out = "";
  for (let i = 0; i < len; i++) out += String(Math.floor(Math.random() * 10));
  return out;
}

function buildPrimaryCandidate() {
  for (let i = 0; i < 20; i++) {
    const w1 = pickRandom(SUGGEST_WORD1);
    const w2 = pickRandom(SUGGEST_WORD2);
    const cand = `${w1}_${w2}`;
    if (cand.length <= 10 && NEW_USERNAME_RE.test(cand)) return cand;
  }
  return "3AM_Shot";
}

function buildFallbackACandidate() {
  for (let i = 0; i < 20; i++) {
    const w1 = pickRandom(SUGGEST_SHORT1);
    const w2 = pickRandom(SUGGEST_SHORT2);
    if (w1.length + w2.length <= 7) {
      const cand = `${w1}_${w2}${randomDigits(2)}`;
      if (cand.length <= 10 && NEW_USERNAME_RE.test(cand)) return cand;
    }
  }
  return `3AM_Aim${randomDigits(2)}`;
}

function buildFallbackBCandidate() {
  for (let i = 0; i < 20; i++) {
    const w = pickRandom(SUGGEST_FALLBACK);
    const maxDigits = Math.min(3, 10 - w.length - 1);
    const dLen = maxDigits >= 3 && Math.random() < 0.5 ? 3 : 2;
    if (maxDigits >= 2) {
      const cand = `${w}_${randomDigits(dLen)}`;
      if (cand.length <= 10 && NEW_USERNAME_RE.test(cand)) return cand;
    }
  }
  return `Buzz_${randomDigits(3)}`;
}

async function isUsernameTaken(name) {
  const lower = String(name || "").trim().toLowerCase();
  if (!lower || isReservedUsername(lower)) return true;
  const exists = await redisCmd("HEXISTS", KEY_USERS, lower);
  return Number(exists) === 1;
}

async function generateAvailableUsername(checkTakenFn = isUsernameTaken) {
  const seen = new Set();
  // 1. Primary pattern: Word1_Word2 (<= 10 chars), up to 5 attempts
  for (let i = 0; i < 5; i++) {
    const cand = buildPrimaryCandidate();
    const key = cand.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!(await checkTakenFn(cand))) return cand;
  }
  // 2. Fallback A: Short pair (<= 7 letters) + _ + 2 digits (<= 10 chars)
  for (let i = 0; i < 5; i++) {
    const cand = buildFallbackACandidate();
    const key = cand.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!(await checkTakenFn(cand))) return cand;
  }
  // 3. Fallback B: Single 4-6 char word + _ + 2-3 digits (<= 10 chars)
  for (let i = 0; i < 8; i++) {
    const cand = buildFallbackBCandidate();
    const key = cand.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!(await checkTakenFn(cand))) return cand;
  }
  // Last-resort guaranteed-length candidate
  return `${pickRandom(["Zap", "Aim", "Raw", "Ace"])}_${randomDigits(5)}`.slice(0, 10);
}

function isSafeImageDataUrl(url) {
  const s = String(url || "").trim().toLowerCase();
  return ALLOWED_IMAGE_DATA_PREFIXES.some((pfx) => s.startsWith(pfx));
}

function maskEmail(email) {
  const s = String(email || "").trim();
  const at = s.indexOf("@");
  if (at <= 0) return "";
  const local = s.slice(0, at);
  const dom = s.slice(at + 1);
  return `${local[0]}***@${dom}`;
}

function parseDataUrlBuffer(dataUrl, fallbackMime = "application/octet-stream") {
  const str = String(dataUrl || "");
  const m = str.match(/^data:([^;]+);base64,(.+)$/s);
  if (m) return { mime: m[1], buf: Buffer.from(m[2], "base64") };
  const comma = str.indexOf(",");
  return { mime: fallbackMime, buf: Buffer.from(comma >= 0 ? str.slice(comma + 1) : str, "base64") };
}

function safeDecode(s) {
  try {
    return decodeURIComponent(String(s || ""));
  } catch (_) {
    return String(s || "");
  }
}

function extractRoute(req) {
  if (req.query && req.query.__route) return safeDecode(req.query.__route);
  const u = new URL(req.url || "/", "http://localhost");
  const qRoute = u.searchParams.get("__route");
  if (qRoute) return safeDecode(qRoute);
  return safeDecode(u.pathname);
}

// ---------------------------------------------------------
// Main Vercel Serverless Handler
// ---------------------------------------------------------
module.exports = async function handler(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  let route = "/api/health";
  let reqUrl;
  try {
    reqUrl = new URL(req.url || "/", "http://localhost");
    route = extractRoute(req);
  } catch (_) {
    return sendJson(res, 400, { error: "Invalid URL" });
  }

  const clientIp = getClientIp(req);

  try {
    // Public auth config (Google Sign-In Client ID if configured)
    if (route === "/api/public/auth-config" && method === "GET") {
      const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
      return sendJson(
        res,
        200,
        { googleEnabled: Boolean(googleClientId), googleClientId },
        { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" }
      );
    }

    // Health check
    if (route === "/api/health" && method === "GET") {
      const cfg = getRedisConfig();
      if (!cfg.configured) {
        return sendJson(res, 503, {
          ok: false,
          configured: false,
          db: "upstash",
          code: "DB_NOT_CONFIGURED",
          error: "Upstash Redis is not connected yet.",
        });
      }
      await redisCmd("PING");
      return sendJson(res, 200, { ok: true, configured: true, db: "upstash" });
    }

    // Public editable site content (Home, How to Play, Privacy Policy, Terms of Use) — Edge & mem-cached!
    if (route === "/api/content" && method === "GET") {
      let data = memCache.siteContent.data && memCache.siteContent.exp > Date.now() ? memCache.siteContent.data : null;
      if (!data) {
        const saved = safeJsonParse(await redisCmd("GET", KEY_SITE_CONTENT).catch(() => null), null);
        data = saved && typeof saved === "object" ? saved : {};
        memCache.siteContent = { data, exp: Date.now() + 30000 };
      }
      return sendJson(
        res,
        200,
        { content: data.content || {}, updatedAt: data.updatedAt || null },
        { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" }
      );
    }

    if (route === "/api/admin/content" && method === "PUT") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const body = await readBody(req);
      const pageKey = String(body.page || "").trim();
      const pageData = body.data;
      if (!["home", "howToPlay", "privacy", "terms", "leaderboard", "login", "notFound", "maintenance", "ageGate", "branding"].includes(pageKey) || !pageData || typeof pageData !== "object") {
        return sendJson(res, 400, { error: "Invalid content page or payload." });
      }
      const existing = safeJsonParse(await redisCmd("GET", KEY_SITE_CONTENT).catch(() => null), null) || {};
      const allContent = existing.content && typeof existing.content === "object" ? { ...existing.content } : {};

      // Strictly sanitize strings & arrays (zero raw HTML allowed; caps prevent bloat)
      const capStr = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
      const safeUrl = (v) => {
        const s = String(v || "").trim();
        return /^https?:\/\//i.test(s) ? s.slice(0, 300) : "";
      };

      if (pageKey === "home") {
        allContent.home = {
          heroBadge: capStr(pageData.heroBadge, 120),
          heroTitle: capStr(pageData.heroTitle, 180),
          heroLead: capStr(pageData.heroLead, 600),
          heroCtaPrimary: capStr(pageData.heroCtaPrimary, 60),
          heroCtaSecondary: capStr(pageData.heroCtaSecondary, 60),
          heroCardTitle: capStr(pageData.heroCardTitle, 100),
          heroCardDesc: capStr(pageData.heroCardDesc, 400),
          topHeading: capStr(pageData.topHeading, 100),
          featuresHeading: capStr(pageData.featuresHeading, 120),
          features: (Array.isArray(pageData.features) ? pageData.features : []).slice(0, 12).map((f) => ({
            icon: capStr((f || {}).icon, 16),
            title: capStr((f || {}).title, 100),
            body: capStr((f || {}).body, 500),
          })),
          stepsHeading: capStr(pageData.stepsHeading, 120),
          steps: (Array.isArray(pageData.steps) ? pageData.steps : []).slice(0, 12).map((s) => ({
            icon: capStr((s || {}).icon, 16),
            title: capStr((s || {}).title, 100),
            body: capStr((s || {}).body, 500),
          })),
          faqHeading: capStr(pageData.faqHeading, 120),
          faqs: (Array.isArray(pageData.faqs) ? pageData.faqs : []).slice(0, 25).map((q) => ({
            q: capStr((q || {}).q, 240),
            a: capStr((q || {}).a, 1500),
          })),
          instagramUrl: safeUrl(pageData.instagramUrl),
          instagramHandle: capStr(pageData.instagramHandle, 60),
        };
      } else if (pageKey === "howToPlay") {
        allContent.howToPlay = {
          title: capStr(pageData.title, 140),
          lead: capStr(pageData.lead, 400),
          ctaText: capStr(pageData.ctaText, 60),
          sections: (Array.isArray(pageData.sections) ? pageData.sections : []).slice(0, 25).map((s) => ({
            title: capStr((s || {}).title, 140),
            body: capStr((s || {}).body, 4000),
          })),
        };
      } else if (pageKey === "leaderboard") {
        allContent.leaderboard = {
          title: capStr(pageData.title, 120),
          subtitle: capStr(pageData.subtitle, 200),
          ctaText: capStr(pageData.ctaText, 60),
        };
      } else if (pageKey === "login") {
        allContent.login = {
          title: capStr(pageData.title, 100),
          subtitle: capStr(pageData.subtitle, 300),
          nickLabel: capStr(pageData.nickLabel, 60),
          nickPlaceholder: capStr(pageData.nickPlaceholder, 80),
          passLabel: capStr(pageData.passLabel, 60),
          passHint: capStr(pageData.passHint, 180),
          submitText: capStr(pageData.submitText, 60),
        };
      } else if (pageKey === "notFound") {
        allContent.notFound = {
          emoji: capStr(pageData.emoji, 16),
          title: capStr(pageData.title, 120),
          message: capStr(pageData.message, 300),
          homeBtnText: capStr(pageData.homeBtnText, 40),
          playBtnText: capStr(pageData.playBtnText, 40),
        };
      } else if (pageKey === "maintenance") {
        allContent.maintenance = {
          enabled: Boolean(pageData.enabled),
          emoji: capStr(pageData.emoji, 16),
          title: capStr(pageData.title, 140),
          message: capStr(pageData.message, 600),
          eta: capStr(pageData.eta, 80),
          instagramUrl: safeUrl(pageData.instagramUrl),
          instagramHandle: capStr(pageData.instagramHandle, 60),
        };
      } else if (pageKey === "ageGate") {
        allContent.ageGate = {
          enabled: Boolean(pageData.enabled),
          badge: capStr(pageData.badge, 60),
          title: capStr(pageData.title, 120),
          message: capStr(pageData.message, 500),
          audioHint: capStr(pageData.audioHint, 180),
          confirmText: capStr(pageData.confirmText, 50),
          leaveText: capStr(pageData.leaveText, 50),
          leaveUrl: safeUrl(pageData.leaveUrl),
        };
      } else if (pageKey === "branding") {
        const prevB = allContent.branding && typeof allContent.branding === "object" ? allContent.branding : {};
        const numClamp = (v, lo, hi, fb) => {
          const n = Number(v);
          return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb;
        };
        allContent.branding = {
          ...prevB,
          bgBlurDesktop: numClamp(pageData.bgBlurDesktop, 0, 12, 1),
          bgBlurMobile: numClamp(pageData.bgBlurMobile, 0, 12, 0.8),
          bgBrightness: numClamp(pageData.bgBrightness, 0.45, 1.1, 0.86),
        };
      } else {
        allContent[pageKey] = {
          title: capStr(pageData.title, 140),
          updatedLabel: capStr(pageData.updatedLabel, 60),
          sections: (Array.isArray(pageData.sections) ? pageData.sections : []).slice(0, 30).map((s) => ({
            title: capStr((s || {}).title, 140),
            body: capStr((s || {}).body, 4000),
          })),
        };
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const savedPayload = { content: allContent, updatedAt: nowSec };
      await redisCmd("SET", KEY_SITE_CONTENT, JSON.stringify(savedPayload));
      memCache.siteContent = { data: savedPayload, exp: Date.now() + 30000 };
      await logAdminEvent("content_update", `Updated page: ${pageKey}`, req);
      return sendJson(res, 200, { ok: true, page: pageKey, content: allContent, updatedAt: nowSec });
    }

    // Config & lightweight audio URL index (ZERO blob HGETALL; skips user lookup if no regional audio exists!)
    if (route === "/api/config" && method === "GET") {
      const isAdmin = Boolean(await getAdminSession(req));
      const config = await getConfig(!isAdmin);
      const wantAll = isAdmin && reqUrl.searchParams.get("admin") === "1";
      const meta = await getAudioMeta(wantAll);
      const hasRegionalAudio = meta.items.some((it) => normalizeRegionCode(it.region || "default") !== "default");

      let playerRegion = "default";
      if (hasRegionalAudio) {
        const hdrReg = String((req.headers && req.headers["x-vercel-ip-country-region"]) || "").trim();
        if (hdrReg) {
          playerRegion = hdrReg;
        } else {
          const me = await getCurrentUser(req, false).catch(() => null);
          if (me && me.username) {
            const u = await getUserByName(me.username).catch(() => null);
            if (u && u.location && u.location.region) playerRegion = u.location.region;
          }
        }
      }
      const audio = await getCombinedAudio(playerRegion, config, wantAll);
      const cacheHdr = wantAll
        ? "no-store, max-age=0"
        : hasRegionalAudio
          ? "private, max-age=30, stale-while-revalidate=120"
          : "public, s-maxage=30, stale-while-revalidate=120";
      return sendJson(res, 200, { config, audio }, { "Cache-Control": cacheHdr });
    }

    if (route === "/api/config" && method === "PUT") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const body = await readBody(req);
      const cfg = await getConfig(false);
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
      await logAdminEvent("config_update", `Updated levels/config (scale ${cfg.faceScale})`, req);
      return sendJson(res, 200, { ok: true, config: cfg });
    }

    // Public cached website branding media (logo, heroArt, bgDesktop, bgMobile, ogCover) — zero SVG XSS!
    if (route.startsWith("/api/media/") && method === "GET") {
      const slot = route.slice("/api/media/".length).trim();
      if (!ALLOWED_MEDIA_SLOTS.has(slot)) return sendJson(res, 404, { error: "Media not found" });
      const dataUrl = await redisCmd("GET", `${PREFIX_MEDIA}${slot}`).catch(() => null);
      if (!dataUrl) return sendJson(res, 404, { error: "Media not found" });
      const { mime, buf } = parseDataUrlBuffer(dataUrl, "image/jpeg");
      if (!SAFE_IMAGE_MIMES.has(String(mime || "").toLowerCase())) {
        return sendJson(res, 404, { error: "Media not found" });
      }
      res.statusCode = 200;
      res.setHeader("Content-Type", mime);
      res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.end(buf);
      return;
    }

    if (route.startsWith("/api/admin/media/") && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const slot = route.slice("/api/admin/media/".length).trim();
      if (!ALLOWED_MEDIA_SLOTS.has(slot)) return sendJson(res, 400, { error: "Invalid image slot." });
      const body = await readBody(req);
      const dataUrl = String(body.dataUrl || "").trim();
      if (!dataUrl || !isSafeImageDataUrl(dataUrl)) {
        return sendJson(res, 400, { error: "Only PNG, JPEG, or WebP images are allowed." });
      }
      if (dataUrl.length > 1_400_000) {
        return sendJson(res, 400, { error: "Compressed image is too large (max ~1 MB)." });
      }
      await redisCmd("SET", `${PREFIX_MEDIA}${slot}`, dataUrl);
      const ver = Date.now();
      const url = `/api/media/${slot}?v=${ver}`;
      const existing = safeJsonParse(await redisCmd("GET", KEY_SITE_CONTENT).catch(() => null), null) || {};
      const allContent = existing.content && typeof existing.content === "object" ? { ...existing.content } : {};
      const branding = allContent.branding && typeof allContent.branding === "object" ? { ...allContent.branding } : {};
      branding[slot] = url;
      allContent.branding = branding;
      const savedPayload = { content: allContent, updatedAt: Math.floor(ver / 1000) };
      await redisCmd("SET", KEY_SITE_CONTENT, JSON.stringify(savedPayload));
      memCache.siteContent = { data: savedPayload, exp: Date.now() + 30000 };
      await logAdminEvent("media_upload", `Updated site image: ${slot}`, req);
      return sendJson(res, 200, { ok: true, slot, url, content: allContent });
    }

    if (route.startsWith("/api/admin/media/") && method === "DELETE") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const slot = route.slice("/api/admin/media/".length).trim();
      if (!ALLOWED_MEDIA_SLOTS.has(slot)) return sendJson(res, 400, { error: "Invalid image slot." });
      await redisCmd("DEL", `${PREFIX_MEDIA}${slot}`);
      const existing = safeJsonParse(await redisCmd("GET", KEY_SITE_CONTENT).catch(() => null), null) || {};
      const allContent = existing.content && typeof existing.content === "object" ? { ...existing.content } : {};
      if (allContent.branding && typeof allContent.branding === "object") {
        delete allContent.branding[slot];
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const savedPayload = { content: allContent, updatedAt: nowSec };
      await redisCmd("SET", KEY_SITE_CONTENT, JSON.stringify(savedPayload));
      memCache.siteContent = { data: savedPayload, exp: Date.now() + 30000 };
      await logAdminEvent("media_reset", `Reset site image: ${slot}`, req);
      return sendJson(res, 200, { ok: true, slot, content: allContent });
    }

    // Cached public avatar endpoint (keeps `gs:users` tiny!)
    if (route.startsWith("/api/avatar/") && method === "GET") {
      const lower = safeDecode(route.slice("/api/avatar/".length)).trim().toLowerCase();
      if (!lower) return sendJson(res, 404, { error: "Avatar not found" });
      let dataUrl = await redisCmd("GET", `${PREFIX_AVATAR}${lower}`).catch(() => null);
      if (!dataUrl) {
        const u = await getUserByName(lower).catch(() => null);
        if (u && u.avatar && String(u.avatar).startsWith("data:")) dataUrl = u.avatar;
      }
      if (!dataUrl) return sendJson(res, 404, { error: "Avatar not found" });
      const { mime, buf } = parseDataUrlBuffer(dataUrl, "image/webp");
      if (!SAFE_IMAGE_MIMES.has(String(mime || "").toLowerCase())) {
        return sendJson(res, 404, { error: "Avatar not found" });
      }
      res.statusCode = 200;
      res.setHeader("Content-Type", mime);
      res.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.end(buf);
      return;
    }

    // Audio routes
    if (route === "/api/audio" && method === "GET") {
      let playerRegion = "default";
      const me = await getCurrentUser(req, false).catch(() => null);
      if (me && me.username) {
        const u = await getUserByName(me.username).catch(() => null);
        if (u && u.location && u.location.region) playerRegion = u.location.region;
      }
      const audio = await getCombinedAudio(playerRegion, null, false);
      return sendJson(res, 200, { audio }, { "Cache-Control": "private, max-age=30" });
    }

    if (route.startsWith("/api/audio/blob/") && method === "GET") {
      const rest = route.slice("/api/audio/blob/".length);
      const parts = rest.split("/");
      if (parts.length !== 2) return sendJson(res, 400, { error: "Invalid audio path" });
      const cat = parts[0];
      let fname = parts[1];
      try { fname = decodeURIComponent(fname); } catch (_) {}
      if (!ALLOWED_AUDIO_CATEGORIES.has(cat) || !fname || fname.includes("..") || fname.includes("/") || fname.includes("\\")) {
        return sendJson(res, 400, { error: "Invalid audio path" });
      }
      const rec = safeJsonParse(await redisCmd("HGET", KEY_AUDIO_CUSTOM, `${cat}/${fname}`), null);
      if (!rec || !rec.dataUrl) return sendJson(res, 404, { error: "Audio clip not found" });
      const { buf } = parseDataUrlBuffer(rec.dataUrl, getMimeForAudio(fname));
      res.statusCode = 200;
      res.setHeader("Content-Type", getMimeForAudio(fname));
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.end(buf);
      return;
    }

    if (route.startsWith("/api/audio/blob-state/") && method === "GET") {
      const rest = route.slice("/api/audio/blob-state/".length);
      const parts = rest.split("/");
      if (parts.length !== 3) return sendJson(res, 400, { error: "Invalid state audio path" });
      const reg = normalizeRegionCode(safeDecode(parts[0]));
      const cat = parts[1];
      const fname = safeDecode(parts[2]);
      if (!ALLOWED_AUDIO_CATEGORIES.has(cat) || !fname || fname.includes("..") || fname.includes("/") || fname.includes("\\")) {
        return sendJson(res, 400, { error: "Invalid audio path" });
      }
      const rec = safeJsonParse(await redisCmd("HGET", KEY_AUDIO_CUSTOM, `state:${reg}/${cat}/${fname}`), null);
      if (!rec || !rec.dataUrl) return sendJson(res, 404, { error: "Audio clip not found" });
      const { buf } = parseDataUrlBuffer(rec.dataUrl, getMimeForAudio(fname));
      res.statusCode = 200;
      res.setHeader("Content-Type", getMimeForAudio(fname));
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.end(buf);
      return;
    }

    if (route === "/api/audio/default-toggle" && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const body = await readBody(req);
      const targetPath = String(body.path || "").trim();
      const disabled = Boolean(body.disabled);
      if (!targetPath) return sendJson(res, 400, { error: "Audio path required" });
      const cfg = await getConfig(false);
      const set = new Set(Array.isArray(cfg.disabledDefaultAudio) ? cfg.disabledDefaultAudio : []);
      if (disabled) set.add(targetPath);
      else set.delete(targetPath);
      cfg.disabledDefaultAudio = Array.from(set);
      await saveConfig(cfg);
      await logAdminEvent("audio_toggle", `${disabled ? "Disabled" : "Enabled"} ${targetPath}`, req);
      const audio = await getCombinedAudio("default", cfg, true);
      return sendJson(res, 200, { ok: true, config: cfg, audio });
    }

    if (route.startsWith("/api/audio/") && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const cat = route.slice("/api/audio/".length).replace(/^\/+|\/+$/g, "");
      if (!ALLOWED_AUDIO_CATEGORIES.has(cat)) return sendJson(res, 400, { error: "Invalid audio category" });
      const body = await readBody(req);
      const region = normalizeRegionCode(body.region || "default");
      const safe = String(body.filename || "clip.wav").replace(/[^a-zA-Z0-9._-]+/g, "_");
      if (!safe || safe.includes("..") || safe.startsWith(".")) {
        return sendJson(res, 400, { error: "Invalid audio filename." });
      }
      const ext = path.extname(safe).toLowerCase();
      if (!ALLOWED_AUDIO_EXTS.has(ext)) return sendJson(res, 400, { error: "Unsupported audio format" });
      const dataUrl = String(body.dataBase64 || "");
      if (!dataUrl || !/^data:audio\/[a-z0-9.+-]+;base64,/i.test(dataUrl) || dataUrl.length > 2.2 * 1024 * 1024) {
        return sendJson(res, 400, { error: "Upload a valid audio file under ~1.6 MB after compression." });
      }
      const key = region === "default" ? `${cat}/${safe}` : `state:${region}/${cat}/${safe}`;
      await redisCmd(
        "HSET",
        KEY_AUDIO_CUSTOM,
        key,
        JSON.stringify({ category: cat, region, name: safe, dataUrl, addedAt: Date.now() })
      );
      if (region !== "default") {
        const cfg = await getConfig(false);
        const states = new Set(Array.isArray(cfg.audioStates) ? cfg.audioStates.map(normalizeRegionCode) : []);
        states.add(region);
        cfg.audioStates = Array.from(states).filter((x) => x && x !== "default");
        if (body.regionLabel && typeof body.regionLabel === "string") {
          cfg.audioStateLabels = cfg.audioStateLabels && typeof cfg.audioStateLabels === "object" ? cfg.audioStateLabels : {};
          cfg.audioStateLabels[region] = body.regionLabel.trim().slice(0, 48);
        }
        await saveConfig(cfg);
      }
      await rebuildAudioMeta();
      await logAdminEvent("audio_upload", `${region}/${cat}/${safe}`, req);
      const audio = await getCombinedAudio("default", null, true);
      return sendJson(res, 200, { ok: true, audio });
    }

    if (route === "/api/audio-states" && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const body = await readBody(req);
      const code = normalizeRegionCode(body.code || body.region || "");
      if (!code || code === "default") return sendJson(res, 400, { error: "Valid region/state is required" });
      const label = String(body.label || code).trim().slice(0, 48);
      const cfg = await getConfig(false);
      const states = new Set(Array.isArray(cfg.audioStates) ? cfg.audioStates.map(normalizeRegionCode) : []);
      states.add(code);
      cfg.audioStates = Array.from(states).filter((x) => x && x !== "default");
      cfg.audioStateLabels = cfg.audioStateLabels && typeof cfg.audioStateLabels === "object" ? cfg.audioStateLabels : {};
      cfg.audioStateLabels[code] = label;
      await saveConfig(cfg);
      await logAdminEvent("audio_region_add", `${code} (${label})`, req);
      const audio = await getCombinedAudio("default", cfg, true);
      return sendJson(res, 200, { ok: true, code, label, config: cfg, audio });
    }

    if (route.startsWith("/api/audio-states/") && method === "DELETE") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const code = normalizeRegionCode(safeDecode(route.slice("/api/audio-states/".length)).trim());
      if (!code || code === "default") return sendJson(res, 400, { error: "Cannot delete Default audio pack" });
      const meta = await getAudioMeta(true);
      const prefix = `state:${code}/`;
      let removedClips = 0;
      for (const item of meta.items) {
        if (item.key && item.key.startsWith(prefix)) {
          await redisCmd("HDEL", KEY_AUDIO_CUSTOM, item.key);
          removedClips += 1;
        }
      }
      const cfg = await getConfig(false);
      cfg.audioStates = (Array.isArray(cfg.audioStates) ? cfg.audioStates : [])
        .map(normalizeRegionCode)
        .filter((x) => x && x !== "default" && x !== code);
      if (cfg.audioStateLabels && typeof cfg.audioStateLabels === "object") {
        delete cfg.audioStateLabels[code];
      }
      await saveConfig(cfg);
      await rebuildAudioMeta();
      await logAdminEvent("audio_region_delete", `${code} (${removedClips} clips)`, req);
      const audio = await getCombinedAudio("default", cfg, true);
      return sendJson(res, 200, { ok: true, removed: code, removedClips, config: cfg, audio });
    }

    if (route.startsWith("/api/audio/") && method === "DELETE") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const rest = route.slice("/api/audio/".length).replace(/^\/+|\/+$/g, "");
      const parts = rest.split("/");
      let delKey = "";
      if (parts.length === 2) {
        delKey = `${parts[0]}/${safeDecode(parts[1])}`;
      } else if (parts.length === 4 && parts[0] === "state") {
        delKey = `state:${normalizeRegionCode(safeDecode(parts[1]))}/${parts[2]}/${safeDecode(parts[3])}`;
      } else {
        return sendJson(res, 400, { error: "Invalid audio delete path" });
      }
      await redisCmd("HDEL", KEY_AUDIO_CUSTOM, delKey);
      await rebuildAudioMeta();
      await logAdminEvent("audio_delete", delKey, req);
      const audio = await getCombinedAudio("default", null, true);
      return sendJson(res, 200, { ok: true, audio });
    }

    // Global face sticker (admin)
    if (route === "/api/face" && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const body = await readBody(req);
      const dataUrl = String(body.dataUrl || "");
      if (!isSafeImageDataUrl(dataUrl)) return sendJson(res, 400, { error: "Only PNG, JPEG, or WebP face images are allowed." });
      if (dataUrl.length > 1.2 * 1024 * 1024) return sendJson(res, 400, { error: "Face image too large" });
      const cfg = await getConfig(false);
      cfg.faceSticker = dataUrl;
      cfg.faceVersion = Date.now();
      if (body.faceScale != null) cfg.faceScale = Math.max(0.5, Math.min(2.0, Number(body.faceScale) || 1.05));
      await saveConfig(cfg);
      await logAdminEvent("face_update", `Updated global face sticker`, req);
      return sendJson(res, 200, { ok: true, config: cfg });
    }

    if (route === "/api/face" && method === "DELETE") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const cfg = await getConfig(false);
      cfg.faceSticker = null;
      cfg.faceVersion = Date.now();
      await saveConfig(cfg);
      await logAdminEvent("face_reset", `Reset global face sticker`, req);
      return sendJson(res, 200, { ok: true, config: cfg });
    }

    // ---------------------------------------------------------
    // Dedicated Hardened Admin Auth & 2FA Endpoints
    // ---------------------------------------------------------
    if (route === "/api/admin/session" && method === "GET") {
      const sess = await getAdminSession(req);
      const tfa = await getAdmin2faState();
      if (!sess) {
        return sendJson(res, 200, { authenticated: false, totpEnabled: tfa.enabled });
      }
      return sendJson(res, 200, {
        authenticated: true,
        username: sess.username,
        totpEnabled: tfa.enabled,
        totpSource: tfa.source,
        expiresAt: sess.exp,
      });
    }

    if (route === "/api/admin/login" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      const rl = await checkAdminRateLimit(req);
      if (rl.blocked) {
        return sendJson(res, 429, {
          error: `Too many failed attempts. Locked for ${Math.ceil(rl.retryAfterSec / 60)} min.`,
          retryAfterSec: rl.retryAfterSec,
        });
      }
      const body = await readBody(req);
      const username = String(body.username || "").trim();
      const password = String(body.password || "");
      const totpCode = String(body.totpCode || "").trim();
      if (!username || !password) {
        return sendJson(res, 400, { error: "Admin username and password are required." });
      }

      const creds = await getAdminCredentialRecord();
      const userOk = username.toLowerCase() === creds.username.toLowerCase();
      const pwOk = userOk && verifyPassword(password, creds.salt, creds.hash);
      if (!pwOk) {
        const fail = await recordAdminFail(rl.key);
        await logAdminEvent("admin_login_fail", `Failed login (${fail.count}/${ADMIN_RL_MAX_FAILS})`, req);
        return sendJson(res, fail.locked ? 429 : 401, {
          error: fail.locked
            ? "Too many failed attempts. Locked for 15 minutes."
            : "Invalid admin credentials.",
        });
      }

      const tfa = await getAdmin2faState();
      if (tfa.enabled) {
        if (!totpCode) {
          return sendJson(res, 401, {
            error: "Enter the 6-digit code from your Authenticator App.",
            requireTotp: true,
          });
        }
        if (!verifyTotp(tfa.secret, totpCode, 1)) {
          const fail = await recordAdminFail(rl.key);
          await logAdminEvent("admin_2fa_fail", `Invalid 2FA code (${fail.count}/${ADMIN_RL_MAX_FAILS})`, req);
          return sendJson(res, fail.locked ? 429 : 401, {
            error: fail.locked ? "Locked for 15 minutes." : "Invalid 6-digit authenticator code.",
            requireTotp: true,
          });
        }
      }

      await clearAdminFail(rl.key);
      const adminToken = signToken(
        { u: creds.username, role: "admin", iat: Date.now(), exp: Date.now() + ADMIN_TTL_SEC * 1000 },
        getAdminSecret()
      );
      await logAdminEvent("admin_login", `Signed in (${tfa.enabled ? "2FA" : "password"})`, req);
      return sendJson(
        res,
        200,
        {
          ok: true,
          authenticated: true,
          username: creds.username,
          totpEnabled: tfa.enabled,
          expiresAt: Date.now() + ADMIN_TTL_SEC * 1000,
        },
        { "Set-Cookie": buildAdminCookie(adminToken, req) }
      );
    }

    if (route === "/api/admin/logout" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      await logAdminEvent("admin_logout", "Locked admin session", req);
      return sendJson(res, 200, { ok: true }, { "Set-Cookie": buildAdminCookie("", req, 0) });
    }

    // Secure one-click /play sign-in for already-verified admin (requires valid gs_admin cookie + CSRF check!)
    if (route === "/api/admin/play-session" && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const adminUser = await ensureAdminUser();
      const token = signToken(buildPlayerSessionPayload(adminUser), getPlayerSecret());
      await logAdminEvent("admin_play_session", "Opened /play as admin", req);
      return sendJson(
        res,
        200,
        { ok: true, username: adminUser.username },
        { "Set-Cookie": buildPlayerCookie(token, req) }
      );
    }

    if (route === "/api/admin/2fa/setup" && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      if (process.env.ADMIN_TOTP_SECRET) {
        return sendJson(res, 400, { error: "2FA is locked via ADMIN_TOTP_SECRET environment variable." });
      }
      const secret = generateBase32Secret(20);
      await redisCmd("SET", KEY_ADMIN_2FA_PENDING, JSON.stringify({ secret, createdAt: Date.now() }), "EX", "600");
      await logAdminEvent("2fa_setup_start", "Generated pending TOTP secret", req);
      return sendJson(res, 200, {
        ok: true,
        secret,
        otpauthUri: buildOtpAuthUri(admin.username, secret),
      });
    }

    if (route === "/api/admin/2fa/enable" && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const body = await readBody(req);
      const pending = safeJsonParse(await redisCmd("GET", KEY_ADMIN_2FA_PENDING), null);
      if (!pending || !pending.secret) {
        return sendJson(res, 400, { error: "Setup expired. Click Setup 2FA again." });
      }
      if (!verifyTotp(pending.secret, body.code, 1)) {
        return sendJson(res, 400, { error: "Code did not match. Check your Authenticator App clock & retry." });
      }
      await redisCmd(
        "SET",
        KEY_ADMIN_2FA,
        JSON.stringify({ enabled: true, secret: pending.secret, enabledAt: Math.floor(Date.now() / 1000) })
      );
      await redisCmd("DEL", KEY_ADMIN_2FA_PENDING);
      await logAdminEvent("2fa_enabled", "Enabled TOTP 2FA", req);
      return sendJson(res, 200, { ok: true, totpEnabled: true });
    }

    if (route === "/api/admin/2fa/disable" && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      if (process.env.ADMIN_TOTP_SECRET) {
        return sendJson(res, 400, { error: "Remove ADMIN_TOTP_SECRET in Vercel env vars to disable." });
      }
      const body = await readBody(req);
      const creds = await getAdminCredentialRecord();
      if (!verifyPassword(String(body.password || ""), creds.salt, creds.hash)) {
        return sendJson(res, 401, { error: "Current admin password is required." });
      }
      const tfa = await getAdmin2faState();
      if (tfa.enabled && !verifyTotp(tfa.secret, body.code, 1)) {
        return sendJson(res, 401, { error: "Current 6-digit authenticator code is required." });
      }
      await redisCmd("DEL", KEY_ADMIN_2FA);
      await logAdminEvent("2fa_disabled", "Disabled TOTP 2FA", req);
      return sendJson(res, 200, { ok: true, totpEnabled: false });
    }

    if (route === "/api/admin/audit" && method === "GET") {
      const admin = await requireAdminAuth(req, res, false);
      if (!admin) return;
      let list = safeJsonParse(await redisCmd("GET", KEY_ADMIN_AUDIT).catch(() => null), []);
      if (!Array.isArray(list)) list = [];
      return sendJson(res, 200, { entries: list.slice().reverse() });
    }

    // ---------------------------------------------------------
    // Player Auth (Public — NEVER allows admin login here!)
    // ---------------------------------------------------------
    if (route === "/api/auth/me" && method === "GET") {
      const user = await getCurrentUser(req, true);
      const adminSess = await getAdminSession(req);
      return sendJson(res, 200, {
        user,
        adminAuthenticated: Boolean(adminSess && user && user.role === "admin"),
      });
    }

    if (route === "/api/auth/suggest-username" && method === "GET") {
      if (!checkMemRateLimit("suguser", clientIp, 40, 60000)) {
        return sendJson(res, 429, { error: "Too many requests. Please wait a moment." });
      }
      const username = await generateAvailableUsername();
      return sendJson(res, 200, { username });
    }

    if (route === "/api/auth/check-username" && method === "GET") {
      if (!checkMemRateLimit("chkuser", clientIp, 60, 60000)) {
        return sendJson(res, 429, { error: "Too many checks. Please wait a moment." });
      }
      const u = new URL(req.url || "/", "http://localhost");
      const raw = String(u.searchParams.get("u") || "").trim();
      const v = validateNewUsername(raw);
      if (!v.valid) {
        return sendJson(res, 200, { valid: false, available: false, reason: v.error });
      }
      if (isReservedUsername(v.username)) {
        return sendJson(res, 200, { valid: true, available: false, reason: "That username is already taken." });
      }
      const taken = await isUsernameTaken(v.username);
      return sendJson(res, 200, {
        valid: true,
        available: !taken,
        reason: taken ? "Already taken — try tapping 🎲" : "Available!",
      });
    }

    if (route === "/api/auth/login" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("login", clientIp, 25, 60000)) {
        return sendJson(res, 429, { error: "Too many login attempts. Please wait a moment." });
      }
      const body = await readBody(req);
      const username = String(body.username || "").trim();
      const rawPassword = String(body.password || "");
      if (body.requireAdmin) {
        return sendJson(res, 403, { error: "Invalid nickname or password." });
      }
      if (!username) return sendJson(res, 400, { error: "Nickname is required!" });
      if (username.length > 32) return sendJson(res, 400, { error: "Nickname must be 32 characters or less." });
      if (isReservedUsername(username)) {
        return sendJson(res, 403, { error: "That nickname is not available. Please choose another!" });
      }

      let usedDefaultPassword = false;
      let password = rawPassword;
      if (password === "") {
        password = "1234";
        usedDefaultPassword = true;
      }

      const nowSec = Math.floor(Date.now() / 1000);
      let matched = await getUserByName(username);
      let created = false;

      if (!matched) {
        const v = validateNewUsername(username);
        if (!v.valid) {
          const suggestedUsername = await generateAvailableUsername().catch(() => buildPrimaryCandidate());
          return sendJson(res, 400, {
            error: v.error,
            code: "INVALID_USERNAME",
            suggestedUsername,
          });
        }
        const { salt, hash } = hashPassword(password);
        matched = {
          username: v.username,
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
        created = true;
      } else {
        if ((matched.role || "player") === "admin") {
          return sendJson(res, 403, { error: "Invalid nickname or password." });
        }
        if (matched.googleSub && matched.hasPassword === false) {
          return sendJson(res, 401, {
            error: 'This account signs in with Google. Please tap "Sign in with Google" to continue.',
            code: "GOOGLE_ONLY_ACCOUNT",
          });
        }
        if (!verifyPassword(password, matched.salt, matched.hash)) {
          const gHint = matched.googleSub
            ? ' (Or tap "Sign in with Google" if you signed up with Google.)'
            : "";
          return sendJson(res, 401, {
            error: usedDefaultPassword
              ? `Wrong password! (Default password 1234 did not match this nickname.)${gHint}`
              : `Wrong password for this nickname.${gHint}`,
          });
        }
        matched.lastLoginAt = nowSec;
        matched.loginCount = (Number(matched.loginCount) || 0) + 1;
      }

      // Silent approximate location from Vercel Edge IP headers (admin-only visibility)
      const hdrCity = String((req.headers && req.headers["x-vercel-ip-city"]) || "").trim();
      const hdrRegion = String((req.headers && req.headers["x-vercel-ip-country-region"]) || "").trim();
      const hdrCountry = String((req.headers && req.headers["x-vercel-ip-country"]) || "").trim();
      let locCity = "";
      let locRegion = "";
      let locCountry = "";
      try { locCity = hdrCity ? decodeURIComponent(hdrCity).slice(0, 64) : ""; } catch (_) { locCity = hdrCity.slice(0, 64); }
      try { locRegion = hdrRegion ? decodeURIComponent(hdrRegion).slice(0, 64) : ""; } catch (_) { locRegion = hdrRegion.slice(0, 64); }
      try { locCountry = hdrCountry ? decodeURIComponent(hdrCountry).slice(0, 64) : ""; } catch (_) { locCountry = hdrCountry.slice(0, 64); }
      if (locCity || locRegion || locCountry) {
        matched.location = { city: locCity, region: locRegion, country: locCountry, source: "vercel-ip", updatedAt: nowSec };
      } else if (body.approxLocation && typeof body.approxLocation === "object") {
        const bc = String(body.approxLocation.city || "").trim().slice(0, 64);
        const br = String(body.approxLocation.region || "").trim().slice(0, 64);
        const bco = String(body.approxLocation.country || "").trim().slice(0, 64);
        if (bc || br || bco) {
          matched.location = { city: bc, region: br, country: bco, source: "ip-fallback", updatedAt: nowSec };
        }
      }
      if (created) {
        const inserted = await saveUser(matched, { createOnly: true });
        if (!inserted) {
          const suggestedUsername = await generateAvailableUsername().catch(() => buildFallbackBCandidate());
          return sendJson(res, 409, {
            error: `"${matched.username}" was just claimed a second ago! Try "${suggestedUsername}" instead.`,
            code: "NICK_TAKEN",
            suggestedUsername,
          });
        }
      } else {
        await saveUser(matched);
      }
      await indexGoogleAccount(matched);

      const face = await getUserFace(matched.username, matched);
      const token = signToken(buildPlayerSessionPayload(matched), getPlayerSecret());
      const setCookies = await appendClearAdminCookieIfPresent(
        req,
        buildPlayerCookie(token, req),
        "Locked admin session on player sign-in"
      );
      return sendJson(
        res,
        200,
        {
          user: {
            username: matched.username,
            role: "player",
            accountId: matched.accountId || String(matched.createdAt || ""),
            bestScore: Number(matched.bestScore) || 0,
            avatar:
              matched.avatar && String(matched.avatar).startsWith("data:")
                ? `/api/avatar/${encodeURIComponent(matched.username.toLowerCase())}`
                : matched.avatar || null,
            customFace: face.customFace,
            customFaceScale: face.customFaceScale,
            highestLevel: Number(matched.highestLevel) || 0,
            levelsCompleted: Number(matched.levelsCompleted) || 0,
            progress: matched.progress || null,
          },
          hasLocation: Boolean(matched.location && (matched.location.city || matched.location.country)),
          created,
          usedDefaultPassword,
        },
        { "Set-Cookie": setCookies }
      );
    }

    // Sign in with Google (safe: NEVER auto-merges by display name!)
    // - If googleSub is already linked -> logs straight into that account.
    // - If unlinked & no mode -> returns { needsSetup: true, suggestedName, googleEmail }
    // - mode === "create" -> creates new player with chosen unique nickname
    // - mode === "link"   -> verifies existing nickname + password & attaches googleSub
    if (route === "/api/auth/google" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("glogin", clientIp, 20, 60000)) {
        return sendJson(res, 429, { error: "Too many attempts. Please wait a moment." });
      }
      const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
      if (!googleClientId) {
        return sendJson(res, 503, { error: "Google Sign-In is not configured yet (set GOOGLE_CLIENT_ID)." });
      }
      const body = await readBody(req);
      const credential = String(body.credential || "").trim();
      if (!credential) return sendJson(res, 400, { error: "Missing Google credential." });

      const gResp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
      const gData = await gResp.json().catch(() => ({}));
      if (!gResp.ok || gData.aud !== googleClientId || String(gData.email_verified) !== "true") {
        return sendJson(res, 401, { error: "Google sign-in expired or could not be verified. Please tap the Google button again." });
      }

      const sub = String(gData.sub || "");
      const gEmail = String(gData.email || "").trim().slice(0, 120);
      const rawSuggest = String(gData.name || (gEmail ? gEmail.split("@")[0] : "") || "Player").trim().slice(0, 32);
      const mode = String(body.mode || "").trim().toLowerCase();
      // O(1) Google index lookup first (falls back to scan only if index misses / legacy record)
      let matched = null;
      let allUsersCache = null;
      const loadAllOnce = async () => {
        if (!allUsersCache) allUsersCache = await getAllUsers();
        return allUsersCache;
      };
      const indexedSubName = await redisCmd("HGET", KEY_GOOGLE_SUBS, sub).catch(() => null);
      if (indexedSubName) {
        const cand = await getUserByName(indexedSubName);
        if (cand && cand.googleSub === sub) matched = cand;
      }
      if (!matched) {
        const allUsers = await loadAllOnce();
        matched = allUsers.find((u) => u.googleSub && u.googleSub === sub) || null;
        if (matched) await indexGoogleAccount(matched);
      }
      let emailConflict = null;
      if (!matched && gEmail) {
        const indexedEmailName = await redisCmd("HGET", KEY_GOOGLE_EMAILS, gEmail.toLowerCase()).catch(() => null);
        if (indexedEmailName) {
          const ec = await getUserByName(indexedEmailName);
          if (ec && ec.googleEmail && ec.googleEmail.toLowerCase() === gEmail.toLowerCase() && ec.googleSub && ec.googleSub !== sub) {
            emailConflict = ec;
          }
        } else {
          const allUsers = await loadAllOnce();
          emailConflict = allUsers.find((u) => u.googleEmail && u.googleEmail.toLowerCase() === gEmail.toLowerCase() && u.googleSub && u.googleSub !== sub) || null;
          if (emailConflict) await indexGoogleAccount(emailConflict);
        }
      }
      if (emailConflict) {
        return sendJson(res, 409, {
          error: `The Google email ${gEmail} is already linked to another player account. Please sign in with your existing nickname & password or use a different Google account.`,
          code: "EMAIL_ALREADY_LINKED",
        });
      }
      const nowSec = Math.floor(Date.now() / 1000);
      let created = false;
      let linked = Boolean(matched);

      if (matched) {
        if ((matched.role || "player") === "admin") {
          return sendJson(res, 403, { error: "Invalid nickname or password." });
        }
        matched.lastLoginAt = nowSec;
        matched.loginCount = (Number(matched.loginCount) || 0) + 1;
        if (gEmail) matched.googleEmail = gEmail;
      } else if (mode === "link") {
        const linkNick = String(body.linkUsername || "").trim();
        let linkPw = String(body.linkPassword || "");
        if (!linkNick) return sendJson(res, 400, { error: "Enter your existing nickname to link your Google account." });
        if (RESERVED_USERNAMES.has(linkNick.toLowerCase()) || linkNick.toLowerCase() === getAdminUsername().toLowerCase()) {
          return sendJson(res, 403, { error: "Invalid nickname or password." });
        }
        const usedDefault = linkPw === "";
        if (usedDefault) linkPw = "1234";
        const target = await getUserByName(linkNick);
        if (!target || (target.role || "player") === "admin") {
          return sendJson(res, 404, {
            error: `No existing player found named "${linkNick}". Switch to "New Player" to create it!`,
            code: "NICK_NOT_FOUND",
          });
        }
        if (!verifyPassword(linkPw, target.salt, target.hash)) {
          return sendJson(res, 401, {
            error: usedDefault
              ? `Wrong password for "${target.username}". (Default password 1234 didn't match — enter the password you used.)`
              : `Wrong password for "${target.username}".`,
          });
        }
        if (target.googleSub && target.googleSub !== sub) {
          const hint = target.googleEmail ? ` (${maskEmail(target.googleEmail)})` : "";
          return sendJson(res, 409, {
            error: `"${target.username}" is already linked to a different Google account${hint}. Sign in with that Google account instead.`,
            code: "NICK_LINKED_OTHER",
          });
        }
        target.googleSub = sub;
        if (gEmail) target.googleEmail = gEmail;
        if (target.hasPassword !== false) target.hasPassword = true;
        target.lastLoginAt = nowSec;
        target.loginCount = (Number(target.loginCount) || 0) + 1;
        matched = target;
        linked = true;
      } else if (mode === "create") {
        const chosenRaw = String(body.nickname || "").trim();
        const v = validateNewUsername(chosenRaw);
        if (!v.valid) {
          const suggestedUsername = await generateAvailableUsername().catch(() => buildPrimaryCandidate());
          return sendJson(res, 400, {
            error: v.error,
            code: "INVALID_USERNAME",
            suggestedUsername,
          });
        }
        const chosen = v.username;
        if (isReservedUsername(chosen)) {
          const suggestedUsername = await generateAvailableUsername().catch(() => buildPrimaryCandidate());
          return sendJson(res, 403, {
            error: "That username is not available. Please pick another!",
            suggestedUsername,
          });
        }
        if (await isUsernameTaken(chosen)) {
          const suggestedUsername = await generateAvailableUsername().catch(() => buildFallbackBCandidate());
          return sendJson(res, 409, {
            error: `The username "${chosen}" already exists! If it's yours, switch to "Have a Nickname?" to link ${gEmail || "your Google account"} — or try "${suggestedUsername}".`,
            code: "NICK_TAKEN",
            suggestedUsername,
          });
        }
        const { salt, hash } = hashPassword(crypto.randomBytes(24).toString("hex"));
        matched = {
          username: chosen,
          accountId: crypto.randomBytes(8).toString("hex"),
          role: "player",
          googleSub: sub,
          googleEmail: gEmail,
          hasPassword: false,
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
        created = true;
        linked = true;
      } else {
        const existingMatch = await getUserByName(rawSuggest);
        const exactNameMatch = Boolean(
          existingMatch && (existingMatch.role || "player") !== "admin" && !existingMatch.googleSub
        );
        const suggestedUsername = await generateAvailableUsername();
        return sendJson(res, 200, {
          needsSetup: true,
          suggestedName: exactNameMatch ? rawSuggest : suggestedUsername,
          suggestedUsername,
          googleEmail: gEmail,
          suggestLink: exactNameMatch,
          message: exactNameMatch
            ? `No account is linked to ${gEmail || "this Google account"} yet — and a player named "${rawSuggest}" already exists! If that's you, switch to "Have a Nickname?" to link your progress.`
            : `No Goon Shooter account is linked to ${gEmail || "this Google account"} yet. Pick a username to start fresh, or choose "Have a Nickname?" to link an existing account.`,
        });
      }

      // Update approximate location if present on Edge headers
      const hdrCity = String((req.headers && req.headers["x-vercel-ip-city"]) || "").trim();
      const hdrRegion = String((req.headers && req.headers["x-vercel-ip-country-region"]) || "").trim();
      const hdrCountry = String((req.headers && req.headers["x-vercel-ip-country"]) || "").trim();
      if (hdrCity || hdrRegion || hdrCountry) {
        let lc = "", lr = "", lco = "";
        try { lc = hdrCity ? decodeURIComponent(hdrCity).slice(0, 64) : ""; } catch (_) {}
        try { lr = hdrRegion ? decodeURIComponent(hdrRegion).slice(0, 64) : ""; } catch (_) {}
        try { lco = hdrCountry ? decodeURIComponent(hdrCountry).slice(0, 64) : ""; } catch (_) {}
        if (lc || lr || lco) matched.location = { city: lc, region: lr, country: lco, source: "vercel-ip", updatedAt: nowSec };
      }

      if (created) {
        const inserted = await saveUser(matched, { createOnly: true });
        if (!inserted) {
          const suggestedUsername = await generateAvailableUsername().catch(() => buildFallbackBCandidate());
          return sendJson(res, 409, {
            error: `"${matched.username}" was just claimed a second ago! Try "${suggestedUsername}" instead.`,
            code: "NICK_TAKEN",
            suggestedUsername,
          });
        }
      } else {
        await saveUser(matched);
      }
      await indexGoogleAccount(matched);
      const face = await getUserFace(matched.username, matched);
      const token = signToken(buildPlayerSessionPayload(matched), getPlayerSecret());
      const gSetCookies = await appendClearAdminCookieIfPresent(
        req,
        buildPlayerCookie(token, req),
        "Locked admin session on Google player sign-in"
      );
      return sendJson(
        res,
        200,
        {
          user: {
            username: matched.username,
            role: "player",
            accountId: matched.accountId || "",
            bestScore: Number(matched.bestScore) || 0,
            avatar:
              matched.avatar && String(matched.avatar).startsWith("data:")
                ? `/api/avatar/${encodeURIComponent(matched.username.toLowerCase())}`
                : matched.avatar || null,
            customFace: face.customFace,
            customFaceScale: face.customFaceScale,
            highestLevel: Number(matched.highestLevel) || 0,
            levelsCompleted: Number(matched.levelsCompleted) || 0,
            progress: matched.progress || null,
            googleLinked: true,
            googleEmail: matched.googleEmail || gEmail || "",
          },
          created,
          linked,
        },
        { "Set-Cookie": gSetCookies }
      );
    }

    // Link a Google account to the currently signed-in player (Profile -> Link Google Account)
    if (route === "/api/player/link-google" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("glink", clientIp, 12, 60000)) {
        return sendJson(res, 429, { error: "Too many link attempts. Please wait a minute." });
      }
      const me = await getCurrentUser(req, false);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
      if (!googleClientId) {
        return sendJson(res, 503, { error: "Google Sign-In is not configured yet (set GOOGLE_CLIENT_ID)." });
      }
      const body = await readBody(req);
      const credential = String(body.credential || "").trim();
      if (!credential) return sendJson(res, 400, { error: "Missing Google credential." });

      const gResp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
      const gData = await gResp.json().catch(() => ({}));
      if (!gResp.ok || gData.aud !== googleClientId || String(gData.email_verified) !== "true") {
        return sendJson(res, 401, { error: "Invalid Google sign-in token." });
      }

      const sub = String(gData.sub || "");
      const gEmail = String(gData.email || "").trim().slice(0, 120);
      const target = await getUserByName(me.username);
      if (!target) return sendJson(res, 404, { error: "Account not found." });
      if ((target.role || "player") === "admin") {
        return sendJson(res, 403, { error: "This account cannot be linked to Google." });
      }
      let conflict = null;
      const indexedSubName = await redisCmd("HGET", KEY_GOOGLE_SUBS, sub).catch(() => null);
      if (indexedSubName && indexedSubName !== target.username.toLowerCase()) {
        const ec = await getUserByName(indexedSubName);
        if (ec && ec.googleSub === sub) conflict = ec;
      } else if (!indexedSubName) {
        const allUsers = await getAllUsers();
        conflict = allUsers.find(
          (u) => u.googleSub && u.googleSub === sub && u.username.toLowerCase() !== target.username.toLowerCase()
        ) || null;
        if (conflict) await indexGoogleAccount(conflict);
      }
      if (conflict) {
        return sendJson(res, 409, {
          error: `This Google email (${gEmail || "account"}) is already linked to "${conflict.username}". Sign in with Google on /login to use that account, or pick a different Google email.`,
          code: "EMAIL_ALREADY_LINKED",
        });
      }
      target.googleSub = sub;
      if (gEmail) target.googleEmail = gEmail;
      await saveUser(target);
      await indexGoogleAccount(target);
      return sendJson(res, 200, { ok: true, googleLinked: true, googleEmail: gEmail });
    }

    if (route === "/api/auth/logout" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("logout", clientIp, 15, 60000)) {
        return sendJson(res, 429, { error: "Too many requests." });
      }
      const cookies = parseCookies(req.headers && req.headers.cookie);
      const rawToken = cookies[SESSION_COOKIE_NAME];
      if (rawToken && !rawToken.startsWith("v2.")) {
        await redisCmd("DEL", `${PREFIX_SESSION}${tokenHash(rawToken)}`).catch(() => {});
      }
      const logoutCookies = await appendClearAdminCookieIfPresent(
        req,
        buildPlayerCookie("", req, 0),
        "Locked admin session on /play logout"
      );
      return sendJson(res, 200, { ok: true }, { "Set-Cookie": logoutCookies });
    }

    if (route === "/api/auth/password" && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      if (process.env.ADMIN_PASSWORD_HASH && process.env.ADMIN_PASSWORD_SALT) {
        return sendJson(res, 400, {
          error: "Admin password is managed by Vercel env vars (ADMIN_PASSWORD_HASH/SALT). Update it using scripts/generate-admin-secrets.js.",
        });
      }
      const body = await readBody(req);
      const currentPw = String(body.currentPassword || "");
      const newPw = String(body.newPassword || "");
      if (newPw.length < 8) return sendJson(res, 400, { error: "New password must be at least 8 characters." });
      const target = await getUserByName(admin.username);
      if (!target || !verifyPassword(currentPw, target.salt, target.hash)) {
        return sendJson(res, 400, { error: "Current password is incorrect." });
      }
      const { salt, hash } = hashPassword(newPw);
      target.salt = salt;
      target.hash = hash;
      await saveUser(target);
      await logAdminEvent("admin_password_change", "Updated admin password", req);
      return sendJson(res, 200, { ok: true });
    }

    // ---------------------------------------------------------
    // Player Profile, Avatar, Face, Location & Progress
    // ---------------------------------------------------------
    if (route === "/api/player/avatar" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("avatar", clientIp, 6, 60000)) {
        return sendJson(res, 429, { error: "Too many photo uploads. Please wait a minute." });
      }
      const me = await getCurrentUser(req, false);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const body = await readBody(req);
      const dataUrl = body.dataUrl ? String(body.dataUrl) : "";
      if (dataUrl && (!isSafeImageDataUrl(dataUrl) || dataUrl.length > 220 * 1024)) {
        return sendJson(res, 400, { error: "Only PNG, JPEG, or WebP profile images under 160 KB are allowed." });
      }
      const lower = me.username.toLowerCase();
      const u = await getUserByName(lower);
      let avatarUrl = null;
      if (u) {
        if (dataUrl) {
          await redisCmd("SET", `${PREFIX_AVATAR}${lower}`, dataUrl);
          u.avatarVer = Date.now();
          avatarUrl = `/api/avatar/${encodeURIComponent(lower)}?v=${u.avatarVer}`;
          u.avatar = avatarUrl;
        } else {
          await redisCmd("DEL", `${PREFIX_AVATAR}${lower}`);
          u.avatar = null;
        }
        await saveUser(u);
        await rebuildLeaderboardCache(false).catch(() => {});
      }
      return sendJson(res, 200, { ok: true, avatar: avatarUrl });
    }

    if (route === "/api/player/location" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("loc", clientIp, 15, 60000)) {
        return sendJson(res, 429, { error: "Rate limited" });
      }
      const me = await getCurrentUser(req, false);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const body = await readBody(req);
      const city = String(body.city || "").trim().slice(0, 64);
      const region = String(body.region || "").trim().slice(0, 64);
      const country = String(body.country || "").trim().slice(0, 64);
      if (!city && !region && !country) return sendJson(res, 200, { ok: false });
      const u = await getUserByName(me.username);
      if (u) {
        u.location = { city, region, country, source: "ip-fallback", updatedAt: Math.floor(Date.now() / 1000) };
        await saveUser(u);
      }
      return sendJson(res, 200, { ok: true });
    }

    if (route === "/api/player/face" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("face", clientIp, 10, 60000)) {
        return sendJson(res, 429, { error: "Rate limited" });
      }
      const me = await getCurrentUser(req, false);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const body = await readBody(req);
      const dataUrl = String(body.dataUrl || "");
      if (!isSafeImageDataUrl(dataUrl)) return sendJson(res, 400, { error: "Only PNG, JPEG, or WebP face images are allowed." });
      if (dataUrl.length > 520 * 1024) return sendJson(res, 400, { error: "Face image too large." });
      const scale = Math.max(0.5, Math.min(2.0, Number(body.faceScale) || 1.05));
      const lower = me.username.toLowerCase();
      await redisCmd("SET", `${PREFIX_FACE}${lower}`, JSON.stringify({ dataUrl, faceScale: scale, updatedAt: Date.now() }));
      const u = await getUserByName(lower);
      if (u) {
        u.hasCustomFace = true;
        u.customFaceScale = scale;
        delete u.customFace;
        await saveUser(u);
      }
      return sendJson(res, 200, { ok: true, customFace: dataUrl, customFaceScale: scale });
    }

    if (route === "/api/player/face" && method === "DELETE") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      const me = await getCurrentUser(req, false);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const lower = me.username.toLowerCase();
      await redisCmd("DEL", `${PREFIX_FACE}${lower}`);
      const u = await getUserByName(lower);
      if (u) {
        u.hasCustomFace = false;
        u.customFaceScale = 1.05;
        delete u.customFace;
        await saveUser(u);
      }
      return sendJson(res, 200, { ok: true, customFace: null });
    }

    // Player self-service permanent account deletion (requires confirm: "DELETE" + CSRF check!)
    if (route === "/api/player/account" && method === "DELETE") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      const me = await getCurrentUser(req, false);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const body = await readBody(req);
      if (String(body.confirm || "").trim().toUpperCase() !== "DELETE") {
        return sendJson(res, 400, { error: 'Please type "DELETE" to confirm account deletion.' });
      }
      const lower = me.username.toLowerCase();
      const target = await getUserByName(lower);
      if (!target) return sendJson(res, 404, { error: "Account not found" });
      if ((target.role || "player") === "admin") {
        return sendJson(res, 403, { error: "This account cannot be deleted." });
      }
      await redisCmd("HDEL", KEY_USERS, lower);
      await redisCmd("DEL", `${PREFIX_FACE}${lower}`).catch(() => {});
      await redisCmd("DEL", `${PREFIX_AVATAR}${lower}`).catch(() => {});
      await redisCmd("DEL", `${PREFIX_HIST}${lower}`).catch(() => {});
      await unindexGoogleAccount(target);
      await revokeUsername(lower, target.accountId || "");
      await rebuildLeaderboardCache(false, true).catch(() => {});
      const delCookies = await appendClearAdminCookieIfPresent(
        req,
        buildPlayerCookie("", req, 0),
        "Locked admin session on account deletion"
      );
      return sendJson(
        res,
        200,
        { ok: true, deleted: target.username },
        { "Set-Cookie": delCookies }
      );
    }

    if (route === "/api/player/score" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("score", clientIp, 15, 60000)) {
        return sendJson(res, 429, { error: "Too many score updates. Please wait a moment." });
      }
      const me = await getCurrentUser(req, false);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const body = await readBody(req);
      const sc = Math.max(0, Math.min(50000, Number(body.score) || 0));
      const u = await getUserByName(me.username);
      if (u && sc > (Number(u.bestScore) || 0)) {
        u.bestScore = sc;
        await saveUser(u);
        await rebuildLeaderboardCache(true).catch(() => {});
      }
      return sendJson(res, 200, { bestScore: u ? Number(u.bestScore) || 0 : sc });
    }

    if (route === "/api/player/progress" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("progress", clientIp, 20, 60000)) {
        return sendJson(res, 429, { error: "Too many saves. Please wait a moment." });
      }
      const me = await getCurrentUser(req, false);
      if (!me) return sendJson(res, 401, { error: "Login required" });
      const body = await readBody(req);
      const nowSec = Math.floor(Date.now() / 1000);
      const progress = {
        level: Math.max(1, Math.min(60, Number(body.level) || 1)),
        levelHits: Math.max(0, Math.min(200, Number(body.levelHits) || 0)),
        levelShots: Math.max(0, Math.min(500, Number(body.levelShots) || 0)),
        levelMissed: Math.max(0, Math.min(500, Number(body.levelMissed) || 0)),
        score: Math.max(0, Math.min(50000, Number(body.score) || 0)),
        shotsFired: Math.max(0, Math.min(100000, Number(body.shotsFired) || 0)),
        mosquitoesMissed: Math.max(0, Math.min(100000, Number(body.mosquitoesMissed) || 0)),
        inProgress: Boolean(body.inProgress),
        attemptId: String(body.attemptId || "").trim().slice(0, 64),
        accountId: me.accountId || "",
        updatedAt: nowSec,
      };
      const u = await getUserByName(me.username);
      let beatBest = false;
      if (u) {
        u.progress = progress;
        if (progress.score > (Number(u.bestScore) || 0)) {
          u.bestScore = progress.score;
          beatBest = true;
        }
        if (progress.score > (Number(u.careerHits) || 0)) u.careerHits = progress.score;
        if (progress.shotsFired > (Number(u.careerShots) || 0)) u.careerShots = progress.shotsFired;
        u.lastPlayedAt = nowSec;
        await saveUser(u);
        if (beatBest) await rebuildLeaderboardCache(true).catch(() => {});
      }
      return sendJson(res, 200, { ok: true, progress, bestScore: u ? Number(u.bestScore) || 0 : progress.score });
    }

    if (route === "/api/player/activity" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("activity", clientIp, 30, 60000)) {
        return sendJson(res, 429, { error: "Too many activity requests." });
      }
      const me = await getCurrentUser(req, false);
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
          for (const oldKey of keys.slice(0, keys.length - 30)) delete u.playsByDay[oldKey];
        }
        u.lastPlayedAt = nowSec;
        await saveUser(u);
      } else {
        const lvl = Math.max(1, Math.min(60, Number(body.level) || 1));
        const lvlHits = Math.max(0, Math.min(200, Number(body.hits) || 0));
        const lvlShots = Math.max(lvlHits, Math.min(500, Number(body.shots) || 0));
        const lvlMissed = Math.max(0, Math.min(500, Number(body.missed) || 0));
        const attemptId = String(body.attemptId || "").trim().slice(0, 64);
        const runScore = Math.max(0, Math.min(50000, Number(body.score) || 0));
        const histObj = await getUserHistory(u.username, u);

        if (event === "level_complete") {
          const stars = Math.max(1, Math.min(3, Number(body.stars) || 1));
          u.levelsCompleted = (Number(u.levelsCompleted) || 0) + 1;
          u.highestLevel = Math.max(Number(u.highestLevel) || 0, lvl);
          if (runScore > (Number(u.bestScore) || 0)) u.bestScore = runScore;
          if (runScore > (Number(u.careerHits) || 0)) u.careerHits = runScore;
          u.levelStars = u.levelStars && typeof u.levelStars === "object" ? u.levelStars : {};
          u.levelStars[String(lvl)] = Math.max(Number(u.levelStars[String(lvl)]) || 0, stars);
          u.totalStars = Object.values(u.levelStars).reduce((s, v) => s + (Number(v) || 0), 0);
          if (lvlShots > 0) {
            u.lbHits = (Number(u.lbHits) || 0) + lvlHits;
            u.lbShots = (Number(u.lbShots) || 0) + lvlShots;
          }
          if (lvlMissed > 0) {
            u.totalMosquitoesMissed = (Number(u.totalMosquitoesMissed) || 0) + lvlMissed;
          }
          upsertAttemptAndLevelStats(histObj, {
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
        } else if (lvlShots > 0 || lvlHits > 0 || lvlMissed > 0) {
          upsertAttemptAndLevelStats(histObj, {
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
        await redisCmd("SET", `${PREFIX_HIST}${u.username.toLowerCase()}`, JSON.stringify(histObj));
        delete u.attemptHistory;
        delete u.levelStats;
        await saveUser(u);

        if (event === "level_complete") {
          await rebuildLeaderboardCache(true, true).catch(() => {});
        }
      }
      return sendJson(res, 200, { ok: true });
    }

    // ---------------------------------------------------------
    // Edge-Cached Leaderboard (`s-maxage=30, stale-while-revalidate=60`)
    // ---------------------------------------------------------
    if (route === "/api/leaderboard" && method === "GET") {
      const limit = Math.max(10, Math.min(50, Number(reqUrl.searchParams.get("limit")) || 10));
      const cache = await getLeaderboardCache(LB_CACHE_TTL_MS);
      const list = (cache.top50 || []).slice(0, limit).map((item) => ({ ...item, isMe: false }));
      return sendJson(
        res,
        200,
        {
          leaderboard: list,
          totalRanked: cache.totalRanked || list.length,
          announcements: cache.announcements || [],
          builtAt: cache.builtAt || Date.now(),
        },
        { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" }
      );
    }

    if (route === "/api/leaderboard/me" && method === "GET") {
      const me = await getCurrentUser(req, false);
      if (!me) return sendJson(res, 200, { myEntry: null });
      const cache = await getLeaderboardCache(LB_CACHE_TTL_MS);
      const meLower = me.username.toLowerCase();
      let myEntry = (cache.top50 || []).find((x) => x.username.toLowerCase() === meLower) || null;
      if (!myEntry) {
        const u = await getUserByName(meLower);
        if (u && (u.role || "player") !== "admin") {
          const e = computeLbEntry(u);
          if (e.hasPlayed) myEntry = { ...e, rank: null, isMe: true };
        }
      } else {
        myEntry = { ...myEntry, isMe: true };
      }
      let pList = memCache.playerNotifs.data && memCache.playerNotifs.exp > Date.now() ? memCache.playerNotifs.data : null;
      if (!pList) {
        const pRaw = safeJsonParse(await redisCmd("GET", KEY_PLAYER_NOTIFS).catch(() => null), []);
        pList = Array.isArray(pRaw) ? pRaw : [];
        memCache.playerNotifs = { data: pList, exp: Date.now() + 10000 };
      }
      const privateNotifications = pList
        .filter((n) => n && Array.isArray(n.targets) && n.targets.includes(meLower))
        .slice(-MAX_ANNOUNCEMENTS)
        .reverse();
      return sendJson(res, 200, { myEntry, privateNotifications }, { "Cache-Control": "private, max-age=15" });
    }

    if (route.startsWith("/api/leaderboard/player/") && method === "GET") {
      if (!checkMemRateLimit("lb_player", clientIp, 40, 60000)) {
        return sendJson(res, 429, { error: "Too many profile lookups. Please wait a moment." });
      }
      const rawName = safeDecode(route.slice("/api/leaderboard/player/".length)).trim().toLowerCase();
      if (!rawName) return sendJson(res, 400, { error: "Player name required" });
      const target = await getUserByName(rawName);
      if (!target) return sendJson(res, 404, { error: "Player not found" });
      if ((target.role || "player") === "admin") {
        const admin = await getAdminSession(req);
        if (!admin) return sendJson(res, 404, { error: "Player not found" });
      }

      const cache = await getLeaderboardCache(LB_CACHE_TTL_MS);
      const inTop = (cache.top50 || []).find((x) => x.username.toLowerCase() === rawName);
      const summary = computeLbEntry(target);
      summary.rank = inTop ? inTop.rank : null;
      summary.lastPlayedAt = target.lastPlayedAt || null;
      summary.createdAt = target.createdAt || null;

      const hist = await getUserHistory(rawName, target);
      const starsMap = target.levelStars && typeof target.levelStars === "object" ? target.levelStars : {};
      const lstats = hist.levelStats || {};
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
          return {
            level: lkInt,
            plays: Number(st.plays) || (starsMap[lk] ? 1 : 0),
            clears: Number(st.clears) || (starsMap[lk] ? 1 : 0),
            bestStars: Math.max(Number(st.bestStars) || 0, Number(starsMap[lk]) || 0),
            hits: lh,
            shots: ls,
            bulletsMissed: st.bulletsMissed != null ? Number(st.bulletsMissed) || 0 : Math.max(0, ls - lh),
            mosquitoesMissed: Number(st.mosquitoesMissed) || 0,
            accuracy: ls > 0 ? Math.round((lh / ls) * 100) : 0,
            bestScore: Number(st.bestScore) || 0,
          };
        });
      const attempts = (hist.attemptHistory || []).slice().reverse();
      return sendJson(
        res,
        200,
        {
          player: summary,
          levels,
          attempts,
          playsByDay: target.playsByDay && typeof target.playsByDay === "object" ? target.playsByDay : {},
        },
        { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" }
      );
    }

    // Player feedback & bug reports
    if (route === "/api/feedback" && method === "POST") {
      if (!isValidOrigin(req)) return sendJson(res, 403, { error: "Invalid request origin." });
      if (!checkMemRateLimit("fb", clientIp, 6, 60000)) {
        return sendJson(res, 429, { error: "Too many messages. Please wait a minute." });
      }
      const me = await getCurrentUser(req, false);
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
      const admin = await requireAdminAuth(req, res, false);
      if (!admin) return;
      let list = safeJsonParse(await redisCmd("GET", KEY_FEEDBACKS), []);
      if (!Array.isArray(list)) list = [];
      const sorted = list.slice().reverse();
      return sendJson(res, 200, { feedbacks: sorted, count: sorted.length });
    }

    if (route.startsWith("/api/admin/feedbacks/") && method === "DELETE") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const fid = safeDecode(route.slice("/api/admin/feedbacks/".length)).trim();
      let list = safeJsonParse(await redisCmd("GET", KEY_FEEDBACKS), []);
      if (!Array.isArray(list)) list = [];
      const next = list.filter((item) => item && String(item.id) !== fid);
      if (next.length === list.length) return sendJson(res, 404, { error: "Feedback not found" });
      await redisCmd("SET", KEY_FEEDBACKS, JSON.stringify(next));
      await logAdminEvent("feedback_delete", fid, req);
      return sendJson(res, 200, { ok: true, removed: fid, count: next.length });
    }

    // Admin custom notifications (supports public broadcasts AND private @mention DMs!)
    const loadMergedAdminNotifs = async () => {
      const pub = safeJsonParse(await redisCmd("GET", KEY_LB_ANNOUNCEMENTS), []);
      const priv = safeJsonParse(await redisCmd("GET", KEY_PLAYER_NOTIFS).catch(() => null), []);
      const pubArr = Array.isArray(pub) ? pub.slice(-MAX_ANNOUNCEMENTS) : [];
      const privArr = Array.isArray(priv) ? priv.slice(-MAX_PLAYER_NOTIFS) : [];
      return pubArr
        .concat(privArr)
        .filter((x) => x && typeof x === "object")
        .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
    };

    if (route === "/api/admin/notifications" && method === "GET") {
      const admin = await requireAdminAuth(req, res, false);
      if (!admin) return;
      const notifications = await loadMergedAdminNotifs();
      return sendJson(res, 200, { notifications, max: MAX_ANNOUNCEMENTS });
    }

    if (route === "/api/admin/notifications" && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const body = await readBody(req);
      const message = String(body.message || "").trim();
      if (!message) return sendJson(res, 400, { error: "Please write an announcement message." });
      if (message.length > 280) return sendJson(res, 400, { error: "Announcement must be 280 characters or less." });
      const nowSec = Math.floor(Date.now() / 1000);

      // Optional private @mention targets (must match real accounts!)
      const rawTargets = Array.isArray(body.targets) ? body.targets : [];
      if (rawTargets.length > 0) {
        const seen = new Set();
        const validTargets = [];
        const targetLabels = [];
        for (const t of rawTargets.slice(0, 20)) {
          const clean = String(t || "").trim().toLowerCase();
          if (!clean || seen.has(clean)) continue;
          const u = await getUserByName(clean);
          if (u && u.username) {
            seen.add(clean);
            validTargets.push(u.username.toLowerCase());
            targetLabels.push(u.username);
          }
        }
        if (!validTargets.length) {
          return sendJson(res, 400, { error: "No matching players found for those @mentions." });
        }
        const entry = {
          id: `ann-dm-${nowSec}-${crypto.randomBytes(3).toString("hex")}`,
          at: nowSec,
          type: "admin_dm",
          rank: 0,
          winner: admin.username,
          winnerScore: 0,
          overtaken: null,
          targets: validTargets,
          targetLabels,
          message,
        };
        let privList = safeJsonParse(await redisCmd("GET", KEY_PLAYER_NOTIFS).catch(() => null), []);
        if (!Array.isArray(privList)) privList = [];
        privList = privList.concat([entry]).slice(-MAX_PLAYER_NOTIFS);
        await redisCmd("SET", KEY_PLAYER_NOTIFS, JSON.stringify(privList));
        memCache.playerNotifs = { data: privList, exp: Date.now() + 10000 };
        await logAdminEvent("notification_dm", `@${targetLabels.join(", @")}: ${message.slice(0, 60)}`, req);
        const notifications = await loadMergedAdminNotifs();
        return sendJson(res, 200, { ok: true, notification: entry, notifications, private: true });
      }

      const entry = {
        id: `ann-admin-${nowSec}-${crypto.randomBytes(3).toString("hex")}`,
        at: nowSec,
        type: "admin",
        rank: 0,
        winner: admin.username,
        winnerScore: 0,
        overtaken: null,
        message,
      };
      let list = safeJsonParse(await redisCmd("GET", KEY_LB_ANNOUNCEMENTS), []);
      if (!Array.isArray(list)) list = [];
      list = list.concat([entry]).slice(-MAX_ANNOUNCEMENTS);
      await redisCmd("SET", KEY_LB_ANNOUNCEMENTS, JSON.stringify(list));
      await rebuildLeaderboardCache(false, true).catch(() => {});
      await logAdminEvent("notification_send", message.slice(0, 80), req);
      const notifications = await loadMergedAdminNotifs();
      return sendJson(res, 200, { ok: true, notification: entry, notifications, private: false });
    }

    if (route.startsWith("/api/admin/notifications/") && method === "DELETE") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const nid = safeDecode(route.slice("/api/admin/notifications/".length)).trim();
      let list = safeJsonParse(await redisCmd("GET", KEY_LB_ANNOUNCEMENTS), []);
      if (!Array.isArray(list)) list = [];
      const nextPub = list.filter((it) => it && String(it.id) !== nid);
      let removedPub = nextPub.length !== list.length;
      if (removedPub) {
        await redisCmd("SET", KEY_LB_ANNOUNCEMENTS, JSON.stringify(nextPub));
        await rebuildLeaderboardCache(false, true).catch(() => {});
      } else {
        let priv = safeJsonParse(await redisCmd("GET", KEY_PLAYER_NOTIFS).catch(() => null), []);
        if (!Array.isArray(priv)) priv = [];
        const nextPriv = priv.filter((it) => it && String(it.id) !== nid);
        if (nextPriv.length === priv.length) return sendJson(res, 404, { error: "Notification not found" });
        await redisCmd("SET", KEY_PLAYER_NOTIFS, JSON.stringify(nextPriv));
        memCache.playerNotifs = { data: nextPriv, exp: Date.now() + 10000 };
      }
      await logAdminEvent("notification_delete", nid, req);
      const notifications = await loadMergedAdminNotifs();
      return sendJson(res, 200, { ok: true, removed: nid, notifications });
    }

    // Admin Users Management
    if (route === "/api/admin/users" && method === "GET") {
      const admin = await requireAdminAuth(req, res, false);
      if (!admin) return;
      const today = todayStr();
      const all = await getAllUsers();
      let playsTodayTotal = 0;
      let levelsCompletedTotal = 0;
      const users = all.map((u) => {
        const pbd = u.playsByDay && typeof u.playsByDay === "object" ? u.playsByDay : {};
        const playsToday = Number(pbd[today]) || 0;
        const levelsDone = Number(u.levelsCompleted) || 0;
        const prog = u.progress && typeof u.progress === "object" ? u.progress : {};
        const hits = Number(u.lbHits) || Number(u.careerHits) || 0;
        const shots = Number(u.lbShots) || Number(u.careerShots) || 0;
        const accuracy = shots > 0 ? Math.min(100, Math.round((hits / shots) * 100)) : 0;
        const starsMap = u.levelStars && typeof u.levelStars === "object" ? u.levelStars : null;
        const totalStars = starsMap
          ? Object.values(starsMap).reduce((s, v) => s + (Number(v) || 0), 0)
          : Number(u.totalStars) || 0;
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
          currentLevel: Number(prog.level) || 1,
          bestScore: Number(u.bestScore) || 0,
          totalStars,
          accuracy,
          location: u.location && typeof u.location === "object" ? u.location : null,
          googleLinked: Boolean(u.googleSub),
          hasAvatar: Boolean(u.avatar),
          hasCustomFace: Boolean(u.hasCustomFace || u.customFace),
        };
      });
      users.sort((a, b) => (b.lastLoginAt || 0) - (a.lastLoginAt || 0));
      return sendJson(res, 200, {
        today,
        summary: { totalUsers: users.length, playsTodayTotal, levelsCompletedTotal },
        users,
      });
    }

    // Admin moderation: remove ONLY a player's public avatar without deleting their account
    if (route.startsWith("/api/admin/users/") && route.endsWith("/avatar") && method === "DELETE") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const inner = route.slice("/api/admin/users/".length, -"/avatar".length);
      const rawName = safeDecode(inner).trim();
      if (!rawName) return sendJson(res, 400, { error: "Username is required" });
      const lower = rawName.toLowerCase();
      const target = await getUserByName(lower);
      if (!target) return sendJson(res, 404, { error: "User not found" });
      await redisCmd("DEL", `${PREFIX_AVATAR}${lower}`).catch(() => {});
      target.avatar = null;
      await saveUser(target);
      await rebuildLeaderboardCache(false, true).catch(() => {});
      await logAdminEvent("avatar_remove", target.username, req);
      return sendJson(res, 200, { ok: true, removedAvatarFor: target.username });
    }

    if (route.startsWith("/api/admin/users/") && method === "DELETE") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const rawName = safeDecode(route.slice("/api/admin/users/".length)).trim();
      if (!rawName) return sendJson(res, 400, { error: "Username is required" });
      const lower = rawName.toLowerCase();
      const target = await getUserByName(lower);
      if (!target) return sendJson(res, 404, { error: "User not found" });
      if (target.role === "admin") return sendJson(res, 400, { error: "Cannot delete admin account" });
      await redisCmd("HDEL", KEY_USERS, lower);
      await redisCmd("DEL", `${PREFIX_FACE}${lower}`).catch(() => {});
      await redisCmd("DEL", `${PREFIX_AVATAR}${lower}`).catch(() => {});
      await redisCmd("DEL", `${PREFIX_HIST}${lower}`).catch(() => {});
      await unindexGoogleAccount(target);
      await revokeUsername(lower, target.accountId || "");
      await rebuildLeaderboardCache(false, true).catch(() => {});
      await logAdminEvent("user_delete", target.username, req);
      return sendJson(res, 200, { ok: true, removed: target.username });
    }

    if (route === "/api/admin/export" && method === "GET") {
      const admin = await requireAdminAuth(req, res, false);
      if (!admin) return;
      const ALL_BACKUP_SECTIONS = ["users", "config", "audio", "siteContent", "siteMedia", "feedbacks", "notifications", "audit"];
      const incParam = (reqUrl.searchParams.get("include") || "").trim();
      const requested = incParam
        ? incParam.split(",").map((s) => s.trim()).filter((s) => ALL_BACKUP_SECTIONS.includes(s))
        : ALL_BACKUP_SECTIONS;
      const incSet = new Set(requested.length ? requested : ALL_BACKUP_SECTIONS);
      const out = { backupVersion: 2, exportedAt: Math.floor(Date.now() / 1000), included: Array.from(incSet) };

      if (incSet.has("config")) {
        out.config = await getConfig(false);
      }
      if (incSet.has("users")) {
        const users = await getAllUsers();
        const enriched = [];
        for (const u of users) {
          const lower = u.username.toLowerCase();
          const hist = await getUserHistory(lower, u);
          const rec = { ...u, attemptHistory: hist.attemptHistory, levelStats: hist.levelStats };
          if (rec.avatar && String(rec.avatar).startsWith("/api/avatar/")) {
            const splitAv = await redisCmd("GET", `${PREFIX_AVATAR}${lower}`).catch(() => null);
            if (splitAv) rec.avatar = splitAv;
          }
          if (rec.hasCustomFace && !rec.customFace) {
            const f = await getUserFace(lower, u);
            if (f.customFace) {
              rec.customFace = f.customFace;
              rec.customFaceScale = f.customFaceScale;
            }
          }
          enriched.push(rec);
        }
        out.users = enriched;
      }
      if (incSet.has("audio")) {
        const rawMap = parseHGetAll(await redisCmd("HGETALL", KEY_AUDIO_CUSTOM).catch(() => ({})));
        const clips = {};
        for (const [k, raw] of Object.entries(rawMap)) {
          const rec = safeJsonParse(raw, null);
          if (rec && typeof rec === "object" && rec.dataUrl) clips[k] = rec;
        }
        out.audio = { clips };
      }
      if (incSet.has("siteContent")) {
        const saved = safeJsonParse(await redisCmd("GET", KEY_SITE_CONTENT).catch(() => null), null);
        out.siteContent = saved && typeof saved === "object" ? saved : { content: {}, updatedAt: null };
      }
      if (incSet.has("siteMedia")) {
        const media = {};
        for (const slot of ALLOWED_MEDIA_SLOTS) {
          const dataUrl = await redisCmd("GET", `${PREFIX_MEDIA}${slot}`).catch(() => null);
          if (dataUrl && typeof dataUrl === "string") media[slot] = dataUrl;
        }
        out.siteMedia = media;
      }
      if (incSet.has("feedbacks")) {
        const list = safeJsonParse(await redisCmd("GET", KEY_FEEDBACKS).catch(() => null), []);
        out.feedbacks = Array.isArray(list) ? list : [];
      }
      if (incSet.has("notifications")) {
        const list = safeJsonParse(await redisCmd("GET", KEY_LB_ANNOUNCEMENTS).catch(() => null), []);
        out.notifications = Array.isArray(list) ? list : [];
        const plist = safeJsonParse(await redisCmd("GET", KEY_PLAYER_NOTIFS).catch(() => null), []);
        out.privateNotifications = Array.isArray(plist) ? plist : [];
      }
      if (incSet.has("audit")) {
        const list = safeJsonParse(await redisCmd("GET", KEY_ADMIN_AUDIT).catch(() => null), []);
        out.audit = Array.isArray(list) ? list : [];
      }

      await logAdminEvent("backup_export", `Exported: ${Array.from(incSet).join(",")}`, req);
      return sendJson(res, 200, out);
    }

    if (route === "/api/admin/import" && method === "POST") {
      const admin = await requireAdminAuth(req, res, true);
      if (!admin) return;
      const body = await readBody(req);
      const secFilter = Array.isArray(body.sections) && body.sections.length
        ? new Set(body.sections.map((s) => String(s || "").trim()))
        : null;
      const want = (k) => !secFilter || secFilter.has(k);
      const summary = {
        mergedUsers: 0,
        configUpdated: false,
        importedAudio: 0,
        siteContentUpdated: false,
        importedMedia: 0,
        importedFeedbacks: 0,
        importedNotifications: 0,
        importedAudit: 0,
      };
      let lbDirty = false;

      if (want("users") && Array.isArray(body.users)) {
        for (const inc of body.users) {
          if (!inc || !inc.username || !inc.salt || !inc.hash) continue;
          const incLower = String(inc.username).trim().toLowerCase();
          if (RESERVED_USERNAMES.has(incLower) || (inc.role || "player") === "admin") continue;
          if (inc.avatar && String(inc.avatar).startsWith("data:") && !isSafeImageDataUrl(inc.avatar)) {
            delete inc.avatar;
          }
          if (inc.customFace && String(inc.customFace).startsWith("data:") && !isSafeImageDataUrl(inc.customFace)) {
            delete inc.customFace;
          }
          const cur = await getUserByName(inc.username);
          if (cur) {
            if (cur.role === "admin") continue;
            cur.bestScore = Math.max(Number(cur.bestScore) || 0, Number(inc.bestScore) || 0);
            cur.levelsCompleted = Math.max(Number(cur.levelsCompleted) || 0, Number(inc.levelsCompleted) || 0);
            cur.highestLevel = Math.max(Number(cur.highestLevel) || 0, Number(inc.highestLevel) || 0);
            cur.totalPlays = Math.max(Number(cur.totalPlays) || 0, Number(inc.totalPlays) || 0);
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
              cur.totalStars = Object.values(cur.levelStars).reduce((s, v) => s + (Number(v) || 0), 0);
            } else {
              cur.totalStars = Math.max(Number(cur.totalStars) || 0, Number(inc.totalStars) || 0);
            }
            const hist = await getUserHistory(cur.username, cur);
            if (Array.isArray(inc.attemptHistory)) {
              const seenIds = new Set(hist.attemptHistory.filter((h) => h && h.id).map((h) => h.id));
              for (const h of inc.attemptHistory) {
                if (h && !seenIds.has(h.id)) {
                  hist.attemptHistory.push(h);
                  if (h.id) seenIds.add(h.id);
                }
              }
              hist.attemptHistory.sort((a, b) => (Number((a || {}).at) || 0) - (Number((b || {}).at) || 0));
              hist.attemptHistory = hist.attemptHistory.slice(-120);
            }
            if (inc.levelStats && typeof inc.levelStats === "object") {
              for (const [lk, st] of Object.entries(inc.levelStats)) {
                if (st && typeof st === "object") {
                  const prev = hist.levelStats[lk] && typeof hist.levelStats[lk] === "object" ? hist.levelStats[lk] : {};
                  hist.levelStats[lk] = {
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
            cur.attemptHistory = hist.attemptHistory;
            cur.levelStats = hist.levelStats;
            await saveUser(cur);
            if (cur.googleSub || cur.googleEmail) await indexGoogleAccount(cur);
          } else {
            if (!inc.accountId) inc.accountId = crypto.randomBytes(8).toString("hex");
            await saveUser(inc);
            if (inc.googleSub || inc.googleEmail) await indexGoogleAccount(inc);
          }
          summary.mergedUsers += 1;
        }
        lbDirty = true;
      }

      if (want("config") && body.config && typeof body.config === "object") {
        const cfg = await getConfig(false);
        if (typeof body.config.gameTitle === "string" && body.config.gameTitle.trim()) {
          cfg.gameTitle = body.config.gameTitle.trim().slice(0, 48);
        }
        if (Array.isArray(body.config.levels) && body.config.levels.length) {
          cfg.levels = body.config.levels.slice(0, 50).map((it, i) => ({
            level: Math.max(1, Number((it || {}).level) || i + 1),
            target: Math.max(1, Math.min(100, Number((it || {}).target) || 5)),
          }));
        }
        if (body.config.defaultTargetIncrement != null) {
          cfg.defaultTargetIncrement = Math.max(1, Math.min(25, Number(body.config.defaultTargetIncrement) || 2));
        }
        if (body.config.faceScale != null) {
          cfg.faceScale = Math.max(0.5, Math.min(2.0, Number(body.config.faceScale) || 1.05));
        }
        if (body.config.faceSticker === null || isSafeImageDataUrl(String(body.config.faceSticker || ""))) {
          cfg.faceSticker = body.config.faceSticker;
          cfg.faceVersion = Date.now();
        }
        if (Array.isArray(body.config.disabledDefaultAudio)) {
          cfg.disabledDefaultAudio = body.config.disabledDefaultAudio.map((s) => String(s || "").slice(0, 120)).slice(0, 100);
        }
        if (Array.isArray(body.config.audioStates)) {
          cfg.audioStates = Array.from(
            new Set(body.config.audioStates.map(normalizeRegionCode).filter((x) => x && x !== "default"))
          ).slice(0, 60);
        }
        if (body.config.audioStateLabels && typeof body.config.audioStateLabels === "object") {
          const cleanLabels = {};
          for (const [k, v] of Object.entries(body.config.audioStateLabels).slice(0, 60)) {
            const nk = normalizeRegionCode(k);
            if (nk && nk !== "default") cleanLabels[nk] = String(v || nk).trim().slice(0, 48);
          }
          cfg.audioStateLabels = cleanLabels;
        }
        await saveConfig(cfg);
        summary.configUpdated = true;
      }

      if (want("audio") && body.audio && typeof body.audio === "object" && body.audio.clips && typeof body.audio.clips === "object") {
        const validKeyRe = /^(?:state:[a-z0-9_-]+\/)?(buzz|hit|miss|shoot)\/[a-zA-Z0-9._-]+$/;
        for (const [key, rec] of Object.entries(body.audio.clips)) {
          if (!validKeyRe.test(key) || key.includes("..") || !rec || typeof rec !== "object") continue;
          const dUrl = String(rec.dataUrl || "");
          if (!/^data:audio\/[a-z0-9.+-]+;base64,/i.test(dUrl) || dUrl.length > 1_600_000) continue;
          const cat = ALLOWED_AUDIO_CATEGORIES.has(rec.category) ? rec.category : "buzz";
          const region = String(rec.region || "default").slice(0, 60);
          const name = String(rec.name || key.split("/").pop()).replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 80);
          if (!name) continue;
          await redisCmd("HSET", KEY_AUDIO_CUSTOM, key, JSON.stringify({ category: cat, region, name, dataUrl: dUrl, addedAt: Number(rec.addedAt) || Date.now() }));
          summary.importedAudio += 1;
        }
        if (summary.importedAudio > 0) await rebuildAudioMeta().catch(() => {});
      }

      if (want("siteContent") && body.siteContent && typeof body.siteContent === "object") {
        const incC = body.siteContent.content && typeof body.siteContent.content === "object" ? body.siteContent.content : body.siteContent;
        const allowedPages = ["home", "howToPlay", "privacy", "terms", "leaderboard", "login", "notFound", "maintenance", "ageGate", "branding"];
        const existing = safeJsonParse(await redisCmd("GET", KEY_SITE_CONTENT).catch(() => null), null) || {};
        const merged = existing.content && typeof existing.content === "object" ? { ...existing.content } : {};
        const safeImportUrl = (v) => {
          const s = String(v || "").trim();
          return /^https?:\/\//i.test(s) ? s.slice(0, 300) : "";
        };
        for (const pk of allowedPages) {
          if (incC[pk] && typeof incC[pk] === "object") {
            const copy = { ...incC[pk] };
            if ("leaveUrl" in copy) copy.leaveUrl = safeImportUrl(copy.leaveUrl);
            if ("instagramUrl" in copy) copy.instagramUrl = safeImportUrl(copy.instagramUrl);
            for (const [k, val] of Object.entries(copy)) {
              if (typeof val === "string" && val.length > 6000) copy[k] = val.slice(0, 6000);
            }
            merged[pk] = copy;
            summary.siteContentUpdated = true;
          }
        }
        if (summary.siteContentUpdated) {
          const savedPayload = { content: merged, updatedAt: Math.floor(Date.now() / 1000) };
          await redisCmd("SET", KEY_SITE_CONTENT, JSON.stringify(savedPayload));
          memCache.siteContent = { data: savedPayload, exp: Date.now() + 30000 };
        }
      }

      if (want("siteMedia") && body.siteMedia && typeof body.siteMedia === "object") {
        const existing = safeJsonParse(await redisCmd("GET", KEY_SITE_CONTENT).catch(() => null), null) || {};
        const allContent = existing.content && typeof existing.content === "object" ? { ...existing.content } : {};
        const branding = allContent.branding && typeof allContent.branding === "object" ? { ...allContent.branding } : {};
        const ver = Date.now();
        for (const [slot, dUrl] of Object.entries(body.siteMedia)) {
          if (!ALLOWED_MEDIA_SLOTS.has(slot)) continue;
          const s = String(dUrl || "").trim();
          if (!s || !isSafeImageDataUrl(s) || s.length > 1_400_000) continue;
          await redisCmd("SET", `${PREFIX_MEDIA}${slot}`, s);
          branding[slot] = `/api/media/${slot}?v=${ver}`;
          summary.importedMedia += 1;
        }
        if (summary.importedMedia > 0) {
          allContent.branding = branding;
          const savedPayload = { content: allContent, updatedAt: Math.floor(ver / 1000) };
          await redisCmd("SET", KEY_SITE_CONTENT, JSON.stringify(savedPayload));
          memCache.siteContent = { data: savedPayload, exp: Date.now() + 30000 };
        }
      }

      if (want("feedbacks") && Array.isArray(body.feedbacks)) {
        let cur = safeJsonParse(await redisCmd("GET", KEY_FEEDBACKS).catch(() => null), []);
        if (!Array.isArray(cur)) cur = [];
        const seen = new Set(cur.filter((x) => x && x.id).map((x) => String(x.id)));
        for (const fb of body.feedbacks) {
          if (!fb || !fb.message) continue;
          const id = String(fb.id || `fb-${Number(fb.at) || Date.now()}-${crypto.randomBytes(3).toString("hex")}`).slice(0, 64);
          if (seen.has(id)) continue;
          seen.add(id);
          const rawCat = String(fb.category || "message").toLowerCase();
          cur.push({
            id,
            username: String(fb.username || "Player").slice(0, 48),
            category: ALLOWED_FEEDBACK_CATEGORIES.has(rawCat) ? rawCat : "message",
            message: String(fb.message).slice(0, 1000),
            level: Math.max(1, Math.min(999, Number(fb.level) || 1)),
            at: Number(fb.at) || Math.floor(Date.now() / 1000),
          });
          summary.importedFeedbacks += 1;
        }
        cur.sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
        await redisCmd("SET", KEY_FEEDBACKS, JSON.stringify(cur.slice(-MAX_FEEDBACKS)));
      }

      if (want("notifications") && Array.isArray(body.notifications)) {
        let cur = safeJsonParse(await redisCmd("GET", KEY_LB_ANNOUNCEMENTS).catch(() => null), []);
        if (!Array.isArray(cur)) cur = [];
        const seen = new Set(cur.filter((x) => x && x.id).map((x) => String(x.id)));
        for (const n of body.notifications) {
          if (!n || !n.message) continue;
          const id = String(n.id || `ann-${Number(n.at) || Date.now()}-${crypto.randomBytes(3).toString("hex")}`).slice(0, 64);
          if (seen.has(id)) continue;
          seen.add(id);
          cur.push({
            id,
            type: String(n.type || "admin").slice(0, 24),
            message: String(n.message).slice(0, 500),
            at: Number(n.at) || Math.floor(Date.now() / 1000),
          });
          summary.importedNotifications += 1;
        }
        cur.sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
        await redisCmd("SET", KEY_LB_ANNOUNCEMENTS, JSON.stringify(cur.slice(-MAX_ANNOUNCEMENTS)));
        if (Array.isArray(body.privateNotifications)) {
          let pCur = safeJsonParse(await redisCmd("GET", KEY_PLAYER_NOTIFS).catch(() => null), []);
          if (!Array.isArray(pCur)) pCur = [];
          const pSeen = new Set(pCur.filter((x) => x && x.id).map((x) => String(x.id)));
          for (const pn of body.privateNotifications) {
            if (!pn || !pn.message || !Array.isArray(pn.targets) || !pn.targets.length) continue;
            const pid = String(pn.id || `ann-dm-${Number(pn.at) || Date.now()}-${crypto.randomBytes(3).toString("hex")}`).slice(0, 64);
            if (pSeen.has(pid)) continue;
            pSeen.add(pid);
            pCur.push({
              id: pid,
              type: "admin_dm",
              message: String(pn.message).slice(0, 500),
              targets: pn.targets.map((t) => String(t || "").trim().toLowerCase()).filter(Boolean).slice(0, 20),
              targetLabels: Array.isArray(pn.targetLabels) ? pn.targetLabels.map((t) => String(t || "").slice(0, 48)).slice(0, 20) : [],
              at: Number(pn.at) || Math.floor(Date.now() / 1000),
            });
          }
          pCur.sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
          const pFinal = pCur.slice(-MAX_PLAYER_NOTIFS);
          await redisCmd("SET", KEY_PLAYER_NOTIFS, JSON.stringify(pFinal));
          memCache.playerNotifs = { data: pFinal, exp: Date.now() + 10000 };
        }
        lbDirty = true;
      }

      if (want("audit") && Array.isArray(body.audit)) {
        let cur = safeJsonParse(await redisCmd("GET", KEY_ADMIN_AUDIT).catch(() => null), []);
        if (!Array.isArray(cur)) cur = [];
        const sig = (x) => `${x.at || 0}|${x.action || ""}|${x.detail || ""}`;
        const seen = new Set(cur.filter((x) => x && typeof x === "object").map(sig));
        for (const a of body.audit) {
          if (!a || !a.action) continue;
          const entry = {
            at: Number(a.at) || Math.floor(Date.now() / 1000),
            action: String(a.action).slice(0, 48),
            detail: String(a.detail || "").slice(0, 240),
            ip: String(a.ip || "").slice(0, 64),
          };
          const k = sig(entry);
          if (seen.has(k)) continue;
          seen.add(k);
          cur.push(entry);
          summary.importedAudit += 1;
        }
        cur.sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
        await redisCmd("SET", KEY_ADMIN_AUDIT, JSON.stringify(cur.slice(-MAX_AUDIT)));
      }

      if (lbDirty) await rebuildLeaderboardCache(false, true).catch(() => {});
      await logAdminEvent("backup_import", `u:${summary.mergedUsers} a:${summary.importedAudio} m:${summary.importedMedia} f:${summary.importedFeedbacks} n:${summary.importedNotifications}`, req);
      return sendJson(res, 200, { ok: true, ...summary });
    }

    return sendJson(res, 404, { error: `API route not found: ${method} ${route}` });
  } catch (err) {
    const status = err && err.status ? err.status : 500;
    const code = err && err.code ? err.code : undefined;
    console.error(`[GoonAPI] ${method} ${route} failed:`, err);
    return sendJson(res, status, { error: (err && err.message) || "Server error", ...(code ? { code } : {}) });
  }
};
