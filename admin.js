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
  const adminMentionMenu = document.getElementById("adminMentionMenu");
  const adminNotifyTargetBar = document.getElementById("adminNotifyTargetBar");
  const adminNotifySendBtn = document.getElementById("adminNotifySendBtn");
  const adminNotifyRefreshBtn = document.getElementById("adminNotifyRefreshBtn");
  const adminNotifyList = document.getElementById("adminNotifyList");
  let cachedAdminNotifs = [];
  let mentionMatches = [];
  let mentionActiveIdx = 0;
  let mentionSpan = null; // { start, end }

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
  const usersSortSelect = document.getElementById("usersSortSelect");
  const usersFiltersToggleBtn = document.getElementById("usersFiltersToggleBtn");
  const usersFilterPanel = document.getElementById("usersFilterPanel");
  const usersTimeFieldSelect = document.getElementById("usersTimeFieldSelect");
  const usersTimeFromInput = document.getElementById("usersTimeFromInput");
  const usersTimeToInput = document.getElementById("usersTimeToInput");
  const usersPresetBtns = Array.from(document.querySelectorAll(".users-preset-btn"));
  const usersCountryFilter = document.getElementById("usersCountryFilter");
  const usersRegionFilter = document.getElementById("usersRegionFilter");
  const usersCityFilter = document.getElementById("usersCityFilter");
  const usersMinLevelInput = document.getElementById("usersMinLevelInput");
  const usersMaxLevelInput = document.getElementById("usersMaxLevelInput");
  const usersAccountFilter = document.getElementById("usersAccountFilter");
  const usersResetFiltersBtn = document.getElementById("usersResetFiltersBtn");
  const usersResultCount = document.getElementById("usersResultCount");
  const usersActiveSortTag = document.getElementById("usersActiveSortTag");
  const usersRefreshBtn = document.getElementById("usersRefreshBtn");
  const usersList = document.getElementById("usersList");
  let cachedUsers = [];
  let cachedToday = "";

  // Levels DOM (built-in 30-level campaign target tuner)
  const levelsList = document.getElementById("levelsList");
  const saveLevelsBtn = document.getElementById("saveLevelsBtn");

  // Audio DOM
  const catBtns = Array.from(document.querySelectorAll(".audio-cat-bar .cat-btn"));
  const adminAudioRegionSelect = document.getElementById("adminAudioRegionSelect");
  const adminAudioDeleteRegionBtn = document.getElementById("adminAudioDeleteRegionBtn");
  const adminAudioIpInput = document.getElementById("adminAudioIpInput");
  const adminAudioIpLookupBtn = document.getElementById("adminAudioIpLookupBtn");
  const audioRegionHint = document.getElementById("audioRegionHint");
  const audioCatHint = document.getElementById("audioCatHint");
  const adminAudioFile = document.getElementById("adminAudioFile");
  const adminAudioUploadBtn = document.getElementById("adminAudioUploadBtn");
  const adminAudioList = document.getElementById("adminAudioList");
  const adminAudioPreview = document.getElementById("adminAudioPreview");
  let activeRegion = "default";
  let audioMeta = { defaultPools: { buzz: [], hit: [], miss: [], shoot: [] }, statePools: {}, disabledDefaultAudio: [], audioStates: [], audioStateLabels: {}, builtinShootEnabled: true };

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
  const faceMirrorBtn = document.getElementById("faceMirrorBtn");
  const faceShapeSelect = document.getElementById("faceShapeSelect");
  const bgTolInput = document.getElementById("bgTolInput");
  const bgTolVal = document.getElementById("bgTolVal");
  const borderInput = document.getElementById("borderInput");
  const borderVal = document.getElementById("borderVal");
  const gameFaceScaleInput = document.getElementById("gameFaceScaleInput");
  const gameFaceScaleVal = document.getElementById("gameFaceScaleVal");
  const saveFaceBtn = document.getElementById("saveFaceBtn");
  const resetFaceBtn = document.getElementById("resetFaceBtn");

  // Audio Length Validation & Trim Modal DOM
  const audioTrimModal = document.getElementById("audioTrimModal");
  const audioTrimMsg = document.getElementById("audioTrimMsg");
  const audioTrimSaveBtn = document.getElementById("audioTrimSaveBtn");
  const audioTrimReplaceBtn = document.getElementById("audioTrimReplaceBtn");
  const audioTrimCancelBtn = document.getElementById("audioTrimCancelBtn");
  const audioTrimCancelBtn2 = document.getElementById("audioTrimCancelBtn2");
  const AUDIO_MAX_SECONDS = { buzz: 3.5, miss: 14.0, hit: 2.0 };
  let stMirror = false;

  // Account DOM
  const passwordForm = document.getElementById("passwordForm");
  const currentPwInput = document.getElementById("currentPwInput");
  const newPwInput = document.getElementById("newPwInput");
  const exportBackupBtn = document.getElementById("exportBackupBtn");
  const importBackupBtn = document.getElementById("importBackupBtn");
  const importBackupFile = document.getElementById("importBackupFile");
  const backupSelectAllBtn = document.getElementById("backupSelectAllBtn");
  const backupSelectNoneBtn = document.getElementById("backupSelectNoneBtn");
  const importPreviewBox = document.getElementById("importPreviewBox");
  const importPreviewTitle = document.getElementById("importPreviewTitle");
  const importPreviewChecks = document.getElementById("importPreviewChecks");
  const importConfirmBtn = document.getElementById("importConfirmBtn");
  const importCancelBtn = document.getElementById("importCancelBtn");
  const backupCheckEls = Array.from(document.querySelectorAll('.backup-box > .backup-checks input[type="checkbox"]'));
  let pendingImportData = null;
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

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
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
  // Modal open/close & dedicated hardened admin auth flow
  // ---------------------------------------------------------
  function renderAuthView() {
    const loggedInAdmin = Boolean(currentUser && currentUser.authenticated);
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
      const sess = await api("/api/admin/session", { method: "GET" });
      currentUser = sess && sess.authenticated ? sess : null;
    } catch (_) {
      currentUser = null;
    }
    if (!currentUser) {
      window.GoonGame?.setAdminSession?.(false);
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
      const data = await api("/api/config?admin=1", { method: "GET" });
      currentConfig = data.config;
      syncAudioPayload(data.audio || {});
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
      const totpInput = document.getElementById("loginTotp");
      const res = await api("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({
          username: loginUsername.value.trim(),
          password: loginPassword.value,
          totpCode: totpInput ? totpInput.value.trim() : "",
        }),
      });
      currentUser = res;
      loginPassword.value = "";
      if (totpInput) totpInput.value = "";
      renderAuthView();
      window.GoonGame?.setAdminSession?.(true);
      await loadAdminData();
      setFeedback("Admin session verified (8h).");
    } catch (err) {
      loginError.textContent = err.message;
    }
  });

  logoutBtn.addEventListener("click", async () => {
    try {
      await api("/api/admin/logout", { method: "POST" });
    } catch (_) {}
    currentUser = null;
    renderAuthView();
    setFeedback("Admin session locked. Test player login kept active.");
    window.GoonGame?.setAdminSession?.(false);
    closeModal();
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

  backupSelectAllBtn?.addEventListener("click", () => backupCheckEls.forEach((c) => { c.checked = true; }));
  backupSelectNoneBtn?.addEventListener("click", () => backupCheckEls.forEach((c) => { c.checked = false; }));

  exportBackupBtn?.addEventListener("click", async () => {
    const selected = backupCheckEls.filter((c) => c.checked).map((c) => c.value);
    if (!selected.length) {
      setFeedback("Please tick at least one section to export.", true);
      return;
    }
    try {
      exportBackupBtn.disabled = true;
      exportBackupBtn.textContent = "⏳ Exporting…";
      setFeedback(`Preparing backup (${selected.length} section(s))…`);
      const data = await api(`/api/admin/export?include=${encodeURIComponent(selected.join(","))}`, { method: "GET" });
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const tag = selected.length === backupCheckEls.length ? "full" : selected.slice(0, 2).join("-");
      a.download = `goon-shooter-backup-${tag}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      const mb = (blob.size / (1024 * 1024)).toFixed(2);
      setFeedback(`✅ Exported ${selected.length} section(s) (${mb} MB)!`);
    } catch (err) {
      setFeedback(err.message, true);
    } finally {
      exportBackupBtn.disabled = false;
      exportBackupBtn.textContent = "⬇ Export Selected JSON";
    }
  });

  function clearImportPreview() {
    pendingImportData = null;
    if (importPreviewBox) importPreviewBox.hidden = true;
    if (importPreviewChecks) importPreviewChecks.innerHTML = "";
  }

  importCancelBtn?.addEventListener("click", clearImportPreview);
  importBackupBtn?.addEventListener("click", () => importBackupFile?.click());
  importBackupFile?.addEventListener("change", async () => {
    const file = importBackupFile.files && importBackupFile.files[0];
    if (!file) return;
    try {
      if (importBackupBtn) {
        importBackupBtn.disabled = true;
        importBackupBtn.textContent = "⏳ Reading…";
      }
      setFeedback(`Reading "${file.name}"…`);
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object") throw new Error("Invalid backup JSON.");
      const labels = [
        ["users", "Users & Progress", Array.isArray(parsed.users) ? `${parsed.users.length}` : null],
        ["config", "Config & Levels", parsed.config && typeof parsed.config === "object" ? `${(parsed.config.levels || []).length} lvls` : null],
        ["siteContent", "Content Editor Text", parsed.siteContent && typeof parsed.siteContent === "object" ? "yes" : null],
        ["siteMedia", "Logo & Site Images", parsed.siteMedia && typeof parsed.siteMedia === "object" ? `${Object.keys(parsed.siteMedia).length}` : null],
        ["audio", "Custom Audio Clips", parsed.audio && parsed.audio.clips && typeof parsed.audio.clips === "object" ? `${Object.keys(parsed.audio.clips).length}` : null],
        ["feedbacks", "Feedbacks", Array.isArray(parsed.feedbacks) ? `${parsed.feedbacks.length}` : null],
        ["notifications", "Notifications", Array.isArray(parsed.notifications) ? `${parsed.notifications.length}` : null],
        ["audit", "Audit Log", Array.isArray(parsed.audit) ? `${parsed.audit.length}` : null],
      ].filter(([, , info]) => info !== null);
      const privNotifCount = Array.isArray(parsed.privateNotifications) ? parsed.privateNotifications.length : 0;
      if (privNotifCount > 0) {
        const nIdx = labels.findIndex(([k]) => k === "notifications");
        if (nIdx >= 0) labels[nIdx][2] = `${labels[nIdx][2]} + ${privNotifCount} DM`;
        else labels.push(["notifications", "Private @mention DMs", `${privNotifCount}`]);
      }

      if (!labels.length) throw new Error("No recognized backup sections found in this JSON file.");
      pendingImportData = parsed;
      if (importPreviewChecks) {
        importPreviewChecks.innerHTML = "";
        for (const [key, title, info] of labels) {
          const lbl = document.createElement("label");
          lbl.className = "backup-chk";
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.value = key;
          cb.checked = true;
          lbl.appendChild(cb);
          lbl.appendChild(document.createTextNode(` ${title} (${info})`));
          importPreviewChecks.appendChild(lbl);
        }
      }
      if (importPreviewTitle) {
        const dt = parsed.exportedAt ? new Date(parsed.exportedAt * 1000).toLocaleString() : "unknown date";
        importPreviewTitle.textContent = `Choose sections to merge from "${file.name}" (${dt}):`;
      }
      if (importPreviewBox) importPreviewBox.hidden = false;
      setFeedback("File loaded — pick sections below and click Confirm Merge.");
    } catch (err) {
      clearImportPreview();
      setFeedback(`Import failed: ${err.message}`, true);
    } finally {
      if (importBackupBtn) {
        importBackupBtn.disabled = false;
        importBackupBtn.textContent = "⬆ Import & Merge";
      }
      importBackupFile.value = "";
    }
  });

  importConfirmBtn?.addEventListener("click", async () => {
    if (!pendingImportData) return;
    const sections = importPreviewChecks
      ? Array.from(importPreviewChecks.querySelectorAll('input[type="checkbox"]:checked')).map((c) => c.value)
      : [];
    if (!sections.length) {
      setFeedback("Please tick at least one section to merge.", true);
      return;
    }
    try {
      importConfirmBtn.disabled = true;
      importConfirmBtn.textContent = "⏳ Merging…";
      setFeedback(`Merging ${sections.length} section(s)… please wait.`);
      const res = await api("/api/admin/import", {
        method: "POST",
        body: JSON.stringify({ ...pendingImportData, sections }),
      });
      const parts = [];
      if (res.mergedUsers) parts.push(`${res.mergedUsers} user(s)`);
      if (res.configUpdated) parts.push("config");
      if (res.siteContentUpdated) parts.push("content text");
      if (res.importedMedia) parts.push(`${res.importedMedia} image(s)`);
      if (res.importedAudio) parts.push(`${res.importedAudio} audio clip(s)`);
      if (res.importedFeedbacks) parts.push(`${res.importedFeedbacks} feedback(s)`);
      if (res.importedNotifications) parts.push(`${res.importedNotifications} notification(s)`);
      if (res.importedAudit) parts.push(`${res.importedAudit} audit entry(s)`);
      setFeedback(`Merged safely: ${parts.length ? parts.join(", ") : "no new records"}!`);
      clearImportPreview();
      await loadAdminData();
    } catch (err) {
      setFeedback(`Import failed: ${err.message}`, true);
    } finally {
      importConfirmBtn.disabled = false;
      importConfirmBtn.textContent = "Confirm Merge";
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

  function openUsersTab() {
    openModal().then(() => {
      const btn = tabBtns.find((b) => b.dataset.tab === "users");
      if (btn) btn.click();
    });
  }

  window.GoonAdmin = {
    openModal,
    closeModal,
    openCheatsTab,
    openUsersTab,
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
      if (key === "feedback") loadFeedbacks(false, true);
      if (key === "notify") loadAdminNotifications(false);
      if (key === "cheats") syncCheatButtons();
      if (key === "account") loadAdminSecurityPanel();
    });
  });

  // ---------------------------------------------------------
  // Admin 2FA (TOTP) & Audit Log inside Account tab
  // ---------------------------------------------------------
  async function loadAdminSecurityPanel() {
    const statusEl = document.getElementById("admin2faStatus");
    const setupBtn = document.getElementById("admin2faSetupBtn");
    const disableWrap = document.getElementById("admin2faDisableWrap");
    const auditEl = document.getElementById("adminAuditList");
    try {
      const sess = await api("/api/admin/session", { method: "GET" });
      if (statusEl) {
        statusEl.textContent = sess.totpEnabled
          ? `✅ 2FA Active (${sess.totpSource === "env" ? "Locked via Env Var" : "Authenticator App"})`
          : "⚠️ 2FA Not Enabled — recommended for security!";
      }
      if (setupBtn) setupBtn.hidden = Boolean(sess.totpEnabled);
      if (disableWrap) disableWrap.hidden = !sess.totpEnabled || sess.totpSource === "env";
    } catch (_) {}
    if (auditEl) {
      try {
        const res = await api("/api/admin/audit", { method: "GET" });
        const rows = Array.isArray(res.entries) ? res.entries.slice(0, 20) : [];
        auditEl.innerHTML = rows.length
          ? rows
              .map(
                (r) =>
                  `<div class="audit-row"><span><strong>${escapeHtml(r.action)}</strong> — ${escapeHtml(r.detail || "")}</span><small>${r.at ? new Date(r.at * 1000).toLocaleString() : ""}</small></div>`
              )
              .join("")
          : `<p class="admin-desc small">No audit entries yet.</p>`;
      } catch (_) {
        auditEl.innerHTML = `<p class="admin-desc small">Audit log unavailable.</p>`;
      }
    }
  }

  const admin2faSetupBtn = document.getElementById("admin2faSetupBtn");
  const admin2faBox = document.getElementById("admin2faBox");
  const admin2faSecretVal = document.getElementById("admin2faSecretVal");
  const admin2faCopyBtn = document.getElementById("admin2faCopyBtn");
  const admin2faOpenLink = document.getElementById("admin2faOpenLink");
  const admin2faCodeInput = document.getElementById("admin2faCodeInput");
  const admin2faEnableBtn = document.getElementById("admin2faEnableBtn");
  const admin2faDisableBtn = document.getElementById("admin2faDisableBtn");
  const admin2faDisablePw = document.getElementById("admin2faDisablePw");
  const admin2faDisableCode = document.getElementById("admin2faDisableCode");

  admin2faSetupBtn?.addEventListener("click", async () => {
    try {
      const res = await api("/api/admin/2fa/setup", { method: "POST" });
      if (admin2faSecretVal) admin2faSecretVal.textContent = res.secret;
      if (admin2faOpenLink && res.otpauthUri) admin2faOpenLink.href = res.otpauthUri;
      if (admin2faBox) admin2faBox.hidden = false;
      setFeedback("Tap Copy Key or Open App to add to Google Authenticator / Apple Passwords, then enter the 6-digit code.");
    } catch (err) {
      setFeedback(err.message, true);
    }
  });

  admin2faCopyBtn?.addEventListener("click", async () => {
    const key = (admin2faSecretVal?.textContent || "").trim();
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
      setFeedback("2FA key copied! Paste it into your Authenticator App.");
    } catch (_) {
      setFeedback("Long-press the key above to copy it manually.");
    }
  });

  admin2faEnableBtn?.addEventListener("click", async () => {
    try {
      await api("/api/admin/2fa/enable", {
        method: "POST",
        body: JSON.stringify({ code: (admin2faCodeInput?.value || "").trim() }),
      });
      if (admin2faBox) admin2faBox.hidden = true;
      if (admin2faCodeInput) admin2faCodeInput.value = "";
      setFeedback("2FA enabled! Next admin sign-in will ask for your 6-digit code.");
      loadAdminSecurityPanel();
    } catch (err) {
      setFeedback(err.message, true);
    }
  });

  admin2faDisableBtn?.addEventListener("click", async () => {
    try {
      await api("/api/admin/2fa/disable", {
        method: "POST",
        body: JSON.stringify({
          password: admin2faDisablePw?.value || "",
          code: (admin2faDisableCode?.value || "").trim(),
        }),
      });
      if (admin2faDisablePw) admin2faDisablePw.value = "";
      if (admin2faDisableCode) admin2faDisableCode.value = "";
      setFeedback("2FA disabled.");
      loadAdminSecurityPanel();
    } catch (err) {
      setFeedback(err.message, true);
    }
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

  function getEffectiveLevel(u) {
    const hi = Number(u.highestLevel) || 0;
    const cur = Number(u.currentLevel) || 1;
    return Math.max(hi, cur > 1 ? cur - 1 : 0);
  }

  function getUserLocPart(u, field) {
    const loc = u.location && typeof u.location === "object" ? u.location : null;
    return loc && loc[field] ? String(loc[field]).trim() : "";
  }

  function toDatetimeLocalValue(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function populateSelectOptions(selectEl, allLabel, values, currentVal) {
    if (!selectEl) return "";
    const unique = Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    selectEl.innerHTML = "";
    const allOpt = document.createElement("option");
    allOpt.value = "";
    allOpt.textContent = allLabel;
    selectEl.appendChild(allOpt);
    for (const v of unique) {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = v;
      selectEl.appendChild(opt);
    }
    const stillValid = currentVal && unique.includes(currentVal) ? currentVal : "";
    selectEl.value = stillValid;
    return stillValid;
  }

  function refreshLocationFilterOptions(keepSelection = true) {
    const selCountry = keepSelection ? usersCountryFilter?.value || "" : "";
    const selRegion = keepSelection ? usersRegionFilter?.value || "" : "";
    const selCity = keepSelection ? usersCityFilter?.value || "" : "";

    const validCountry = populateSelectOptions(
      usersCountryFilter,
      "All Countries",
      cachedUsers.map((u) => getUserLocPart(u, "country")),
      selCountry
    );
    const countryMatches = validCountry
      ? cachedUsers.filter((u) => getUserLocPart(u, "country") === validCountry)
      : cachedUsers;
    const validRegion = populateSelectOptions(
      usersRegionFilter,
      "All States",
      countryMatches.map((u) => getUserLocPart(u, "region")),
      selRegion
    );
    const regionMatches = validRegion
      ? countryMatches.filter((u) => getUserLocPart(u, "region") === validRegion)
      : countryMatches;
    populateSelectOptions(
      usersCityFilter,
      "All Cities",
      regionMatches.map((u) => getUserLocPart(u, "city")),
      selCity
    );
  }

  function parseInputUnixSec(inputEl) {
    const raw = (inputEl?.value || "").trim();
    if (!raw) return null;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
  }

  function countActiveUserFilters() {
    let n = 0;
    if ((usersTimeFromInput?.value || "").trim() || (usersTimeToInput?.value || "").trim()) n++;
    if (usersCountryFilter?.value) n++;
    if (usersRegionFilter?.value) n++;
    if (usersCityFilter?.value) n++;
    if ((usersMinLevelInput?.value || "").trim() !== "") n++;
    if ((usersMaxLevelInput?.value || "").trim() !== "") n++;
    if (usersAccountFilter && usersAccountFilter.value && usersAccountFilter.value !== "all") n++;
    return n;
  }

  function updateFilterToggleBadge() {
    const active = countActiveUserFilters();
    if (usersFiltersToggleBtn) {
      usersFiltersToggleBtn.textContent = active > 0 ? `⚙ Filters (${active})` : "⚙ Filters";
      usersFiltersToggleBtn.classList.toggle("has-active", active > 0);
    }
  }

  function compareStrWithMissingLast(a, b) {
    if (!a && !b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    return a.localeCompare(b, undefined, { sensitivity: "base" });
  }

  function compareUsers(a, b, sortKey) {
    const numDesc = (x, y) => (y - x) || compareStrWithMissingLast(a.username, b.username);
    const numAsc = (x, y) => (x - y) || compareStrWithMissingLast(a.username, b.username);
    const timeDesc = (x, y) => {
      if (!x && !y) return 0;
      if (!x) return 1;
      if (!y) return -1;
      return y - x;
    };
    const timeAsc = (x, y) => {
      if (!x && !y) return 0;
      if (!x) return 1;
      if (!y) return -1;
      return x - y;
    };

    switch (sortKey) {
      case "lastLoginAsc":
        return timeAsc(Number(a.lastLoginAt) || 0, Number(b.lastLoginAt) || 0);
      case "lastPlayedDesc":
        return timeDesc(Number(a.lastPlayedAt) || 0, Number(b.lastPlayedAt) || 0);
      case "lastPlayedAsc":
        return timeAsc(Number(a.lastPlayedAt) || 0, Number(b.lastPlayedAt) || 0);
      case "createdDesc":
        return timeDesc(Number(a.createdAt) || 0, Number(b.createdAt) || 0);
      case "createdAsc":
        return timeAsc(Number(a.createdAt) || 0, Number(b.createdAt) || 0);
      case "levelDesc":
        return numDesc(getEffectiveLevel(a), getEffectiveLevel(b)) || numDesc(Number(a.bestScore) || 0, Number(b.bestScore) || 0);
      case "levelAsc":
        return numAsc(getEffectiveLevel(a), getEffectiveLevel(b)) || numAsc(Number(a.bestScore) || 0, Number(b.bestScore) || 0);
      case "completedDesc":
        return numDesc(Number(a.levelsCompleted) || 0, Number(b.levelsCompleted) || 0);
      case "scoreDesc":
        return numDesc(Number(a.bestScore) || 0, Number(b.bestScore) || 0);
      case "scoreAsc":
        return numAsc(Number(a.bestScore) || 0, Number(b.bestScore) || 0);
      case "starsDesc":
        return numDesc(Number(a.totalStars) || 0, Number(b.totalStars) || 0);
      case "accuracyDesc":
        return numDesc(Number(a.accuracy) || 0, Number(b.accuracy) || 0);
      case "playsDesc":
        return numDesc(Number(a.totalPlays) || 0, Number(b.totalPlays) || 0);
      case "playsTodayDesc":
        return numDesc(Number(a.playsToday) || 0, Number(b.playsToday) || 0);
      case "loginsDesc":
        return numDesc(Number(a.loginCount) || 0, Number(b.loginCount) || 0);
      case "countryAsc":
        return (
          compareStrWithMissingLast(getUserLocPart(a, "country"), getUserLocPart(b, "country")) ||
          compareStrWithMissingLast(getUserLocPart(a, "region"), getUserLocPart(b, "region")) ||
          compareStrWithMissingLast(getUserLocPart(a, "city"), getUserLocPart(b, "city")) ||
          compareStrWithMissingLast(a.username, b.username)
        );
      case "regionAsc":
        return (
          compareStrWithMissingLast(getUserLocPart(a, "region"), getUserLocPart(b, "region")) ||
          compareStrWithMissingLast(getUserLocPart(a, "city"), getUserLocPart(b, "city")) ||
          compareStrWithMissingLast(a.username, b.username)
        );
      case "cityAsc":
        return (
          compareStrWithMissingLast(getUserLocPart(a, "city"), getUserLocPart(b, "city")) ||
          compareStrWithMissingLast(a.username, b.username)
        );
      case "nameAsc":
        return compareStrWithMissingLast(String(a.username || ""), String(b.username || ""));
      case "nameDesc":
        return compareStrWithMissingLast(String(b.username || ""), String(a.username || ""));
      case "lastLoginDesc":
      default:
        return timeDesc(Number(a.lastLoginAt) || 0, Number(b.lastLoginAt) || 0);
    }
  }

  function renderUsers() {
    if (!usersList) return;
    const q = (usersSearchInput?.value || "").trim().toLowerCase();
    const sortKey = usersSortSelect?.value || "lastLoginDesc";
    const timeField = usersTimeFieldSelect?.value || "lastPlayedAt";
    const fromSec = parseInputUnixSec(usersTimeFromInput);
    const toSecRaw = parseInputUnixSec(usersTimeToInput);
    const toSec = toSecRaw !== null ? toSecRaw + 59 : null; // include full end minute!
    const countryFilter = usersCountryFilter?.value || "";
    const regionFilter = usersRegionFilter?.value || "";
    const cityFilter = usersCityFilter?.value || "";
    const minLvlRaw = (usersMinLevelInput?.value || "").trim();
    const maxLvlRaw = (usersMaxLevelInput?.value || "").trim();
    const minLvl = minLvlRaw !== "" ? Number(minLvlRaw) : null;
    const maxLvl = maxLvlRaw !== "" ? Number(maxLvlRaw) : null;
    const accountFilter = usersAccountFilter?.value || "all";

    const filtered = cachedUsers.filter((u) => {
      if (q) {
        const hay = [
          u.username,
          getUserLocPart(u, "city"),
          getUserLocPart(u, "region"),
          getUserLocPart(u, "country"),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (fromSec !== null || toSec !== null) {
        const ts = Number(u[timeField]) || 0;
        if (!ts) return false;
        if (fromSec !== null && ts < fromSec) return false;
        if (toSec !== null && ts > toSec) return false;
      }
      if (countryFilter && getUserLocPart(u, "country") !== countryFilter) return false;
      if (regionFilter && getUserLocPart(u, "region") !== regionFilter) return false;
      if (cityFilter && getUserLocPart(u, "city") !== cityFilter) return false;
      const effLvl = getEffectiveLevel(u);
      if (minLvl !== null && Number.isFinite(minLvl) && effLvl < minLvl) return false;
      if (maxLvl !== null && Number.isFinite(maxLvl) && effLvl > maxLvl) return false;
      if (accountFilter === "activeToday" && !(Number(u.playsToday) > 0)) return false;
      if (accountFilter === "neverPlayed" && (Number(u.totalPlays) > 0 || Number(u.bestScore) > 0)) return false;
      if (accountFilter === "google" && !u.googleLinked) return false;
      if (accountFilter === "passwordOnly" && u.googleLinked) return false;
      if (accountFilter === "hasAvatar" && !u.hasAvatar) return false;
      if (accountFilter === "hasFace" && !u.hasCustomFace) return false;
      if (accountFilter === "hasLocation" && !(getUserLocPart(u, "city") || getUserLocPart(u, "region") || getUserLocPart(u, "country"))) return false;
      if (accountFilter === "playersOnly" && u.role === "admin") return false;
      if (accountFilter === "adminsOnly" && u.role !== "admin") return false;
      return true;
    });

    filtered.sort((a, b) => compareUsers(a, b, sortKey));
    updateFilterToggleBadge();

    if (usersResultCount) {
      usersResultCount.textContent =
        filtered.length === cachedUsers.length
          ? `Showing ${filtered.length} user${filtered.length === 1 ? "" : "s"}`
          : `Showing ${filtered.length} of ${cachedUsers.length} users`;
    }
    if (usersActiveSortTag) {
      const selOpt = usersSortSelect?.selectedOptions?.[0];
      usersActiveSortTag.textContent = selOpt ? `Sorted: ${selOpt.textContent}` : "";
    }

    usersList.innerHTML = "";

    if (filtered.length === 0) {
      const empty = document.createElement("p");
      empty.className = "admin-desc small";
      empty.textContent =
        fromSec !== null && toSec !== null && fromSec > toSec
          ? "Start date/time is after the end date/time."
          : q || countActiveUserFilters() > 0
            ? "No users match these filters."
            : "No users recorded yet.";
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
      if (u.googleLinked) {
        const gPill = document.createElement("span");
        gPill.className = "role-pill google";
        gPill.textContent = "GOOGLE";
        gPill.title = "Linked with Google Sign-In";
        roleWrap.appendChild(gPill);
      }
      const role = document.createElement("span");
      role.className = `role-pill${u.role === "admin" ? " admin" : ""}`;
      role.textContent = u.role === "admin" ? "ADMIN" : "PLAYER";
      roleWrap.appendChild(role);

      if (u.hasAvatar) {
        const avDelBtn = document.createElement("button");
        avDelBtn.type = "button";
        avDelBtn.className = "ink-btn mini-btn";
        avDelBtn.textContent = "Remove Avatar";
        avDelBtn.title = `Remove public avatar for ${u.username}`;
        avDelBtn.addEventListener("click", async () => {
          if (!window.confirm(`Remove public profile photo for "${u.username}"? (Their account & progress stay safe.)`)) return;
          try {
            await api(`/api/admin/users/${encodeURIComponent(u.username)}/avatar`, { method: "DELETE" });
            setFeedback(`Removed avatar for "${u.username}".`);
            await loadUsersActivity();
          } catch (err) {
            setFeedback(err.message, true);
          }
        });
        roleWrap.appendChild(avDelBtn);
      }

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
      if (u.createdAt) {
        const joinedInfo = document.createElement("span");
        joinedInfo.textContent = `Joined: ${formatTime(u.createdAt)}`;
        meta.appendChild(joinedInfo);
      }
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
      if (Number(u.totalStars) > 0) {
        const starInfo = document.createElement("span");
        starInfo.textContent = `★ ${u.totalStars}`;
        meta.appendChild(starInfo);
      }
      if (Number(u.accuracy) > 0) {
        const accInfo = document.createElement("span");
        accInfo.textContent = `Accuracy: ${u.accuracy}%`;
        meta.appendChild(accInfo);
      }
      if (u.lastPlayedAt) {
        const lp = document.createElement("span");
        lp.textContent = `Last played: ${formatTime(u.lastPlayedAt)}`;
        meta.appendChild(lp);
      }
      if (u.location && (u.location.city || u.location.region || u.location.country)) {
        const locParts = [u.location.city, u.location.region, u.location.country].filter(Boolean);
        const locPill = document.createElement("span");
        locPill.className = "user-loc-pill";
        locPill.textContent = `📍 ${locParts.join(", ")}`;
        locPill.title = "Approximate IP location (admin only)";
        meta.appendChild(locPill);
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
      refreshLocationFilterOptions(true);
      renderUsers();
    } catch (err) {
      setFeedback(`Could not load users: ${err.message}`, true);
    }
  }

  function applyTimePreset(preset) {
    usersPresetBtns.forEach((b) => b.classList.toggle("active", b.dataset.preset === preset));
    const now = new Date();
    if (preset === "any") {
      if (usersTimeFromInput) usersTimeFromInput.value = "";
      if (usersTimeToInput) usersTimeToInput.value = "";
    } else if (preset === "today") {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      if (usersTimeFromInput) usersTimeFromInput.value = toDatetimeLocalValue(start.getTime());
      if (usersTimeToInput) usersTimeToInput.value = toDatetimeLocalValue(now.getTime());
    } else if (preset === "24h") {
      if (usersTimeFromInput) usersTimeFromInput.value = toDatetimeLocalValue(now.getTime() - 24 * 3600 * 1000);
      if (usersTimeToInput) usersTimeToInput.value = toDatetimeLocalValue(now.getTime());
    } else if (preset === "7d") {
      if (usersTimeFromInput) usersTimeFromInput.value = toDatetimeLocalValue(now.getTime() - 7 * 24 * 3600 * 1000);
      if (usersTimeToInput) usersTimeToInput.value = toDatetimeLocalValue(now.getTime());
    } else if (preset === "30d") {
      if (usersTimeFromInput) usersTimeFromInput.value = toDatetimeLocalValue(now.getTime() - 30 * 24 * 3600 * 1000);
      if (usersTimeToInput) usersTimeToInput.value = toDatetimeLocalValue(now.getTime());
    }
    renderUsers();
  }

  usersSearchInput?.addEventListener("input", renderUsers);
  usersSortSelect?.addEventListener("change", renderUsers);
  usersTimeFieldSelect?.addEventListener("change", renderUsers);
  usersTimeFromInput?.addEventListener("input", () => {
    usersPresetBtns.forEach((b) => b.classList.remove("active"));
    renderUsers();
  });
  usersTimeToInput?.addEventListener("input", () => {
    usersPresetBtns.forEach((b) => b.classList.remove("active"));
    renderUsers();
  });
  usersPresetBtns.forEach((btn) => {
    btn.addEventListener("click", () => applyTimePreset(btn.dataset.preset || "any"));
  });
  usersCountryFilter?.addEventListener("change", () => {
    refreshLocationFilterOptions(true);
    renderUsers();
  });
  usersRegionFilter?.addEventListener("change", () => {
    refreshLocationFilterOptions(true);
    renderUsers();
  });
  usersCityFilter?.addEventListener("change", renderUsers);
  usersMinLevelInput?.addEventListener("input", renderUsers);
  usersMaxLevelInput?.addEventListener("input", renderUsers);
  usersAccountFilter?.addEventListener("change", renderUsers);
  usersFiltersToggleBtn?.addEventListener("click", () => {
    if (!usersFilterPanel) return;
    const nextOpen = usersFilterPanel.hidden;
    usersFilterPanel.hidden = !nextOpen;
    usersFiltersToggleBtn.setAttribute("aria-expanded", String(nextOpen));
  });
  usersResetFiltersBtn?.addEventListener("click", () => {
    if (usersSearchInput) usersSearchInput.value = "";
    if (usersTimeFromInput) usersTimeFromInput.value = "";
    if (usersTimeToInput) usersTimeToInput.value = "";
    if (usersMinLevelInput) usersMinLevelInput.value = "";
    if (usersMaxLevelInput) usersMaxLevelInput.value = "";
    if (usersAccountFilter) usersAccountFilter.value = "all";
    if (usersTimeFieldSelect) usersTimeFieldSelect.value = "lastPlayedAt";
    if (usersCountryFilter) usersCountryFilter.value = "";
    if (usersRegionFilter) usersRegionFilter.value = "";
    if (usersCityFilter) usersCityFilter.value = "";
    usersPresetBtns.forEach((b) => b.classList.toggle("active", b.dataset.preset === "any"));
    refreshLocationFilterOptions(false);
    renderUsers();
  });
  usersRefreshBtn?.addEventListener("click", loadUsersActivity);

  // ---------------------------------------------------------
  // Player Feedback & Bug Reports Tab (unread badge clears once viewed!)
  // ---------------------------------------------------------
  const SEEN_FB_KEY = "gs_seen_feedbacks_v1";

  function loadSeenFeedbackIds() {
    try {
      const arr = JSON.parse(localStorage.getItem(SEEN_FB_KEY) || "[]");
      return new Set(Array.isArray(arr) ? arr.map(String) : []);
    } catch (_) {
      return new Set();
    }
  }

  function saveSeenFeedbackIds(setObj) {
    try {
      localStorage.setItem(SEEN_FB_KEY, JSON.stringify(Array.from(setObj).slice(-250)));
    } catch (_) {}
  }

  function markAllFeedbacksSeen() {
    const seen = loadSeenFeedbackIds();
    cachedFeedbacks.forEach((fb) => {
      if (fb && fb.id != null) seen.add(String(fb.id));
    });
    saveSeenFeedbackIds(seen);
  }

  function updateFeedbackBadge() {
    const total = cachedFeedbacks.length;
    if (adminFbTotalVal) adminFbTotalVal.textContent = String(total);
    const seen = loadSeenFeedbackIds();
    const unread = cachedFeedbacks.filter((fb) => fb && fb.id != null && !seen.has(String(fb.id))).length;
    if (adminFbCountBadge) {
      adminFbCountBadge.textContent = String(unread > 99 ? "99+" : unread);
      adminFbCountBadge.hidden = unread <= 0;
    }
  }

  function renderFeedbacks() {
    if (!adminFbList) return;
    adminFbList.innerHTML = "";
    updateFeedbackBadge();

    if (!cachedFeedbacks.length) {
      const empty = document.createElement("p");
      empty.className = "admin-desc small";
      empty.textContent = "No player feedback yet.";
      adminFbList.appendChild(empty);
      return;
    }

    const catLabels = { bug: "🐞 Bug", idea: "💡 Idea", message: "💬 Msg", report: "🚩 Report" };
    for (const fb of cachedFeedbacks) {
      const card = document.createElement("div");
      card.className = "fb-admin-card";

      const head = document.createElement("div");
      head.className = "fb-admin-head";

      const who = document.createElement("div");
      who.className = "fb-admin-who";

      const cat = document.createElement("span");
      const safeCat = ["bug", "idea", "message", "report"].includes(fb.category) ? fb.category : "message";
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

  async function loadFeedbacks(silent = false, markSeen = false) {
    try {
      const data = await api("/api/admin/feedbacks", { method: "GET" });
      cachedFeedbacks = Array.isArray(data.feedbacks) ? data.feedbacks : [];
      if (markSeen || (tabPanes.feedback && !tabPanes.feedback.hidden)) {
        markAllFeedbacksSeen();
      }
      renderFeedbacks();
    } catch (err) {
      if (!silent) setFeedback(`Could not load feedback: ${err.message}`, true);
    }
  }

  adminFbRefreshBtn?.addEventListener("click", () => loadFeedbacks(false, true));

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
      const isDm = n.type === "admin_dm";
      const card = document.createElement("div");
      card.className = `fb-admin-card${n.type === "admin" ? " is-admin-ann" : ""}${isDm ? " is-admin-ann" : ""}`;

      const head = document.createElement("div");
      head.className = "fb-admin-head";

      const who = document.createElement("div");
      who.className = "fb-admin-who";

      const tag = document.createElement("span");
      tag.className = `fb-type-pill ${isDm ? "admin-dm" : n.type === "admin" ? "admin-ann" : "idea"}`;
      if (isDm) {
        const lbls = Array.isArray(n.targetLabels) && n.targetLabels.length ? n.targetLabels : n.targets || [];
        tag.textContent = `🎯 @${lbls.join(", @")}`;
      } else {
        tag.textContent = n.type === "admin" ? "📢 Everyone" : `🏆 #${n.rank || 1}`;
      }
      who.appendChild(tag);

      const tm = document.createElement("span");
      tm.className = "fb-admin-meta";
      tm.textContent = formatTime(n.at);
      who.appendChild(tm);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "ink-btn mini-btn";
      delBtn.textContent = "Delete";
      delBtn.title = isDm ? "Delete this private message" : "Remove this notification for everyone";
      delBtn.addEventListener("click", async () => {
        const confirmTxt = isDm
          ? "Delete this private notification?"
          : "Delete this notification for all players?";
        if (!window.confirm(confirmTxt)) return;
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

  function extractMentionedUsers(text) {
    const src = String(text || "");
    if (!src.includes("@") || !cachedUsers.length) return [];
    const players = cachedUsers
      .filter((u) => u && u.username)
      .map((u) => String(u.username))
      .sort((a, b) => b.length - a.length); // match longest names first (e.g. "Raju jr" before "raju")!
    const found = [];
    const seen = new Set();
    const claimed = []; // prevent shorter names (e.g. @raju) matching inside longer ones (e.g. @Raju jr)!
    const lowerSrc = src.toLowerCase();
    for (const uname of players) {
      const needle = `@${uname.toLowerCase()}`;
      let pos = 0;
      while ((pos = lowerSrc.indexOf(needle, pos)) !== -1) {
        const end = pos + needle.length;
        const overlaps = claimed.some(([s, e]) => pos < e && end > s);
        const prevCh = pos > 0 ? lowerSrc[pos - 1] : " ";
        const nextCh = lowerSrc[end] || " ";
        const validStart = /[\s(,;:]/.test(prevCh);
        const validEnd = /[\s.,!?;:)\]]/.test(nextCh);
        if (!overlaps && validStart && validEnd && !seen.has(uname.toLowerCase())) {
          seen.add(uname.toLowerCase());
          claimed.push([pos, end]);
          found.push(uname);
          break;
        }
        pos = end;
      }
    }
    return found;
  }

  function updateNotifyTargetUI() {
    const matched = extractMentionedUsers(adminNotifyInput?.value || "");
    const isPriv = matched.length > 0;
    if (adminNotifyTargetBar) {
      adminNotifyTargetBar.classList.toggle("is-private", isPriv);
      adminNotifyTargetBar.textContent = isPriv
        ? `🎯 Sending ONLY to: ${matched.map((n) => `@${n}`).join(", ")}`
        : "📢 Sending to: Everyone (all players)";
    }
    if (adminNotifySendBtn && !adminNotifySendBtn.disabled) {
      adminNotifySendBtn.textContent = isPriv
        ? `🎯 Send Private Alert (${matched.length})`
        : "📢 Send Notification to All Players";
    }
    return matched;
  }

  function hideMentionMenu() {
    mentionMatches = [];
    mentionSpan = null;
    mentionActiveIdx = 0;
    if (adminMentionMenu) {
      adminMentionMenu.hidden = true;
      adminMentionMenu.innerHTML = "";
    }
  }

  function insertMention(username) {
    if (!adminNotifyInput || !mentionSpan) return;
    const val = adminNotifyInput.value || "";
    const before = val.slice(0, mentionSpan.start);
    const after = val.slice(mentionSpan.end);
    const insert = `@${username} `;
    adminNotifyInput.value = before + insert + after;
    const nextPos = before.length + insert.length;
    adminNotifyInput.focus();
    adminNotifyInput.setSelectionRange(nextPos, nextPos);
    if (adminNotifyCount) adminNotifyCount.textContent = `${adminNotifyInput.value.length} / 280`;
    hideMentionMenu();
    updateNotifyTargetUI();
  }

  function renderMentionMenu() {
    if (!adminMentionMenu || !mentionMatches.length) {
      hideMentionMenu();
      return;
    }
    adminMentionMenu.innerHTML = "";
    mentionMatches.forEach((u, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.role = "option";
      btn.className = `mention-item${idx === mentionActiveIdx ? " active" : ""}`;
      btn.setAttribute("aria-selected", String(idx === mentionActiveIdx));
      const left = document.createElement("span");
      left.textContent = `@${u.username}`;
      const right = document.createElement("small");
      right.textContent = u.role === "admin" ? "ADMIN" : `Lvl ${Number(u.highestLevel) || 0}`;
      btn.append(left, right);
      btn.addEventListener("mousedown", (ev) => {
        ev.preventDefault(); // keep textarea focus!
        insertMention(u.username);
      });
      adminMentionMenu.appendChild(btn);
    });
    adminMentionMenu.hidden = false;
  }

  function refreshMentionAutocomplete() {
    if (!adminNotifyInput) return;
    const val = adminNotifyInput.value || "";
    const caret = typeof adminNotifyInput.selectionStart === "number" ? adminNotifyInput.selectionStart : val.length;
    const uptoCaret = val.slice(0, caret);
    const m = uptoCaret.match(/(?:^|[\s(,;:])@([^\n@]{0,28})$/);
    if (!m) {
      hideMentionMenu();
      return;
    }
    const query = m[1].toLowerCase();
    const start = caret - m[1].length - 1;
    const matches = cachedUsers
      .filter((u) => u && u.username && (!query || String(u.username).toLowerCase().includes(query)))
      .sort((a, b) => {
        const al = a.username.toLowerCase();
        const bl = b.username.toLowerCase();
        const aPre = query && al.startsWith(query) ? 0 : 1;
        const bPre = query && bl.startsWith(query) ? 0 : 1;
        return aPre - bPre || al.localeCompare(bl);
      })
      .slice(0, 8);
    if (!matches.length) {
      hideMentionMenu();
      return;
    }
    mentionSpan = { start, end: caret };
    mentionMatches = matches;
    mentionActiveIdx = 0;
    renderMentionMenu();
  }

  async function loadAdminNotifications(silent = false, refreshUsers = false) {
    try {
      if (refreshUsers || !cachedUsers.length) {
        api("/api/admin/users", { method: "GET" })
          .then((ud) => {
            if (Array.isArray(ud?.users)) {
              cachedUsers = ud.users;
              updateNotifyTargetUI();
            }
          })
          .catch(() => {});
      }
      const data = await api("/api/admin/notifications", { method: "GET" });
      cachedAdminNotifs = Array.isArray(data.notifications) ? data.notifications : [];
      renderAdminNotifications();
      updateNotifyTargetUI();
    } catch (err) {
      if (!silent) setFeedback(`Could not load notifications: ${err.message}`, true);
    }
  }

  adminNotifyInput?.addEventListener("input", () => {
    const len = (adminNotifyInput.value || "").length;
    if (adminNotifyCount) adminNotifyCount.textContent = `${len} / 280`;
    updateNotifyTargetUI();
    refreshMentionAutocomplete();
  });
  adminNotifyInput?.addEventListener("click", refreshMentionAutocomplete);
  adminNotifyInput?.addEventListener("keydown", (ev) => {
    if (!adminMentionMenu || adminMentionMenu.hidden || !mentionMatches.length) return;
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      mentionActiveIdx = (mentionActiveIdx + 1) % mentionMatches.length;
      renderMentionMenu();
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      mentionActiveIdx = (mentionActiveIdx - 1 + mentionMatches.length) % mentionMatches.length;
      renderMentionMenu();
    } else if (ev.key === "Enter" || ev.key === "Tab") {
      ev.preventDefault();
      const pick = mentionMatches[mentionActiveIdx];
      if (pick) insertMention(pick.username);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      hideMentionMenu();
    }
  });
  adminNotifyInput?.addEventListener("blur", () => {
    setTimeout(hideMentionMenu, 140);
  });
  adminNotifyRefreshBtn?.addEventListener("click", () => loadAdminNotifications(false, true));
  adminNotifyForm?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!adminNotifyInput) return;
    const message = adminNotifyInput.value.trim();
    if (!message) {
      setFeedback("Please write an announcement message first.", true);
      adminNotifyInput.focus();
      return;
    }
    if (!cachedUsers.length) {
      try {
        const ud = await api("/api/admin/users", { method: "GET" });
        if (Array.isArray(ud?.users)) cachedUsers = ud.users;
      } catch (_) {}
    }
    const targets = extractMentionedUsers(message);
    if (adminNotifySendBtn) {
      adminNotifySendBtn.disabled = true;
      adminNotifySendBtn.textContent = "Sending...";
    }
    try {
      const res = await api("/api/admin/notifications", {
        method: "POST",
        body: JSON.stringify(targets.length ? { message, targets } : { message }),
      });
      adminNotifyInput.value = "";
      if (adminNotifyCount) adminNotifyCount.textContent = "0 / 280";
      hideMentionMenu();
      cachedAdminNotifs = Array.isArray(res.notifications) ? res.notifications : cachedAdminNotifs;
      renderAdminNotifications();
      window.GoonGame?.refreshAnnouncements?.();
      setFeedback(
        targets.length
          ? `🎯 Private alert sent ONLY to ${targets.map((n) => `@${n}`).join(", ")}!`
          : "📢 Announcement sent to all players!"
      );
    } catch (err) {
      setFeedback(err.message, true);
    } finally {
      if (adminNotifySendBtn) {
        adminNotifySendBtn.disabled = false;
        updateNotifyTargetUI();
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
  // Audio Manager (Default + State-Based Regional Packs: Buzz / Hit / Miss / Shoot)
  // ---------------------------------------------------------
  function syncAudioPayload(audioObj) {
    const a = audioObj && typeof audioObj === "object" ? audioObj : {};
    currentAudio = {
      buzz: Array.isArray(a.buzz) ? a.buzz : [],
      hit: Array.isArray(a.hit) ? a.hit : [],
      miss: Array.isArray(a.miss) ? a.miss : [],
      shoot: Array.isArray(a.shoot) ? a.shoot : [],
    };
    audioMeta = {
      defaultPools: a.defaultPools && typeof a.defaultPools === "object"
        ? {
            buzz: a.defaultPools.buzz || [],
            hit: a.defaultPools.hit || [],
            miss: a.defaultPools.miss || [],
            shoot: a.defaultPools.shoot || [],
          }
        : { ...currentAudio },
      statePools: a.statePools && typeof a.statePools === "object" ? a.statePools : {},
      disabledDefaultAudio: Array.isArray(a.disabledDefaultAudio) ? a.disabledDefaultAudio : [],
      audioStates: Array.isArray(a.audioStates) ? a.audioStates : [],
      audioStateLabels: a.audioStateLabels && typeof a.audioStateLabels === "object" ? a.audioStateLabels : {},
      builtinShootEnabled: a.builtinShootEnabled !== false,
    };

    // Dynamically ensure saved custom regions appear with friendly labels (and remove deleted ones!)
    if (adminAudioRegionSelect) {
      const presetVals = new Set(["default", "KL", "TN", "KA", "MH", "AP", "TS", "DL", "GA"]);
      Array.from(adminAudioRegionSelect.options).forEach((opt) => {
        if (!presetVals.has(opt.value) && !audioMeta.audioStates.includes(opt.value)) {
          opt.remove();
        }
      });
      const existingVals = new Set(Array.from(adminAudioRegionSelect.options).map((o) => o.value));
      audioMeta.audioStates.forEach((st) => {
        if (!st || st === "default") return;
        const lbl = audioMeta.audioStateLabels[st] || `${st} (Custom)`;
        if (!existingVals.has(st)) {
          const opt = document.createElement("option");
          opt.value = st;
          opt.textContent = lbl;
          adminAudioRegionSelect.appendChild(opt);
          existingVals.add(st);
        } else if (!presetVals.has(st)) {
          const existing = Array.from(adminAudioRegionSelect.options).find((o) => o.value === st);
          if (existing) existing.textContent = lbl;
        }
      });
      if (!Array.from(adminAudioRegionSelect.options).some((o) => o.value === activeRegion)) {
        activeRegion = "default";
      }
      adminAudioRegionSelect.value = activeRegion;
    }
    updateAudioRegionHint();
  }

  function updateAudioRegionHint() {
    if (adminAudioDeleteRegionBtn) {
      adminAudioDeleteRegionBtn.hidden = activeRegion === "default";
    }
    if (!audioRegionHint) return;
    if (activeRegion === "default") {
      audioRegionHint.textContent = "Editing: Default (All Players) — used for every region unless overridden below.";
    } else {
      const label = adminAudioRegionSelect?.selectedOptions?.[0]?.textContent || activeRegion;
      audioRegionHint.textContent = `Editing: ${label} — players logging in from ${activeRegion} hear these clips (empty categories fall back to Default).`;
    }
  }

  adminAudioRegionSelect?.addEventListener("change", () => {
    activeRegion = adminAudioRegionSelect.value || "default";
    updateAudioRegionHint();
    renderAudioList();
  });

  // Delete entire custom region pack (removes all its audio clips + falls back players to Default!)
  adminAudioDeleteRegionBtn?.addEventListener("click", async () => {
    if (activeRegion === "default") return;
    const label = adminAudioRegionSelect?.selectedOptions?.[0]?.textContent || activeRegion;
    if (!window.confirm(`Delete the "${label}" audio pack and all its uploaded clips? Players from that region will fall back to Default.`)) return;
    try {
      const res = await api(`/api/audio-states/${encodeURIComponent(activeRegion)}`, { method: "DELETE" });
      const removedCode = activeRegion;
      activeRegion = "default";
      syncAudioPayload(res.audio);
      if (adminAudioRegionSelect) adminAudioRegionSelect.value = "default";
      updateAudioRegionHint();
      renderAudioList();
      await window.GoonGame?.reloadAudio?.();
      setFeedback(`Deleted region pack ${removedCode} (${res.removedClips || 0} clip(s) removed).`);
    } catch (err) {
      setFeedback(err.message, true);
    }
  });

  // Lookup any IP address worldwide -> detect exact State/Region & Country -> add & select region pack!
  async function lookupIpRegion(ip) {
    // Primary: ipwho.is (HTTPS, free, zero key, clean JSON)
    try {
      const r1 = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`);
      if (r1.ok) {
        const d = await r1.json();
        if (d && d.success !== false && (d.region || d.region_code || d.country)) {
          return {
            city: d.city || "",
            region: d.region || "",
            regionCode: d.region_code || d.region || "",
            country: d.country_code || d.country || "",
          };
        }
      }
    } catch (_) {}
    // Fallback: ipapi.co
    const r2 = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`);
    if (r2.ok) {
      const d = await r2.json();
      if (d && !d.error && (d.region || d.region_code || d.country_name)) {
        return {
          city: d.city || "",
          region: d.region || "",
          regionCode: d.region_code || d.region || "",
          country: d.country || d.country_name || "",
        };
      }
    }
    throw new Error("Could not find a valid state/region for that IP address.");
  }

  adminAudioIpLookupBtn?.addEventListener("click", async () => {
    const ip = (adminAudioIpInput?.value || "").trim();
    if (!ip) {
      setFeedback("Enter an IP address first (e.g. 103.21.244.0).", true);
      adminAudioIpInput?.focus();
      return;
    }
    if (adminAudioIpLookupBtn) {
      adminAudioIpLookupBtn.disabled = true;
      adminAudioIpLookupBtn.textContent = "Looking up…";
    }
    try {
      const info = await lookupIpRegion(ip);
      const rawCode = info.regionCode || info.region || info.country;
      const code = String(rawCode).trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, "_").slice(0, 24);
      const displayParts = [info.region || info.city, info.country].filter(Boolean);
      const label = `${displayParts.join(", ")} (${code})`;
      const res = await api("/api/audio-states", {
        method: "POST",
        body: JSON.stringify({ code, label }),
      });
      activeRegion = res.code || code;
      syncAudioPayload(res.audio);
      if (adminAudioRegionSelect) adminAudioRegionSelect.value = activeRegion;
      if (adminAudioIpInput) adminAudioIpInput.value = "";
      updateAudioRegionHint();
      renderAudioList();
      const locNote = [info.city, info.region, info.country].filter(Boolean).join(", ");
      setFeedback(`Found 📍 ${locNote} — added & selected "${activeRegion}"! Upload audio now.`);
    } catch (err) {
      setFeedback(err.message || "IP lookup failed.", true);
    } finally {
      if (adminAudioIpLookupBtn) {
        adminAudioIpLookupBtn.disabled = false;
        adminAudioIpLookupBtn.textContent = "🔍 Find Region";
      }
    }
  });
  adminAudioIpInput?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      adminAudioIpLookupBtn?.click();
    }
  });

  catBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeCat = btn.dataset.cat;
      catBtns.forEach((b) => b.classList.toggle("active", b === btn));
      audioCatHint.textContent = CAT_HINTS[activeCat] || "";
      renderAudioList();
    });
  });

  function renderAudioList() {
    const disabledSet = new Set(audioMeta.disabledDefaultAudio || []);
    adminAudioList.innerHTML = "";

    // Special row for the Built-in Default Shoot Pew/Pop (so admin can disable/enable or replace it!)
    if (activeRegion === "default" && activeCat === "shoot") {
      const bRow = document.createElement("div");
      const bOff = disabledSet.has("builtin://shoot");
      bRow.className = `audio-item${bOff ? " is-disabled" : ""}`;
      const bName = document.createElement("span");
      bName.className = "audio-name";
      bName.textContent = "Default Pew/Pop Synth";
      const bTag = document.createElement("span");
      bTag.className = "badge-builtin";
      bTag.textContent = bOff ? "OFF" : "DEFAULT";
      const bActs = document.createElement("div");
      bActs.className = "audio-item-actions";
      const bToggle = document.createElement("button");
      bToggle.type = "button";
      bToggle.className = "ink-btn mini-btn";
      bToggle.textContent = bOff ? "Enable" : "Disable";
      bToggle.title = "Toggle built-in shoot sound when no custom shoot clips exist";
      bToggle.addEventListener("click", async () => {
        try {
          const res = await api("/api/audio/default-toggle", {
            method: "POST",
            body: JSON.stringify({ path: "builtin://shoot", disabled: !bOff }),
          });
          syncAudioPayload(res.audio);
          renderAudioList();
          await window.GoonGame?.reloadAudio?.();
          setFeedback(bOff ? "Re-enabled default shoot sound." : "Disabled default shoot sound.");
        } catch (err) {
          setFeedback(err.message, true);
        }
      });
      bActs.appendChild(bToggle);
      bRow.appendChild(bName);
      bRow.appendChild(bTag);
      bRow.appendChild(bActs);
      adminAudioList.appendChild(bRow);
    }

    const list =
      activeRegion === "default"
        ? (audioMeta.defaultPools[activeCat] || [])
        : ((audioMeta.statePools[activeRegion] && audioMeta.statePools[activeRegion][activeCat]) || []);

    if (list.length === 0) {
      const empty = document.createElement("p");
      empty.className = "admin-desc small";
      empty.textContent =
        activeRegion === "default"
          ? `No custom files in default ${activeCat}/ yet.`
          : `No custom ${activeRegion} clips in ${activeCat}/ yet — players from ${activeRegion} currently hear Default.`;
      adminAudioList.appendChild(empty);
      return;
    }

    list.forEach((relPath) => {
      const cleanRel = String(relPath || "").split("?")[0];
      let name = cleanRel.split("/").pop() || "";
      try { name = decodeURIComponent(name); } catch (_) {}
      const isUploadedBlob = relPath.startsWith("/api/audio/blob") || relPath.startsWith("local://") || relPath.startsWith("data/audio_states/");
      const isStaticDefault = activeRegion === "default" && !relPath.startsWith("/api/audio/blob") && !relPath.startsWith("local://");
      const isDisabled = isStaticDefault && disabledSet.has(relPath);

      const row = document.createElement("div");
      row.className = `audio-item${isDisabled ? " is-disabled" : ""}`;

      const nameEl = document.createElement("span");
      nameEl.className = "audio-name";
      nameEl.textContent = name;
      nameEl.title = relPath;
      row.appendChild(nameEl);

      if (activeCat === "buzz" && name.toLowerCase() === "buzz1.mp3" && activeRegion === "default") {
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
          adminAudioPreview.src = `${cleanRel}?v=${Date.now()}`;
        }
        adminAudioPreview.play().catch(() => {});
      });
      actions.appendChild(playBtn);

      if (isStaticDefault) {
        const togBtn = document.createElement("button");
        togBtn.type = "button";
        togBtn.className = "ink-btn mini-btn";
        togBtn.textContent = isDisabled ? "Enable" : "Disable";
        togBtn.title = isDisabled ? "Re-enable this default clip" : "Disable this default clip";
        togBtn.addEventListener("click", async () => {
          try {
            const res = await api("/api/audio/default-toggle", {
              method: "POST",
              body: JSON.stringify({ path: relPath, disabled: !isDisabled }),
            });
            syncAudioPayload(res.audio);
            renderAudioList();
            await window.GoonGame?.reloadAudio?.();
            setFeedback(isDisabled ? `Enabled ${name}` : `Disabled ${name}`);
          } catch (err) {
            setFeedback(err.message, true);
          }
        });
        actions.appendChild(togBtn);
      } else if (isUploadedBlob) {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ink-btn mini-btn";
        delBtn.textContent = "×";
        delBtn.title = "Delete audio";
        delBtn.addEventListener("click", async () => {
          try {
            const delUrl =
              activeRegion === "default"
                ? `/api/audio/${activeCat}/${encodeURIComponent(name)}`
                : `/api/audio/state/${encodeURIComponent(activeRegion)}/${activeCat}/${encodeURIComponent(name)}`;
            const res = await api(delUrl, { method: "DELETE" });
            syncAudioPayload(res.audio);
            renderAudioList();
            await window.GoonGame?.reloadAudio?.();
            setFeedback(`Deleted ${name}`);
          } catch (err) {
            setFeedback(err.message, true);
          }
        });
        actions.appendChild(delBtn);
      }

      row.appendChild(actions);
      adminAudioList.appendChild(row);
    });
  }

  // Lightweight pure-JS mono WAV compressor & trimmer (cuts storage ~65-75%, plays on ALL devices including iOS!)
  function encodeAudioBufferToWav(audioBuf, maxSec, targetSr = 16000) {
    const srcSr = audioBuf.sampleRate;
    const outSr = Math.min(srcSr, targetSr);
    const limitSec = maxSec != null ? maxSec : audioBuf.duration;
    const totalSamples = Math.min(Math.floor(audioBuf.length), Math.floor(limitSec * srcSr));
    const ratio = srcSr / outSr;
    const outLen = Math.max(1, Math.floor(totalSamples / ratio));
    const chCount = audioBuf.numberOfChannels;

    // Peak-normalize lightly + mix down to mono 16-bit PCM with smooth 20ms tail fade-out
    let peak = 0.001;
    for (let i = 0; i < outLen; i += Math.max(1, Math.floor(outLen / 1200))) {
      const srcIdx = Math.min(totalSamples - 1, Math.floor(i * ratio));
      let s = 0;
      for (let c = 0; c < chCount; c++) s += audioBuf.getChannelData(c)[srcIdx] || 0;
      peak = Math.max(peak, Math.abs(s / chCount));
    }
    const gain = peak > 0.05 && peak < 0.9 ? Math.min(1.8, 0.92 / peak) : 1.0;

    const samples = new Int16Array(outLen);
    const fadeLen = Math.min(outLen, Math.floor(outSr * 0.02));
    for (let i = 0; i < outLen; i++) {
      const srcIdx = Math.min(totalSamples - 1, Math.floor(i * ratio));
      let sum = 0;
      for (let c = 0; c < chCount; c++) {
        sum += audioBuf.getChannelData(c)[srcIdx] || 0;
      }
      let val = Math.max(-1, Math.min(1, (sum / chCount) * gain));
      if (i >= outLen - fadeLen) {
        val *= (outLen - i) / Math.max(1, fadeLen);
      }
      samples[i] = val < 0 ? Math.round(val * 0x8000) : Math.round(val * 0x7fff);
    }

    const wavBuf = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(wavBuf);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, outSr, true);
    view.setUint32(28, outSr * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
      view.setInt16(44 + i * 2, samples[i], true);
    }
    return new Blob([wavBuf], { type: "audio/wav" });
  }

  function decodeAudioFile(file) {
    return file.arrayBuffer().then((ab) => {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ac = new AC();
      return ac.decodeAudioData(ab.slice(0)).finally(() => ac.close().catch(() => {}));
    });
  }

  function promptAudioTrim(catLabel, durationSec, maxSec) {
    if (!audioTrimModal || !audioTrimMsg) return Promise.resolve("trim");
    audioTrimMsg.textContent =
      `This ${catLabel} audio is ${durationSec.toFixed(2)}s long, which is over the ${maxSec.toFixed(2)}s limit. ` +
      `Replace it with a shorter file, or trim it cleanly to exactly ${maxSec.toFixed(2)}s and save?`;
    if (audioTrimSaveBtn) audioTrimSaveBtn.textContent = `✂ Trim to ${maxSec.toFixed(2)}s & Save`;
    audioTrimModal.hidden = false;
    return new Promise((resolve) => {
      const done = (choice) => {
        audioTrimModal.hidden = true;
        audioTrimSaveBtn?.removeEventListener("click", onTrim);
        audioTrimReplaceBtn?.removeEventListener("click", onRep);
        audioTrimCancelBtn?.removeEventListener("click", onCan);
        audioTrimCancelBtn2?.removeEventListener("click", onCan);
        resolve(choice);
      };
      const onTrim = () => done("trim");
      const onRep = () => done("replace");
      const onCan = () => done("cancel");
      audioTrimSaveBtn?.addEventListener("click", onTrim);
      audioTrimReplaceBtn?.addEventListener("click", onRep);
      audioTrimCancelBtn?.addEventListener("click", onCan);
      audioTrimCancelBtn2?.addEventListener("click", onCan);
    });
  }

  adminAudioUploadBtn.addEventListener("click", () => adminAudioFile.click());

  adminAudioFile.addEventListener("change", async () => {
    const files = Array.from(adminAudioFile.files || []);
    if (!files.length) return;
    adminAudioFile.value = "";

    const maxSec = AUDIO_MAX_SECONDS[activeCat] || null;
    const catLabels = { buzz: "Buzz", hit: "Hit", miss: "Miss Streak", shoot: "Shoot" };
    let uploaded = 0;

    try {
      let lastSavedSummary = "";
      for (const file of files) {
        let uploadBlob = file;
        let uploadName = file.name;
        const origKB = Math.round(file.size / 1024);

        setFeedback(`Optimizing ${file.name}…`);
        let decoded = null;
        try {
          decoded = await decodeAudioFile(file);
        } catch (_) {}

        let trimSec = null;
        if (decoded && maxSec != null && decoded.duration > maxSec + 0.01) {
          const action = await promptAudioTrim(catLabels[activeCat] || activeCat, decoded.duration, maxSec);
          if (action === "replace") {
            setFeedback("Pick a shorter audio file.");
            setTimeout(() => adminAudioFile.click(), 60);
            return;
          }
          if (action !== "trim") {
            setFeedback("Upload canceled.");
            continue;
          }
          trimSec = maxSec;
        }

        // Automatically compress to compact mono audio to save database space!
        if (decoded) {
          const targetSr = activeCat === "miss" ? 11025 : 16000;
          const compressed = encodeAudioBufferToWav(decoded, trimSec, targetSr);
          // Use compressed blob if smaller OR if we needed to trim it
          if (trimSec != null || compressed.size < file.size) {
            uploadBlob = compressed;
            uploadName = file.name.replace(/\.[^.]+$/, "") + ".wav";
          }
          const newKB = Math.round(uploadBlob.size / 1024);
          lastSavedSummary = ` (${origKB}KB → ${newKB}KB)`;
        }

        setFeedback(`Uploading ${uploadName} (${activeRegion})${lastSavedSummary}…`);
        const b64 = await fileToBase64(uploadBlob);
        const res = await api(`/api/audio/${activeCat}`, {
          method: "POST",
          body: JSON.stringify({
            filename: uploadName,
            dataBase64: b64,
            region: activeRegion,
          }),
        });
        syncAudioPayload(res.audio);
        uploaded += 1;
      }
      renderAudioList();
      await window.GoonGame?.reloadAudio?.();
      if (uploaded > 0) {
        const targetLabel = activeRegion === "default" ? "Default" : activeRegion;
        setFeedback(`Uploaded ${uploaded} clip(s) to ${targetLabel} → ${activeCat}/${lastSavedSummary}!`);
      }
    } catch (err) {
      setFeedback(err.message, true);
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
    if (stMirror) fctx.scale(-1, 1);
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

  faceMirrorBtn?.addEventListener("click", () => {
    stMirror = !stMirror;
    faceMirrorBtn.setAttribute("aria-pressed", String(stMirror));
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
