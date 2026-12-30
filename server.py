#!/usr/bin/env python3
"""
Goon Shooter — Zero-dependency static + flat-file JSON admin server.
Uses Python 3 stdlib only (ThreadingHTTPServer, PBKDF2-SHA256 password hashing).

Default admin credentials (created on first run inside data/users.json as a salted hash):
  username: admin
  password: @123Point
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import struct
import threading
import time
from http import cookies
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
UPLOADS_DIR = DATA_DIR / "uploads"
AUDIO_DIR = BASE_DIR / "audio"
MANIFEST_PATH = AUDIO_DIR / "manifest.json"
USERS_PATH = DATA_DIR / "users.json"
CONFIG_PATH = DATA_DIR / "config.json"
SESSIONS_PATH = DATA_DIR / "sessions.json"
FEEDBACKS_PATH = DATA_DIR / "feedbacks.json"
ADMIN_2FA_PATH = DATA_DIR / "admin_2fa.json"
ADMIN_AUDIT_PATH = DATA_DIR / "admin_audit.json"
SITE_CONTENT_PATH = DATA_DIR / "site_content.json"
MEDIA_DIR = DATA_DIR / "media"
ALLOWED_MEDIA_SLOTS = {"logo", "heroArt", "bgDesktop", "bgMobile", "ogCover"}
SAFE_IMAGE_MIMES = {"image/png", "image/jpeg", "image/webp"}
STATE_AUDIO_DIR = DATA_DIR / "audio_states"
FACE_PATH = UPLOADS_DIR / "face-sticker.png"

ADMIN_COOKIE_NAME = "gs_admin"
ADMIN_TTL_SEC = 60 * 60 * 8
ADMIN_RL_LOCK = {}  # ip -> {"count": int, "lockedUntil": float}
ADMIN_PENDING_TOTP = {}  # {"secret": str, "exp": float}
LOCAL_ADMIN_SECRET = os.environ.get("ADMIN_SESSION_SECRET") or secrets.token_hex(32)

CLEAN_HTML_ROUTES = {
    "/": "/index.html",
    "/home": "/index.html",
    "/home.html": "/index.html",
    "/play": "/play.html",
    "/login": "/login.html",
    "/leaderboard": "/leaderboard.html",
    "/how-to-play": "/how-to-play.html",
    "/privacy": "/privacy.html",
    "/terms": "/terms.html",
    "/admin-portal": "/admin-portal.html",
    "/content-editor": "/content-editor.html",
}


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


ALLOWED_IMAGE_DATA_PREFIXES = (
    "data:image/png;base64,",
    "data:image/jpeg;base64,",
    "data:image/webp;base64,",
)
RESERVED_USERNAMES = {"admin", "__proto__", "constructor", "prototype", "tostring", "valueof"}

# Instagram-style username rules for NEW accounts (3-10 chars, A-Z a-z 0-9 _, no leading/trailing _, no __)
NEW_USERNAME_RE = re.compile(r"^(?!_)(?!.*_$)(?!.*__)[A-Za-z0-9_]{3,10}$")
SUGGEST_WORD1 = ("3AM", "Dark", "Fast", "Wild", "Late", "Pro", "Hot", "Mad", "Raw", "Top", "Sly", "Bad", "Ice", "Big", "Low")
SUGGEST_WORD2 = ("Aim", "Shot", "Zap", "Clap", "Swat", "Hand", "King", "Buzz", "Ace", "Goon", "Hero", "Sniper", "Ninja", "Boss", "Snap")
SUGGEST_SHORT1 = ("3AM", "Pro", "Hot", "Mad", "Raw", "Top", "Sly", "Bad", "Ice", "Big", "Low")
SUGGEST_SHORT2 = ("Aim", "Zap", "Ace", "Shot", "Clap", "Buzz", "Swat")
SUGGEST_FALLBACK = ("Sniper", "Tissue", "Buzz", "Coil", "Flash", "Swat", "Ninja", "Clap", "Shadow", "Killer")


def validate_new_username(raw_name: str) -> tuple[bool, str]:
    name = str(raw_name or "").strip()
    if not name:
        return False, "Username is required."
    if any(ch.isspace() for ch in name):
        return False, "No spaces allowed in username."
    if len(name) < 3:
        return False, "Username must be at least 3 characters."
    if len(name) > 10:
        return False, "Username must be 10 characters or less."
    if not re.match(r"^[A-Za-z0-9_]+$", name):
        return False, "Only letters, numbers, and _ are allowed."
    if name.startswith("_") or name.endswith("_"):
        return False, "Username cannot start or end with _."
    if "__" in name:
        return False, "No double underscores (__) allowed."
    if not NEW_USERNAME_RE.match(name):
        return False, "Use 3–10 characters: letters, numbers, and _."
    return True, name


def _rand_digits(n: int) -> str:
    return "".join(str(secrets.randbelow(10)) for _ in range(n))


def _build_primary_candidate() -> str:
    for _ in range(20):
        cand = f"{secrets.choice(SUGGEST_WORD1)}_{secrets.choice(SUGGEST_WORD2)}"
        if len(cand) <= 10 and NEW_USERNAME_RE.match(cand):
            return cand
    return "3AM_Shot"


def _build_fallback_a_candidate() -> str:
    for _ in range(20):
        w1 = secrets.choice(SUGGEST_SHORT1)
        w2 = secrets.choice(SUGGEST_SHORT2)
        if len(w1) + len(w2) <= 7:
            cand = f"{w1}_{w2}{_rand_digits(2)}"
            if len(cand) <= 10 and NEW_USERNAME_RE.match(cand):
                return cand
    return f"3AM_Aim{_rand_digits(2)}"


def _build_fallback_b_candidate() -> str:
    for _ in range(20):
        w = secrets.choice(SUGGEST_FALLBACK)
        max_digits = min(3, 10 - len(w) - 1)
        if max_digits >= 2:
            d_len = 3 if (max_digits >= 3 and secrets.randbelow(2) == 1) else 2
            cand = f"{w}_{_rand_digits(d_len)}"
            if len(cand) <= 10 and NEW_USERNAME_RE.match(cand):
                return cand
    return f"Buzz_{_rand_digits(3)}"


def generate_available_username(taken_lower: set[str]) -> str:
    seen: set[str] = set()
    for _ in range(5):
        cand = _build_primary_candidate()
        cl = cand.casefold()
        if cl in seen:
            continue
        seen.add(cl)
        if cl not in taken_lower and cl not in RESERVED_USERNAMES:
            return cand
    for _ in range(5):
        cand = _build_fallback_a_candidate()
        cl = cand.casefold()
        if cl in seen:
            continue
        seen.add(cl)
        if cl not in taken_lower and cl not in RESERVED_USERNAMES:
            return cand
    for _ in range(8):
        cand = _build_fallback_b_candidate()
        cl = cand.casefold()
        if cl in seen:
            continue
        seen.add(cl)
        if cl not in taken_lower and cl not in RESERVED_USERNAMES:
            return cand
    return f"{secrets.choice(('Zap', 'Aim', 'Raw', 'Ace'))}_{_rand_digits(5)}"[:10]


def is_safe_image_data_url(url: str) -> bool:
    s = str(url or "").strip().lower()
    return any(s.startswith(pfx) for pfx in ALLOWED_IMAGE_DATA_PREFIXES)


def mask_email(email: str) -> str:
    s = str(email or "").strip()
    if "@" not in s:
        return ""
    local, dom = s.split("@", 1)
    return f"{local[:1]}***@{dom}" if local else ""


def parse_cookie_header(header_val: str) -> dict[str, str]:
    """Tolerant cookie parser that ignores malformed third-party cookies like Google's JSON `g_state`."""
    out: dict[str, str] = {}
    for part in str(header_val or "").split(";"):
        if "=" not in part:
            continue
        k, v = part.split("=", 1)
        k = k.strip()
        v = v.strip()
        if k:
            out[k] = unquote(v)
    return out


