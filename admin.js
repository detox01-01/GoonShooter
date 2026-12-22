/**
 * Admin Panel & WhatsApp-Style Face Sticker Cutout Editor for Goon Shooter.
 * Communicates with server.py using HttpOnly session cookies + JSON flat files.
 */
(() => {
  "use strict";

  const CAT_HINTS = {
    buzz: "buzz1.mp3 always plays first at game start with its exact spike timing. Add more for random flybys.",
    hit: "Random clip played on every successful hit (non-repeating shuffle).",
    miss: "Random clip played whenever you miss 2 or 3 mosquitoes in a row.",
    shoot: "Random clip played every time you shoot. Falls back to pop/pew if empty.",
  };

  // DOM (Admin panel is opened secretly via 3 taps on the tissue box!)
  const adminModal = document.getElementById("adminModal");
  const adminCloseBtn = document.getElementById("adminCloseBtn");
  const loginForm = document.getElementById("loginForm");
  const loginUsername = document.getElementById("loginUsername");
  const loginPassword = document.getElementById("loginPassword");
  const loginError = document.getElementById("loginError");
  const adminDashboard = document.getElementById("adminDashboard");
  const adminFeedback = document.getElementById("adminFeedback");
  const staticModeBanner = document.getElementById("staticModeBanner");

  const tabBtns = Array.from(document.querySelectorAll(".tab-btn"));
  const tabPanes = {
    levels: document.getElementById("tabLevels"),
    audio: document.getElementById("tabAudio"),
    face: document.getElementById("tabFace"),
    users: document.getElementById("tabUsers"),
    feedback: document.getElementById("tabFeedback"),
    notify: document.getElementById("tabNotify"),
    cheats: document.getElementById("tabCheats"),
    account: document.getElementById("tabAccount"),
  };

  // Admin Custom Notifications Tab DOM
  const adminNotifyForm = document.getElementById("adminNotifyForm");
  const adminNotifyInput = document.getElementById("adminNotifyInput");
  const adminNotifyCount = document.getElementById("adminNotifyCount");
  const adminNotifySendBtn = document.getElementById("adminNotifySendBtn");
  const adminNotifyRefreshBtn = document.getElementById("adminNotifyRefreshBtn");
  const adminNotifyList = document.getElementById("adminNotifyList");
  let cachedAdminNotifs = [];

  // Player Feedback Tab DOM
  const adminFbCountBadge = document.getElementById("adminFbCountBadge");
  const adminFbTotalVal = document.getElementById("adminFbTotalVal");
  const adminFbRefreshBtn = document.getElementById("adminFbRefreshBtn");
  const adminFbList = document.getElementById("adminFbList");
  let cachedFeedbacks = [];

  // Admin Cheats Tab DOM
  const cheatCodeInput = document.getElementById("cheatCodeInput");
  const cheatRunBtn = document.getElementById("cheatRunBtn");
  const cheatLevelInput = document.getElementById("cheatLevelInput");
  const cheatJumpBtn = document.getElementById("cheatJumpBtn");
  const cheatBossBtn = document.getElementById("cheatBossBtn");
  const cheatWinBtn = document.getElementById("cheatWinBtn");
  const cheatCutBtn = document.getElementById("cheatCutBtn");
  const cheatAmmoBtn = document.getElementById("cheatAmmoBtn");
  const cheatGodBtn = document.getElementById("cheatGodBtn");
  const cheatSlowBtn = document.getElementById("cheatSlowBtn");
  const cheatInfPowersBtn = document.getElementById("cheatInfPowersBtn");
  const cheatThemeBtns = Array.from(document.querySelectorAll(".cheat-theme-btn"));

  // Users Tab DOM
  const usersTotalVal = document.getElementById("usersTotalVal");
  const usersPlaysTodayVal = document.getElementById("usersPlaysTodayVal");
  const usersLevelsDoneVal = document.getElementById("usersLevelsDoneVal");
  const usersSearchInput = document.getElementById("usersSearchInput");
  const usersRefreshBtn = document.getElementById("usersRefreshBtn");
  const usersList = document.getElementById("usersList");
  let cachedUsers = [];
  let cachedToday = "";

  // Levels DOM (built-in 30-level campaign target tuner)
  const levelsList = document.getElementById("levelsList");
  const saveLevelsBtn = document.getElementById("saveLevelsBtn");

  // Audio DOM
  const catBtns = Array.from(document.querySelectorAll(".cat-btn"));
  const audioCatHint = document.getElementById("audioCatHint");
  const adminAudioFile = document.getElementById("adminAudioFile");
  const adminAudioUploadBtn = document.getElementById("adminAudioUploadBtn");
  const adminAudioList = document.getElementById("adminAudioList");
  const adminAudioPreview = document.getElementById("adminAudioPreview");

  // Face Sticker DOM
  const stickerCanvas = document.getElementById("stickerCanvas");
  const sctx = stickerCanvas.getContext("2d");
  const faceFileInput = document.getElementById("faceFileInput");
  const facePickBtn = document.getElementById("facePickBtn");
  const faceAutoCutBtn = document.getElementById("faceAutoCutBtn");
  const faceZoomInput = document.getElementById("faceZoomInput");
  const faceZoomVal = document.getElementById("faceZoomVal");
  const faceRotInput = document.getElementById("faceRotInput");
  const faceRotVal = document.getElementById("faceRotVal");
  const faceShapeSelect = document.getElementById("faceShapeSelect");
  const bgTolInput = document.getElementById("bgTolInput");
  const bgTolVal = document.getElementById("bgTolVal");
  const borderInput = document.getElementById("borderInput");
  const borderVal = document.getElementById("borderVal");
  const gameFaceScaleInput = document.getElementById("gameFaceScaleInput");
  const gameFaceScaleVal = document.getElementById("gameFaceScaleVal");
  const saveFaceBtn = document.getElementById("saveFaceBtn");
  const resetFaceBtn = document.getElementById("resetFaceBtn");

  // Account DOM
  const passwordForm = document.getElementById("passwordForm");
  const currentPwInput = document.getElementById("currentPwInput");
  const newPwInput = document.getElementById("newPwInput");
  const exportBackupBtn = document.getElementById("exportBackupBtn");
  const importBackupBtn = document.getElementById("importBackupBtn");
  const importBackupFile = document.getElementById("importBackupFile");
  const logoutBtn = document.getElementById("logoutBtn");

  // State
  let currentUser = null;
  let currentConfig = null;
  let currentAudio = { buzz: [], hit: [], miss: [], shoot: [] };
  let activeCat = "buzz";
  let draftLevels = [];

  // Sticker Editor State
  let sourceImg = null;
  let cutoutCanvas = null; // Image after optional background flood-fill removal
  let stPanX = 0;
  let stPanY = 0;
  let stZoom = 1.0;
  let stRot = 0;
  let stDragging = false;
  let stDragStartX = 0;
  let stDragStartY = 0;
  let stBasePanX = 0;
  let stBasePanY = 0;

  function setFeedback(msg, isError = false) {
    adminFeedback.textContent = msg || "";
    adminFeedback.classList.toggle("err", Boolean(isError));
  }

  async function api(url, opts = {}) {
    if (window.GoonAPI?.request) {
      const data = await window.GoonAPI.request(url, opts);
      if (staticModeBanner) {
        staticModeBanner.hidden = !window.GoonAPI.isStaticMode();
      }
      return data;
    }
    const resp = await fetch(url, {
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...(opts.headers || {}),
      },
      ...opts,
    });
    let data = {};
    try {
      data = await resp.json();
    } catch (_) {}
    if (!resp.ok) {
      throw new Error(data.error || `Request failed (${resp.status})`);
    }
    return data;
  }

  // ---------------------------------------------------------
  // Modal open/close & auth flow
  // ---------------------------------------------------------
  function renderAuthView() {
    const loggedInAdmin = Boolean(currentUser && currentUser.role === "admin");
    loginForm.hidden = loggedInAdmin;
    adminDashboard.hidden = !loggedInAdmin;
  }

  let modalOpenedAtMs = 0;
  let backdropPointerDown = false;

  async function openModal() {
    modalOpenedAtMs = performance.now();
    backdropPointerDown = false;
    adminModal.hidden = false;
    setFeedback("");
    loginError.textContent = "";

    try {
      const me = await api("/api/auth/me", { method: "GET" });
      currentUser = me.user && me.user.role === "admin" ? me.user : null;
    } catch (_) {
      currentUser = null;
    }

    renderAuthView();
    if (currentUser) {
      await loadAdminData();
    } else {
      loginPassword.focus();
    }
  }

  async function loadAdminData() {
    try {
      const data = await api("/api/config", { method: "GET" });
      currentConfig = data.config;
      currentAudio = data.audio || { buzz: [], hit: [], miss: [], shoot: [] };
      const gl = window.GoonLevels;
      const savedLevels = Array.isArray(currentConfig.levels) ? currentConfig.levels : [];
      draftLevels = Array.from({ length: 30 }, (_, idx) => {
        const n = idx + 1;
        const bp = gl?.getLevelBlueprint ? gl.getLevelBlueprint(n, savedLevels, currentConfig.defaultTargetIncrement || 2) : null;
        return {
          level: n,
          target: bp ? bp.target : (Number((savedLevels[idx] || {}).target) || 5 + idx),
          themeIcon: bp?.theme?.icon || "🎯",
          label: bp?.boss ? `${bp.theme.icon} ${bp.bossName || bp.name || "BOSS"}` : `${bp?.theme?.icon || ""} ${bp?.name || bp?.theme?.name || ""}`.trim(),
        };
      });
      gameFaceScaleInput.value = String(currentConfig.faceScale || 1.05);
      gameFaceScaleVal.textContent = `${Number(gameFaceScaleInput.value).toFixed(2)}×`;

      renderLevels();
      renderAudioList();
      await loadFeedbacks(true);

      // Load existing sticker into preview if no new photo picked yet
      if (!sourceImg && currentConfig.faceSticker) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          sctx.clearRect(0, 0, stickerCanvas.width, stickerCanvas.height);
          sctx.drawImage(img, 0, 0, stickerCanvas.width, stickerCanvas.height);
        };
        img.src = currentConfig.faceSticker.startsWith("data:")
          ? currentConfig.faceSticker
          : `${currentConfig.faceSticker}?v=${currentConfig.faceVersion || Date.now()}`;
      } else {
        renderStickerEditor();
      }
    } catch (err) {
      setFeedback(`Server not reachable: ${err.message}. Start server.py!`, true);
    }
  }

  function closeModal() {
    adminModal.hidden = true;
    adminAudioPreview.pause();
  }

  loginForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    loginError.textContent = "";
    try {
      const res = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          username: loginUsername.value.trim(),
          password: loginPassword.value,
          requireAdmin: true,
        }),
      });
      currentUser = res.user;
      loginPassword.value = "";
      renderAuthView();
      window.GoonGame?.setCurrentUser?.(res.user);
      await loadAdminData();
      setFeedback("Signed in as admin.");
    } catch (err) {
      loginError.textContent = err.message;
    }
  });

  logoutBtn.addEventListener("click", async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch (_) {}
    currentUser = null;
    renderAuthView();
    setFeedback("");
    window.GoonGame?.setCurrentUser?.(null);
  });

  passwordForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      await api("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: currentPwInput.value,
          newPassword: newPwInput.value,
        }),
      });
      currentPwInput.value = "";
      newPwInput.value = "";
      setFeedback("Password updated & hashed securely!");
    } catch (err) {
      setFeedback(err.message, true);
    }
  });

  exportBackupBtn?.addEventListener("click", async () => {
    try {
      const data = await api("/api/admin/export", { method: "GET" });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `goon-shooter-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback(`Exported backup (${(data.users || []).length} user(s))!`);
    } catch (err) {
      setFeedback(err.message, true);
    }
  });

  importBackupBtn?.addEventListener("click", () => importBackupFile?.click());
  importBackupFile?.addEventListener("change", async () => {
    const file = importBackupFile.files && importBackupFile.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await api("/api/admin/import", {
        method: "POST",
        body: JSON.stringify(parsed),
      });
      setFeedback(`Merged ${res.mergedUsers || 0} user record(s) safely!`);
      await loadAdminData();
    } catch (err) {
      setFeedback(`Import failed: ${err.message}`, true);
    } finally {
      importBackupFile.value = "";
    }
  });

  adminCloseBtn.addEventListener("click", closeModal);
  adminModal.addEventListener("pointerdown", (ev) => {
    backdropPointerDown = ev.target === adminModal;
  });
  adminModal.addEventListener("click", (ev) => {
    // Prevent mobile ghost-click / same-tap pass-through from closing modal immediately
    if (performance.now() - modalOpenedAtMs < 450) return;
    if (ev.target === adminModal && backdropPointerDown) closeModal();
    backdropPointerDown = false;
  });

  function openCheatsTab() {
    openModal().then(() => {
      const btn = tabBtns.find((b) => b.dataset.tab === "cheats");
      if (btn) btn.click();
    });
  }

  window.GoonAdmin = {
    openModal,
    closeModal,
    openCheatsTab,
  };

  // Tab switching
  tabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.tab;
      tabBtns.forEach((b) => b.classList.toggle("active", b === btn));
      Object.entries(tabPanes).forEach(([k, pane]) => {
        pane.hidden = k !== key;
        pane.classList.toggle("active", k === key);
      });
      setFeedback("");
      if (key === "face" && sourceImg) renderStickerEditor();
      if (key === "users") loadUsersActivity();
      if (key === "feedback") loadFeedbacks(false);
      if (key === "notify") loadAdminNotifications(false);
      if (key === "cheats") syncCheatButtons();
    });
  });

  // ---------------------------------------------------------
  // Admin-Only Cheat Codes Tab
  // ---------------------------------------------------------
  function syncCheatButtons() {
    const st = window.GoonGame?.getAdminCheatState?.() || {};
    cheatCutBtn?.classList.toggle("is-on", Boolean(st.powerCutOverride));
    cheatAmmoBtn?.classList.toggle("is-on", Boolean(st.infiniteAmmo));
    cheatGodBtn?.classList.toggle("is-on", Boolean(st.godMode));
    cheatSlowBtn?.classList.toggle("is-on", Boolean(st.slowMo));
    cheatInfPowersBtn?.classList.toggle("is-on", Boolean(st.infinitePowers));
    const th = Number(st.themeOverride) || 0;
    cheatThemeBtns.forEach((b) => b.classList.toggle("is-on", Number(b.dataset.theme) === th));
  }

  function runCheat(cmd) {
    const res = window.GoonGame?.execAdminCheat?.(cmd);
    if (!res || !res.ok) {
      setFeedback((res && res.error) || "Cheat unavailable (admin only).", true);
      return;
    }
    setFeedback(res.message || `Executed: ${cmd}`);
    syncCheatButtons();
  }

  cheatRunBtn?.addEventListener("click", () => {
    const raw = (cheatCodeInput?.value || "").trim();
    if (!raw) return;
    runCheat(raw);
    cheatCodeInput.value = "";
  });
  cheatCodeInput?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      cheatRunBtn?.click();
    }
  });
  cheatJumpBtn?.addEventListener("click", () => {
    const n = Math.max(1, Math.min(30, Number(cheatLevelInput?.value) || 1));
    runCheat(`LVL ${n}`);
    closeModal();
  });
  cheatBossBtn?.addEventListener("click", () => {
    runCheat("BOSS");
    closeModal();
  });
  cheatWinBtn?.addEventListener("click", () => {
    runCheat("WIN");
    closeModal();
  });
  cheatCutBtn?.addEventListener("click", () => runCheat("CUT"));
  cheatAmmoBtn?.addEventListener("click", () => runCheat("AMMO"));
  cheatGodBtn?.addEventListener("click", () => runCheat("GOD"));
  cheatSlowBtn?.addEventListener("click", () => runCheat("SLOW"));
  cheatInfPowersBtn?.addEventListener("click", () => runCheat("POWERS"));
  cheatThemeBtns.forEach((btn) => {
    btn.addEventListener("click", () => runCheat(`THEME ${btn.dataset.theme || "0"}`));
  });

  // ---------------------------------------------------------
  // Users & Activity Tab
  // ---------------------------------------------------------
  function formatTime(unixSec) {
    if (!unixSec) return "Never";
    try {
      return new Date(unixSec * 1000).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch (_) {
      return String(unixSec);
    }
  }

  function renderUsers() {
    if (!usersList) return;
    const q = (usersSearchInput?.value || "").trim().toLowerCase();
    const filtered = cachedUsers.filter((u) => !q || String(u.username || "").toLowerCase().includes(q));
    usersList.innerHTML = "";

    if (filtered.length === 0) {
      const empty = document.createElement("p");
      empty.className = "admin-desc small";
      empty.textContent = q ? "No matching nicknames." : "No users recorded yet.";
      usersList.appendChild(empty);
      return;
    }

    for (const u of filtered) {
      const card = document.createElement("div");
      card.className = "user-card";

      const head = document.createElement("div");
      head.className = "user-card-head";
      const nick = document.createElement("span");
      nick.className = "user-nick";
      nick.textContent = u.username; // safe textContent for arbitrary slang/characters
      const roleWrap = document.createElement("div");
      roleWrap.className = "audio-item-actions";
      const role = document.createElement("span");
      role.className = `role-pill${u.role === "admin" ? " admin" : ""}`;
      role.textContent = u.role === "admin" ? "ADMIN" : "PLAYER";
      roleWrap.appendChild(role);

      if (u.role !== "admin") {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ink-btn mini-btn";
        delBtn.textContent = "Remove";
        delBtn.title = `Remove player ${u.username}`;
        delBtn.addEventListener("click", async () => {
          if (!window.confirm(`Remove player "${u.username}" and their saved progress?`)) return;
          try {
            await api(`/api/admin/users/${encodeURIComponent(u.username)}`, { method: "DELETE" });
            try {
              localStorage.removeItem(`gs_progress_v1_${u.username.toLowerCase()}`);
            } catch (_) {}
            window.GoonGame?.onPlayerDeleted?.(u.username);
            setFeedback(`Removed player "${u.username}".`);
            await loadUsersActivity();
          } catch (err) {
            setFeedback(err.message, true);
          }
        });
        roleWrap.appendChild(delBtn);
      }

      head.appendChild(nick);
      head.appendChild(roleWrap);
      card.appendChild(head);

      const grid = document.createElement("div");
      grid.className = "user-stats-grid";
      const stats = [
        ["Today", `${u.playsToday}×`],
        ["Total Plays", String(u.totalPlays)],
        ["Lvls Done", String(u.levelsCompleted)],
        ["Best", String(u.bestScore)],
      ];
      for (const [k, v] of stats) {
        const box = document.createElement("div");
        box.className = "u-stat";
        const ke = document.createElement("span");
        ke.className = "u-stat-k";
        ke.textContent = k;
        const ve = document.createElement("span");
        ve.className = "u-stat-v";
        ve.textContent = v;
        box.appendChild(ke);
        box.appendChild(ve);
        grid.appendChild(box);
      }
      card.appendChild(grid);

      const meta = document.createElement("div");
      meta.className = "user-meta";
      const loginInfo = document.createElement("span");
      loginInfo.textContent = `Last login: ${formatTime(u.lastLoginAt)} (${u.loginCount}×)`;
      meta.appendChild(loginInfo);
      if (u.highestLevel > 0) {
        const hiInfo = document.createElement("span");
        hiInfo.textContent = `Highest cleared: Lvl ${u.highestLevel}`;
        meta.appendChild(hiInfo);
      }
      if (u.currentLevel && u.currentLevel > 1) {
        const curInfo = document.createElement("span");
        curInfo.textContent = `Saved at: Lvl ${u.currentLevel}`;
        meta.appendChild(curInfo);
      }
      if (u.lastPlayedAt) {
        const lp = document.createElement("span");
        lp.textContent = `Last played: ${formatTime(u.lastPlayedAt)}`;
        meta.appendChild(lp);
      }
      card.appendChild(meta);

      // Recent daily play counts
      const pbd = u.playsByDay && typeof u.playsByDay === "object" ? u.playsByDay : {};
      const dayKeys = Object.keys(pbd).sort().reverse().slice(0, 7);
      if (dayKeys.length > 0) {
        const chips = document.createElement("div");
        chips.className = "day-chips";
        for (const day of dayKeys) {
          const chip = document.createElement("span");
          chip.className = "day-chip";
          chip.textContent = `${day === cachedToday ? "Today" : day}: ${pbd[day]} play${pbd[day] === 1 ? "" : "s"}`;
          chips.appendChild(chip);
        }
        card.appendChild(chips);
      }

      usersList.appendChild(card);
    }
  }

  async function loadUsersActivity() {
    try {
      const data = await api("/api/admin/users", { method: "GET" });
      cachedUsers = data.users || [];
      cachedToday = data.today || "";
      if (usersTotalVal) usersTotalVal.textContent = String(data.summary?.totalUsers ?? cachedUsers.length);
      if (usersPlaysTodayVal) usersPlaysTodayVal.textContent = String(data.summary?.playsTodayTotal ?? 0);
      if (usersLevelsDoneVal) usersLevelsDoneVal.textContent = String(data.summary?.levelsCompletedTotal ?? 0);
      renderUsers();
    } catch (err) {
      setFeedback(`Could not load users: ${err.message}`, true);
    }
  }

  usersSearchInput?.addEventListener("input", renderUsers);
  usersRefreshBtn?.addEventListener("click", loadUsersActivity);

  // ---------------------------------------------------------
  // Player Feedback & Bug Reports Tab
  // ---------------------------------------------------------
  function updateFeedbackBadge(count) {
    const n = Math.max(0, Number(count) || 0);
    if (adminFbTotalVal) adminFbTotalVal.textContent = String(n);
    if (adminFbCountBadge) {
      adminFbCountBadge.textContent = String(n > 99 ? "99+" : n);
      adminFbCountBadge.hidden = n <= 0;
    }
  }

  function renderFeedbacks() {
    if (!adminFbList) return;
    adminFbList.innerHTML = "";
    updateFeedbackBadge(cachedFeedbacks.length);

    if (!cachedFeedbacks.length) {
      const empty = document.createElement("p");
      empty.className = "admin-desc small";
      empty.textContent = "No player feedback yet.";
      adminFbList.appendChild(empty);
      return;
    }

    const catLabels = { bug: "🐞 Bug", idea: "💡 Idea", message: "💬 Msg" };
    for (const fb of cachedFeedbacks) {
      const card = document.createElement("div");
      card.className = "fb-admin-card";

      const head = document.createElement("div");
      head.className = "fb-admin-head";

      const who = document.createElement("div");
      who.className = "fb-admin-who";

      const cat = document.createElement("span");
      const safeCat = ["bug", "idea", "message"].includes(fb.category) ? fb.category : "message";
      cat.className = `fb-type-pill ${safeCat}`;
      cat.textContent = catLabels[safeCat];

      const nick = document.createElement("span");
      nick.className = "user-nick";
      nick.textContent = fb.username || "Player";

      who.appendChild(cat);
      who.appendChild(nick);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "ink-btn mini-btn";
      delBtn.textContent = "Delete";
      delBtn.title = "Delete this feedback";
      delBtn.addEventListener("click", async () => {
        if (!window.confirm(`Delete feedback from "${fb.username || "Player"}"?`)) return;
        try {
          await api(`/api/admin/feedbacks/${encodeURIComponent(fb.id)}`, { method: "DELETE" });
          cachedFeedbacks = cachedFeedbacks.filter((item) => item && item.id !== fb.id);
          renderFeedbacks();
          setFeedback("Feedback deleted.");
        } catch (err) {
          setFeedback(err.message, true);
        }
      });

      head.appendChild(who);
      head.appendChild(delBtn);

      const msg = document.createElement("p");
      msg.className = "fb-admin-msg";
      msg.textContent = fb.message || "";

      const meta = document.createElement("span");
      meta.className = "fb-admin-meta";
      meta.textContent = `${formatTime(fb.at)} • Level ${Number(fb.level) || 1}`;

      card.appendChild(head);
      card.appendChild(msg);
      card.appendChild(meta);
      adminFbList.appendChild(card);
    }
  }

  async function loadFeedbacks(silent = false) {
    try {
      const data = await api("/api/admin/feedbacks", { method: "GET" });
      cachedFeedbacks = Array.isArray(data.feedbacks) ? data.feedbacks : [];
      renderFeedbacks();
    } catch (err) {
      if (!silent) setFeedback(`Could not load feedback: ${err.message}`, true);
    }
  }

  adminFbRefreshBtn?.addEventListener("click", () => loadFeedbacks(false));

  // ---------------------------------------------------------
  // Admin Custom Notifications / Announcements Tab
  // ---------------------------------------------------------
  function renderAdminNotifications() {
    if (!adminNotifyList) return;
    adminNotifyList.innerHTML = "";
    if (!cachedAdminNotifs.length) {
      const empty = document.createElement("p");
      empty.className = "admin-desc small";
      empty.textContent = "No active notifications right now.";
      adminNotifyList.appendChild(empty);
      return;
    }
    for (const n of cachedAdminNotifs) {
      const card = document.createElement("div");
      card.className = `fb-admin-card${n.type === "admin" ? " is-admin-ann" : ""}`;

      const head = document.createElement("div");
      head.className = "fb-admin-head";

      const who = document.createElement("div");
      who.className = "fb-admin-who";

      const tag = document.createElement("span");
      tag.className = `fb-type-pill ${n.type === "admin" ? "admin-ann" : "idea"}`;
      tag.textContent = n.type === "admin" ? "📢 Admin" : `🏆 #${n.rank || 1}`;
      who.appendChild(tag);

      const tm = document.createElement("span");
      tm.className = "fb-admin-meta";
      tm.textContent = formatTime(n.at);
      who.appendChild(tm);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "ink-btn mini-btn";
      delBtn.textContent = "Delete";
      delBtn.title = "Remove this notification for everyone";
      delBtn.addEventListener("click", async () => {
        if (!window.confirm("Delete this notification for all players?")) return;
        try {
          const res = await api(`/api/admin/notifications/${encodeURIComponent(n.id)}`, { method: "DELETE" });
          cachedAdminNotifs = Array.isArray(res.notifications)
            ? res.notifications
            : cachedAdminNotifs.filter((x) => x && x.id !== n.id);
          renderAdminNotifications();
          window.GoonGame?.refreshAnnouncements?.();
          setFeedback("Notification deleted.");
        } catch (err) {
          setFeedback(err.message, true);
        }
      });

      head.appendChild(who);
      head.appendChild(delBtn);

      const msg = document.createElement("p");
      msg.className = "fb-admin-msg";
      msg.textContent = n.message || "";

      card.appendChild(head);
      card.appendChild(msg);
      adminNotifyList.appendChild(card);
    }
  }

  async function loadAdminNotifications(silent = false) {
    try {
      const data = await api("/api/admin/notifications", { method: "GET" });
      cachedAdminNotifs = Array.isArray(data.notifications) ? data.notifications : [];
      renderAdminNotifications();
    } catch (err) {
      if (!silent) setFeedback(`Could not load notifications: ${err.message}`, true);
    }
  }

  adminNotifyInput?.addEventListener("input", () => {
    const len = (adminNotifyInput.value || "").length;
    if (adminNotifyCount) adminNotifyCount.textContent = `${len} / 280`;
  });
  adminNotifyRefreshBtn?.addEventListener("click", () => loadAdminNotifications(false));
  adminNotifyForm?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!adminNotifyInput) return;
    const message = adminNotifyInput.value.trim();
    if (!message) {
      setFeedback("Please write an announcement message first.", true);
      adminNotifyInput.focus();
      return;
    }
    if (adminNotifySendBtn) {
      adminNotifySendBtn.disabled = true;
      adminNotifySendBtn.textContent = "Sending...";
    }
    try {
      const res = await api("/api/admin/notifications", {
        method: "POST",
        body: JSON.stringify({ message }),
      });
      adminNotifyInput.value = "";
      if (adminNotifyCount) adminNotifyCount.textContent = "0 / 280";
      cachedAdminNotifs = Array.isArray(res.notifications) ? res.notifications : cachedAdminNotifs;
      renderAdminNotifications();
      window.GoonGame?.refreshAnnouncements?.();
      setFeedback("📢 Announcement sent to all players!");
    } catch (err) {
      setFeedback(err.message, true);
    } finally {
      if (adminNotifySendBtn) {
        adminNotifySendBtn.disabled = false;
        adminNotifySendBtn.textContent = "📢 Send Notification to All Players";
      }
    }
  });

  // ---------------------------------------------------------
  // Levels Target Tuner (30 Built-In Levels — no add/remove clutter)
  // ---------------------------------------------------------
  function renderLevels() {
    levelsList.innerHTML = "";
    draftLevels.forEach((lvlObj, idx) => {
      const row = document.createElement("div");
      row.className = "level-row";

      const tag = document.createElement("span");
      tag.className = "lvl-tag";
      tag.textContent = `L${idx + 1}`;
      tag.title = lvlObj.label || `Level ${idx + 1}`;

      const input = document.createElement("input");
      input.type = "number";
      input.min = "1";
      input.max = "200";
      input.value = String(lvlObj.target);
      input.addEventListener("input", () => {
        draftLevels[idx].target = Math.max(1, Math.min(200, Number(input.value) || 1));
      });

      const hint = document.createElement("span");
      hint.className = "hint";
      hint.textContent = lvlObj.label ? `${lvlObj.label}` : "hits";

      row.appendChild(tag);
      row.appendChild(input);
      row.appendChild(hint);
      levelsList.appendChild(row);
    });
  }

  saveLevelsBtn.addEventListener("click", async () => {
    try {
      const res = await api("/api/config", {
        method: "PUT",
        body: JSON.stringify({
          levels: draftLevels.map((l, idx) => ({ level: idx + 1, target: Math.max(1, Number(l.target) || 5) })),
          defaultTargetIncrement: Number(currentConfig?.defaultTargetIncrement) || 2,
        }),
      });
      currentConfig = res.config;
      window.GoonGame?.applyConfig?.(currentConfig);
      setFeedback("All 30 level targets saved & applied!");
    } catch (err) {
      setFeedback(err.message, true);
    }
  });

  // ---------------------------------------------------------
  // Audio Manager (Buzz / Hit / Miss / Shoot)
  // ---------------------------------------------------------
  catBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeCat = btn.dataset.cat;
      catBtns.forEach((b) => b.classList.toggle("active", b === btn));
      audioCatHint.textContent = CAT_HINTS[activeCat] || "";
      renderAudioList();
    });
  });

  function renderAudioList() {
    const list = currentAudio[activeCat] || [];
    adminAudioList.innerHTML = "";
    if (list.length === 0) {
      const empty = document.createElement("p");
      empty.className = "admin-desc small";
      empty.textContent = `No custom files in audio/${activeCat}/ yet (uses built-in sound).`;
      adminAudioList.appendChild(empty);
      return;
    }

    list.forEach((relPath) => {
      const name = relPath.split("/").pop();
      const row = document.createElement("div");
      row.className = "audio-item";

      const nameEl = document.createElement("span");
      nameEl.className = "audio-name";
      nameEl.textContent = name;
      nameEl.title = relPath;
      row.appendChild(nameEl);

      if (activeCat === "buzz" && name.toLowerCase() === "buzz1.mp3") {
        const badge = document.createElement("span");
        badge.className = "badge-first";
        badge.textContent = "FIRST";
        row.appendChild(badge);
      }

      const actions = document.createElement("div");
      actions.className = "audio-item-actions";

      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "ink-btn icon-btn";
      playBtn.textContent = "▶";
      playBtn.title = "Preview";
      playBtn.addEventListener("click", async () => {
        if (relPath.startsWith("local://") && window.GoonAPI?.getLocalAudioClipMap) {
          const clipMap = await window.GoonAPI.getLocalAudioClipMap();
          if (clipMap[relPath]) adminAudioPreview.src = clipMap[relPath];
        } else {
          adminAudioPreview.src = `${relPath}?v=${Date.now()}`;
        }
        adminAudioPreview.play().catch(() => {});
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "ink-btn mini-btn";
      delBtn.textContent = "×";
      delBtn.title = "Delete audio";
      delBtn.addEventListener("click", async () => {
        try {
          const res = await api(`/api/audio/${activeCat}/${encodeURIComponent(name)}`, { method: "DELETE" });
          currentAudio = {
            buzz: res.audio.buzz || [],
            hit: res.audio.hit || [],
            miss: res.audio.miss || [],
            shoot: res.audio.shoot || [],
          };
          renderAudioList();
          await window.GoonGame?.reloadAudio?.();
          setFeedback(`Deleted ${name}`);
        } catch (err) {
          setFeedback(err.message, true);
        }
      });

      actions.appendChild(playBtn);
      actions.appendChild(delBtn);
      row.appendChild(actions);
      adminAudioList.appendChild(row);
    });
  }

  adminAudioUploadBtn.addEventListener("click", () => adminAudioFile.click());

  adminAudioFile.addEventListener("change", async () => {
    const files = Array.from(adminAudioFile.files || []);
    if (!files.length) return;
    setFeedback(`Uploading ${files.length} audio file(s)…`);

    let uploaded = 0;
    try {
      for (const file of files) {
        const b64 = await fileToBase64(file);
        const res = await api(`/api/audio/${activeCat}`, {
          method: "POST",
          body: JSON.stringify({
            filename: file.name,
            dataBase64: b64,
          }),
        });
        currentAudio = {
          buzz: res.audio.buzz || [],
          hit: res.audio.hit || [],
          miss: res.audio.miss || [],
          shoot: res.audio.shoot || [],
        };
        uploaded += 1;
      }
      renderAudioList();
      await window.GoonGame?.reloadAudio?.();
      setFeedback(`Uploaded ${uploaded} clip(s) to audio/${activeCat}/!`);
    } catch (err) {
      setFeedback(err.message, true);
    } finally {
      adminAudioFile.value = "";
    }
  });

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read file"));
      reader.readAsDataURL(file);
    });
  }

  // ---------------------------------------------------------
  // WhatsApp-Style Face Sticker Cutout Editor
  // ---------------------------------------------------------
  function buildCutoutFromSource(tolerance) {
    if (!sourceImg) return null;
    const maxDim = 420;
    const scale = Math.min(1, maxDim / Math.max(sourceImg.width, sourceImg.height));
    const w = Math.max(1, Math.round(sourceImg.width * scale));
    const h = Math.max(1, Math.round(sourceImg.height * scale));

    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const cx = c.getContext("2d", { willReadFrequently: true });
    cx.drawImage(sourceImg, 0, 0, w, h);

    if (tolerance <= 0) return c;

    // Smart edge flood-fill background removal (samples 4 corners)
    const imgData = cx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const visited = new Uint8Array(w * h);

    const sampleColor = (px, py) => {
      const idx = (py * w + px) * 4;
      return [data[idx], data[idx + 1], data[idx + 2]];
    };

    const seeds = [
      [0, 0],
      [w - 1, 0],
      [0, h - 1],
      [w - 1, h - 1],
    ];
    const refColors = seeds.map(([sx, sy]) => sampleColor(sx, sy));
    const tolSq = tolerance * tolerance * 3;

    const matchesBg = (idx) => {
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      for (const [rr, rg, rb] of refColors) {
        const dr = r - rr;
        const dg = g - rg;
        const db = b - rb;
        if (dr * dr + dg * dg + db * db <= tolSq) return true;
      }
      return false;
    };

    const stack = seeds.map(([sx, sy]) => sy * w + sx);
    while (stack.length > 0) {
      const p = stack.pop();
      if (visited[p]) continue;
      visited[p] = 1;
      const idx = p * 4;
      if (!matchesBg(idx)) continue;

      data[idx + 3] = 0; // transparent
      const px = p % w;
      const py = (p - px) / w;
      if (px > 0) stack.push(p - 1);
      if (px < w - 1) stack.push(p + 1);
      if (py > 0) stack.push(p - w);
      if (py < h - 1) stack.push(p + w);
    }

    // Soften 1px fringe around removed pixels for cleaner sticker cutout edges
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        const idx = p * 4;
        if (data[idx + 3] === 0) continue;
        const nZero =
          (data[(p - 1) * 4 + 3] === 0 ? 1 : 0) +
          (data[(p + 1) * 4 + 3] === 0 ? 1 : 0) +
          (data[(p - w) * 4 + 3] === 0 ? 1 : 0) +
          (data[(p + w) * 4 + 3] === 0 ? 1 : 0);
        if (nZero >= 2) data[idx + 3] = Math.round(data[idx + 3] * 0.65);
      }
    }

    cx.putImageData(imgData, 0, 0);
    return c;
  }

  function applyShapeClip(cctx, size, shape, pad) {
    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - pad;
    cctx.beginPath();
    if (shape === "oval") {
      cctx.ellipse(cx, cy, r * 0.84, r * 0.98, 0, 0, Math.PI * 2);
    } else if (shape === "circle") {
      cctx.arc(cx, cy, r * 0.94, 0, Math.PI * 2);
    } else if (shape === "squircle") {
      const x = cx - r * 0.88;
      const y = cy - r * 0.92;
      const w = r * 1.76;
      const h = r * 1.84;
      const cr = r * 0.42;
      cctx.moveTo(x + cr, y);
      cctx.quadraticCurveTo(x + w, y, x + w, y + cr);
      cctx.lineTo(x + w, y + h - cr);
      cctx.quadraticCurveTo(x + w, y + h, x + w - cr, y + h);
      cctx.lineTo(x + cr, y + h);
      cctx.quadraticCurveTo(x, y + h, x, y + h - cr);
      cctx.lineTo(x, y + cr);
      cctx.quadraticCurveTo(x, y, x + cr, y);
    } else {
      cctx.rect(0, 0, size, size);
    }
    cctx.closePath();
  }

  function composeStickerCanvas(size = 260) {
    const base = cutoutCanvas || sourceImg;
    const out = document.createElement("canvas");
    out.width = size;
    out.height = size;
    const octx = out.getContext("2d");

    if (!base) return out;

    const border = Number(borderInput.value) || 0;
    const shape = faceShapeSelect.value;
    const pad = border + 10;

    // 1. Render clipped face onto temp layer
    const faceLayer = document.createElement("canvas");
    faceLayer.width = size;
    faceLayer.height = size;
    const fctx = faceLayer.getContext("2d");

    if (shape !== "none") {
      applyShapeClip(fctx, size, shape, pad);
      fctx.clip();
    }

    const fitScale = Math.max((size - pad * 2) / base.width, (size - pad * 2) / base.height);
    const drawScale = fitScale * stZoom;

    fctx.save();
    fctx.translate(size / 2 + stPanX, size / 2 + stPanY);
    fctx.rotate((stRot * Math.PI) / 180);
    fctx.drawImage(base, (-base.width * drawScale) / 2, (-base.height * drawScale) / 2, base.width * drawScale, base.height * drawScale);
    fctx.restore();

    // 2. Build thick crisp white WhatsApp-style sticker border around non-transparent pixels!
    if (border > 0) {
      const silhouette = document.createElement("canvas");
      silhouette.width = size;
      silhouette.height = size;
      const silCtx = silhouette.getContext("2d");
      silCtx.drawImage(faceLayer, 0, 0);
      silCtx.globalCompositeOperation = "source-in";
      silCtx.fillStyle = "#fffdf6";
      silCtx.fillRect(0, 0, size, size);

      // Subtle dark ink outer edge around the white sticker border
      const inkSil = document.createElement("canvas");
      inkSil.width = size;
      inkSil.height = size;
      const inkCtx = inkSil.getContext("2d");
      inkCtx.drawImage(faceLayer, 0, 0);
      inkCtx.globalCompositeOperation = "source-in";
      inkCtx.fillStyle = "#1e2329";
      inkCtx.fillRect(0, 0, size, size);

      const steps = 20;
      const inkBorder = border + 2.4;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        octx.drawImage(inkSil, Math.cos(a) * inkBorder, Math.sin(a) * inkBorder);
      }
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        octx.drawImage(silhouette, Math.cos(a) * border, Math.sin(a) * border);
      }
    }

    // 3. Draw crisp face cutout cleanly on top
    octx.drawImage(faceLayer, 0, 0);
    return out;
  }

  function renderStickerEditor() {
    const size = stickerCanvas.width;
    sctx.clearRect(0, 0, size, size);

    if (!sourceImg) {
      sctx.save();
      sctx.fillStyle = "rgba(255, 248, 225, 0.72)";
      sctx.font = '800 14px "Segoe Print", cursive';
      sctx.textAlign = "center";
      sctx.textBaseline = "middle";
      sctx.fillText("Upload a photo to", size / 2, size / 2 - 12);
      sctx.fillText("cut out the face sticker", size / 2, size / 2 + 12);
      sctx.restore();
      return;
    }

    const composed = composeStickerCanvas(size);
    sctx.drawImage(composed, 0, 0);
  }

  facePickBtn.addEventListener("click", () => faceFileInput.click());

  faceFileInput.addEventListener("change", async () => {
    const file = faceFileInput.files && faceFileInput.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      URL.revokeObjectURL(url);
      sourceImg = img;
      stPanX = 0;
      stPanY = 0;
      stZoom = 1.0;
      stRot = 0;
      faceZoomInput.value = "1";
      faceZoomVal.textContent = "1.0×";
      faceRotInput.value = "0";
      faceRotVal.textContent = "0°";

      // Auto-detect face center if supported by the browser (Chrome desktop/Android)
      if ("FaceDetector" in window) {
        try {
          const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
          const faces = await detector.detect(img);
          if (faces && faces.length > 0) {
            const box = faces[0].boundingBox;
            const size = stickerCanvas.width;
            const fit = Math.max((size - 36) / img.width, (size - 36) / img.height);
            const zoom = Math.max(0.9, Math.min(3.0, (size * 0.58) / (Math.max(box.width, box.height) * fit)));
            const faceCx = box.x + box.width / 2 - img.width / 2;
            const faceCy = box.y + box.height / 2 - img.height / 2;
            stZoom = zoom;
            stPanX = -faceCx * fit * zoom;
            stPanY = -faceCy * fit * zoom;
            faceZoomInput.value = zoom.toFixed(2);
            faceZoomVal.textContent = `${zoom.toFixed(1)}×`;
          }
        } catch (_) {}
      }

      cutoutCanvas = buildCutoutFromSource(Number(bgTolInput.value) || 0);
      renderStickerEditor();
      setFeedback("Photo loaded! Drag to center the face, then Save.");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setFeedback("Could not read that image file.", true);
    };
    img.src = url;
    faceFileInput.value = "";
  });

  faceAutoCutBtn.addEventListener("click", () => {
    if (!sourceImg) {
      setFeedback("Upload a photo first.", true);
      return;
    }
    const nextTol = Number(bgTolInput.value) > 0 ? 0 : 42;
    bgTolInput.value = String(nextTol);
    bgTolVal.textContent = String(nextTol);
    cutoutCanvas = buildCutoutFromSource(nextTol);
    renderStickerEditor();
    setFeedback(nextTol > 0 ? "Background cutout applied! Adjust slider to fine-tune." : "Background cutout cleared.");
  });

  faceZoomInput.addEventListener("input", () => {
    stZoom = Number(faceZoomInput.value) || 1;
    faceZoomVal.textContent = `${stZoom.toFixed(1)}×`;
    renderStickerEditor();
  });

  faceRotInput.addEventListener("input", () => {
    stRot = Number(faceRotInput.value) || 0;
    faceRotVal.textContent = `${stRot}°`;
    renderStickerEditor();
  });

  faceShapeSelect.addEventListener("change", renderStickerEditor);

  bgTolInput.addEventListener("input", () => {
    const tol = Number(bgTolInput.value) || 0;
    bgTolVal.textContent = String(tol);
    if (sourceImg) {
      cutoutCanvas = buildCutoutFromSource(tol);
      renderStickerEditor();
    }
  });

  borderInput.addEventListener("input", () => {
    borderVal.textContent = `${borderInput.value}px`;
    renderStickerEditor();
  });

  gameFaceScaleInput.addEventListener("input", () => {
    gameFaceScaleVal.textContent = `${Number(gameFaceScaleInput.value).toFixed(2)}×`;
  });

  // Dragging photo inside editor canvas
  stickerCanvas.addEventListener("pointerdown", (ev) => {
    if (!sourceImg) return;
    stDragging = true;
    stDragStartX = ev.clientX;
    stDragStartY = ev.clientY;
    stBasePanX = stPanX;
    stBasePanY = stPanY;
    stickerCanvas.setPointerCapture?.(ev.pointerId);
  });

  stickerCanvas.addEventListener("pointermove", (ev) => {
    if (!stDragging) return;
    stPanX = stBasePanX + (ev.clientX - stDragStartX);
    stPanY = stBasePanY + (ev.clientY - stDragStartY);
    renderStickerEditor();
  });

  stickerCanvas.addEventListener("pointerup", () => {
    stDragging = false;
  });
  stickerCanvas.addEventListener("pointercancel", () => {
    stDragging = false;
  });

  saveFaceBtn.addEventListener("click", async () => {
    if (!sourceImg && !currentConfig?.faceSticker) {
      setFeedback("Upload a photo first!", true);
      return;
    }
    try {
      if (sourceImg) {
        const composed = composeStickerCanvas(256);
        const dataUrl = composed.toDataURL("image/png");
        const res = await api("/api/face", {
          method: "POST",
          body: JSON.stringify({
            dataUrl,
            faceScale: Number(gameFaceScaleInput.value) || 1.05,
          }),
        });
        currentConfig = res.config;
      } else {
        const res = await api("/api/config", {
          method: "PUT",
          body: JSON.stringify({
            faceScale: Number(gameFaceScaleInput.value) || 1.05,
          }),
        });
        currentConfig = res.config;
      }
      window.GoonGame?.applyConfig?.(currentConfig);
      setFeedback("Face sticker saved! Look at the stickman on the bed!");
    } catch (err) {
      setFeedback(err.message, true);
    }
  });

  resetFaceBtn.addEventListener("click", async () => {
    try {
      const res = await api("/api/face", { method: "DELETE" });
      currentConfig = res.config;
      sourceImg = null;
      cutoutCanvas = null;
      renderStickerEditor();
      window.GoonGame?.applyConfig?.(currentConfig);
      setFeedback("Reset back to classic hand-drawn stickman face.");
    } catch (err) {
      setFeedback(err.message, true);
    }
  });
})();
