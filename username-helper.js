/**
 * Goon Shooter — Shared Username Validation, Live Counter & Suggestion Helper
 * Instagram-style rules for NEW accounts:
 *   - 3 to 10 characters (live X/10 counter)
 *   - A-Z, a-z, 0-9, and _ only (no spaces or other symbols)
 *   - No leading/trailing _ and no double __
 *   - Case-insensitive uniqueness (display preserves chosen capitalization)
 * Existing players with legacy usernames can still sign in on the main login form.
 */
(() => {
  "use strict";

  const NEW_USERNAME_RE = /^(?!_)(?!.*_$)(?!.*__)[A-Za-z0-9_]{3,10}$/;
  const SUGGEST_WORD1 = ["3AM", "Dark", "Fast", "Wild", "Late", "Pro", "Hot", "Mad", "Raw", "Top", "Sly", "Bad", "Ice", "Big", "Low"];
  const SUGGEST_WORD2 = ["Aim", "Shot", "Zap", "Clap", "Swat", "Hand", "King", "Buzz", "Ace", "Goon", "Hero", "Sniper", "Ninja", "Boss", "Snap"];
  const SUGGEST_SHORT1 = ["3AM", "Pro", "Hot", "Mad", "Raw", "Top", "Sly", "Bad", "Ice", "Big", "Low"];
  const SUGGEST_SHORT2 = ["Aim", "Zap", "Ace", "Shot", "Clap", "Buzz", "Swat"];
  const SUGGEST_FALLBACK = ["Sniper", "Tissue", "Buzz", "Coil", "Flash", "Swat", "Ninja", "Clap", "Shadow", "Killer"];

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function randDigits(n) {
    let s = "";
    for (let i = 0; i < n; i++) s += String(Math.floor(Math.random() * 10));
    return s;
  }

  function generateLocalCandidate(mode = "primary") {
    if (mode === "fallbackA") {
      for (let i = 0; i < 20; i++) {
        const w1 = pick(SUGGEST_SHORT1);
        const w2 = pick(SUGGEST_SHORT2);
        if (w1.length + w2.length <= 7) {
          const cand = `${w1}_${w2}${randDigits(2)}`;
          if (cand.length <= 10 && NEW_USERNAME_RE.test(cand)) return cand;
        }
      }
      return `3AM_Aim${randDigits(2)}`;
    }
    if (mode === "fallbackB") {
      for (let i = 0; i < 20; i++) {
        const w = pick(SUGGEST_FALLBACK);
        const maxD = Math.min(3, 10 - w.length - 1);
        if (maxD >= 2) {
          const cand = `${w}_${randDigits(maxD >= 3 && Math.random() < 0.5 ? 3 : 2)}`;
          if (cand.length <= 10 && NEW_USERNAME_RE.test(cand)) return cand;
        }
      }
      return `Buzz_${randDigits(3)}`;
    }
    for (let i = 0; i < 20; i++) {
      const cand = `${pick(SUGGEST_WORD1)}_${pick(SUGGEST_WORD2)}`;
      if (cand.length <= 10 && NEW_USERNAME_RE.test(cand)) return cand;
    }
    return "3AM_Shot";
  }

  function validateNewUsername(rawName) {
    const name = String(rawName || "").trim();
    if (!name) return { valid: false, empty: true, error: "" };
    if (/\s/.test(name)) return { valid: false, error: "No spaces allowed in username." };
    if (name.length < 3) return { valid: false, error: "Use at least 3 characters (3–10)." };
    if (name.length > 10) return { valid: false, error: "Max 10 characters for new accounts." };
    if (!/^[A-Za-z0-9_]+$/.test(name)) return { valid: false, error: "Only letters, numbers, and _ allowed." };
    if (name.startsWith("_") || name.endsWith("_")) return { valid: false, error: "Cannot start or end with _." };
    if (name.includes("__")) return { valid: false, error: "No double underscores (__) allowed." };
    if (!NEW_USERNAME_RE.test(name)) return { valid: false, error: "Use 3–10 chars: A–Z, 0–9, and _." };
    return { valid: true, username: name };
  }

  function setStatus(el, text, tone) {
    if (!el) return;
    el.textContent = text || "";
    el.className = "nick-status" + (tone ? ` is-${tone}` : "");
  }

  function attach(inputEl, opts = {}) {
    if (!inputEl) return null;
    const counterEl = opts.counterEl || null;
    const statusEl = opts.statusEl || null;
    const shuffleBtn = opts.shuffleBtn || null;
    const strictNew = Boolean(opts.strictNew);
    let checkTimer = null;
    let checkSeq = 0;
    let userEdited = false;

    function updateCounter(val) {
      if (!counterEl) return;
      const len = String(val || "").length;
      counterEl.textContent = `${len}/10`;
      counterEl.classList.toggle("is-over", len > 10);
      counterEl.classList.toggle("is-valid", len >= 3 && len <= 10 && validateNewUsername(val).valid);
    }

    async function runAvailabilityCheck(val) {
      const seq = ++checkSeq;
      const trimmed = String(val || "").trim();
      if (!trimmed) {
        setStatus(statusEl, strictNew ? "3–10 chars: letters, numbers, and _" : "", "");
        return;
      }
      const v = validateNewUsername(trimmed);
      if (!v.valid) {
        if (strictNew) {
          setStatus(statusEl, v.error, "err");
        } else {
          setStatus(statusEl, `${v.error} (Existing players can still sign in.)`, "info");
        }
        return;
      }

      setStatus(statusEl, "Checking availability…", "checking");
      try {
        const resp = await fetch(`/api/auth/check-username?u=${encodeURIComponent(v.username)}`, {
          credentials: "same-origin",
        });
        if (seq !== checkSeq) return;
        const ct = (resp.headers.get("content-type") || "").toLowerCase();
        if (!resp.ok || !ct.includes("application/json")) {
          setStatus(statusEl, "Looks valid! (3–10 chars)", "ok");
          return;
        }
        const data = await resp.json();
        if (seq !== checkSeq) return;
        if (!data.valid) {
          setStatus(statusEl, data.reason || "Invalid username.", strictNew ? "err" : "info");
        } else if (data.available) {
          setStatus(statusEl, "Available!", "ok");
        } else {
          setStatus(
            statusEl,
            strictNew
              ? "Already taken — tap 🎲 for a fresh one."
              : "Already registered — sign in with your password or Google.",
            strictNew ? "err" : "info"
          );
        }
      } catch (_) {
        if (seq !== checkSeq) return;
        setStatus(statusEl, "Looks valid!", "ok");
      }
    }

    function refresh(immediateCheck = false) {
      const val = inputEl.value;
      updateCounter(val);
      if (checkTimer) {
        clearTimeout(checkTimer);
        checkTimer = null;
      }
      if (immediateCheck) {
        runAvailabilityCheck(val);
      } else {
        const trimmed = String(val || "").trim();
        if (!trimmed) {
          checkSeq++;
          setStatus(statusEl, strictNew ? "3–10 chars: letters, numbers, and _" : "", "");
          return;
        }
        const v = validateNewUsername(trimmed);
        if (!v.valid) {
          checkSeq++;
          setStatus(
            statusEl,
            strictNew ? v.error : `${v.error} (Existing players can still sign in.)`,
            strictNew ? "err" : "info"
          );
          return;
        }
        checkTimer = setTimeout(() => runAvailabilityCheck(trimmed), 320);
      }
    }

    function applySuggestion(name, msg = "Available! Tap 🎲 to roll another.") {
      if (!name) return;
      if (checkTimer) {
        clearTimeout(checkTimer);
        checkTimer = null;
      }
      checkSeq++;
      inputEl.value = String(name).slice(0, 10);
      updateCounter(inputEl.value);
      setStatus(statusEl, msg, "ok");
      if (typeof opts.onSuggestion === "function") opts.onSuggestion(inputEl.value);
    }

    async function rollNew(onlyIfEmpty = false) {
      if (onlyIfEmpty && (userEdited || inputEl.value.trim() !== "")) return;
      if (shuffleBtn && !onlyIfEmpty) {
        shuffleBtn.disabled = true;
        shuffleBtn.classList.add("is-rolling");
      }
      let nextName = "";
      try {
        const resp = await fetch("/api/auth/suggest-username", { credentials: "same-origin" });
        const ct = (resp.headers.get("content-type") || "").toLowerCase();
        if (resp.ok && ct.includes("application/json")) {
          const data = await resp.json();
          if (data && data.username) nextName = String(data.username);
        }
      } catch (_) {}
      if (!nextName) nextName = generateLocalCandidate("primary");
      if (shuffleBtn && !onlyIfEmpty) {
        shuffleBtn.disabled = false;
        setTimeout(() => shuffleBtn.classList.remove("is-rolling"), 260);
      }
      if (onlyIfEmpty && (userEdited || inputEl.value.trim() !== "")) return;
      applySuggestion(nextName, onlyIfEmpty ? "Suggested for you — edit or tap 🎲" : "Available! Tap 🎲 to roll another.");
    }

    inputEl.addEventListener("input", () => {
      userEdited = true;
      refresh(false);
    });

    if (shuffleBtn) {
      shuffleBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        userEdited = true;
        rollNew(false);
      });
    }

    updateCounter(inputEl.value);
    if (opts.autoFill && inputEl.value.trim() === "") {
      rollNew(true);
    } else if (inputEl.value.trim() !== "") {
      refresh(false);
    } else if (strictNew) {
      setStatus(statusEl, "3–10 chars: letters, numbers, and _", "");
    }

    return {
      refresh,
      rollNew,
      applySuggestion,
      clearStatus: () => setStatus(statusEl, "", ""),
      validate: () => validateNewUsername(inputEl.value),
    };
  }

  window.GoonUsername = {
    NEW_USERNAME_RE,
    validateNewUsername,
    generateLocalCandidate,
    attach,
  };
})();