def sign_admin_token(username: str) -> str:
    now_ms = int(time.time() * 1000)
    payload = {"u": username, "role": "admin", "iat": now_ms, "exp": now_ms + ADMIN_TTL_SEC * 1000}
    body = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = _b64url_encode(hmac.new(LOCAL_ADMIN_SECRET.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest())
    return f"v2.{body}.{sig}"


def verify_admin_token(tok: str) -> dict | None:
    try:
        parts = str(tok or "").split(".")
        if len(parts) != 3 or parts[0] != "v2":
            return None
        _, body, sig = parts
        expected = _b64url_encode(hmac.new(LOCAL_ADMIN_SECRET.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(_b64url_decode(body).decode("utf-8"))
        if payload.get("role") != "admin" or payload.get("exp", 0) < int(time.time() * 1000):
            return None
        return payload
    except Exception:
        return None


def generate_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def verify_totp_code(secret_b32: str, code: str, window: int = 1) -> bool:
    code = re.sub(r"\s+", "", str(code or ""))
    if not re.fullmatch(r"\d{6}", code):
        return False
    try:
        s = secret_b32.upper().strip()
        pad = "=" * (-len(s) % 8)
        key = base64.b32decode(s + pad)
    except Exception:
        return False
    step = int(time.time() // 30)
    for w in range(-window, window + 1):
        msg = struct.pack(">Q", step + w)
        digest = hmac.new(key, msg, hashlib.sha1).digest()
        off = digest[-1] & 0x0F
        val = (struct.unpack(">I", digest[off : off + 4])[0] & 0x7FFFFFFF) % 1000000
        if hmac.compare_digest(f"{val:06d}", code):
            return True
    return False


def build_otpauth_uri(username: str, secret: str) -> str:
    from urllib.parse import quote
    issuer = "Goon Shooter Admin"
    return f"otpauth://totp/{quote(issuer + ':' + username)}?secret={quote(secret)}&issuer={quote(issuer)}&digits=6&period=30"


def log_local_audit(action: str, detail: str, ip: str = ""):
    try:
        ip_h = hashlib.sha256(str(ip).encode("utf-8")).hexdigest()[:10]
        rows = read_json(ADMIN_AUDIT_PATH, [])
        if not isinstance(rows, list):
            rows = []
        rows.append({"at": int(time.time()), "action": str(action)[:48], "detail": str(detail)[:180], "ip": ip_h})
        write_json_atomic(ADMIN_AUDIT_PATH, rows[-100:])
    except Exception:
        pass

STATE_ALIASES = {
    "kerala": "KL", "kl": "KL",
    "tamil nadu": "TN", "tn": "TN",
    "karnataka": "KA", "ka": "KA",
    "maharashtra": "MH", "mh": "MH",
    "andhra pradesh": "AP", "ap": "AP",
    "telangana": "TS", "tg": "TS", "ts": "TS",
    "delhi": "DL", "dl": "DL",
    "goa": "GA", "ga": "GA",
    "west bengal": "WB", "wb": "WB",
    "gujarat": "GJ", "gj": "GJ",
    "rajasthan": "RJ", "rj": "RJ",
    "uttar pradesh": "UP", "up": "UP",
    "punjab": "PB", "pb": "PB",
    "haryana": "HR", "hr": "HR",
    "bihar": "BR", "br": "BR",
    "odisha": "OR", "orissa": "OR", "or": "OR", "od": "OR",
    "madhya pradesh": "MP", "mp": "MP",
    "assam": "AS", "as": "AS",
}


def normalize_region_code(raw) -> str:
    s = str(raw or "").strip().lower()
    if not s or s in ("default", "all"):
        return "default"
    if s in STATE_ALIASES:
        return STATE_ALIASES[s]
    cleaned = re.sub(r"[^A-Z0-9_-]+", "_", str(raw or "").strip().upper())[:24]
    return cleaned or "default"


def build_audio_payload(player_region: str = "default", cfg: dict | None = None) -> dict:
    if cfg is None:
        cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
    disabled = set(cfg.get("disabledDefaultAudio") or [])
    base = sync_manifest()
    default_pools = {cat: list(base.get(cat, [])) for cat in ALLOWED_AUDIO_CATEGORIES}

    state_pools: dict[str, dict[str, list[str]]] = {}
    if STATE_AUDIO_DIR.exists():
        for st_dir in sorted(STATE_AUDIO_DIR.iterdir(), key=lambda p: p.name.lower()):
            if not st_dir.is_dir():
                continue
            code = normalize_region_code(st_dir.name)
            if code == "default":
                continue
            pack = {cat: [] for cat in ALLOWED_AUDIO_CATEGORIES}
            for cat in ALLOWED_AUDIO_CATEGORIES:
                cdir = st_dir / cat
                if cdir.is_dir():
                    for f in sorted(cdir.iterdir(), key=lambda p: p.name.lower()):
                        if f.is_file() and f.suffix.lower() in ALLOWED_AUDIO_EXTS:
                            pack[cat].append(f"data/audio_states/{code}/{cat}/{f.name}")
            state_pools[code] = pack

    effective_default = {
        cat: [u for u in default_pools[cat] if u not in disabled]
        for cat in ALLOWED_AUDIO_CATEGORIES
    }
    p_reg = normalize_region_code(player_region)
    st_pack = state_pools.get(p_reg) if p_reg != "default" else None
    active = {
        cat: (list(st_pack[cat]) if (st_pack and st_pack.get(cat)) else list(effective_default[cat]))
        for cat in ALLOWED_AUDIO_CATEGORIES
    }
    states_list = sorted(
        ({normalize_region_code(x) for x in (cfg.get("audioStates") or [])} | set(state_pools.keys()))
        - {"default"}
    )
    state_labels = cfg.get("audioStateLabels") if isinstance(cfg.get("audioStateLabels"), dict) else {}
    return {
        "buzzFirst": base.get("buzzFirst", "audio/buzz/buzz1.mp3"),
        "buzz": active["buzz"],
        "hit": active["hit"],
        "miss": active["miss"],
        "shoot": active["shoot"],
        "builtinShootEnabled": "builtin://shoot" not in disabled,
        "disabledDefaultAudio": sorted(disabled),
        "activeRegion": p_reg,
        "defaultPools": default_pools,
        "statePools": state_pools,
        "audioStates": states_list,
        "audioStateLabels": state_labels,
    }
MAX_ANNOUNCEMENTS = 7
MAX_FEEDBACKS = 200
ALLOWED_FEEDBACK_CATEGORIES = {"bug", "idea", "message", "report"}

ALLOWED_AUDIO_CATEGORIES = ("buzz", "hit", "miss", "shoot")
ALLOWED_AUDIO_EXTS = {".mp3", ".wav", ".ogg", ".m4a", ".webm", ".aac", ".flac"}
MAX_UPLOAD_BYTES = 18 * 1024 * 1024  # 18 MB
SESSION_COOKIE_NAME = "gs_session"
SESSION_TTL_SEC = 60 * 60 * 24 * 7  # 7 days
PBKDF2_ITERS = 200_000

DEFAULT_CONFIG = {
    "gameTitle": "Goon Shooter",
    "levels": [
        {"level": 1, "target": 5},
        {"level": 2, "target": 7},
        {"level": 3, "target": 9},
        {"level": 4, "target": 11},
        {"level": 5, "target": 13},
    ],
    "defaultTargetIncrement": 2,
    "faceSticker": None,
    "faceVersion": 0,
    "faceScale": 1.0,
    "faceOffsetX": 0,
    "faceOffsetY": 0,
    "faceRotation": 0,
}

LOCK = threading.Lock()


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    for cat in ALLOWED_AUDIO_CATEGORIES:
        (AUDIO_DIR / cat).mkdir(parents=True, exist_ok=True)


def hash_password(password: str, salt_hex: str | None = None) -> tuple[str, str]:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERS)
    return salt.hex(), dk.hex()


def verify_password(password: str, salt_hex: str, hash_hex: str) -> bool:
    _, candidate_hex = hash_password(password, salt_hex)
    return hmac.compare_digest(candidate_hex, hash_hex)


def read_json(path: Path, default):
    if not path.exists():
        return default
    try:
        with path.open("r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def write_json_atomic(path: Path, payload) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    os.replace(tmp, path)


def list_audio_files() -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for cat in ALLOWED_AUDIO_CATEGORIES:
        folder = AUDIO_DIR / cat
        files = []
        if folder.exists():
            for entry in sorted(folder.iterdir(), key=lambda p: p.name.lower()):
                if entry.is_file() and entry.suffix.lower() in ALLOWED_AUDIO_EXTS:
                    files.append(f"audio/{cat}/{entry.name}")
        out[cat] = files
    return out


def sync_manifest() -> dict:
    pools = list_audio_files()
    buzz_first = "audio/buzz/buzz1.mp3"
    if buzz_first not in pools["buzz"]:
        buzz_first = pools["buzz"][0] if pools["buzz"] else "audio/buzz/buzz1.mp3"
    manifest = {
        "buzzFirst": buzz_first,
        "buzz": pools["buzz"],
        "hit": pools["hit"],
        "miss": pools["miss"],
        "shoot": pools["shoot"],
    }
    write_json_atomic(MANIFEST_PATH, manifest)
    return manifest


def init_storage() -> None:
    ensure_dirs()
    with LOCK:
        if not USERS_PATH.exists():
            salt_hex, hash_hex = hash_password("@123Point")
            users = {
                "users": [
                    {
                        "username": "admin",
                        "role": "admin",
                        "salt": salt_hex,
                        "hash": hash_hex,
                        "algo": f"pbkdf2_sha256${PBKDF2_ITERS}",
                        "createdAt": int(time.time()),
                    }
                ]
            }
            write_json_atomic(USERS_PATH, users)

        if not CONFIG_PATH.exists():
            cfg = dict(DEFAULT_CONFIG)
            if FACE_PATH.exists():
                cfg["faceSticker"] = "data/uploads/face-sticker.png"
                cfg["faceVersion"] = int(FACE_PATH.stat().st_mtime)
            write_json_atomic(CONFIG_PATH, cfg)

        if not SESSIONS_PATH.exists():
            write_json_atomic(SESSIONS_PATH, {"sessions": {}})

        sync_manifest()


def sanitize_filename(raw: str) -> str:
    base = Path(raw).name
    stem = re.sub(r"[^a-zA-Z0-9._-]+", "_", Path(base).stem).strip("._") or "audio"
    ext = Path(base).suffix.lower()
    return f"{stem[:48]}{ext}"


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def load_active_sessions() -> dict:
    data = read_json(SESSIONS_PATH, {"sessions": {}})
    sessions = data.get("sessions", {})
    now = time.time()
    pruned = {k: v for k, v in sessions.items() if v.get("expiresAt", 0) > now}
    if len(pruned) != len(sessions):
        write_json_atomic(SESSIONS_PATH, {"sessions": pruned})
    return pruned


class GoonShooterHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def log_message(self, format: str, *args):
        # Clean concise server log
        print(f"[{self.log_date_time_string()}] {self.address_string()} {format % args}")

    def _send_json(self, status: int, payload: dict, extra_headers: list[tuple[str, str]] | None = None) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ValueError("Invalid Content-Length header")
        if length <= 0:
            return {}
        if length > MAX_UPLOAD_BYTES * 2:
            raise ValueError("Payload too large")
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _get_session_token(self) -> str | None:
        # Check cookie first
        cookie_hdr = self.headers.get("Cookie", "")
        if cookie_hdr:
            parsed = parse_cookie_header(cookie_hdr)
            if SESSION_COOKIE_NAME in parsed:
                return parsed[SESSION_COOKIE_NAME]
        # Optional Authorization: Bearer <token> fallback
        auth = self.headers.get("Authorization", "")
        if auth.lower().startswith("bearer "):
            return auth[7:].strip()
        return None

    def _get_current_user(self) -> dict | None:
        token = self._get_session_token()
        if not token:
            return None
        th = token_hash(token)
        with LOCK:
            sessions = load_active_sessions()
            sess = sessions.get(th)
            if not sess:
                return None
            # Verify user still exists in users.json (immediately invalidates deleted accounts!)
            matched_user = None
            users_data = read_json(USERS_PATH, {"users": []})
            for u in users_data.get("users", []):
                if u.get("username", "").casefold() == sess["username"].casefold():
                    matched_user = u
                    break
            if not matched_user:
                return None
            # Include current personal bestScore, accountId, avatar & saved progress from users.json
            return {
                "username": matched_user["username"],
                "role": matched_user.get("role", "player"),
                "accountId": matched_user.get("accountId") or str(matched_user.get("createdAt", "")),
                "bestScore": int(matched_user.get("bestScore", 0)),
                "avatar": matched_user.get("avatar"),
                "customFace": matched_user.get("customFace"),
                "customFaceScale": float(matched_user.get("customFaceScale", 1.05) or 1.05),
                "highestLevel": int(matched_user.get("highestLevel", 0)),
                "levelsCompleted": int(matched_user.get("levelsCompleted", 0)),
                "progress": matched_user.get("progress"),
                "googleLinked": bool(matched_user.get("googleSub")),
                "googleEmail": matched_user.get("googleEmail") or "",
            }

    def _clear_admin_cookie_if_present(self, headers_list: list[tuple[str, str]], reason: str) -> list[tuple[str, str]]:
        raw_cookie = self.headers.get("Cookie", "")
        if raw_cookie and ADMIN_COOKIE_NAME in parse_cookie_header(raw_cookie):
            if self._get_admin_session():
                ip = self.client_address[0] if self.client_address else "local"
                log_local_audit("admin_logout", reason, ip)
            headers_list.append(("Set-Cookie", f"{ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"))
        return headers_list

    def _get_admin_session(self) -> dict | None:
        raw_cookie = self.headers.get("Cookie", "")
        if raw_cookie:
            parsed = parse_cookie_header(raw_cookie)
            if ADMIN_COOKIE_NAME in parsed:
                return verify_admin_token(parsed[ADMIN_COOKIE_NAME])
        return None

    def _require_admin(self) -> dict | None:
        sess = self._get_admin_session()
        if sess:
            return {"username": sess.get("u", "admin"), "role": "admin"}
        self._send_json(403, {"error": "Unauthorized."})
        return None

    def _is_blocked_static(self, rel_path: str) -> bool:
        norm = rel_path.replace("\\", "/").lstrip("/")
        if not norm:
            return False
        parts = norm.split("/")
        # Block dotfiles, Python scripts, helper scripts, and sensitive flat-file JSONs
        if any(p.startswith(".") for p in parts):
            return True
        if norm.lower().endswith(".py") or norm.startswith("scripts/"):
            return True
        if norm == "data" or norm.startswith("data/"):
            # Regional state audio clips are intentionally playable by clients; keep all other data/* strictly blocked!
            if (
                norm.startswith("data/audio_states/")
                and ".." not in norm
                and Path(norm).suffix.lower() in ALLOWED_AUDIO_EXTS
            ):
                return False
            return True
        return False

    def do_GET(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path == "/api/public/auth-config":
            cid = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
            return self._send_json(200, {"googleEnabled": bool(cid), "googleClientId": cid})

        if path.startswith("/api/media/"):
            slot = path[len("/api/media/"):].strip("/")
            if slot not in ALLOWED_MEDIA_SLOTS:
                return self._send_json(404, {"error": "Media not found"})
            media_path = MEDIA_DIR / f"{slot}.json"
            if not media_path.exists():
                return self._send_json(404, {"error": "Media not found"})
            rec = read_json(media_path, {})
            data_url = str(rec.get("dataUrl") or "")
            if not data_url.startswith("data:") or ";base64," not in data_url:
                return self._send_json(404, {"error": "Media not found"})
            header, b64 = data_url.split(",", 1)
            mime = header[5:].split(";", 1)[0].strip().lower()
            if mime not in SAFE_IMAGE_MIMES:
                return self._send_json(404, {"error": "Media not found"})
            try:
                blob = base64.b64decode(b64)
            except Exception:
                return self._send_json(404, {"error": "Corrupt media"})
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(blob)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "default-src 'none'; sandbox")
            self.end_headers()
            self.wfile.write(blob)
            return

        if path == "/api/content":
            with LOCK:
                saved = read_json(SITE_CONTENT_PATH, {})
            if not isinstance(saved, dict):
                saved = {}
            return self._send_json(200, {"content": saved.get("content") or {}, "updatedAt": saved.get("updatedAt")})

        if path == "/api/health":
            return self._send_json(200, {"ok": True})

        if path == "/api/admin/session":
            sess = self._get_admin_session()
            tfa = read_json(ADMIN_2FA_PATH, {})
            enabled = bool(tfa.get("enabled") and tfa.get("secret"))
            if not sess:
                return self._send_json(200, {"authenticated": False, "totpEnabled": enabled})
            return self._send_json(
                200,
                {
                    "authenticated": True,
                    "username": sess.get("u", "admin"),
                    "totpEnabled": enabled,
                    "totpSource": "local" if enabled else "none",
                    "expiresAt": sess.get("exp"),
                },
            )

        if path == "/api/admin/audit":
            if not self._require_admin():
                return
            rows = read_json(ADMIN_AUDIT_PATH, [])
            if not isinstance(rows, list):
                rows = []
            return self._send_json(200, {"entries": list(reversed(rows))})

        if path == "/api/config":
            me = self._get_current_user()
            p_reg = "default"
            if me and me.get("username"):
                with LOCK:
                    udata = read_json(USERS_PATH, {"users": []})
                    for u in udata.get("users", []):
                        if u.get("username", "").casefold() == me["username"].casefold():
                            loc = u.get("location") if isinstance(u.get("location"), dict) else {}
                            if loc.get("region"):
                                p_reg = loc["region"]
                            break
            with LOCK:
                cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
                audio = build_audio_payload(p_reg, cfg)
            return self._send_json(200, {"config": cfg, "audio": audio})

        if path == "/api/audio":
            with LOCK:
                audio = build_audio_payload("default")
            return self._send_json(200, {"audio": audio})

        if path == "/api/auth/me":
            user = self._get_current_user()
            admin_sess = self._get_admin_session()
            return self._send_json(
                200,
                {
                    "user": user,
                    "adminAuthenticated": bool(admin_sess and user and user.get("role") == "admin"),
                },
            )

        if path == "/api/auth/suggest-username":
            with LOCK:
                users_data = read_json(USERS_PATH, {"users": []})
                taken = {str(u.get("username", "")).casefold() for u in users_data.get("users", [])}
                taken |= RESERVED_USERNAMES
                suggestion = generate_available_username(taken)
            return self._send_json(200, {"username": suggestion})

        if path == "/api/auth/check-username":
            qs = parse_qs(urlparse(self.path).query)
            raw_u = str((qs.get("u") or [""])[0]).strip()
            ok, msg_or_name = validate_new_username(raw_u)
            if not ok:
                return self._send_json(200, {"valid": False, "available": False, "reason": msg_or_name})
            ul = msg_or_name.casefold()
            if ul in RESERVED_USERNAMES:
                return self._send_json(200, {"valid": True, "available": False, "reason": "That username is already taken."})
            with LOCK:
                users_data = read_json(USERS_PATH, {"users": []})
                taken = any(str(u.get("username", "")).casefold() == ul for u in users_data.get("users", []))
            return self._send_json(
                200,
                {
                    "valid": True,
                    "available": not taken,
                    "reason": "Already taken — try tapping 🎲" if taken else "Available!",
                },
            )

        if path == "/api/leaderboard":
            return self._handle_leaderboard()

        if path == "/api/leaderboard/me":
            me = self._get_current_user()
            if not me:
                return self._send_json(200, {"myEntry": None, "privateNotifications": []})
            me_lower = me["username"].casefold()
            with LOCK:
                priv_data = read_json(DATA_DIR / "player_notifs.json", {"notifications": []})
                plist = priv_data.get("notifications") if isinstance(priv_data.get("notifications"), list) else []
            mine = [n for n in plist if isinstance(n, dict) and me_lower in [str(t).casefold() for t in (n.get("targets") or [])]]
            return self._send_json(200, {"myEntry": {"username": me["username"], "isMe": True}, "privateNotifications": list(reversed(mine[-MAX_ANNOUNCEMENTS:]))})

        if path.startswith("/api/leaderboard/player/"):
            target_username = path[len("/api/leaderboard/player/"):]
            return self._handle_leaderboard_player(target_username)

        if path == "/api/admin/users":
            return self._handle_admin_list_users()

        if path == "/api/admin/export":
            return self._handle_admin_export()

        if path == "/api/admin/feedbacks":
            return self._handle_admin_list_feedbacks()

        if path == "/api/admin/notifications":
            return self._handle_admin_list_notifications()

        # Protect sensitive files from direct static download
        if self._is_blocked_static(path):
            return self._send_json(403, {"error": "Forbidden"})

        # Clean multi-page routing (matches Vercel rewrites!)
        clean_path = path.rstrip("/") or "/"
        if clean_path in CLEAN_HTML_ROUTES:
            target = BASE_DIR / CLEAN_HTML_ROUTES[clean_path].lstrip("/")
            if target.exists():
                self.path = CLEAN_HTML_ROUTES[clean_path]
                path = CLEAN_HTML_ROUTES[clean_path]

        # Disable caching for JSON/PNG uploads & JS/CSS during live edits
        if path.startswith("/data/uploads/") or path.endswith((".json", ".js", ".css", ".html")) or path == "/":
            self.send_cache_nostore = True
        else:
            self.send_cache_nostore = False

        # Branded 404 for unknown clean page paths
        candidate = BASE_DIR / path.lstrip("/")
        if not candidate.exists() and not path.startswith("/api/") and "." not in Path(path).name:
            fourohfour = BASE_DIR / "404.html"
            if fourohfour.exists():
                self.send_response(404)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                data = fourohfour.read_bytes()
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return

        return super().do_GET()

    def end_headers(self):
        if getattr(self, "send_cache_nostore", False):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path.startswith("/api/admin/media/"):
            if not self._require_admin():
                return
            slot = path[len("/api/admin/media/"):].strip("/")
            if slot not in ALLOWED_MEDIA_SLOTS:
                return self._send_json(400, {"error": "Invalid image slot."})
            try:
                body = self._read_json_body()
            except Exception:
                return self._send_json(400, {"error": "Invalid JSON body"})
            data_url = str(body.get("dataUrl") or "").strip()
            if not data_url.startswith("data:") or ";base64," not in data_url:
                return self._send_json(400, {"error": "Only PNG, JPEG, or WebP images are allowed."})
            mime = data_url.split(";", 1)[0][5:].strip().lower()
            if mime not in SAFE_IMAGE_MIMES:
                return self._send_json(400, {"error": "Only PNG, JPEG, or WebP images are allowed."})
            if len(data_url) > 1_400_000:
                return self._send_json(400, {"error": "Compressed image is too large (max ~1 MB)."})
            MEDIA_DIR.mkdir(parents=True, exist_ok=True)
            ver = int(time.time() * 1000)
            url = f"/api/media/{slot}?v={ver}"
            with LOCK:
                write_json_atomic(MEDIA_DIR / f"{slot}.json", {"dataUrl": data_url, "updatedAt": ver})
                saved = read_json(SITE_CONTENT_PATH, {})
                all_c = saved.get("content") if isinstance(saved.get("content"), dict) else {}
                branding = dict(all_c.get("branding")) if isinstance(all_c.get("branding"), dict) else {}
                branding[slot] = url
                all_c["branding"] = branding
                write_json_atomic(SITE_CONTENT_PATH, {"content": all_c, "updatedAt": int(ver / 1000)})
            log_local_audit("media_upload", f"Updated site image: {slot}", self.client_address[0] if self.client_address else "")
            return self._send_json(200, {"ok": True, "slot": slot, "url": url, "content": all_c})

        if path == "/api/admin/login":
            return self._handle_admin_login()
        if path == "/api/admin/logout":
            return self._handle_admin_logout()
        if path == "/api/admin/play-session":
            return self._handle_admin_play_session()
        if path == "/api/admin/2fa/setup":
            return self._handle_admin_2fa_setup()
        if path == "/api/admin/2fa/enable":
            return self._handle_admin_2fa_enable()
        if path == "/api/admin/2fa/disable":
            return self._handle_admin_2fa_disable()
        if path == "/api/auth/login":
            return self._handle_login()
        if path == "/api/auth/google":
            return self._handle_google_auth()
        if path == "/api/player/link-google":
            return self._handle_link_google()
        if path == "/api/auth/logout":
            return self._handle_logout()
        if path == "/api/auth/password":
            return self._handle_change_password()
        if path == "/api/player/score":
            return self._handle_save_score()
        if path == "/api/player/avatar":
            return self._handle_save_avatar()
        if path == "/api/player/location":
            return self._handle_save_location()
        if path == "/api/player/face":
            return self._handle_save_player_face()
        if path == "/api/player/progress":
            return self._handle_save_progress()
        if path == "/api/player/activity":
            return self._handle_player_activity()
        if path == "/api/feedback":
            return self._handle_submit_feedback()
        if path == "/api/admin/notifications":
            return self._handle_admin_send_notification()
        if path == "/api/admin/import":
            return self._handle_admin_import()
        if path == "/api/audio/default-toggle":
            return self._handle_audio_default_toggle()
        if path == "/api/audio-states":
            return self._handle_save_audio_state()
        if path.startswith("/api/audio/"):
            cat = path[len("/api/audio/"):].strip("/")
            return self._handle_audio_upload(cat)
        if path == "/api/face":
            return self._handle_face_upload()

        return self._send_json(404, {"error": "Not found"})

    def do_PUT(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path == "/api/config":
            return self._handle_update_config()

        if path == "/api/admin/content":
            if not self._require_admin():
                return
            try:
                body = self._read_json_body()
            except Exception:
                return self._send_json(400, {"error": "Invalid JSON body"})
            page_key = str(body.get("page", "")).strip()
            pd = body.get("data")
            if page_key not in ("home", "howToPlay", "privacy", "terms", "leaderboard", "login", "notFound", "maintenance", "ageGate", "branding") or not isinstance(pd, dict):
                return self._send_json(400, {"error": "Invalid content page or payload."})

            def cap(v, m):
                return str("" if v is None else v).strip()[:m]

            def safe_url(v):
                s = str(v or "").strip()
                return s[:300] if s.lower().startswith(("http://", "https://")) else ""

            if page_key == "home":
                cleaned = {
                    "heroBadge": cap(pd.get("heroBadge"), 120),
                    "heroTitle": cap(pd.get("heroTitle"), 180),
                    "heroLead": cap(pd.get("heroLead"), 600),
                    "heroCtaPrimary": cap(pd.get("heroCtaPrimary"), 60),
                    "heroCtaSecondary": cap(pd.get("heroCtaSecondary"), 60),
                    "heroCardTitle": cap(pd.get("heroCardTitle"), 100),
                    "heroCardDesc": cap(pd.get("heroCardDesc"), 400),
                    "topHeading": cap(pd.get("topHeading"), 100),
                    "featuresHeading": cap(pd.get("featuresHeading"), 120),
                    "features": [
                        {"icon": cap(f.get("icon"), 16), "title": cap(f.get("title"), 100), "body": cap(f.get("body"), 500)}
                        for f in (pd.get("features") or [])[:12] if isinstance(f, dict)
                    ],
                    "stepsHeading": cap(pd.get("stepsHeading"), 120),
                    "steps": [
                        {"icon": cap(s.get("icon"), 16), "title": cap(s.get("title"), 100), "body": cap(s.get("body"), 500)}
                        for s in (pd.get("steps") or [])[:12] if isinstance(s, dict)
                    ],
                    "faqHeading": cap(pd.get("faqHeading"), 120),
                    "faqs": [
                        {"q": cap(q.get("q"), 240), "a": cap(q.get("a"), 1500)}
                        for q in (pd.get("faqs") or [])[:25] if isinstance(q, dict)
                    ],
                    "instagramUrl": safe_url(pd.get("instagramUrl")),
                    "instagramHandle": cap(pd.get("instagramHandle"), 60),
                }
            elif page_key == "howToPlay":
                cleaned = {
                    "title": cap(pd.get("title"), 140),
                    "lead": cap(pd.get("lead"), 400),
                    "ctaText": cap(pd.get("ctaText"), 60),
                    "sections": [
                        {"title": cap(s.get("title"), 140), "body": cap(s.get("body"), 4000)}
                        for s in (pd.get("sections") or [])[:25] if isinstance(s, dict)
                    ],
                }
            elif page_key == "leaderboard":
                cleaned = {
                    "title": cap(pd.get("title"), 120),
                    "subtitle": cap(pd.get("subtitle"), 200),
                    "ctaText": cap(pd.get("ctaText"), 60),
                }
            elif page_key == "login":
                cleaned = {
                    "title": cap(pd.get("title"), 100),
                    "subtitle": cap(pd.get("subtitle"), 300),
                    "nickLabel": cap(pd.get("nickLabel"), 60),
                    "nickPlaceholder": cap(pd.get("nickPlaceholder"), 80),
                    "passLabel": cap(pd.get("passLabel"), 60),
                    "passHint": cap(pd.get("passHint"), 180),
                    "submitText": cap(pd.get("submitText"), 60),
                }
            elif page_key == "notFound":
                cleaned = {
                    "emoji": cap(pd.get("emoji"), 16),
                    "title": cap(pd.get("title"), 120),
                    "message": cap(pd.get("message"), 300),
                    "homeBtnText": cap(pd.get("homeBtnText"), 40),
                    "playBtnText": cap(pd.get("playBtnText"), 40),
                }
            elif page_key == "maintenance":
                cleaned = {
                    "enabled": bool(pd.get("enabled", False)),
                    "emoji": cap(pd.get("emoji"), 16),
                    "title": cap(pd.get("title"), 140),
                    "message": cap(pd.get("message"), 600),
                    "eta": cap(pd.get("eta"), 80),
                    "instagramUrl": safe_url(pd.get("instagramUrl")),
                    "instagramHandle": cap(pd.get("instagramHandle"), 60),
                }
            elif page_key == "ageGate":
                cleaned = {
                    "enabled": bool(pd.get("enabled", False)),
                    "badge": cap(pd.get("badge"), 60),
                    "title": cap(pd.get("title"), 120),
                    "message": cap(pd.get("message"), 500),
                    "audioHint": cap(pd.get("audioHint"), 180),
                    "confirmText": cap(pd.get("confirmText"), 50),
                    "leaveText": cap(pd.get("leaveText"), 50),
                    "leaveUrl": safe_url(pd.get("leaveUrl")),
                }
            elif page_key == "branding":
                def clamp_f(val, lo, hi, fb):
                    try:
                        n = float(val)
                        return max(lo, min(hi, n))
                    except Exception:
                        return fb
                with LOCK:
                    prev_saved = read_json(SITE_CONTENT_PATH, {})
                    prev_c = prev_saved.get("content") if isinstance(prev_saved.get("content"), dict) else {}
                    prev_b = dict(prev_c.get("branding")) if isinstance(prev_c.get("branding"), dict) else {}
                prev_b["bgBlurDesktop"] = clamp_f(pd.get("bgBlurDesktop"), 0.0, 12.0, 1.0)
                prev_b["bgBlurMobile"] = clamp_f(pd.get("bgBlurMobile"), 0.0, 12.0, 0.8)
                prev_b["bgBrightness"] = clamp_f(pd.get("bgBrightness"), 0.45, 1.1, 0.86)
                cleaned = prev_b
            elif page_key in ("privacy", "terms"):
                cleaned = {
                    "title": cap(pd.get("title"), 140),
                    "updatedLabel": cap(pd.get("updatedLabel"), 60),
                    "sections": [
                        {"title": cap(s.get("title"), 140), "body": cap(s.get("body"), 4000)}
                        for s in (pd.get("sections") or [])[:30] if isinstance(s, dict)
                    ],
                }

            now_ts = int(time.time())
            with LOCK:
                saved = read_json(SITE_CONTENT_PATH, {})
                all_c = saved.get("content") if isinstance(saved.get("content"), dict) else {}
                all_c[page_key] = cleaned
                write_json_atomic(SITE_CONTENT_PATH, {"content": all_c, "updatedAt": now_ts})
            log_local_audit("content_update", f"Updated page: {page_key}", self.client_address[0] if self.client_address else "")
            return self._send_json(200, {"ok": True, "page": page_key, "content": all_c, "updatedAt": now_ts})

        return self._send_json(404, {"error": "Not found"})

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path.startswith("/api/admin/media/"):
            if not self._require_admin():
                return
            slot = path[len("/api/admin/media/"):].strip("/")
            if slot not in ALLOWED_MEDIA_SLOTS:
                return self._send_json(400, {"error": "Invalid image slot."})
            now_ts = int(time.time())
            with LOCK:
                media_path = MEDIA_DIR / f"{slot}.json"
                if media_path.exists():
                    media_path.unlink()
                saved = read_json(SITE_CONTENT_PATH, {})
                all_c = saved.get("content") if isinstance(saved.get("content"), dict) else {}
                if isinstance(all_c.get("branding"), dict):
                    all_c["branding"].pop(slot, None)
                write_json_atomic(SITE_CONTENT_PATH, {"content": all_c, "updatedAt": now_ts})
            log_local_audit("media_reset", f"Reset site image: {slot}", self.client_address[0] if self.client_address else "")
            return self._send_json(200, {"ok": True, "slot": slot, "content": all_c})

        if path.startswith("/api/audio-states/"):
            code = path[len("/api/audio-states/"):].strip("/")
            return self._handle_delete_audio_state(code)

        if path.startswith("/api/audio/state/"):
            rest = path[len("/api/audio/state/"):].strip("/")
            parts = rest.split("/")
            if len(parts) == 3:
                return self._handle_state_audio_delete(parts[0], parts[1], parts[2])
            return self._send_json(400, {"error": "Invalid state audio delete path"})

        if path.startswith("/api/audio/"):
            rest = path[len("/api/audio/"):].strip("/")
            parts = rest.split("/")
            if len(parts) == 2:
                return self._handle_audio_delete(parts[0], parts[1])
            return self._send_json(400, {"error": "Invalid audio delete path"})

        if path == "/api/face":
            return self._handle_face_delete()

        if path == "/api/player/face":
            return self._handle_delete_player_face()

        if path == "/api/player/account":
            return self._handle_delete_own_account()

        if path.startswith("/api/admin/users/") and path.endswith("/avatar"):
            target_username = path[len("/api/admin/users/"):-len("/avatar")].strip("/")
            return self._handle_admin_delete_user_avatar(target_username)

        if path.startswith("/api/admin/users/"):
            target_username = path[len("/api/admin/users/"):]
            return self._handle_admin_delete_user(target_username)

        if path.startswith("/api/admin/feedbacks/"):
            fid = path[len("/api/admin/feedbacks/"):]
            return self._handle_admin_delete_feedback(fid)

        if path.startswith("/api/admin/notifications/"):
            nid = path[len("/api/admin/notifications/"):]
            return self._handle_admin_delete_notification(nid)

        return self._send_json(404, {"error": "Not found"})

    def _handle_admin_login(self):
        ip = self.client_address[0] if self.client_address else "local"
        rl = ADMIN_RL_LOCK.get(ip) or {"count": 0, "lockedUntil": 0}
        if rl["lockedUntil"] > time.time():
            return self._send_json(429, {"error": "Too many failed attempts. Locked for 15 minutes."})
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})
        username = str(body.get("username", "")).strip()
        password = str(body.get("password", ""))
        totp_code = str(body.get("totpCode", "")).strip()
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            admin_user = next((u for u in users_data.get("users", []) if u.get("role") == "admin"), None)
        if not admin_user or username.casefold() != admin_user["username"].casefold() or not verify_password(password, admin_user["salt"], admin_user["hash"]):
            rl["count"] += 1
            if rl["count"] >= 5:
                rl["lockedUntil"] = time.time() + 900
            ADMIN_RL_LOCK[ip] = rl
            log_local_audit("admin_login_fail", f"Failed login ({rl['count']}/5)", ip)
            return self._send_json(429 if rl["lockedUntil"] else 401, {"error": "Invalid admin credentials."})

        tfa = read_json(ADMIN_2FA_PATH, {})
        if tfa.get("enabled") and tfa.get("secret"):
            if not verify_totp_code(tfa["secret"], totp_code, 1):
                rl["count"] += 1
                if rl["count"] >= 5:
                    rl["lockedUntil"] = time.time() + 900
                ADMIN_RL_LOCK[ip] = rl
                log_local_audit("admin_2fa_fail", f"Invalid 2FA ({rl['count']}/5)", ip)
                return self._send_json(401, {"error": "Invalid 6-digit authenticator code.", "requireTotp": True})

        ADMIN_RL_LOCK.pop(ip, None)
        tok = sign_admin_token(admin_user["username"])
        log_local_audit("admin_login", "Signed in (local)", ip)
        cookie_hdr = f"{ADMIN_COOKIE_NAME}={tok}; Path=/; HttpOnly; SameSite=Strict; Max-Age={ADMIN_TTL_SEC}"
        return self._send_json(
            200,
            {"ok": True, "authenticated": True, "username": admin_user["username"], "totpEnabled": bool(tfa.get("enabled"))},
            extra_headers=[("Set-Cookie", cookie_hdr)],
        )

    def _handle_admin_logout(self):
        ip = self.client_address[0] if self.client_address else "local"
        log_local_audit("admin_logout", "Locked admin session", ip)
        cookie_hdr = f"{ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
        return self._send_json(200, {"ok": True}, extra_headers=[("Set-Cookie", cookie_hdr)])

    def _handle_admin_play_session(self):
        admin = self._require_admin()
        if not admin:
            return
        cookie_hdr = self._issue_player_cookie(admin["username"])
        log_local_audit("admin_play_session", "Opened /play as admin", self.client_address[0] if self.client_address else "")
        return self._send_json(200, {"ok": True, "username": admin["username"]}, extra_headers=[("Set-Cookie", cookie_hdr)])

    def _handle_admin_2fa_setup(self):
        admin = self._require_admin()
        if not admin:
            return
        sec = generate_totp_secret()
        ADMIN_PENDING_TOTP["secret"] = sec
        ADMIN_PENDING_TOTP["exp"] = time.time() + 600
        return self._send_json(200, {"ok": True, "secret": sec, "otpauthUri": build_otpauth_uri(admin["username"], sec)})

    def _handle_admin_2fa_enable(self):
        if not self._require_admin():
            return
        body = self._read_json_body()
        sec = ADMIN_PENDING_TOTP.get("secret")
        if not sec or ADMIN_PENDING_TOTP.get("exp", 0) < time.time():
            return self._send_json(400, {"error": "Setup expired. Click Setup 2FA again."})
        if not verify_totp_code(sec, body.get("code", ""), 1):
            return self._send_json(400, {"error": "Code did not match."})
        write_json_atomic(ADMIN_2FA_PATH, {"enabled": True, "secret": sec, "enabledAt": int(time.time())})
        ADMIN_PENDING_TOTP.clear()
        log_local_audit("2fa_enabled", "Enabled local TOTP 2FA", self.client_address[0] if self.client_address else "")
        return self._send_json(200, {"ok": True, "totpEnabled": True})

    def _handle_admin_2fa_disable(self):
        if not self._require_admin():
            return
        body = self._read_json_body()
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            admin_user = next((u for u in users_data.get("users", []) if u.get("role") == "admin"), None)
        if not admin_user or not verify_password(str(body.get("password", "")), admin_user["salt"], admin_user["hash"]):
            return self._send_json(401, {"error": "Current password required."})
        tfa = read_json(ADMIN_2FA_PATH, {})
        if tfa.get("enabled") and not verify_totp_code(tfa.get("secret", ""), body.get("code", ""), 1):
            return self._send_json(401, {"error": "Current 6-digit code required."})
        if ADMIN_2FA_PATH.exists():
            ADMIN_2FA_PATH.unlink()
        log_local_audit("2fa_disabled", "Disabled local TOTP 2FA", self.client_address[0] if self.client_address else "")
        return self._send_json(200, {"ok": True, "totpEnabled": False})

    def _verify_google_id_token(self, credential: str) -> tuple[dict | None, str | None]:
        import urllib.request
        from urllib.parse import quote
        cid = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
        if not cid:
            return None, "Google Sign-In is not configured yet (set GOOGLE_CLIENT_ID)."
        if not credential:
            return None, "Missing Google credential."
        try:
            url = f"https://oauth2.googleapis.com/tokeninfo?id_token={quote(credential)}"
            with urllib.request.urlopen(url, timeout=8) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except Exception:
            return None, "Could not verify Google token right now."
        if data.get("aud") != cid or str(data.get("email_verified")).lower() != "true":
            return None, "Invalid Google sign-in token."
        return data, None

    def _issue_player_cookie(self, username: str) -> str:
        raw_token = secrets.token_urlsafe(32)
        th = token_hash(raw_token)
        with LOCK:
            sessions = load_active_sessions()
            sessions[th] = {"username": username, "expiresAt": int(time.time()) + SESSION_TTL_SEC}
            write_json_atomic(SESSIONS_PATH, {"sessions": sessions})
        return f"{SESSION_COOKIE_NAME}={raw_token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_TTL_SEC}"

    def _handle_google_auth(self):
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})
        gdata, err = self._verify_google_id_token(str(body.get("credential", "")).strip())
        if err or not gdata:
            code = 503 if "not configured" in (err or "") else 401
            return self._send_json(code, {"error": err or "Invalid Google token."})

        sub = str(gdata.get("sub", ""))
        g_email = str(gdata.get("email", "")).strip()[:120]
        raw_suggest = str(gdata.get("name") or (g_email.split("@")[0] if g_email else "") or "Player").strip()[:32]
        mode = str(body.get("mode", "")).strip().lower()
        now_ts = int(time.time())
        created = False

        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            users = users_data.get("users", [])
            matched = next((u for u in users if u.get("googleSub") and u.get("googleSub") == sub), None)
            email_conflict = (
                next(
                    (
                        u
                        for u in users
                        if g_email
                        and (u.get("googleEmail") or "").casefold() == g_email.casefold()
                        and u.get("googleSub")
                        and u.get("googleSub") != sub
                    ),
                    None,
                )
                if matched is None
                else None
            )
            if email_conflict is not None:
                return self._send_json(
                    409,
                    {
                        "error": f"The Google email {g_email} is already linked to another player account. Please sign in with your existing nickname & password or use a different Google account.",
                        "code": "EMAIL_ALREADY_LINKED",
                    },
                )

            if matched is not None:
                if matched.get("role") == "admin":
                    return self._send_json(403, {"error": "Invalid nickname or password."})
                matched["lastLoginAt"] = now_ts
                matched["loginCount"] = int(matched.get("loginCount", 0)) + 1
                if g_email:
                    matched["googleEmail"] = g_email
                write_json_atomic(USERS_PATH, users_data)
            elif mode == "link":
                link_nick = str(body.get("linkUsername", "")).strip()
                link_pw = str(body.get("linkPassword", ""))
                if not link_nick:
                    return self._send_json(400, {"error": "Enter your existing nickname to link your Google account."})
                if link_nick.casefold() in RESERVED_USERNAMES:
                    return self._send_json(403, {"error": "Invalid nickname or password."})
                used_default = link_pw == ""
                if used_default:
                    link_pw = "1234"
                target = next((u for u in users if u.get("username", "").casefold() == link_nick.casefold()), None)
                if not target or target.get("role") == "admin":
                    return self._send_json(
                        404,
                        {"error": f'No existing player found named "{link_nick}". Switch to "New Player" to create it!', "code": "NICK_NOT_FOUND"},
                    )
                if not verify_password(link_pw, target["salt"], target["hash"]):
                    msg = (
                        f'Wrong password for "{target["username"]}". (Default password 1234 didn\'t match — enter the password you used.)'
                        if used_default
                        else f'Wrong password for "{target["username"]}".'
                    )
                    return self._send_json(401, {"error": msg})
                if target.get("googleSub") and target.get("googleSub") != sub:
                    hint = f" ({mask_email(target.get('googleEmail', ''))})" if target.get("googleEmail") else ""
                    return self._send_json(
                        409,
                        {"error": f'"{target["username"]}" is already linked to a different Google account{hint}. Sign in with that Google account instead.', "code": "NICK_LINKED_OTHER"},
                    )
                target["googleSub"] = sub
                if g_email:
                    target["googleEmail"] = g_email
                if target.get("hasPassword") is not False:
                    target["hasPassword"] = True
                target["lastLoginAt"] = now_ts
                target["loginCount"] = int(target.get("loginCount", 0)) + 1
                matched = target
                write_json_atomic(USERS_PATH, users_data)
            elif mode == "create":
                chosen_raw = str(body.get("nickname", "")).strip()
                ok_u, res_u = validate_new_username(chosen_raw)
                if not ok_u:
                    taken = {str(u.get("username", "")).casefold() for u in users} | RESERVED_USERNAMES
                    return self._send_json(
                        400,
                        {"error": res_u, "code": "INVALID_USERNAME", "suggestedUsername": generate_available_username(taken)},
                    )
                chosen = res_u
                if chosen.casefold() in RESERVED_USERNAMES:
                    taken = {str(u.get("username", "")).casefold() for u in users} | RESERVED_USERNAMES
                    return self._send_json(
                        403,
                        {"error": "That username is not available. Please pick another!", "suggestedUsername": generate_available_username(taken)},
                    )
                if any(u.get("username", "").casefold() == chosen.casefold() for u in users):
                    taken = {str(u.get("username", "")).casefold() for u in users} | RESERVED_USERNAMES
                    fresh = generate_available_username(taken)
                    return self._send_json(
                        409,
                        {
                            "error": f'The username "{chosen}" already exists! If it\'s yours, switch to "Have a Nickname?" to link {g_email or "your Google account"} — or try "{fresh}".',
                            "code": "NICK_TAKEN",
                            "suggestedUsername": fresh,
                        },
                    )
                salt_hex, hash_hex = hash_password(secrets.token_hex(24))
                matched = {
                    "username": chosen,
                    "accountId": secrets.token_hex(8),
                    "role": "player",
                    "googleSub": sub,
                    "googleEmail": g_email,
                    "hasPassword": False,
                    "salt": salt_hex,
                    "hash": hash_hex,
                    "bestScore": 0,
                    "loginCount": 1,
                    "totalPlays": 0,
                    "playsByDay": {},
                    "levelsCompleted": 0,
                    "highestLevel": 0,
                    "createdAt": now_ts,
                    "lastLoginAt": now_ts,
                    "lastPlayedAt": None,
                }
                users.append(matched)
                users_data["users"] = users
                write_json_atomic(USERS_PATH, users_data)
                created = True
            else:
                exact_match = any(
                    u.get("role", "player") != "admin"
                    and not u.get("googleSub")
                    and u.get("username", "").casefold() == raw_suggest.casefold()
                    for u in users
                )
                taken = {str(u.get("username", "")).casefold() for u in users} | RESERVED_USERNAMES
                fresh_suggest = generate_available_username(taken)
                return self._send_json(
                    200,
                    {
                        "needsSetup": True,
                        "suggestedName": raw_suggest if exact_match else fresh_suggest,
                        "suggestedUsername": fresh_suggest,
                        "googleEmail": g_email,
                        "suggestLink": exact_match,
                        "message": (
                            f'No account is linked to {g_email or "this Google account"} yet — and a player named "{raw_suggest}" already exists! If that\'s you, switch to "Have a Nickname?" to link your progress.'
                            if exact_match
                            else f'No Goon Shooter account is linked to {g_email or "this Google account"} yet. Pick a username to start fresh, or choose "Have a Nickname?" to link an existing account.'
                        ),
                    },
                )

        cookie_hdr = self._issue_player_cookie(matched["username"])
        extra_hdrs = self._clear_admin_cookie_if_present(
            [("Set-Cookie", cookie_hdr)],
            "Locked admin session on Google player sign-in",
        )
        return self._send_json(
            200,
            {
                "user": {
                    "username": matched["username"],
                    "role": "player",
                    "accountId": matched.get("accountId") or str(matched.get("createdAt", "")),
                    "bestScore": int(matched.get("bestScore", 0)),
                    "avatar": matched.get("avatar"),
                    "customFace": matched.get("customFace"),
                    "customFaceScale": float(matched.get("customFaceScale", 1.05) or 1.05),
                    "highestLevel": int(matched.get("highestLevel", 0)),
                    "levelsCompleted": int(matched.get("levelsCompleted", 0)),
                    "progress": matched.get("progress"),
                    "googleLinked": True,
                    "googleEmail": matched.get("googleEmail") or g_email,
                },
                "created": created,
                "linked": True,
            },
            extra_headers=extra_hdrs,
        )

    def _handle_link_google(self):
        me = self._get_current_user()
        if not me:
            return self._send_json(401, {"error": "Login required"})
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})
        gdata, err = self._verify_google_id_token(str(body.get("credential", "")).strip())
        if err or not gdata:
            code = 503 if "not configured" in (err or "") else 401
            return self._send_json(code, {"error": err or "Invalid Google token."})

        sub = str(gdata.get("sub", ""))
        g_email = str(gdata.get("email", "")).strip()[:120]
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            users = users_data.get("users", [])
            target = next((u for u in users if u.get("username", "").casefold() == me["username"].casefold()), None)
            if not target:
                return self._send_json(404, {"error": "Account not found."})
            if target.get("role") == "admin":
                return self._send_json(403, {"error": "This account cannot be linked to Google."})
            conflict = next(
                (u for u in users if u.get("googleSub") == sub and u.get("username", "").casefold() != target["username"].casefold()),
                None,
            )
            if conflict:
                return self._send_json(
                    409,
                    {
                        "error": f'This Google email ({g_email or "account"}) is already linked to "{conflict["username"]}". Sign in with Google on /login to use that account, or pick a different Google email.',
                        "code": "EMAIL_ALREADY_LINKED",
                    },
                )
            target["googleSub"] = sub
            if g_email:
                target["googleEmail"] = g_email
            write_json_atomic(USERS_PATH, users_data)
        return self._send_json(200, {"ok": True, "googleLinked": True, "googleEmail": g_email})

    def _handle_login(self):
        """
        Unified player/admin login + automatic signup:
        - Nickname (username) is required; ANY UTF-8 nickname/slang allowed (no filter).
        - If password is empty, defaults to "1234" and informs the caller.
        - If nickname is not yet stored in data/users.json, creates a new "player" account.
        - Admin account ("admin") retains role="admin" and requires its real password.
        """
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})

        username = str(body.get("username", "")).strip()
        raw_password = str(body.get("password", ""))
        if bool(body.get("requireAdmin", False)):
            return self._send_json(403, {"error": "Invalid nickname or password."})
        if username.casefold() in RESERVED_USERNAMES:
            return self._send_json(403, {"error": "Invalid nickname or password."})
        require_admin = False

        if not username:
            return self._send_json(400, {"error": "Nickname is required!"})
        if len(username) > 32:
            return self._send_json(400, {"error": "Nickname must be 32 characters or less."})

        used_default_password = False
        password = raw_password
        if password == "" and not require_admin:
            password = "1234"
            used_default_password = True
        elif password == "" and require_admin:
            return self._send_json(400, {"error": "Admin password is required."})

        created = False
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            users = users_data.get("users", [])
            matched = None
            username_cf = username.casefold()
            for u in users:
                if u.get("username", "").casefold() == username_cf:
                    matched = u
                    break

            now_ts = int(time.time())
            if matched is None:
                if require_admin:
                    return self._send_json(401, {"error": "Invalid admin credentials."})
                ok_u, res_u = validate_new_username(username)
                if not ok_u:
                    taken = {str(u.get("username", "")).casefold() for u in users} | RESERVED_USERNAMES
                    return self._send_json(
                        400,
                        {"error": res_u, "code": "INVALID_USERNAME", "suggestedUsername": generate_available_username(taken)},
                    )
                salt_hex, hash_hex = hash_password(password)
                matched = {
                    "username": res_u,
                    "accountId": secrets.token_hex(8),
                    "role": "player",
                    "salt": salt_hex,
                    "hash": hash_hex,
                    "algo": f"pbkdf2_sha256${PBKDF2_ITERS}",
                    "bestScore": 0,
                    "loginCount": 1,
                    "totalPlays": 0,
                    "playsByDay": {},
                    "levelsCompleted": 0,
                    "highestLevel": 0,
                    "createdAt": now_ts,
                    "lastLoginAt": now_ts,
                    "lastPlayedAt": None,
                }
                users.append(matched)
                users_data["users"] = users
                write_json_atomic(USERS_PATH, users_data)
                created = True
            else:
                if matched.get("role", "player") == "admin":
                    return self._send_json(403, {"error": "Invalid nickname or password."})
                if matched.get("googleSub") and matched.get("hasPassword") is False:
                    return self._send_json(
                        401,
                        {
                            "error": 'This account signs in with Google. Please tap "Sign in with Google" to continue.',
                            "code": "GOOGLE_ONLY_ACCOUNT",
                        },
                    )
                if not verify_password(password, matched["salt"], matched["hash"]):
                    time.sleep(0.25)
                    g_hint = ' (Or tap "Sign in with Google" if you signed up with Google.)' if matched.get("googleSub") else ""
                    msg = (
                        f"Wrong password! (Default password 1234 did not match this nickname.){g_hint}"
                        if used_default_password
                        else f"Wrong password for this nickname.{g_hint}"
                    )
                    return self._send_json(401, {"error": msg})
                if require_admin and matched.get("role") != "admin":
                    return self._send_json(403, {"error": "This account is not an admin."})
                matched["lastLoginAt"] = now_ts
                matched["loginCount"] = int(matched.get("loginCount", 0)) + 1
                write_json_atomic(USERS_PATH, users_data)

            raw_token = secrets.token_urlsafe(32)
            th = token_hash(raw_token)
            sessions = load_active_sessions()
            sessions[th] = {
                "username": matched["username"],
                "role": matched.get("role", "player"),
                "createdAt": int(time.time()),
                "expiresAt": time.time() + SESSION_TTL_SEC,
            }
            write_json_atomic(SESSIONS_PATH, {"sessions": sessions})

        user_payload = {
            "username": matched["username"],
            "role": matched.get("role", "player"),
            "accountId": matched.get("accountId") or str(matched.get("createdAt", "")),
            "bestScore": int(matched.get("bestScore", 0)),
            "avatar": matched.get("avatar"),
            "customFace": matched.get("customFace"),
            "customFaceScale": float(matched.get("customFaceScale", 1.05) or 1.05),
            "highestLevel": int(matched.get("highestLevel", 0)),
            "levelsCompleted": int(matched.get("levelsCompleted", 0)),
            "progress": matched.get("progress"),
        }
        cookie_val = f"{SESSION_COOKIE_NAME}={raw_token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_TTL_SEC}"
        extra_hdrs = self._clear_admin_cookie_if_present(
            [("Set-Cookie", cookie_val)],
            "Locked admin session on player sign-in",
        )
        return self._send_json(
            200,
            {
                "user": user_payload,
                "created": created,
                "usedDefaultPassword": used_default_password,
            },
            extra_headers=extra_hdrs,
        )

    def _handle_save_avatar(self):
        user = self._get_current_user()
        if not user:
            return self._send_json(401, {"error": "Login required"})
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})
        data_url = str(body.get("dataUrl") or "")
        if data_url and (not is_safe_image_data_url(data_url) or len(data_url) > 420 * 1024):
            return self._send_json(400, {"error": "Only PNG, JPEG, or WebP profile images under 300 KB are allowed."})
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            for u in users_data.get("users", []):
                if u.get("username", "").casefold() == user["username"].casefold():
                    u["avatar"] = data_url or None
                    write_json_atomic(USERS_PATH, users_data)
                    break
        return self._send_json(200, {"ok": True, "avatar": data_url or None})

    def _handle_save_score(self):
        user = self._get_current_user()
        if not user:
            return self._send_json(401, {"error": "Login required"})
        try:
            body = self._read_json_body()
            score = max(0, min(1_000_000, int(body.get("score", 0))))
        except Exception:
            return self._send_json(400, {"error": "Invalid score"})

        best = user["bestScore"]
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            for u in users_data.get("users", []):
                if u.get("username", "").casefold() == user["username"].casefold():
                    if score > int(u.get("bestScore", 0)):
                        u["bestScore"] = score
                        u["updatedAt"] = int(time.time())
                        write_json_atomic(USERS_PATH, users_data)
                    best = int(u.get("bestScore", 0))
                    break

        return self._send_json(200, {"bestScore": best})

    def _handle_save_progress(self):
        user = self._get_current_user()
        if not user:
            return self._send_json(401, {"error": "Login required"})
        try:
            body = self._read_json_body()
            lvl = max(1, min(999, int(body.get("level", 1))))
            lvl_hits = max(0, min(9999, int(body.get("levelHits", 0))))
            lvl_shots = max(0, min(99999, int(body.get("levelShots", 0))))
            lvl_missed = max(0, min(99999, int(body.get("levelMissed", 0))))
            total_score = max(0, min(1_000_000, int(body.get("score", 0))))
            total_shots = max(0, min(1_000_000, int(body.get("shotsFired", 0))))
            total_missed = max(0, min(1_000_000, int(body.get("mosquitoesMissed", 0))))
            in_progress = bool(body.get("inProgress", False))
        except Exception:
            return self._send_json(400, {"error": "Invalid progress payload"})

        now_ts = int(time.time())
        progress = {
            "level": lvl,
            "levelHits": lvl_hits,
            "levelShots": lvl_shots,
            "levelMissed": lvl_missed,
            "score": total_score,
            "shotsFired": total_shots,
            "mosquitoesMissed": total_missed,
            "inProgress": in_progress,
            "attemptId": str(body.get("attemptId", "")).strip()[:64],
            "accountId": user.get("accountId", ""),
            "updatedAt": now_ts,
        }

        best = user["bestScore"]
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            for u in users_data.get("users", []):
                if u.get("username", "").casefold() == user["username"].casefold():
                    u["progress"] = progress
                    if total_score > int(u.get("bestScore", 0)):
                        u["bestScore"] = total_score
                    # Non-destructively track best career totals for leaderboard accuracy
                    if total_score > int(u.get("careerHits", 0)):
                        u["careerHits"] = total_score
                    if total_shots > int(u.get("careerShots", 0)):
                        u["careerShots"] = total_shots
                    best = int(u.get("bestScore", 0))
                    u["lastPlayedAt"] = now_ts
                    write_json_atomic(USERS_PATH, users_data)
                    break

        return self._send_json(200, {"ok": True, "progress": progress, "bestScore": best})

    def _handle_player_activity(self):
        user = self._get_current_user()
        if not user:
            return self._send_json(401, {"error": "Login required"})
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})

        event = str(body.get("event", "")).strip()
        if event not in ("start", "level_complete", "level_attempt"):
            return self._send_json(400, {"error": "Unknown activity event"})

        today = time.strftime("%Y-%m-%d")
        now_ts = int(time.time())
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            for u in users_data.get("users", []):
                if u.get("username", "").casefold() == user["username"].casefold():
                    if event == "start":
                        u["totalPlays"] = int(u.get("totalPlays", 0)) + 1
                        pbd = u.get("playsByDay")
                        if not isinstance(pbd, dict):
                            pbd = {}
                        pbd[today] = int(pbd.get(today, 0)) + 1
                        # Keep last 30 days so flat JSON stays tidy
                        if len(pbd) > 30:
                            for old_key in sorted(pbd.keys())[:-30]:
                                del pbd[old_key]
                        u["playsByDay"] = pbd
                        u["lastPlayedAt"] = now_ts
                    elif event == "level_complete":
                        try:
                            lvl = max(1, min(999, int(body.get("level", 1))))
                        except (ValueError, TypeError):
                            lvl = 1
                        try:
                            stars = max(1, min(3, int(body.get("stars", 1))))
                        except (ValueError, TypeError):
                            stars = 1
                        try:
                            lvl_hits = max(0, min(9999, int(body.get("hits", 0))))
                            lvl_shots = max(0, min(99999, int(body.get("shots", 0))))
                            lvl_missed = max(0, min(99999, int(body.get("missed", 0))))
                        except (ValueError, TypeError):
                            lvl_hits, lvl_shots, lvl_missed = 0, 0, 0
                        attempt_id = str(body.get("attemptId", "")).strip()[:64]
                        run_score = max(0, min(1_000_000, int(body.get("score", 0) or 0)))

                        u["levelsCompleted"] = int(u.get("levelsCompleted", 0)) + 1
                        u["highestLevel"] = max(int(u.get("highestLevel", 0)), lvl)
                        if run_score > int(u.get("bestScore", 0) or 0):
                            u["bestScore"] = run_score
                        if run_score > int(u.get("careerHits", 0) or 0):
                            u["careerHits"] = run_score
                        # Track best stars per level so replaying a level upgrades rather than farms infinitely
                        stars_map = u.get("levelStars")
                        if not isinstance(stars_map, dict):
                            stars_map = {}
                        lk = str(lvl)
                        stars_map[lk] = max(int(stars_map.get(lk, 0)), stars)
                        u["levelStars"] = stars_map
                        u["totalStars"] = sum(int(v or 0) for v in stars_map.values())
                        if lvl_shots > 0:
                            u["lbHits"] = int(u.get("lbHits", 0)) + lvl_hits
                            u["lbShots"] = int(u.get("lbShots", 0)) + lvl_shots
                        if lvl_missed > 0:
                            u["totalMosquitoesMissed"] = int(u.get("totalMosquitoesMissed", 0)) + lvl_missed

                        self._upsert_attempt_and_level_stats(
                            u,
                            attempt_id=attempt_id,
                            lvl=lvl,
                            result="cleared",
                            hits=lvl_hits,
                            shots=lvl_shots,
                            mosq_missed=lvl_missed,
                            stars=stars,
                            score=run_score,
                            now_ts=now_ts,
                        )
                        u["lastPlayedAt"] = now_ts
                    elif event == "level_attempt":
                        try:
                            lvl = max(1, min(999, int(body.get("level", 1))))
                            lvl_hits = max(0, min(9999, int(body.get("hits", 0))))
                            lvl_shots = max(0, min(99999, int(body.get("shots", 0))))
                            lvl_missed = max(0, min(99999, int(body.get("missed", 0))))
                        except (ValueError, TypeError):
                            lvl, lvl_hits, lvl_shots, lvl_missed = 1, 0, 0, 0
                        attempt_id = str(body.get("attemptId", "")).strip()[:64]
                        run_score = max(0, min(1_000_000, int(body.get("score", 0) or 0)))
                        result = "stopped"
                        if lvl_shots > 0 or lvl_hits > 0 or lvl_missed > 0:
                            self._upsert_attempt_and_level_stats(
                                u,
                                attempt_id=attempt_id,
                                lvl=lvl,
                                result=result,
                                hits=lvl_hits,
                                shots=lvl_shots,
                                mosq_missed=lvl_missed,
                                stars=0,
                                score=run_score,
                                now_ts=now_ts,
                            )
                        u["lastPlayedAt"] = now_ts
                    write_json_atomic(USERS_PATH, users_data)
                    break

        return self._send_json(200, {"ok": True})

    def _upsert_attempt_and_level_stats(
        self,
        u: dict,
        *,
        attempt_id: str,
        lvl: int,
        result: str,
        hits: int,
        shots: int,
        mosq_missed: int,
        stars: int,
        score: int,
        now_ts: int,
    ):
        hits = max(0, int(hits))
        shots = max(hits, int(shots))
        bullets_missed = max(0, shots - hits)
        mosq_missed = max(0, int(mosq_missed))
        acc = int(round((hits / shots) * 100)) if shots > 0 else 0

        history = u.get("attemptHistory")
        if not isinstance(history, list):
            history = []

        entry = {
            "id": attempt_id or f"{now_ts}-{lvl}-{len(history)}",
            "at": now_ts,
            "level": lvl,
            "result": result,
            "hits": hits,
            "shots": shots,
            "bulletsMissed": bullets_missed,
            "mosquitoesMissed": mosq_missed,
            "accuracy": acc,
            "stars": stars,
            "score": score,
        }

        replaced = False
        if attempt_id:
            for i in range(len(history) - 1, -1, -1):
                if isinstance(history[i], dict) and history[i].get("id") == attempt_id:
                    history[i] = entry
                    replaced = True
                    break
        if not replaced:
            history.append(entry)

        # Keep last 120 attempts per player to keep flat JSON compact
        if len(history) > 120:
            history = history[-120:]
        u["attemptHistory"] = history

        # Rebuild exact per-level stats summary from attemptHistory? Better: maintain incrementally
        # or recompute when replacing so paused->cleared runs never double-count!
        lstats = u.get("levelStats")
        if not isinstance(lstats, dict):
            lstats = {}
        lk = str(lvl)
        # Recompute this level's aggregate from history if we have entries for it,
        # ensuring no double counting when updating an in-progress attemptId.
        lvl_attempts = [h for h in history if isinstance(h, dict) and int(h.get("level", 0) or 0) == lvl]
        if lvl_attempts:
            cur_st = lstats.get(lk) if isinstance(lstats.get(lk), dict) else {}
            lstats[lk] = {
                "plays": max(len(lvl_attempts), int(cur_st.get("plays", 0)) if not replaced else len(lvl_attempts)),
                "clears": sum(1 for h in lvl_attempts if h.get("result") == "cleared"),
                "bestStars": max(
                    int(cur_st.get("bestStars", 0)),
                    max((int(h.get("stars", 0) or 0) for h in lvl_attempts), default=0),
                ),
                "hits": sum(int(h.get("hits", 0) or 0) for h in lvl_attempts),
                "shots": sum(int(h.get("shots", 0) or 0) for h in lvl_attempts),
                "bulletsMissed": sum(int(h.get("bulletsMissed", 0) or 0) for h in lvl_attempts),
                "mosquitoesMissed": sum(int(h.get("mosquitoesMissed", 0) or 0) for h in lvl_attempts),
                "bestScore": max(
                    int(cur_st.get("bestScore", 0)),
                    max((int(h.get("score", 0) or 0) for h in lvl_attempts), default=0),
                ),
            }
            u["levelStats"] = lstats

    def _compute_lb_entry(self, u: dict) -> dict:
        prog = u.get("progress") if isinstance(u.get("progress"), dict) else {}
        best_score = int(u.get("bestScore", 0))
        levels_completed = int(u.get("levelsCompleted", 0))
        highest_level = max(int(u.get("highestLevel", 0)), max(0, int(prog.get("level", 1)) - (0 if prog.get("inProgress") else 1)))

        # Use accumulated level-complete accuracy when available, else fall back to legacy progress/career fields
        hits = int(u.get("lbHits", 0)) or int(u.get("careerHits", 0)) or max(best_score, int(prog.get("score", 0)))
        shots = int(u.get("lbShots", 0)) or int(u.get("careerShots", 0)) or int(prog.get("shotsFired", 0))
        bullets_missed = max(0, shots - hits)
        mosq_missed = int(u.get("totalMosquitoesMissed", 0)) or int(prog.get("mosquitoesMissed", 0))
        acc_ratio = min(1.0, hits / shots) if shots > 0 else 0.0
        accuracy = int(round(acc_ratio * 100))

        stars_map = u.get("levelStars") if isinstance(u.get("levelStars"), dict) else {}
        unique_stars = sum(int(v) for v in stars_map.values()) if stars_map else int(u.get("totalStars", 0))

        # Smart fair composite rating: rewards level mastery + score + accuracy (confidence-scaled) + stars
        confidence = min(1.0, shots / 15.0) if shots > 0 else 0.0
        accuracy_bonus = int(round(acc_ratio * 600 * confidence))
        rating = max(
            0,
            best_score * 20
            + highest_level * 200
            + levels_completed * 100
            + accuracy_bonus
            + unique_stars * 50,
        )

        return {
            "username": u.get("username", ""),
            "rating": rating,
            "highestLevel": highest_level,
            "levelsCompleted": levels_completed,
            "totalPlays": int(u.get("totalPlays", 0)),
            "accuracy": accuracy,
            "bestScore": best_score,
            "totalStars": unique_stars,
            "totalHits": hits,
            "totalShots": shots,
            "bulletsMissed": bullets_missed,
            "mosquitoesMissed": mosq_missed,
            "avatar": u.get("avatar"),
            "hasPlayed": (
                best_score > 0
                or levels_completed > 0
                or int(u.get("totalPlays", 0)) > 0
                or shots > 0
            ),
        }

    def _handle_leaderboard_player(self, raw_username: str):
        target_cf = str(raw_username or "").strip().casefold()
        if not target_cf:
            return self._send_json(400, {"error": "Player name required"})

        me = self._get_current_user()
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            ranked = []
            target_user = None
            for u in users_data.get("users", []):
                if u.get("role", "player") != "admin":
                    entry = self._compute_lb_entry(u)
                    if entry["hasPlayed"]:
                        ranked.append(entry)
                if u.get("username", "").casefold() == target_cf:
                    target_user = u

        if not target_user:
            return self._send_json(404, {"error": "Player not found"})
        if target_user.get("role", "player") == "admin" and (not me or me.get("role") != "admin"):
            return self._send_json(404, {"error": "Player not found"})

        ranked.sort(
            key=lambda x: (x["rating"], x["highestLevel"], x["accuracy"], x["bestScore"]),
            reverse=True,
        )
        rank_num = None
        for idx, item in enumerate(ranked):
            if item["username"].casefold() == target_cf:
                rank_num = idx + 1
                break

        summary = self._compute_lb_entry(target_user)
        summary["rank"] = rank_num
        summary["lastPlayedAt"] = target_user.get("lastPlayedAt")
        summary["createdAt"] = target_user.get("createdAt")

        stars_map = target_user.get("levelStars") if isinstance(target_user.get("levelStars"), dict) else {}
        lstats = target_user.get("levelStats") if isinstance(target_user.get("levelStats"), dict) else {}
        level_keys = sorted(
            {int(k) for k in list(lstats.keys()) + list(stars_map.keys()) if str(k).isdigit()}
        )
        level_breakdown = []
        for lk_int in level_keys:
            lk = str(lk_int)
            st = lstats.get(lk) if isinstance(lstats.get(lk), dict) else {}
            l_hits = int(st.get("hits", 0) or 0)
            l_shots = int(st.get("shots", 0) or 0)
            l_bmiss = int(st.get("bulletsMissed", max(0, l_shots - l_hits)) or 0)
            l_mmiss = int(st.get("mosquitoesMissed", 0) or 0)
            l_acc = int(round((l_hits / l_shots) * 100)) if l_shots > 0 else 0
            level_breakdown.append({
                "level": lk_int,
                "plays": int(st.get("plays", 0) or (1 if lk in stars_map else 0)),
                "clears": int(st.get("clears", 0) or (1 if lk in stars_map else 0)),
                "bestStars": max(int(st.get("bestStars", 0) or 0), int(stars_map.get(lk, 0) or 0)),
                "hits": l_hits,
                "shots": l_shots,
                "bulletsMissed": l_bmiss,
                "mosquitoesMissed": l_mmiss,
                "accuracy": l_acc,
                "bestScore": int(st.get("bestScore", 0) or 0),
            })

        history = target_user.get("attemptHistory") if isinstance(target_user.get("attemptHistory"), list) else []
        attempts = [h for h in reversed(history) if isinstance(h, dict)]

        return self._send_json(
            200,
            {
                "player": summary,
                "levels": level_breakdown,
                "attempts": attempts,
                "playsByDay": target_user.get("playsByDay") if isinstance(target_user.get("playsByDay"), dict) else {},
            },
        )

    def _handle_leaderboard(self):
        from urllib.parse import parse_qs
        qs = parse_qs(urlparse(self.path).query)
        try:
            limit = max(10, min(50, int((qs.get("limit") or ["10"])[0])))
        except Exception:
            limit = 10
        me = self._get_current_user()
        me_cf = me["username"].casefold() if me else ""
        ann_path = DATA_DIR / "announcements.json"
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            ranked = []
            for u in users_data.get("users", []):
                if u.get("role", "player") == "admin":
                    continue
                entry = self._compute_lb_entry(u)
                if entry["hasPlayed"]:
                    ranked.append(entry)

            ranked.sort(
                key=lambda x: (x["rating"], x["highestLevel"], x["accuracy"], x["bestScore"]),
                reverse=True,
            )
            my_entry = None
            for idx, item in enumerate(ranked):
                item["rank"] = idx + 1
                item["isMe"] = bool(me_cf and item["username"].casefold() == me_cf)
                if item["isMe"]:
                    my_entry = item

            # Track top-3 overtake announcements persistently
            state = read_json(ann_path, {"prevTop3": None, "announcements": []})
            prev_top3 = state.get("prevTop3")
            anns = state.get("announcements") if isinstance(state.get("announcements"), list) else []
            anns_trimmed = False
            if len(anns) > MAX_ANNOUNCEMENTS:
                anns = anns[-MAX_ANNOUNCEMENTS:]
                anns_trimmed = True
            cur_top3 = [{"rank": x["rank"], "username": x["username"], "rating": x["rating"]} for x in ranked[:3]]
            rank_titles = {1: "King Sniper", 2: "Silver Swatter", 3: "Bronze Clapper"}
            rank_icons = {1: "👑", 2: "🥈", 3: "🥉"}
            now_ts = int(time.time())
            changed = False
            if isinstance(prev_top3, list):
                prev_rank_of = {str(p.get("username", "")).casefold(): i + 1 for i, p in enumerate(prev_top3)}
                for i, cur in enumerate(cur_top3):
                    prev_slot = prev_top3[i] if i < len(prev_top3) else None
                    cur_cf = cur["username"].casefold()
                    prev_cf = str(prev_slot.get("username", "")).casefold() if prev_slot else ""
                    if cur_cf == prev_cf:
                        continue
                    if prev_rank_of.get(cur_cf, 99) <= cur["rank"]:
                        continue
                    prev_exists = bool(prev_cf and any(r["username"].casefold() == prev_cf for r in ranked))
                    title = rank_titles.get(cur["rank"], f"#{cur['rank']}")
                    icon = rank_icons.get(cur["rank"], "🏆")
                    msg = (
                        f"{icon} {cur['username']} ({cur['rating']:,} pts) overtook {prev_slot['username']} to become the new #{cur['rank']} {title}! Congrats! 🎉"
                        if prev_exists
                        else f"{icon} {cur['username']} ({cur['rating']:,} pts) claimed #{cur['rank']} {title}! Congrats! 🎉"
                    )
                    anns.append({
                        "id": f"ann-{now_ts}-{cur['rank']}-{secrets.token_hex(2)}",
                        "at": now_ts,
                        "type": "overtake" if prev_exists else "claim",
                        "rank": cur["rank"],
                        "winner": cur["username"],
                        "winnerScore": cur["rating"],
                        "overtaken": prev_slot["username"] if prev_exists else None,
                        "message": msg,
                    })
                    changed = True
            snap_changed = prev_top3 is None or (
                [(x.get("username"), x.get("rank")) for x in prev_top3]
                != [(x["username"], x["rank"]) for x in cur_top3]
            )
            if changed or snap_changed or anns_trimmed:
                anns = anns[-MAX_ANNOUNCEMENTS:]
                write_json_atomic(ann_path, {"prevTop3": cur_top3, "announcements": anns})

        return self._send_json(
            200,
            {
                "leaderboard": ranked[:limit],
                "totalRanked": len(ranked),
                "myEntry": my_entry,
                "announcements": list(reversed(anns)),
            },
        )

    def _handle_submit_feedback(self):
        user = self._get_current_user()
        if not user:
            return self._send_json(401, {"error": "Please log in first to send feedback."})
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})

        message = str(body.get("message", "")).strip()
        if not message:
            return self._send_json(400, {"error": "Please type your feedback message."})
        if len(message) > 1000:
            return self._send_json(400, {"error": "Feedback must be 1000 characters or less."})

        raw_cat = str(body.get("category", "message")).strip().lower()
        category = raw_cat if raw_cat in ALLOWED_FEEDBACK_CATEGORIES else "message"
        try:
            lvl = max(1, min(999, int(body.get("level", 1))))
        except (ValueError, TypeError):
            lvl = 1

        now_ts = int(time.time())
        entry = {
            "id": f"fb-{now_ts}-{secrets.token_hex(4)}",
            "username": user["username"],
            "category": category,
            "message": message,
            "level": lvl,
            "at": now_ts,
        }
        with LOCK:
            data = read_json(FEEDBACKS_PATH, {"feedbacks": []})
            items = data.get("feedbacks") if isinstance(data.get("feedbacks"), list) else []
            items.append(entry)
            if len(items) > MAX_FEEDBACKS:
                items = items[-MAX_FEEDBACKS:]
            write_json_atomic(FEEDBACKS_PATH, {"feedbacks": items})

        return self._send_json(200, {"ok": True, "feedback": entry})

    def _handle_admin_list_feedbacks(self):
        if not self._require_admin():
            return
        with LOCK:
            data = read_json(FEEDBACKS_PATH, {"feedbacks": []})
            items = data.get("feedbacks") if isinstance(data.get("feedbacks"), list) else []
        ordered = list(reversed(items))
        return self._send_json(200, {"feedbacks": ordered, "count": len(ordered)})

    def _handle_admin_delete_feedback(self, raw_id: str):
        if not self._require_admin():
            return
        fid = str(raw_id or "").strip()
        if not fid:
            return self._send_json(400, {"error": "Feedback id required"})
        with LOCK:
            data = read_json(FEEDBACKS_PATH, {"feedbacks": []})
            items = data.get("feedbacks") if isinstance(data.get("feedbacks"), list) else []
            next_items = [it for it in items if isinstance(it, dict) and str(it.get("id", "")) != fid]
            if len(next_items) == len(items):
                return self._send_json(404, {"error": "Feedback not found"})
            write_json_atomic(FEEDBACKS_PATH, {"feedbacks": next_items})
        return self._send_json(200, {"ok": True, "removed": fid, "count": len(next_items)})

    def _load_merged_admin_notifs(self):
        ann_path = DATA_DIR / "announcements.json"
        priv_path = DATA_DIR / "player_notifs.json"
        with LOCK:
            state = read_json(ann_path, {"prevTop3": None, "announcements": []})
            anns = state.get("announcements") if isinstance(state.get("announcements"), list) else []
            priv_state = read_json(priv_path, {"notifications": []})
            p_list = priv_state.get("notifications") if isinstance(priv_state.get("notifications"), list) else []
        merged = [x for x in (anns[-MAX_ANNOUNCEMENTS:] + p_list[-50:]) if isinstance(x, dict)]
        merged.sort(key=lambda x: int(x.get("at", 0) or 0), reverse=True)
        return merged

    def _handle_admin_list_notifications(self):
        if not self._require_admin():
            return
        return self._send_json(200, {"notifications": self._load_merged_admin_notifs(), "max": MAX_ANNOUNCEMENTS})

    def _handle_admin_send_notification(self):
        user = self._require_admin()
        if not user:
            return
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})
        message = str(body.get("message", "")).strip()
        if not message:
            return self._send_json(400, {"error": "Please write an announcement message."})
        if len(message) > 280:
            return self._send_json(400, {"error": "Announcement must be 280 characters or less."})
        now_ts = int(time.time())
        raw_targets = body.get("targets") if isinstance(body.get("targets"), list) else []
        if raw_targets:
            with LOCK:
                users_data = read_json(USERS_PATH, {"users": []})
                by_key = {str(u.get("username", "")).strip().casefold(): u.get("username", "") for u in users_data.get("users", []) if u.get("username")}
                seen = set()
                valid_targets = []
                target_labels = []
                for t in raw_targets[:20]:
                    ck = str(t or "").strip().casefold()
                    if not ck or ck in seen or ck not in by_key:
                        continue
                    seen.add(ck)
                    valid_targets.append(ck)
                    target_labels.append(by_key[ck])
                if not valid_targets:
                    return self._send_json(400, {"error": "No matching players found for those @mentions."})
                entry = {
                    "id": f"ann-dm-{now_ts}-{secrets.token_hex(3)}",
                    "at": now_ts,
                    "type": "admin_dm",
                    "rank": 0,
                    "winner": user["username"],
                    "winnerScore": 0,
                    "overtaken": None,
                    "targets": valid_targets,
                    "targetLabels": target_labels,
                    "message": message,
                }
                priv_path = DATA_DIR / "player_notifs.json"
                priv_state = read_json(priv_path, {"notifications": []})
                p_list = priv_state.get("notifications") if isinstance(priv_state.get("notifications"), list) else []
                p_list.append(entry)
                write_json_atomic(priv_path, {"notifications": p_list[-50:]})
            return self._send_json(200, {"ok": True, "notification": entry, "notifications": self._load_merged_admin_notifs(), "private": True})

        entry = {
            "id": f"ann-admin-{now_ts}-{secrets.token_hex(3)}",
            "at": now_ts,
            "type": "admin",
            "rank": 0,
            "winner": user["username"],
            "winnerScore": 0,
            "overtaken": None,
            "message": message,
        }
        ann_path = DATA_DIR / "announcements.json"
        with LOCK:
            state = read_json(ann_path, {"prevTop3": None, "announcements": []})
            prev_top3 = state.get("prevTop3")
            anns = state.get("announcements") if isinstance(state.get("announcements"), list) else []
            anns.append(entry)
            capped = anns[-MAX_ANNOUNCEMENTS:]
            write_json_atomic(ann_path, {"prevTop3": prev_top3, "announcements": capped})
        return self._send_json(200, {"ok": True, "notification": entry, "notifications": self._load_merged_admin_notifs(), "private": False})

    def _handle_admin_delete_notification(self, raw_id: str):
        if not self._require_admin():
            return
        nid = str(raw_id or "").strip()
        if not nid:
            return self._send_json(400, {"error": "Notification id required"})
        ann_path = DATA_DIR / "announcements.json"
        priv_path = DATA_DIR / "player_notifs.json"
        removed = False
        with LOCK:
            state = read_json(ann_path, {"prevTop3": None, "announcements": []})
            prev_top3 = state.get("prevTop3")
            anns = state.get("announcements") if isinstance(state.get("announcements"), list) else []
            next_anns = [it for it in anns if isinstance(it, dict) and str(it.get("id", "")) != nid]
            if len(next_anns) != len(anns):
                write_json_atomic(ann_path, {"prevTop3": prev_top3, "announcements": next_anns})
                removed = True
            else:
                priv_state = read_json(priv_path, {"notifications": []})
                p_list = priv_state.get("notifications") if isinstance(priv_state.get("notifications"), list) else []
                next_p = [it for it in p_list if isinstance(it, dict) and str(it.get("id", "")) != nid]
                if len(next_p) != len(p_list):
                    write_json_atomic(priv_path, {"notifications": next_p})
                    removed = True
        if not removed:
            return self._send_json(404, {"error": "Notification not found"})
        return self._send_json(200, {"ok": True, "removed": nid, "notifications": self._load_merged_admin_notifs()})

    def _handle_admin_export(self):
        if not self._require_admin():
            return
        from urllib.parse import parse_qs
        all_sections = ["users", "config", "audio", "siteContent", "siteMedia", "feedbacks", "notifications", "audit"]
        qs = parse_qs(urlparse(self.path).query)
        inc_raw = (qs.get("include") or [""])[0].strip()
        requested = [s.strip() for s in inc_raw.split(",") if s.strip() in all_sections] if inc_raw else all_sections
        inc_set = set(requested or all_sections)
        out = {"backupVersion": 2, "exportedAt": int(time.time()), "included": list(inc_set)}
        with LOCK:
            if "config" in inc_set:
                out["config"] = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
            if "users" in inc_set:
                users_data = read_json(USERS_PATH, {"users": []})
                out["users"] = users_data.get("users", [])
            if "audio" in inc_set:
                clips = {}
                for cat in ALLOWED_AUDIO_CATEGORIES:
                    cat_dir = UPLOADS_DIR / cat
                    if cat_dir.exists():
                        for fp in cat_dir.iterdir():
                            if fp.is_file() and fp.suffix.lower() in ALLOWED_AUDIO_EXTS:
                                mime = mimetypes.guess_type(fp.name)[0] or "audio/mpeg"
                                b64 = base64.b64encode(fp.read_bytes()).decode("ascii")
                                clips[f"{cat}/{fp.name}"] = {"category": cat, "region": "default", "name": fp.name, "dataUrl": f"data:{mime};base64,{b64}", "addedAt": int(fp.stat().st_mtime * 1000)}
                if STATE_AUDIO_DIR.exists():
                    for reg_dir in STATE_AUDIO_DIR.iterdir():
                        if not reg_dir.is_dir():
                            continue
                        for cat in ALLOWED_AUDIO_CATEGORIES:
                            cdir = reg_dir / cat
                            if cdir.exists():
                                for fp in cdir.iterdir():
                                    if fp.is_file() and fp.suffix.lower() in ALLOWED_AUDIO_EXTS:
                                        mime = mimetypes.guess_type(fp.name)[0] or "audio/mpeg"
                                        b64 = base64.b64encode(fp.read_bytes()).decode("ascii")
                                        clips[f"state:{reg_dir.name}/{cat}/{fp.name}"] = {"category": cat, "region": reg_dir.name, "name": fp.name, "dataUrl": f"data:{mime};base64,{b64}", "addedAt": int(fp.stat().st_mtime * 1000)}
                out["audio"] = {"clips": clips}
            if "siteContent" in inc_set:
                out["siteContent"] = read_json(SITE_CONTENT_PATH, {"content": {}, "updatedAt": None})
            if "siteMedia" in inc_set:
                media = {}
                if MEDIA_DIR.exists():
                    for slot in ALLOWED_MEDIA_SLOTS:
                        mp = MEDIA_DIR / f"{slot}.json"
                        if mp.exists():
                            rec = read_json(mp, {})
                            if isinstance(rec.get("dataUrl"), str):
                                media[slot] = rec["dataUrl"]
                out["siteMedia"] = media
            if "feedbacks" in inc_set:
                fb = read_json(FEEDBACKS_PATH, {"feedbacks": []})
                out["feedbacks"] = fb.get("feedbacks", []) if isinstance(fb, dict) else []
            if "notifications" in inc_set:
                ann = read_json(DATA_DIR / "announcements.json", {"announcements": []})
                out["notifications"] = ann.get("announcements", []) if isinstance(ann, dict) else []
                p_ann = read_json(DATA_DIR / "player_notifs.json", {"notifications": []})
                out["privateNotifications"] = p_ann.get("notifications", []) if isinstance(p_ann, dict) else []
            if "audit" in inc_set:
                aud = read_json(ADMIN_AUDIT_PATH, {"entries": []})
                out["audit"] = aud.get("entries", []) if isinstance(aud, dict) else []
        return self._send_json(200, out)

    def _handle_admin_import(self):
        if not self._require_admin():
            return
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON backup"})

        sec_filter = set(str(s).strip() for s in body["sections"]) if isinstance(body.get("sections"), list) and body["sections"] else None
        want = lambda k: (sec_filter is None or k in sec_filter)
        summary = {
            "mergedUsers": 0,
            "configUpdated": False,
            "importedAudio": 0,
            "siteContentUpdated": False,
            "importedMedia": 0,
            "importedFeedbacks": 0,
            "importedNotifications": 0,
            "importedAudit": 0,
        }
        with LOCK:
            if want("users") and isinstance(body.get("users"), list):
                users_data = read_json(USERS_PATH, {"users": []})
                existing = users_data.get("users", [])
                by_name = {u.get("username", "").casefold(): u for u in existing}
                for incoming in body["users"]:
                    if not isinstance(incoming, dict):
                        continue
                    uname = str(incoming.get("username", "")).strip()
                    if not uname or not incoming.get("salt") or not incoming.get("hash"):
                        continue
                    key = uname.casefold()
                    if key in RESERVED_USERNAMES or incoming.get("role", "player") == "admin":
                        continue
                    if isinstance(incoming.get("avatar"), str) and incoming["avatar"].startswith("data:") and not is_safe_image_data_url(incoming["avatar"]):
                        incoming.pop("avatar", None)
                    if isinstance(incoming.get("customFace"), str) and incoming["customFace"].startswith("data:") and not is_safe_image_data_url(incoming["customFace"]):
                        incoming.pop("customFace", None)
                    if key in by_name:
                        cur = by_name[key]
                        if cur.get("role") == "admin":
                            continue
                        cur["bestScore"] = max(int(cur.get("bestScore", 0)), int(incoming.get("bestScore", 0)))
                        cur["levelsCompleted"] = max(int(cur.get("levelsCompleted", 0)), int(incoming.get("levelsCompleted", 0)))
                        cur["highestLevel"] = max(int(cur.get("highestLevel", 0)), int(incoming.get("highestLevel", 0)))
                        cur["totalPlays"] = max(int(cur.get("totalPlays", 0)), int(incoming.get("totalPlays", 0)))
                        cur["careerHits"] = max(int(cur.get("careerHits", 0)), int(incoming.get("careerHits", 0)))
                        cur["careerShots"] = max(int(cur.get("careerShots", 0)), int(incoming.get("careerShots", 0)))
                        cur["lbHits"] = max(int(cur.get("lbHits", 0)), int(incoming.get("lbHits", 0)))
                        cur["lbShots"] = max(int(cur.get("lbShots", 0)), int(incoming.get("lbShots", 0)))
                        cur["totalMosquitoesMissed"] = max(
                            int(cur.get("totalMosquitoesMissed", 0)),
                            int(incoming.get("totalMosquitoesMissed", 0)),
                        )
                        if isinstance(incoming.get("levelStars"), dict):
                            stars_map = cur.get("levelStars") if isinstance(cur.get("levelStars"), dict) else {}
                            for lk, lv in incoming["levelStars"].items():
                                try:
                                    stars_map[str(lk)] = max(int(stars_map.get(str(lk), 0)), int(lv or 0))
                                except (TypeError, ValueError):
                                    pass
                            cur["levelStars"] = stars_map
                            cur["totalStars"] = sum(int(v or 0) for v in stars_map.values())
                        else:
                            cur["totalStars"] = max(int(cur.get("totalStars", 0)), int(incoming.get("totalStars", 0)))
                        if isinstance(incoming.get("attemptHistory"), list):
                            cur_hist = cur.get("attemptHistory") if isinstance(cur.get("attemptHistory"), list) else []
                            seen_ids = {h.get("id") for h in cur_hist if isinstance(h, dict) and h.get("id")}
                            for h in incoming["attemptHistory"]:
                                if isinstance(h, dict) and h.get("id") not in seen_ids:
                                    cur_hist.append(h)
                                    if h.get("id"):
                                        seen_ids.add(h["id"])
                            cur_hist.sort(key=lambda x: int(x.get("at", 0) or 0) if isinstance(x, dict) else 0)
                            cur["attemptHistory"] = cur_hist[-120:]
                        if isinstance(incoming.get("levelStats"), dict):
                            cur_ls = cur.get("levelStats") if isinstance(cur.get("levelStats"), dict) else {}
                            for lk, st in incoming["levelStats"].items():
                                if isinstance(st, dict):
                                    prev = cur_ls.get(str(lk)) if isinstance(cur_ls.get(str(lk)), dict) else {}
                                    cur_ls[str(lk)] = {
                                        "plays": max(int(prev.get("plays", 0)), int(st.get("plays", 0))),
                                        "clears": max(int(prev.get("clears", 0)), int(st.get("clears", 0))),
                                        "bestStars": max(int(prev.get("bestStars", 0)), int(st.get("bestStars", 0))),
                                        "hits": max(int(prev.get("hits", 0)), int(st.get("hits", 0))),
                                        "shots": max(int(prev.get("shots", 0)), int(st.get("shots", 0))),
                                        "bulletsMissed": max(int(prev.get("bulletsMissed", 0)), int(st.get("bulletsMissed", 0))),
                                        "mosquitoesMissed": max(int(prev.get("mosquitoesMissed", 0)), int(st.get("mosquitoesMissed", 0))),
                                        "bestScore": max(int(prev.get("bestScore", 0)), int(st.get("bestScore", 0))),
                                    }
                            cur["levelStats"] = cur_ls
                    else:
                        existing.append(incoming)
                        by_name[key] = incoming
                    summary["mergedUsers"] += 1
                users_data["users"] = existing
                write_json_atomic(USERS_PATH, users_data)

            if want("config") and isinstance(body.get("config"), dict):
                cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
                inc = body["config"]
                if isinstance(inc.get("levels"), list) and inc["levels"]:
                    cfg["levels"] = [
                        {
                            "level": max(1, int((it or {}).get("level", i + 1) or i + 1)),
                            "target": max(1, min(100, int((it or {}).get("target", 5) or 5))),
                        }
                        for i, it in enumerate(inc["levels"][:50])
                        if isinstance(it, dict)
                    ]
                if "defaultTargetIncrement" in inc:
                    cfg["defaultTargetIncrement"] = max(1, min(25, int(inc["defaultTargetIncrement"])))
                if isinstance(inc.get("disabledDefaultAudio"), list):
                    cfg["disabledDefaultAudio"] = [str(s or "")[:120] for s in inc["disabledDefaultAudio"][:100]]
                if isinstance(inc.get("audioStates"), list):
                    cfg["audioStates"] = sorted({normalize_region_code(s) for s in inc["audioStates"][:60] if normalize_region_code(s) != "default"})
                if isinstance(inc.get("audioStateLabels"), dict):
                    cfg["audioStateLabels"] = {
                        normalize_region_code(k): str(v or k).strip()[:48]
                        for k, v in list(inc["audioStateLabels"].items())[:60]
                        if normalize_region_code(k) != "default"
                    }
                if "faceScale" in inc:
                    try:
                        cfg["faceScale"] = max(0.5, min(2.0, float(inc["faceScale"])))
                    except (TypeError, ValueError):
                        pass
                write_json_atomic(CONFIG_PATH, cfg)
                summary["configUpdated"] = True

            if want("audio") and isinstance(body.get("audio"), dict) and isinstance(body["audio"].get("clips"), dict):
                key_re = re.compile(r"^(?:state:([a-z0-9_-]+)/)?(buzz|hit|miss|shoot)/([a-zA-Z0-9._-]+)$")
                for akey, rec in body["audio"]["clips"].items():
                    m = key_re.match(str(akey))
                    if not m or ".." in str(akey) or not isinstance(rec, dict):
                        continue
                    durl = str(rec.get("dataUrl") or "")
                    if not durl.lower().startswith("data:audio/") or ";base64," not in durl or len(durl) > 1_600_000:
                        continue
                    reg, cat, fname = m.group(1), m.group(2), m.group(3)
                    if Path(fname).suffix.lower() not in ALLOWED_AUDIO_EXTS:
                        continue
                    try:
                        raw = base64.b64decode(durl.split(",", 1)[1], validate=True)
                    except Exception:
                        continue
                    dest = (STATE_AUDIO_DIR / reg / cat / fname) if reg else (UPLOADS_DIR / cat / fname)
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(raw)
                    summary["importedAudio"] += 1

            if want("siteContent") and isinstance(body.get("siteContent"), dict):
                inc_c = body["siteContent"].get("content") if isinstance(body["siteContent"].get("content"), dict) else body["siteContent"]
                allowed_pages = ("home", "howToPlay", "privacy", "terms", "leaderboard", "login", "notFound", "maintenance", "ageGate", "branding")
                saved = read_json(SITE_CONTENT_PATH, {})
                merged = dict(saved.get("content")) if isinstance(saved.get("content"), dict) else {}
                def _safe_imp_url(val):
                    s = str(val or "").strip()
                    return s[:300] if s.lower().startswith(("http://", "https://")) else ""
                for pk in allowed_pages:
                    if isinstance(inc_c.get(pk), dict):
                        copy = dict(inc_c[pk])
                        if "leaveUrl" in copy:
                            copy["leaveUrl"] = _safe_imp_url(copy["leaveUrl"])
                        if "instagramUrl" in copy:
                            copy["instagramUrl"] = _safe_imp_url(copy["instagramUrl"])
                        for k, v in list(copy.items()):
                            if isinstance(v, str) and len(v) > 6000:
                                copy[k] = v[:6000]
                        merged[pk] = copy
                        summary["siteContentUpdated"] = True
                if summary["siteContentUpdated"]:
                    write_json_atomic(SITE_CONTENT_PATH, {"content": merged, "updatedAt": int(time.time())})

            if want("siteMedia") and isinstance(body.get("siteMedia"), dict):
                MEDIA_DIR.mkdir(parents=True, exist_ok=True)
                saved = read_json(SITE_CONTENT_PATH, {})
                all_c = dict(saved.get("content")) if isinstance(saved.get("content"), dict) else {}
                branding = dict(all_c.get("branding")) if isinstance(all_c.get("branding"), dict) else {}
                ver = int(time.time() * 1000)
                for slot, durl in body["siteMedia"].items():
                    if slot not in ALLOWED_MEDIA_SLOTS or not isinstance(durl, str):
                        continue
                    if not durl.startswith("data:") or ";base64," not in durl or len(durl) > 1_400_000:
                        continue
                    mime = durl.split(";", 1)[0][5:].strip().lower()
                    if mime not in SAFE_IMAGE_MIMES:
                        continue
                    write_json_atomic(MEDIA_DIR / f"{slot}.json", {"dataUrl": durl, "updatedAt": ver})
                    branding[slot] = f"/api/media/{slot}?v={ver}"
                    summary["importedMedia"] += 1
                if summary["importedMedia"] > 0:
                    all_c["branding"] = branding
                    write_json_atomic(SITE_CONTENT_PATH, {"content": all_c, "updatedAt": int(ver / 1000)})

            if want("feedbacks") and isinstance(body.get("feedbacks"), list):
                fb_data = read_json(FEEDBACKS_PATH, {"feedbacks": []})
                cur = fb_data.get("feedbacks") if isinstance(fb_data.get("feedbacks"), list) else []
                seen = {str(x.get("id")) for x in cur if isinstance(x, dict) and x.get("id")}
                for fb in body["feedbacks"]:
                    if not isinstance(fb, dict) or not fb.get("message"):
                        continue
                    fid = str(fb.get("id") or f"fb-{int(time.time())}-{secrets.token_hex(3)}")[:64]
                    if fid in seen:
                        continue
                    seen.add(fid)
                    raw_cat = str(fb.get("category") or "message").lower()
                    cur.append({"id": fid, "username": str(fb.get("username") or "Player")[:48], "category": raw_cat if raw_cat in ALLOWED_FEEDBACK_CATEGORIES else "message", "message": str(fb["message"])[:1000], "level": max(1, min(999, int(fb.get("level", 1) or 1))), "at": int(fb.get("at") or time.time())})
                    summary["importedFeedbacks"] += 1
                cur.sort(key=lambda x: int(x.get("at", 0) or 0))
                write_json_atomic(FEEDBACKS_PATH, {"feedbacks": cur[-MAX_FEEDBACKS:]})

            if want("notifications") and isinstance(body.get("notifications"), list):
                ann_path = DATA_DIR / "announcements.json"
                ann_data = read_json(ann_path, {"announcements": []})
                cur = ann_data.get("announcements") if isinstance(ann_data.get("announcements"), list) else []
                seen = {str(x.get("id")) for x in cur if isinstance(x, dict) and x.get("id")}
                for n in body["notifications"]:
                    if not isinstance(n, dict) or not n.get("message"):
                        continue
                    nid = str(n.get("id") or f"ann-{int(time.time())}-{secrets.token_hex(3)}")[:64]
                    if nid in seen:
                        continue
                    seen.add(nid)
                    cur.append({"id": nid, "type": str(n.get("type") or "admin")[:24], "message": str(n["message"])[:500], "at": int(n.get("at") or time.time())})
                    summary["importedNotifications"] += 1
                cur.sort(key=lambda x: int(x.get("at", 0) or 0))
                write_json_atomic(ann_path, {"announcements": cur[-7:]})
                if isinstance(body.get("privateNotifications"), list):
                    priv_path = DATA_DIR / "player_notifs.json"
                    p_data = read_json(priv_path, {"notifications": []})
                    p_cur = p_data.get("notifications") if isinstance(p_data.get("notifications"), list) else []
                    p_seen = {str(x.get("id")) for x in p_cur if isinstance(x, dict) and x.get("id")}
                    for pn in body["privateNotifications"]:
                        if not isinstance(pn, dict) or not pn.get("message") or not isinstance(pn.get("targets"), list) or not pn.get("targets"):
                            continue
                        pid = str(pn.get("id") or f"ann-dm-{int(time.time())}-{secrets.token_hex(3)}")[:64]
                        if pid in p_seen:
                            continue
                        p_seen.add(pid)
                        p_cur.append({
                            "id": pid,
                            "type": "admin_dm",
                            "message": str(pn["message"])[:500],
                            "targets": [str(t or "").strip().lower() for t in pn["targets"] if str(t or "").strip()][:20],
                            "targetLabels": [str(t or "")[:48] for t in (pn.get("targetLabels") or [])][:20],
                            "at": int(pn.get("at") or time.time()),
                        })
                    p_cur.sort(key=lambda x: int(x.get("at", 0) or 0))
                    write_json_atomic(priv_path, {"notifications": p_cur[-50:]})

            if want("audit") and isinstance(body.get("audit"), list):
                aud_data = read_json(ADMIN_AUDIT_PATH, {"entries": []})
                cur = aud_data.get("entries") if isinstance(aud_data.get("entries"), list) else []
                sig = lambda x: f"{x.get('at',0)}|{x.get('action','')}|{x.get('detail','')}"
                seen = {sig(x) for x in cur if isinstance(x, dict)}
                for a in body["audit"]:
                    if not isinstance(a, dict) or not a.get("action"):
                        continue
                    entry = {"at": int(a.get("at") or time.time()), "action": str(a["action"])[:48], "detail": str(a.get("detail") or "")[:240], "ip": str(a.get("ip") or "")[:64]}
                    if sig(entry) in seen:
                        continue
                    seen.add(sig(entry))
                    cur.append(entry)
                    summary["importedAudit"] += 1
                cur.sort(key=lambda x: int(x.get("at", 0) or 0))
                write_json_atomic(ADMIN_AUDIT_PATH, {"entries": cur[-100:]})

        return self._send_json(200, {"ok": True, **summary})

    def _handle_admin_list_users(self):
        if not self._require_admin():
            return
        today = time.strftime("%Y-%m-%d")
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            safe_users = []
            plays_today_total = 0
            levels_completed_total = 0
            for u in users_data.get("users", []):
                pbd = u.get("playsByDay") if isinstance(u.get("playsByDay"), dict) else {}
                plays_today = int(pbd.get(today, 0))
                levels_done = int(u.get("levelsCompleted", 0))
                prog = u.get("progress") if isinstance(u.get("progress"), dict) else {}
                hits = int(u.get("lbHits") or u.get("careerHits") or 0)
                shots = int(u.get("lbShots") or u.get("careerShots") or 0)
                accuracy = min(100, round((hits / shots) * 100)) if shots > 0 else 0
                stars_map = u.get("levelStars") if isinstance(u.get("levelStars"), dict) else None
                total_stars = (
                    sum(int(v or 0) for v in stars_map.values())
                    if stars_map is not None
                    else int(u.get("totalStars", 0))
                )
                plays_today_total += plays_today
                levels_completed_total += levels_done
                safe_users.append(
                    {
                        "username": u.get("username", ""),
                        "role": u.get("role", "player"),
                        "createdAt": u.get("createdAt"),
                        "lastLoginAt": u.get("lastLoginAt") or u.get("createdAt"),
                        "lastPlayedAt": u.get("lastPlayedAt"),
                        "loginCount": int(u.get("loginCount", 0)),
                        "playsToday": plays_today,
                        "playsByDay": pbd,
                        "totalPlays": int(u.get("totalPlays", 0)),
                        "levelsCompleted": levels_done,
                        "highestLevel": int(u.get("highestLevel", 0)),
                        "currentLevel": int(prog.get("level", 1)),
                        "bestScore": int(u.get("bestScore", 0)),
                        "totalStars": total_stars,
                        "accuracy": accuracy,
                        "location": u.get("location") if isinstance(u.get("location"), dict) else None,
                        "googleLinked": bool(u.get("googleSub")),
                        "hasAvatar": bool(u.get("avatar")),
                        "hasCustomFace": bool(u.get("hasCustomFace") or u.get("customFace")),
                    }
                )

        safe_users.sort(key=lambda x: (x.get("lastLoginAt") or 0), reverse=True)
        return self._send_json(
            200,
            {
                "today": today,
                "summary": {
                    "totalUsers": len(safe_users),
                    "playsTodayTotal": plays_today_total,
                    "levelsCompletedTotal": levels_completed_total,
                },
                "users": safe_users,
            },
        )

    def _handle_admin_delete_user_avatar(self, raw_username: str):
        if not self._require_admin():
            return
        username = unquote(raw_username).strip()
        if not username:
            return self._send_json(400, {"error": "Username is required"})
        target_cf = username.casefold()
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            found = None
            for u in users_data.get("users", []):
                if u.get("username", "").casefold() == target_cf:
                    found = u
                    break
            if not found:
                return self._send_json(404, {"error": "User not found"})
            found["avatar"] = None
            write_json_atomic(USERS_PATH, users_data)
        log_local_audit("avatar_remove", found["username"], self.client_address[0] if self.client_address else "")
        return self._send_json(200, {"ok": True, "removedAvatarFor": found["username"]})

    def _handle_admin_delete_user(self, raw_username: str):
        if not self._require_admin():
            return
        username = raw_username.strip()
        if not username:
            return self._send_json(400, {"error": "Username is required"})

        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            users = users_data.get("users", [])
            target = None
            for u in users:
                if u.get("username", "").casefold() == username.casefold():
                    target = u
                    break
            if not target:
                return self._send_json(404, {"error": "User not found"})
            if target.get("role") == "admin":
                return self._send_json(400, {"error": "Cannot delete admin account"})

            removed_name = target["username"]
            users_data["users"] = [u for u in users if u is not target]
            write_json_atomic(USERS_PATH, users_data)

            # Immediately invalidate any active sessions for the removed player
            sessions = load_active_sessions()
            pruned = {k: v for k, v in sessions.items() if v.get("username", "").casefold() != removed_name.casefold()}
            if len(pruned) != len(sessions):
                write_json_atomic(SESSIONS_PATH, {"sessions": pruned})

        return self._send_json(200, {"ok": True, "removed": removed_name})

    def _handle_logout(self):
        token = self._get_session_token()
        if token:
            th = token_hash(token)
            with LOCK:
                sessions = load_active_sessions()
                if th in sessions:
                    del sessions[th]
                    write_json_atomic(SESSIONS_PATH, {"sessions": sessions})

        clear_cookie = f"{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
        extra_hdrs = self._clear_admin_cookie_if_present(
            [("Set-Cookie", clear_cookie)],
            "Locked admin session on /play logout",
        )
        return self._send_json(200, {"ok": True}, extra_headers=extra_hdrs)

    def _handle_change_password(self):
        user = self._require_admin()
        if not user:
            return
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})

        current_pw = str(body.get("currentPassword", ""))
        new_pw = str(body.get("newPassword", ""))
        if len(new_pw) < 6:
            return self._send_json(400, {"error": "New password must be at least 6 characters"})

        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            target = None
            for u in users_data.get("users", []):
                if u.get("username") == user["username"]:
                    target = u
                    break
            if not target or not verify_password(current_pw, target["salt"], target["hash"]):
                return self._send_json(401, {"error": "Current password is incorrect"})
            salt_hex, hash_hex = hash_password(new_pw)
            target["salt"] = salt_hex
            target["hash"] = hash_hex
            target["algo"] = f"pbkdf2_sha256${PBKDF2_ITERS}"
            target["updatedAt"] = int(time.time())
            write_json_atomic(USERS_PATH, users_data)

        return self._send_json(200, {"ok": True})

    def _handle_update_config(self):
        if not self._require_admin():
            return
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})

        with LOCK:
            cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))

            if "gameTitle" in body:
                title = str(body["gameTitle"]).strip()[:40]
                if title:
                    cfg["gameTitle"] = title

            if "defaultTargetIncrement" in body:
                inc = int(body["defaultTargetIncrement"])
                cfg["defaultTargetIncrement"] = max(1, min(25, inc))

            if "levels" in body and isinstance(body["levels"], list):
                cleaned = []
                for idx, item in enumerate(body["levels"][:50]):
                    if isinstance(item, dict):
                        tgt = int(item.get("target", 5))
                    else:
                        tgt = int(item)
                    cleaned.append({"level": idx + 1, "target": max(1, min(200, tgt))})
                if cleaned:
                    cfg["levels"] = cleaned

            for key, lo, hi in (
                ("faceScale", 0.5, 2.0),
                ("faceOffsetX", -40, 40),
                ("faceOffsetY", -40, 40),
                ("faceRotation", -45, 45),
            ):
                if key in body:
                    try:
                        val = float(body[key])
                        cfg[key] = max(lo, min(hi, val))
                    except (ValueError, TypeError):
                        pass

            write_json_atomic(CONFIG_PATH, cfg)

        return self._send_json(200, {"config": cfg})

    def _handle_audio_upload(self, category: str):
        if not self._require_admin():
            return
        if category not in ALLOWED_AUDIO_CATEGORIES:
            return self._send_json(400, {"error": "Invalid audio category"})

        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})

        raw_name = str(body.get("filename", "")).strip()
        data_b64 = str(body.get("dataBase64", "")).strip()
        region = normalize_region_code(body.get("region", "default"))
        if not raw_name or not data_b64:
            return self._send_json(400, {"error": "filename and dataBase64 are required"})

        if "," in data_b64 and data_b64.startswith("data:"):
            if not data_b64.lower().startswith("data:audio/"):
                return self._send_json(400, {"error": "Only valid audio files are allowed."})
            data_b64 = data_b64.split(",", 1)[1]

        safe_name = sanitize_filename(raw_name)
        ext = Path(safe_name).suffix.lower()
        if ext not in ALLOWED_AUDIO_EXTS:
            return self._send_json(400, {"error": f"Unsupported file type: {ext}"})

        try:
            blob = base64.b64decode(data_b64, validate=True)
        except Exception:
            return self._send_json(400, {"error": "Invalid base64 audio data"})

        if len(blob) == 0 or len(blob) > MAX_UPLOAD_BYTES:
            return self._send_json(400, {"error": "File is empty or exceeds 18 MB limit"})

        if region == "default":
            target_dir = (AUDIO_DIR / category).resolve()
            rel_url = f"audio/{category}/{safe_name}"
        else:
            target_dir = (STATE_AUDIO_DIR / region / category).resolve()
            rel_url = f"data/audio_states/{region}/{category}/{safe_name}"
        target_path = (target_dir / safe_name).resolve()
        if target_dir not in target_path.parents:
            return self._send_json(400, {"error": "Invalid filename"})

        with LOCK:
            target_dir.mkdir(parents=True, exist_ok=True)
            target_path.write_bytes(blob)
            cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
            if region != "default":
                st_list = set(cfg.get("audioStates") or [])
                st_list.add(region)
                cfg["audioStates"] = sorted(st_list)
                write_json_atomic(CONFIG_PATH, cfg)
            audio = build_audio_payload("default", cfg)

        return self._send_json(
            200,
            {
                "ok": True,
                "file": rel_url,
                "audio": audio,
            },
        )

    def _handle_save_audio_state(self):
        if not self._require_admin():
            return
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})
        code = normalize_region_code(body.get("code") or body.get("region") or "")
        if not code or code == "default":
            return self._send_json(400, {"error": "Valid region/state is required"})
        label = str(body.get("label") or code).strip()[:48]
        with LOCK:
            cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
            st_list = set(normalize_region_code(x) for x in (cfg.get("audioStates") or []))
            st_list.add(code)
            cfg["audioStates"] = sorted(x for x in st_list if x and x != "default")
            labels = cfg.get("audioStateLabels") if isinstance(cfg.get("audioStateLabels"), dict) else {}
            labels[code] = label
            cfg["audioStateLabels"] = labels
            write_json_atomic(CONFIG_PATH, cfg)
            audio = build_audio_payload("default", cfg)
        return self._send_json(200, {"ok": True, "code": code, "label": label, "config": cfg, "audio": audio})

    def _handle_delete_audio_state(self, raw_code: str):
        if not self._require_admin():
            return
        code = normalize_region_code(raw_code)
        if not code or code == "default":
            return self._send_json(400, {"error": "Cannot delete Default audio pack"})
        import shutil
        removed_clips = 0
        with LOCK:
            reg_dir = (STATE_AUDIO_DIR / code).resolve()
            if STATE_AUDIO_DIR.resolve() in reg_dir.parents and reg_dir.exists():
                for f in reg_dir.rglob("*"):
                    if f.is_file():
                        removed_clips += 1
                shutil.rmtree(reg_dir, ignore_errors=True)
            cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
            cfg["audioStates"] = [
                normalize_region_code(x)
                for x in (cfg.get("audioStates") or [])
                if normalize_region_code(x) not in ("default", code)
            ]
            labels = cfg.get("audioStateLabels") if isinstance(cfg.get("audioStateLabels"), dict) else {}
            labels.pop(code, None)
            cfg["audioStateLabels"] = labels
            write_json_atomic(CONFIG_PATH, cfg)
            audio = build_audio_payload("default", cfg)
        return self._send_json(200, {"ok": True, "removed": code, "removedClips": removed_clips, "config": cfg, "audio": audio})

    def _handle_audio_default_toggle(self):
        if not self._require_admin():
            return
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})
        target_path = str(body.get("path", "")).strip()
        disabled = bool(body.get("disabled", False))
        if not target_path:
            return self._send_json(400, {"error": "Audio path required"})
        with LOCK:
            cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
            dset = set(cfg.get("disabledDefaultAudio") or [])
            if disabled:
                dset.add(target_path)
            else:
                dset.discard(target_path)
            cfg["disabledDefaultAudio"] = sorted(dset)
            write_json_atomic(CONFIG_PATH, cfg)
            audio = build_audio_payload("default", cfg)
        return self._send_json(200, {"ok": True, "config": cfg, "audio": audio})

    def _handle_state_audio_delete(self, raw_region: str, category: str, raw_filename: str):
        if not self._require_admin():
            return
        reg = normalize_region_code(raw_region)
        if reg == "default" or category not in ALLOWED_AUDIO_CATEGORIES:
            return self._send_json(400, {"error": "Invalid state audio delete path"})
        safe_name = Path(raw_filename).name
        target_dir = (STATE_AUDIO_DIR / reg / category).resolve()
        target_path = (target_dir / safe_name).resolve()
        if target_dir not in target_path.parents or not target_path.is_file():
            return self._send_json(404, {"error": "Audio file not found"})
        with LOCK:
            target_path.unlink()
            audio = build_audio_payload("default")
        return self._send_json(200, {"ok": True, "audio": audio})

    def _handle_audio_delete(self, category: str, raw_filename: str):
        if not self._require_admin():
            return
        if category not in ALLOWED_AUDIO_CATEGORIES:
            return self._send_json(400, {"error": "Invalid audio category"})

        safe_name = Path(raw_filename).name
        target_dir = (AUDIO_DIR / category).resolve()
        target_path = (target_dir / safe_name).resolve()
        if target_dir not in target_path.parents or not target_path.is_file():
            return self._send_json(404, {"error": "Audio file not found"})

        with LOCK:
            target_path.unlink()
            audio = build_audio_payload("default")

        return self._send_json(200, {"ok": True, "audio": audio})

    def _handle_save_location(self):
        user = self._get_current_user()
        if not user:
            return self._send_json(401, {"error": "Login required"})
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})
        city = str(body.get("city", "")).strip()[:64]
        region = str(body.get("region", "")).strip()[:64]
        country = str(body.get("country", "")).strip()[:64]
        if not (city or region or country):
            return self._send_json(200, {"ok": False})
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            for u in users_data.get("users", []):
                if u.get("username", "").casefold() == user["username"].casefold():
                    u["location"] = {"city": city, "region": region, "country": country, "source": "ip-fallback", "updatedAt": int(time.time())}
                    write_json_atomic(USERS_PATH, users_data)
                    break
        return self._send_json(200, {"ok": True})

    def _handle_save_player_face(self):
        user = self._get_current_user()
        if not user:
            return self._send_json(401, {"error": "Login required"})
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})
        data_url = str(body.get("dataUrl", "")).strip()
        if not is_safe_image_data_url(data_url):
            return self._send_json(400, {"error": "Only PNG, JPEG, or WebP face images are allowed."})
        if len(data_url) > 650 * 1024:
            return self._send_json(400, {"error": "Face image too large (try lowering border or zoom)."})
        try:
            scale = max(0.5, min(2.0, float(body.get("faceScale", 1.05))))
        except (ValueError, TypeError):
            scale = 1.05
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            for u in users_data.get("users", []):
                if u.get("username", "").casefold() == user["username"].casefold():
                    u["customFace"] = data_url
                    u["customFaceScale"] = scale
                    write_json_atomic(USERS_PATH, users_data)
                    break
        return self._send_json(200, {"ok": True, "customFace": data_url, "customFaceScale": scale})

    def _handle_delete_player_face(self):
        user = self._get_current_user()
        if not user:
            return self._send_json(401, {"error": "Login required"})
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            for u in users_data.get("users", []):
                if u.get("username", "").casefold() == user["username"].casefold():
                    u["customFace"] = None
                    u["customFaceScale"] = 1.05
                    write_json_atomic(USERS_PATH, users_data)
                    break
        return self._send_json(200, {"ok": True, "customFace": None})

    def _handle_face_upload(self):
        if not self._require_admin():
            return
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})

        data_url = str(body.get("dataUrl", "")).strip()
        if not data_url.startswith("data:image/png;base64,") and not data_url.startswith("data:image/webp;base64,"):
            return self._send_json(400, {"error": "Expected PNG or WebP sticker image"})

        b64_part = data_url.split(",", 1)[1]
        try:
            blob = base64.b64decode(b64_part, validate=True)
        except Exception:
            return self._send_json(400, {"error": "Invalid image data"})

        if len(blob) == 0 or len(blob) > 6 * 1024 * 1024:
            return self._send_json(400, {"error": "Image too large (max 6 MB)"})

        with LOCK:
            UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
            FACE_PATH.write_bytes(blob)
            cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
            cfg["faceSticker"] = "data/uploads/face-sticker.png"
            cfg["faceVersion"] = int(time.time() * 1000)
            for key, lo, hi in (
                ("faceScale", 0.5, 2.0),
                ("faceOffsetX", -40, 40),
                ("faceOffsetY", -40, 40),
                ("faceRotation", -45, 45),
            ):
                if key in body:
                    try:
                        cfg[key] = max(lo, min(hi, float(body[key])))
                    except (ValueError, TypeError):
                        pass
            write_json_atomic(CONFIG_PATH, cfg)

        return self._send_json(200, {"ok": True, "config": cfg})

    def _handle_delete_own_account(self):
        me = self._get_current_user()
        if not me:
            return self._send_json(401, {"error": "Login required"})
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})
        if str(body.get("confirm", "")).strip().upper() != "DELETE":
            return self._send_json(400, {"error": 'Please type "DELETE" to confirm account deletion.'})
        if me.get("role") == "admin" or me["username"].casefold() in RESERVED_USERNAMES:
            return self._send_json(403, {"error": "This account cannot be deleted."})
        target_cf = me["username"].casefold()
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            before = len(users_data.get("users", []))
            users_data["users"] = [u for u in users_data.get("users", []) if u.get("username", "").casefold() != target_cf]
            if len(users_data["users"]) == before:
                return self._send_json(404, {"error": "Account not found"})
            write_json_atomic(USERS_PATH, users_data)
            sessions = load_active_sessions()
            kept = {k: v for k, v in sessions.items() if v.get("username", "").casefold() != target_cf}
            write_json_atomic(SESSIONS_PATH, {"sessions": kept})
        clear_cookie = f"{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
        extra_hdrs = self._clear_admin_cookie_if_present(
            [("Set-Cookie", clear_cookie)],
            "Locked admin session on account deletion",
        )
        return self._send_json(200, {"ok": True, "deleted": me["username"]}, extra_headers=extra_hdrs)

    def _handle_face_delete(self):
        if not self._require_admin():
            return
        with LOCK:
            if FACE_PATH.exists():
                FACE_PATH.unlink()
            cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
            cfg["faceSticker"] = None
            cfg["faceVersion"] = int(time.time() * 1000)
            write_json_atomic(CONFIG_PATH, cfg)

        return self._send_json(200, {"ok": True, "config": cfg})


def main():
    port = int(os.environ.get("PORT", "8765"))
    host = os.environ.get("HOST", "0.0.0.0")
    init_storage()
    mimetypes.add_type("audio/mpeg", ".mp3")
    mimetypes.add_type("image/webp", ".webp")
    mimetypes.add_type("application/manifest+json", ".webmanifest")
    server = ThreadingHTTPServer((host, port), GoonShooterHandler)
    print(f"Goon Shooter server listening on http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.server_close()


if __name__ == "__main__":
    main()
