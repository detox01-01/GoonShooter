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
FACE_PATH = UPLOADS_DIR / "face-sticker.png"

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
            # Include current personal bestScore & saved progress from users.json
            best_score = 0
            progress = None
            users_data = read_json(USERS_PATH, {"users": []})
            for u in users_data.get("users", []):
                if u.get("username", "").casefold() == sess["username"].casefold():
                    best_score = int(u.get("bestScore", 0))
                    progress = u.get("progress")
                    break
            return {
                "username": sess["username"],
                "role": sess.get("role", "player"),
                "bestScore": best_score,
                "progress": progress,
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
        if norm in ("data/users.json", "data/sessions.json", "data", "data/"):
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

        if path == "/api/admin/users":
            return self._handle_admin_list_users()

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
        if path == "/api/player/progress":
            return self._handle_save_progress()
        if path == "/api/player/activity":
            return self._handle_player_activity()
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
            "bestScore": int(matched.get("bestScore", 0)),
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
        if event not in ("start", "level_complete"):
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
                        u["levelsCompleted"] = int(u.get("levelsCompleted", 0)) + 1
                        u["highestLevel"] = max(int(u.get("highestLevel", 0)), lvl)
                        u["lastPlayedAt"] = now_ts
                    write_json_atomic(USERS_PATH, users_data)
                    break

        return self._send_json(200, {"ok": True})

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
