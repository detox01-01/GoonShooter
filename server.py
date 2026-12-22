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
import threading
import time
from http import cookies
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
UPLOADS_DIR = DATA_DIR / "uploads"
AUDIO_DIR = BASE_DIR / "audio"
MANIFEST_PATH = AUDIO_DIR / "manifest.json"
USERS_PATH = DATA_DIR / "users.json"
CONFIG_PATH = DATA_DIR / "config.json"
SESSIONS_PATH = DATA_DIR / "sessions.json"
FEEDBACKS_PATH = DATA_DIR / "feedbacks.json"
FACE_PATH = UPLOADS_DIR / "face-sticker.png"
MAX_ANNOUNCEMENTS = 7
MAX_FEEDBACKS = 200
ALLOWED_FEEDBACK_CATEGORIES = {"bug", "idea", "message"}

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
            c = cookies.SimpleCookie()
            try:
                c.load(cookie_hdr)
                if SESSION_COOKIE_NAME in c:
                    return c[SESSION_COOKIE_NAME].value
            except Exception:
                pass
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
                "highestLevel": int(matched_user.get("highestLevel", 0)),
                "levelsCompleted": int(matched_user.get("levelsCompleted", 0)),
                "progress": matched_user.get("progress"),
            }

    def _require_admin(self) -> dict | None:
        user = self._get_current_user()
        if not user:
            self._send_json(401, {"error": "Login required"})
            return None
        if user.get("role") != "admin":
            self._send_json(403, {"error": "Admin access required"})
            return None
        return user

    def _is_blocked_static(self, rel_path: str) -> bool:
        norm = rel_path.replace("\\", "/").lstrip("/")
        if not norm:
            return False
        parts = norm.split("/")
        # Block dotfiles, Python scripts, and sensitive flat-file JSONs
        if any(p.startswith(".") for p in parts):
            return True
        if norm.lower().endswith(".py"):
            return True
        if norm in ("data/users.json", "data/sessions.json", "data/feedbacks.json", "data/announcements.json", "data", "data/"):
            return True
        return False

    def do_GET(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path == "/api/health":
            return self._send_json(200, {"ok": True})

        if path == "/api/config":
            with LOCK:
                cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
                audio = sync_manifest()
            return self._send_json(200, {"config": cfg, "audio": audio})

        if path == "/api/audio":
            with LOCK:
                audio = list_audio_files()
            return self._send_json(200, {"audio": audio})

        if path == "/api/auth/me":
            user = self._get_current_user()
            return self._send_json(200, {"user": user})

        if path == "/api/leaderboard":
            return self._handle_leaderboard()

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

        # Disable caching for JSON/PNG uploads & JS/CSS during live edits
        if path.startswith("/data/uploads/") or path.endswith((".json", ".js", ".css", ".html")) or path == "/":
            self.send_cache_nostore = True
        else:
            self.send_cache_nostore = False

        return super().do_GET()

    def end_headers(self):
        if getattr(self, "send_cache_nostore", False):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path == "/api/auth/login":
            return self._handle_login()
        if path == "/api/auth/logout":
            return self._handle_logout()
        if path == "/api/auth/password":
            return self._handle_change_password()
        if path == "/api/player/score":
            return self._handle_save_score()
        if path == "/api/player/avatar":
            return self._handle_save_avatar()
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

        return self._send_json(404, {"error": "Not found"})

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path.startswith("/api/audio/"):
            rest = path[len("/api/audio/"):].strip("/")
            parts = rest.split("/")
            if len(parts) == 2:
                return self._handle_audio_delete(parts[0], parts[1])
            return self._send_json(400, {"error": "Invalid audio delete path"})

        if path == "/api/face":
            return self._handle_face_delete()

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
        require_admin = bool(body.get("requireAdmin", False))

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
                salt_hex, hash_hex = hash_password(password)
                matched = {
                    "username": username,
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
                if not verify_password(password, matched["salt"], matched["hash"]):
                    time.sleep(0.25)
                    msg = (
                        "Wrong password! (Default password 1234 did not match this nickname.)"
                        if used_default_password
                        else "Wrong password for this nickname."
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
            "highestLevel": int(matched.get("highestLevel", 0)),
            "levelsCompleted": int(matched.get("levelsCompleted", 0)),
            "progress": matched.get("progress"),
        }
        cookie_val = f"{SESSION_COOKIE_NAME}={raw_token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_TTL_SEC}"
        return self._send_json(
            200,
            {
                "user": user_payload,
                "created": created,
                "usedDefaultPassword": used_default_password,
            },
            extra_headers=[("Set-Cookie", cookie_val)],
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
        if data_url and (not data_url.startswith("data:image/") or len(data_url) > 420 * 1024):
            return self._send_json(400, {"error": "Invalid or oversized profile image (keep under 300 KB)."})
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
                        u["totalStars"] = int(u.get("totalStars", 0)) + stars
                        # Track best stars per level so replaying a level upgrades rather than farms infinitely
                        stars_map = u.get("levelStars")
                        if not isinstance(stars_map, dict):
                            stars_map = {}
                        lk = str(lvl)
                        stars_map[lk] = max(int(stars_map.get(lk, 0)), stars)
                        u["levelStars"] = stars_map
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
                "leaderboard": ranked[:10],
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

    def _handle_admin_list_notifications(self):
        if not self._require_admin():
            return
        ann_path = DATA_DIR / "announcements.json"
        with LOCK:
            state = read_json(ann_path, {"prevTop3": None, "announcements": []})
            anns = state.get("announcements") if isinstance(state.get("announcements"), list) else []
            capped = anns[-MAX_ANNOUNCEMENTS:]
        return self._send_json(200, {"notifications": list(reversed(capped)), "max": MAX_ANNOUNCEMENTS})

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
        return self._send_json(200, {"ok": True, "notification": entry, "notifications": list(reversed(capped))})

    def _handle_admin_delete_notification(self, raw_id: str):
        if not self._require_admin():
            return
        nid = str(raw_id or "").strip()
        if not nid:
            return self._send_json(400, {"error": "Notification id required"})
        ann_path = DATA_DIR / "announcements.json"
        with LOCK:
            state = read_json(ann_path, {"prevTop3": None, "announcements": []})
            prev_top3 = state.get("prevTop3")
            anns = state.get("announcements") if isinstance(state.get("announcements"), list) else []
            next_anns = [it for it in anns if isinstance(it, dict) and str(it.get("id", "")) != nid]
            if len(next_anns) == len(anns):
                return self._send_json(404, {"error": "Notification not found"})
            write_json_atomic(ann_path, {"prevTop3": prev_top3, "announcements": next_anns})
        return self._send_json(200, {"ok": True, "removed": nid, "notifications": list(reversed(next_anns))})

    def _handle_admin_export(self):
        if not self._require_admin():
            return
        with LOCK:
            users_data = read_json(USERS_PATH, {"users": []})
            cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
        return self._send_json(
            200,
            {
                "exportedAt": int(time.time()),
                "config": cfg,
                "users": users_data.get("users", []),
            },
        )

    def _handle_admin_import(self):
        if not self._require_admin():
            return
        try:
            body = self._read_json_body()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON backup"})

        merged_users = 0
        with LOCK:
            if isinstance(body.get("users"), list):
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
                    if key in by_name:
                        # Non-destructive merge: keep higher stats/levels
                        cur = by_name[key]
                        if cur.get("role") == "admin":
                            continue
                        cur["bestScore"] = max(int(cur.get("bestScore", 0)), int(incoming.get("bestScore", 0)))
                        cur["levelsCompleted"] = max(int(cur.get("levelsCompleted", 0)), int(incoming.get("levelsCompleted", 0)))
                        cur["highestLevel"] = max(int(cur.get("highestLevel", 0)), int(incoming.get("highestLevel", 0)))
                        cur["totalPlays"] = max(int(cur.get("totalPlays", 0)), int(incoming.get("totalPlays", 0)))
                        cur["totalStars"] = max(int(cur.get("totalStars", 0)), int(incoming.get("totalStars", 0)))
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
                    merged_users += 1
                users_data["users"] = existing
                write_json_atomic(USERS_PATH, users_data)

            if isinstance(body.get("config"), dict):
                cfg = read_json(CONFIG_PATH, dict(DEFAULT_CONFIG))
                inc = body["config"]
                if isinstance(inc.get("levels"), list) and inc["levels"]:
                    cfg["levels"] = inc["levels"]
                if "defaultTargetIncrement" in inc:
                    cfg["defaultTargetIncrement"] = max(1, min(25, int(inc["defaultTargetIncrement"])))
                write_json_atomic(CONFIG_PATH, cfg)

        return self._send_json(200, {"ok": True, "mergedUsers": merged_users})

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
                        "currentLevel": int((u.get("progress") or {}).get("level", 1)),
                        "bestScore": int(u.get("bestScore", 0)),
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
        return self._send_json(200, {"ok": True}, extra_headers=[("Set-Cookie", clear_cookie)])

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
        if not raw_name or not data_b64:
            return self._send_json(400, {"error": "filename and dataBase64 are required"})

        if "," in data_b64 and data_b64.startswith("data:"):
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

        target_dir = (AUDIO_DIR / category).resolve()
        target_path = (target_dir / safe_name).resolve()
        if target_dir not in target_path.parents:
            return self._send_json(400, {"error": "Invalid filename"})

        with LOCK:
            target_dir.mkdir(parents=True, exist_ok=True)
            target_path.write_bytes(blob)
            manifest = sync_manifest()

        return self._send_json(
            200,
            {
                "ok": True,
                "file": f"audio/{category}/{safe_name}",
                "audio": manifest,
            },
        )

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
            manifest = sync_manifest()

        return self._send_json(200, {"ok": True, "audio": manifest})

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
    server = ThreadingHTTPServer((host, port), GoonShooterHandler)
    print(f"Goon Shooter server listening on http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.server_close()


if __name__ == "__main__":
    main()
