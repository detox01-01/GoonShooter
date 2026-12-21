/**
 * Skeeter Sniper — Hand-drawn stickman cartoon mosquito shooter.
 * All visuals are rendered using deterministic wobbly ink lines with subtle
 * flipbook animation "boil" for an authentic notebook doodle look.
 */
(() => {
  "use strict";

  const STORAGE_KEY = "skeeter_sniper_best_v1";

  // ---------------------------------------------------------
  // AUDIO-SYNC TUNING (edit these to dial in the exact feel!)
  // ---------------------------------------------------------
  // Positive = mosquito crosses EARLIER than the detected audio spike (in ms)
  // Negative = mosquito crosses LATER than the detected audio spike (in ms)
  // Tip: 16ms ≈ 1 frame at 60fps, so try 20, 50, 100, 150, etc.
  const FLYBY_LEAD_MS = 10;
  // Half-duration of the mosquito's crossing window in seconds (smaller = faster across screen)
  const MAX_HALF_FLYBY_SEC = 0.68;

  const TAUNTS = [
    "hehehe!",
    "missed me!",
    "bzzzz!",
    "too slow!",
    "nah nah!",
    "ez bro!",
    "over here!",
    "cant touch!",
  ];
  const SHOT_WORDS = ["PEW!", "POP!", "FWIP!", "THWOP!"];

  // DOM References
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const scoreEl = document.getElementById("scoreValue");
  const bestEl = document.getElementById("bestValue");
  const startBtn = document.getElementById("startBtn");
  const stopBtn = document.getElementById("stopBtn");
  const muteBtn = document.getElementById("muteBtn");
  const muteIcon = document.getElementById("muteIcon");
  const fullscreenBtn = document.getElementById("fullscreenBtn");
  const fullscreenIcon = document.getElementById("fullscreenIcon");
  const brandTitle = document.getElementById("brandTitle");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlaySubtitle = document.getElementById("overlaySubtitle");
  const overlayStartBtn = document.getElementById("overlayStartBtn");
  const nextLevelBtn = document.getElementById("nextLevelBtn");
  const continueBtn = document.getElementById("continueBtn");
  const overlayLbBtn = document.getElementById("overlayLbBtn");
  const leaderboardBtn = document.getElementById("leaderboardBtn");
  const leaderboardModal = document.getElementById("leaderboardModal");
  const lbRefreshBtn = document.getElementById("lbRefreshBtn");
  const lbCloseBtn = document.getElementById("lbCloseBtn");
  const lbList = document.getElementById("lbList");
  const lbFooter = document.getElementById("lbFooter");
  const playerDetailModal = document.getElementById("playerDetailModal");
  const pdBackBtn = document.getElementById("pdBackBtn");
  const pdCloseBtn = document.getElementById("pdCloseBtn");
  const pdTitle = document.getElementById("pdTitle");
  const pdBody = document.getElementById("pdBody");
  const ammoBadge = document.getElementById("ammoBadge");
  const profileProgressVal = document.getElementById("profileProgressVal");
  const summaryStats = document.getElementById("summaryStats");
  const statHitsLabel = document.getElementById("statHitsLabel");
  const statHits = document.getElementById("statHits");
  const statShots = document.getElementById("statShots");
  const statMissed = document.getElementById("statMissed");
  const statAccuracy = document.getElementById("statAccuracy");
  const audioStatusMsg = document.getElementById("audioStatusMsg");
  const levelBadge = document.getElementById("levelBadge");
  const meterBar = document.getElementById("meterBar");
  const meterFill = document.getElementById("meterFill");
  const meterText = document.getElementById("meterText");
  const meterTrack = document.querySelector(".meter-track");
  const starRow = document.getElementById("starRow");
  const starEls = Array.from(document.querySelectorAll("#starRow .star"));
  const playerChip = document.getElementById("playerChip");
  const playerNameText = document.getElementById("playerNameText");
  const playerProfileModal = document.getElementById("playerProfileModal");
  const profileCloseBtn = document.getElementById("profileCloseBtn");
  const profileNameVal = document.getElementById("profileNameVal");
  const profileRoleVal = document.getElementById("profileRoleVal");
  const profileBestVal = document.getElementById("profileBestVal");
  const profileLogoutBtn = document.getElementById("profileLogoutBtn");
  const playerNotice = document.getElementById("playerNotice");
  const playerLoginModal = document.getElementById("playerLoginModal");
  const playerLoginForm = document.getElementById("playerLoginForm");
  const playerNicknameInput = document.getElementById("playerNicknameInput");
  const playerPasswordInput = document.getElementById("playerPasswordInput");
  const playerLoginError = document.getElementById("playerLoginError");

  let currentPlayer = null;
  let noticeTimer = null;

  // Secret Admin Trigger: tap/click the tissue box 3 times continuously!
  let tissueBoxRect = { x: 0, y: 0, w: 0, h: 0 };
  let tissueTapCount = 0;
  let lastTissueTapMs = 0;
  let tissueTapHandledThisPointer = false;

  const sound = new window.SoundEngine();

  // Admin-configurable runtime settings (synced from server.py /api/config)
  let serverConfig = {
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
  let faceStickerImg = null;
  let loadedFaceSrc = null;

  // Responsive viewport state
  let width = 800;
  let height = 600;
  let dpr = 1;

  // Hand-drawn animation boil clock (~7 fps)
  let boilFrame = 0;
  let boilAccum = 0;
  let elapsed = 0;
  let lastTimestamp = 0;

  // Game & level state
  let running = false;
  let score = 0;
  let best = Number(localStorage.getItem(STORAGE_KEY) || 0) || 0;
  let level = 1;
  let levelTarget = 5;
  let levelHits = 0;
  let levelShots = 0;
  let levelMissed = 0;
  let shotsFired = 0;
  let mosquitoesMissed = 0;
  let isFirstBuzzInRun = true;
  let consecutiveMisses = 0;
  let nextMissTrigger = Math.random() < 0.5 ? 2 : 3;
  let levelCompleted = false;
  let spawnTimer = 0.9;
  let encounterToken = 0;
  let startingWatchdog = 0;
  let savedProgress = null; // { level, levelHits, levelShots, levelMissed, score, shotsFired, mosquitoesMissed, inProgress, attemptId }
  let lastProgressSaveMs = 0;
  let currentAttemptId = "";
  let lastEmptyFeedbackMs = 0;

  // Strict single-mosquito Doppler encounter state machine
  // phase: "idle" | "starting" | "approach" | "flyby"
  let encounter = {
    phase: "idle",
    fromLeft: true,
    duration: 2.6,
    peakTime: 1.3,
    enterTime: 0.78,
    exitTime: 1.82,
    audioTime: 0,
    audioLevel: 0,
    baseY: 180,
    waveAmp: 16,
    waveFreq: 3.4,
    phaseOffset: 0,
    speedFactor: 0, // 0..1 instantaneous Doppler zoom intensity
    escaped: false,
    shotFired: false, // STRICTLY 1 bullet per mosquito!
  };

  // Aim & recoil state
  let aimAngle = -Math.PI / 2; // straight up default
  let aimX = 400;
  let aimY = 180;
  let hasPointer = false;
  let pointerDown = false;
  let dragStarted = false;
  let activePointerId = null;
  let recoil = 0; // 0..1 spring kick
  let hitFlash = 0;
  let headExpression = "chill"; // "chill" | "annoyed" | "smug" | "shock" | "ecstatic"
  let expressionTimer = 0;
  let aimMotion = 0; // 0..1 energy from aiming movement (drives hand slide)
  let handSlidePhase = 0;
  let blinkTimer = 2.6;
  let blinkDuration = 0;
  let splashFountain = []; // big celebratory comic splash droplets on level complete

  // Dynamic entities
  let mosquitoes = [];
  let projectiles = [];
  let splats = [];
  let popups = [];
  let particles = [];
  let flyingTissues = [];
  let floorTissues = [];

  bestEl.textContent = String(best);

  // ---------------------------------------------------------
  // Deterministic hash & hand-drawn ink primitives
  // ---------------------------------------------------------
  function hash(a, b, c) {
    const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453123;
    return (x - Math.floor(x)) * 2 - 1;
  }

  function setInk(color = "#1e2329", lineWidth = 2.6, dash = null) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash(dash || []);
  }

  function wobbleLine(x1, y1, x2, y2, seed = 1, amp = 1.8) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const steps = Math.max(2, Math.min(18, Math.ceil(len / 22)));
    const nx = len > 0.001 ? -dy / len : 0;
    const ny = len > 0.001 ? dx / len : 0;

    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const edgeFade = i === 0 || i === steps ? 0.35 : 1;
      const j = hash(seed, i, boilFrame) * amp * edgeFade;
      const px = x1 + dx * t + nx * j;
      const py = y1 + dy * t + ny * j;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  function wobblePoly(points, closed = false, seed = 1, amp = 1.7) {
    if (points.length < 2) return;
    ctx.beginPath();
    const count = closed ? points.length : points.length - 1;
    let first = true;
    for (let s = 0; s < count; s++) {
      const p1 = points[s];
      const p2 = points[(s + 1) % points.length];
      const dx = p2[0] - p1[0];
      const dy = p2[1] - p1[1];
      const len = Math.hypot(dx, dy);
      const sub = Math.max(1, Math.min(10, Math.ceil(len / 24)));
      const nx = len > 0.001 ? -dy / len : 0;
      const ny = len > 0.001 ? dx / len : 0;
      for (let i = 0; i < sub; i++) {
        const t = i / sub;
        const j = hash(seed + s * 13, i, boilFrame) * amp;
        const px = p1[0] + dx * t + nx * j;
        const py = p1[1] + dy * t + ny * j;
        if (first) {
          ctx.moveTo(px, py);
          first = false;
        } else {
          ctx.lineTo(px, py);
        }
      }
    }
    if (closed) ctx.closePath();
    else {
      const last = points[points.length - 1];
      ctx.lineTo(
        last[0] + hash(seed + 99, 1, boilFrame) * amp * 0.5,
        last[1] + hash(seed + 99, 2, boilFrame) * amp * 0.5
      );
    }
    ctx.stroke();
  }

  function wobbleEllipse(cx, cy, rx, ry, seed = 1, amp = 1.6, segs = 20, rot = 0) {
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const pts = [];
    for (let i = 0; i < segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const j = hash(seed, i, boilFrame) * amp;
      const lx = Math.cos(ang) * (rx + j);
      const ly = Math.sin(ang) * (ry + j);
      pts.push([cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR]);
    }
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const next = pts[(i + 1) % pts.length];
      const mx = (p[0] + next[0]) * 0.5;
      const my = (p[1] + next[1]) * 0.5;
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.quadraticCurveTo(p[0], p[1], mx, my);
    }
    ctx.closePath();
    return pts;
  }

  function wobbleQuad(x0, y0, cx, cy, x1, y1, seed = 1, amp = 1.5, steps = 10) {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const inv = 1 - t;
      const bx = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
      const by = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;
      const jx = hash(seed, i * 2, boilFrame) * amp;
      const jy = hash(seed, i * 2 + 1, boilFrame) * amp;
      if (i === 0) ctx.moveTo(bx + jx, by + jy);
      else ctx.lineTo(bx + jx, by + jy);
    }
    ctx.stroke();
  }

  // ---------------------------------------------------------
  // Layout geometry derived from current viewport
  // ---------------------------------------------------------
  function getSceneMetrics() {
    const isPortrait = height > width * 1.1;
    const scale = Math.max(0.56, Math.min(1.18, Math.min(width / (isPortrait ? 430 : 880), height / (isPortrait ? 720 : 620))));
    const bedW = Math.min(width * (isPortrait ? 0.86 : 0.62), 540 * scale);
    const bedLeft = (width - bedW) * 0.5;
    const bedRight = bedLeft + bedW;
    const floorY = height - Math.max(24, height * 0.045);
    const bedH = 56 * scale;
    const mattressTop = floorY - 38 * scale - bedH;
    const headboardTop = mattressTop - 72 * scale;
    const footboardTop = mattressTop - 28 * scale;

    // Stickman head rests on pillow near left side
    const headX = bedLeft + bedW * 0.2;
    const headY = mattressTop - 22 * scale;
    const headR = 23 * scale;

    // Blanket covers chest -> footboard, pivot is the comedic blanket bump base
    const blanketLeft = bedLeft + bedW * 0.29;
    const pivotX = bedLeft + bedW * 0.54;
    const pivotY = mattressTop - 2 * scale;
    const bumpLen = (68 + 0) * scale;

    return {
      scale,
      isPortrait,
      bedW,
      bedLeft,
      bedRight,
      floorY,
      bedH,
      mattressTop,
      headboardTop,
      footboardTop,
      headX,
      headY,
      headR,
      blanketLeft,
      pivotX,
      pivotY,
      bumpLen,
    };
  }

  function getBumpTip(m) {
    const kick = recoil * 14 * m.scale;
    const len = m.bumpLen - kick;
    const tx = m.pivotX + Math.cos(aimAngle) * len;
    const ty = m.pivotY + Math.sin(aimAngle) * len;
    return { x: tx, y: ty, len };
  }

  function clampAimAngle(angle) {
    // Allow aiming mainly to top and both sides: [-174 deg, -6 deg]
    const minAng = -Math.PI + 0.1;
    const maxAng = -0.1;
    if (angle > 0) {
      // Below horizontal: snap to nearest side (left or right)
      return angle > Math.PI * 0.5 ? minAng : maxAng;
    }
    return Math.max(minAng, Math.min(maxAng, angle));
  }

  function updateAimFromPoint(px, py) {
    const m = getSceneMetrics();
    aimX = px;
    aimY = py;
    const raw = Math.atan2(py - m.pivotY, px - m.pivotX);
    const nextAngle = clampAimAngle(raw);
    const delta = Math.abs(nextAngle - aimAngle);
    if (delta > 0.002) {
      aimMotion = Math.min(1, aimMotion + Math.min(0.65, delta * 3.8));
    }
    aimAngle = nextAngle;
    hasPointer = true;
  }

  // ---------------------------------------------------------
  // Resize handling
  // ---------------------------------------------------------
  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    width = Math.max(300, Math.floor(rect.width));
    height = Math.max(320, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!hasPointer) {
      const m = getSceneMetrics();
      aimX = m.pivotX;
      aimY = m.pivotY - 180 * m.scale;
    }
  }

  window.addEventListener("resize", resize);
  resize();

  // ---------------------------------------------------------
  // Game actions
  // ---------------------------------------------------------
  function getTargetForLevel(lvl) {
    const levels = Array.isArray(serverConfig.levels) ? serverConfig.levels : [];
    if (lvl >= 1 && lvl <= levels.length) {
      const entry = levels[lvl - 1];
      const val = typeof entry === "object" ? Number(entry.target) : Number(entry);
      if (Number.isFinite(val) && val >= 1) return Math.round(val);
    }
    const inc = Math.max(1, Number(serverConfig.defaultTargetIncrement) || 2);
    if (levels.length > 0) {
      const last = levels[levels.length - 1];
      const lastVal = typeof last === "object" ? Number(last.target) : Number(last);
      const base = Number.isFinite(lastVal) && lastVal >= 1 ? Math.round(lastVal) : 5;
      return base + (lvl - levels.length) * inc;
    }
    return 5 + (lvl - 1) * inc;
  }

  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    serverConfig = { ...serverConfig, ...cfg };
    if (serverConfig.gameTitle && brandTitle) {
      brandTitle.textContent = serverConfig.gameTitle;
      document.title = serverConfig.gameTitle;
      if (!running && !levelCompleted && overlayTitle.textContent !== "Round Stopped!") {
        overlayTitle.textContent = serverConfig.gameTitle;
      }
    }

    // Update target for active level immediately (never retroactively break progress)
    levelTarget = getTargetForLevel(level);
    if (!running && levelHits === 0 && !levelCompleted) {
      overlaySubtitle.textContent = `Listen for the buzz… hit ${levelTarget} mosquitoes to clear Level ${level}!`;
    }

    // Load or clear WhatsApp-style cutout face sticker (never append ?v= to data: URLs)
    if (serverConfig.faceSticker) {
      const raw = String(serverConfig.faceSticker);
      const src = raw.startsWith("data:") ? raw : `${raw}?v=${serverConfig.faceVersion || 1}`;
      if (src !== loadedFaceSrc) {
        loadedFaceSrc = src;
        const img = new Image();
        img.onload = () => {
          if (loadedFaceSrc === src) faceStickerImg = img;
        };
        img.onerror = () => {
          if (loadedFaceSrc === src) faceStickerImg = null;
        };
        img.src = src;
      }
    } else {
      loadedFaceSrc = null;
      faceStickerImg = null;
    }

    updateHud();
  }

  async function fetchServerConfig() {
    try {
      const data = window.GoonAPI?.request
        ? await window.GoonAPI.request("/api/config", { method: "GET" })
        : await (await fetch("/api/config", { cache: "no-store" })).json();
      if (data && data.config) applyConfig(data.config);
    } catch (_) {
      // ignore
    }
  }

  function getProgressRatio() {
    return levelTarget > 0 ? Math.max(0, Math.min(1, levelHits / levelTarget)) : 0;
  }

  function updateHud() {
    scoreEl.textContent = String(score);
    bestEl.textContent = String(best);
    startBtn.disabled = running;
    stopBtn.disabled = !running;

    levelBadge.textContent = `LVL ${level}`;
    const pct = Math.round(getProgressRatio() * 100);
    meterFill.style.width = `${pct}%`;
    meterFill.classList.toggle("warm", pct >= 40 && pct < 80);
    meterFill.classList.toggle("hot", pct >= 80);
    if (meterBar) {
      meterBar.classList.toggle("warm-glow", pct >= 40 && pct < 80);
      meterBar.classList.toggle("hot-glow", pct >= 80);
    }
    meterText.textContent = `${levelHits} / ${levelTarget}`;
    if (meterTrack) {
      meterTrack.setAttribute("aria-valuemax", String(levelTarget));
      meterTrack.setAttribute("aria-valuenow", String(levelHits));
    }
    updateAmmoHud();
  }

  function newAttemptId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function isShotReady() {
    return running && encounter.phase === "flyby" && mosquitoes.length > 0 && !encounter.shotFired;
  }

  function updateAmmoHud() {
    if (!ammoBadge) return;
    const ready = isShotReady();
    ammoBadge.textContent = ready ? "● 1/1" : "○ 0/1";
    ammoBadge.classList.toggle("ready", ready);
    ammoBadge.classList.toggle("empty", !ready);
  }

  function triggerMeterBump() {
    if (!meterBar) return;
    meterBar.classList.remove("bump");
    // Force reflow so rapid consecutive hits replay the bounce cleanly
    void meterBar.offsetWidth;
    meterBar.classList.add("bump");
  }

  function resetEncounter() {
    encounterToken += 1;
    encounter.phase = "idle";
    encounter.audioTime = 0;
    encounter.audioLevel = 0;
    encounter.speedFactor = 0;
    encounter.escaped = false;
    encounter.shotFired = false;
    startingWatchdog = 0;
    updateAmmoHud();
  }

  function progressKey() {
    const uname = currentPlayer && currentPlayer.username ? currentPlayer.username.toLowerCase() : "__guest__";
    return `gs_progress_v1_${uname}`;
  }

  function persistProgress(snapshot, immediate = false) {
    savedProgress = {
      level: Math.max(1, Number(snapshot.level) || 1),
      levelHits: Math.max(0, Number(snapshot.levelHits) || 0),
      levelShots: Math.max(0, Number(snapshot.levelShots) || 0),
      levelMissed: Math.max(0, Number(snapshot.levelMissed) || 0),
      score: Math.max(0, Number(snapshot.score) || 0),
      shotsFired: Math.max(0, Number(snapshot.shotsFired) || 0),
      mosquitoesMissed: Math.max(0, Number(snapshot.mosquitoesMissed) || 0),
      inProgress: Boolean(snapshot.inProgress),
      attemptId: snapshot.attemptId || currentAttemptId || "",
      accountId: currentPlayer && currentPlayer.accountId ? String(currentPlayer.accountId) : "",
      updatedAt: Math.floor(Date.now() / 1000),
    };

    try {
      localStorage.setItem(progressKey(), JSON.stringify(savedProgress));
    } catch (_) {}

    const now = performance.now();
    if (!immediate && now - lastProgressSaveMs < 900) return;
    lastProgressSaveMs = now;

    if (currentPlayer && window.GoonAPI?.request) {
      window.GoonAPI.request("/api/player/progress", {
        method: "POST",
        body: JSON.stringify(savedProgress),
      }).catch(() => {});
    }
  }

  function loadLocalProgress() {
    try {
      const raw = localStorage.getItem(progressKey());
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function hasResumableProgress() {
    return Boolean(savedProgress && (savedProgress.level > 1 || savedProgress.levelHits > 0 || savedProgress.inProgress));
  }

  function renderIdleOverlayFromProgress() {
    if (running || levelCompleted) return;
    if (hasResumableProgress()) {
      const pLvl = savedProgress.level || 1;
      const pTgt = getTargetForLevel(pLvl);
      level = pLvl;
      levelTarget = pTgt;
      levelHits = Math.min(savedProgress.levelHits || 0, Math.max(0, pTgt - 1));
      levelShots = savedProgress.levelShots || 0;
      levelMissed = savedProgress.levelMissed || 0;
      score = savedProgress.score || 0;
      shotsFired = savedProgress.shotsFired || 0;
      mosquitoesMissed = savedProgress.mosquitoesMissed || 0;

      if (continueBtn) {
        continueBtn.textContent = savedProgress.inProgress && levelHits > 0
          ? `Continue Lvl ${pLvl} (${levelHits}/${pTgt})`
          : `Continue Level ${pLvl}`;
        continueBtn.hidden = false;
      }
      overlayStartBtn.hidden = false;
      overlayStartBtn.textContent = `Restart Lvl ${pLvl}`;
      overlayStartBtn.dataset.mode = "replay";
      overlayTitle.textContent = savedProgress.inProgress ? "Welcome Back!" : serverConfig.gameTitle || "Goon Shooter";
      overlaySubtitle.textContent = savedProgress.inProgress && levelHits > 0
        ? `Saved at Level ${pLvl} • ${levelHits}/${pTgt} hits • Score: ${score}`
        : `Saved at Level ${pLvl} • Target: ${pTgt} hits • Score: ${score}`;
      updateHud();
    } else {
      level = 1;
      levelTarget = getTargetForLevel(1);
      levelHits = 0;
      levelShots = 0;
      levelMissed = 0;
      score = 0;
      shotsFired = 0;
      mosquitoesMissed = 0;
      currentAttemptId = "";
      if (continueBtn) continueBtn.hidden = true;
      overlayStartBtn.hidden = false;
      overlayStartBtn.textContent = "Start Game";
      overlayStartBtn.dataset.mode = "fresh";
      overlayTitle.textContent = serverConfig.gameTitle || "Goon Shooter";
      overlaySubtitle.textContent = `Listen for the buzz… hit ${getTargetForLevel(1)} mosquitoes to clear Level 1!`;
    }
  }

  function beginLevel(lvl, { resetTotalScore = false, resumeState = null } = {}) {
    sound.unlock();
    level = Math.max(1, lvl);
    levelTarget = getTargetForLevel(level);

    if (resumeState) {
      levelHits = Math.max(0, Math.min(levelTarget - 1, Number(resumeState.levelHits) || 0));
      levelShots = Math.max(0, Number(resumeState.levelShots) || 0);
      levelMissed = Math.max(0, Number(resumeState.levelMissed) || 0);
      score = Math.max(0, Number(resumeState.score) || 0);
      shotsFired = Math.max(0, Number(resumeState.shotsFired) || 0);
      mosquitoesMissed = Math.max(0, Number(resumeState.mosquitoesMissed) || 0);
      currentAttemptId = resumeState.attemptId ? String(resumeState.attemptId) : newAttemptId();
    } else {
      levelHits = 0;
      levelShots = 0;
      levelMissed = 0;
      currentAttemptId = newAttemptId();
      if (resetTotalScore) {
        score = 0;
        shotsFired = 0;
        mosquitoesMissed = 0;
        flyingTissues = [];
        floorTissues = [];
      }
    }

    consecutiveMisses = 0;
    nextMissTrigger = Math.random() < 0.5 ? 2 : 3;
    isFirstBuzzInRun = true; // ALWAYS play buzz1.mp3 first when starting a game or level!
    levelCompleted = false;

    running = true;
    mosquitoes = [];
    projectiles = [];
    splats = [];
    popups = [];
    particles = [];
    splashFountain = [];
    recoil = 0;
    hitFlash = 0;
    aimMotion = 0;
    headExpression = "chill";
    expressionTimer = 0;
    resetEncounter();
    spawnTimer = 0.45;
    lastTimestamp = 0;

    overlay.classList.add("hidden");
    summaryStats.hidden = true;
    starRow.hidden = true;
    nextLevelBtn.hidden = true;
    if (continueBtn) continueBtn.hidden = true;
    overlayStartBtn.hidden = false;

    updateHud();
    persistProgress({ level, levelHits, levelShots, levelMissed, score, shotsFired, mosquitoesMissed, inProgress: true, attemptId: currentAttemptId }, true);
    trackPlayerActivity("start", level);
  }

  function trackPlayerActivity(event, lvl, extra = {}) {
    if (!currentPlayer || !window.GoonAPI?.request) return;
    window.GoonAPI.request("/api/player/activity", {
      method: "POST",
      body: JSON.stringify({ event, level: lvl, ...extra }),
    }).catch(() => {});
  }

  function startGame() {
    if (hasResumableProgress()) {
      continueSavedGame();
    } else {
      beginLevel(1, { resetTotalScore: true });
    }
  }

  function continueSavedGame() {
    if (!savedProgress) {
      beginLevel(1, { resetTotalScore: true });
      return;
    }
    if (savedProgress.inProgress) {
      beginLevel(savedProgress.level, { resumeState: savedProgress });
    } else {
      score = Math.max(0, Number(savedProgress.score) || 0);
      shotsFired = Math.max(0, Number(savedProgress.shotsFired) || 0);
      mosquitoesMissed = Math.max(0, Number(savedProgress.mosquitoesMissed) || 0);
      beginLevel(savedProgress.level, { resetTotalScore: false });
    }
  }

  function startNextLevel() {
    beginLevel(level + 1, { resetTotalScore: false });
  }

  function replayCurrentLevel() {
    beginLevel(level, { resetTotalScore: false });
  }

  function completeLevel() {
    running = false;
    levelCompleted = true;
    sound.stopMosquitoTaunt();
    resetEncounter();
    mosquitoes = [];
    projectiles = [];
    headExpression = "ecstatic";
    expressionTimer = 0;

    // Big celebratory white comic splash fountain + confetti erupting from the blanket bump tip!
    const m = getSceneMetrics();
    const tip = getBumpTip(m);
    splashFountain = [];
    for (let i = 0; i < 42; i++) {
      const spread = (Math.random() - 0.5) * 0.95;
      const a = aimAngle + spread;
      const spd = (190 + Math.random() * 430) * Math.max(0.8, m.scale);
      splashFountain.push({
        x: tip.x,
        y: tip.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 65 * m.scale,
        r: (4.5 + Math.random() * 8.5) * Math.max(0.8, m.scale),
        life: 1.05 + Math.random() * 0.75,
        maxLife: 1.8,
        seed: i * 17,
      });
    }
    for (let i = 0; i < 36; i++) {
      const ang = -Math.PI * 0.08 - Math.random() * Math.PI * 0.84;
      const spd = (150 + Math.random() * 300) * m.scale;
      particles.push({
        x: tip.x + (Math.random() - 0.5) * 28,
        y: tip.y - 10 * m.scale,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.95 + Math.random() * 0.75,
        maxLife: 1.7,
        size: 4 + Math.random() * 5,
        color: ["#fffdf6", "#ffd338", "#ff7882", "#72b4ff"][i % 4],
      });
    }
    recoil = 1;

    sound.playLevelComplete();

    const acc = levelShots > 0 ? Math.round((levelHits / levelShots) * 100) : 0;
    let stars = 1;
    if (levelShots > 0 && levelHits / levelShots >= 0.55 && levelMissed <= 2) {
      stars = 3;
    } else if ((levelShots > 0 && levelHits / levelShots >= 0.32) || levelMissed <= 5) {
      stars = 2;
    }
    trackPlayerActivity("level_complete", level, {
      stars,
      hits: levelHits,
      shots: levelShots,
      missed: levelMissed,
      score,
      attemptId: currentAttemptId,
    });

    overlayTitle.textContent = `Level ${level} Complete!`;
    overlaySubtitle.textContent =
      stars === 3
        ? `Flawless aim! Next target: ${getTargetForLevel(level + 1)} hits.`
        : stars === 2
        ? `Nice streak! Ready for Level ${level + 1} (${getTargetForLevel(level + 1)} hits)?`
        : `Cleared Level ${level}! Beat Level ${level + 1} for more stars.`;

    starEls.forEach((el, idx) => {
      el.classList.toggle("earned", idx < stars);
    });
    starRow.hidden = false;

    statHitsLabel.textContent = "Target";
    statHits.textContent = `${levelHits}/${levelTarget}`;
    statShots.textContent = String(levelShots);
    statMissed.textContent = String(levelMissed);
    statAccuracy.textContent = `${acc}%`;
    summaryStats.hidden = false;

    nextLevelBtn.textContent = `Level ${level + 1} →`;
    nextLevelBtn.hidden = false;
    if (continueBtn) continueBtn.hidden = true;
    overlayStartBtn.hidden = false;
    overlayStartBtn.textContent = "Replay Level";
    overlayStartBtn.dataset.mode = "replay";
    overlay.classList.remove("hidden");

    // Save progress immediately pointing at the NEXT level so leaving & returning resumes here!
    persistProgress(
      {
        level: level + 1,
        levelHits: 0,
        levelShots: 0,
        levelMissed: 0,
        score,
        shotsFired,
        mosquitoesMissed,
        inProgress: false,
      },
      true
    );
    updateHud();
  }

  function stopGame() {
    if (!running && levelCompleted) return;
    running = false;
    levelCompleted = false;
    sound.stopMosquitoTaunt();
    resetEncounter();

    // Save exact mid-level progress so player can continue right where they stopped!
    persistProgress(
      {
        level,
        levelHits,
        levelShots,
        levelMissed,
        score,
        shotsFired,
        mosquitoesMissed,
        inProgress: true,
        attemptId: currentAttemptId,
      },
      true
    );

    if (levelShots > 0 || levelHits > 0 || levelMissed > 0) {
      trackPlayerActivity("level_attempt", level, {
        hits: levelHits,
        shots: levelShots,
        missed: levelMissed,
        score,
        attemptId: currentAttemptId,
      });
    }

    const acc = levelShots > 0 ? Math.round((levelHits / levelShots) * 100) : 0;
    overlayTitle.textContent = "Round Paused!";
    overlaySubtitle.textContent = `Level ${level} • ${levelHits}/${levelTarget} hits • Score: ${score}`;
    starRow.hidden = true;
    nextLevelBtn.hidden = true;
    statHitsLabel.textContent = "Hits";
    statHits.textContent = `${levelHits}/${levelTarget}`;
    statShots.textContent = String(levelShots);
    statMissed.textContent = String(levelMissed);
    statAccuracy.textContent = `${acc}%`;
    summaryStats.hidden = false;

    if (continueBtn) {
      continueBtn.textContent = `Continue Lvl ${level} (${levelHits}/${levelTarget})`;
      continueBtn.hidden = false;
    }
    overlayStartBtn.hidden = false;
    overlayStartBtn.textContent = `Restart Lvl ${level}`;
    overlayStartBtn.dataset.mode = "replay";

    overlay.classList.remove("hidden");

    mosquitoes = [];
    projectiles = [];
    updateHud();
  }

  function recordMiss() {
    mosquitoesMissed += 1;
    levelMissed += 1;
    consecutiveMisses += 1;
    headExpression = "shock";
    expressionTimer = 0.75;

    if (consecutiveMisses >= nextMissTrigger) {
      const playedCustom = sound.playMissStreak();
      if (!playedCustom) {
        sound.playMissEscape();
      }
      consecutiveMisses = 0;
      nextMissTrigger = Math.random() < 0.5 ? 2 : 3;
    } else {
      sound.playMissEscape();
    }
    persistProgress({ level, levelHits, levelShots, levelMissed, score, shotsFired, mosquitoesMissed, inProgress: true, attemptId: currentAttemptId }, false);
  }

  function dopplerEase(u) {
    const k = 3.2;
    const clamped = Math.max(0, Math.min(1, u));
    return 0.5 + Math.atan(k * (clamped - 0.5)) / (2 * Math.atan(k * 0.5));
  }

  function dopplerSpeedNorm(u) {
    // 0..1 intensity curve peaking sharply at u = 0.5 (audio spike!)
    const k = 3.2;
    const d = k * (u - 0.5);
    return 1 / (1 + d * d);
  }

  async function startMosquitoEncounter() {
    if (!running || encounter.phase !== "idle" || mosquitoes.length > 0) return;

    const myToken = ++encounterToken;
    const m = getSceneMetrics();
    const fromLeft = Math.random() < 0.5;
    const minY = Math.max(54, height * 0.11);
    const maxY = Math.max(minY + 60, m.mattressTop - 110 * m.scale);
    const baseY = minY + Math.random() * (maxY - minY);

    encounter.phase = "starting";
    encounter.fromLeft = fromLeft;
    encounter.baseY = baseY;
    encounter.waveAmp = (10 + Math.random() * 18) * m.scale;
    encounter.waveFreq = 3.2 + Math.random() * 2.0;
    encounter.phaseOffset = Math.random() * Math.PI * 2;
    encounter.audioTime = 0;
    encounter.audioLevel = 0;
    encounter.speedFactor = 0;
    encounter.escaped = false;

    headExpression = "annoyed";
    expressionTimer = 0;

    // Start audio FIRST before the mosquito appears on screen!
    // Always plays buzz1.mp3 on the very first flyby of every game/level!
    const useFirstBuzz = isFirstBuzzInRun;
    isFirstBuzzInRun = false;
    startingWatchdog = 0;

    let timing;
    try {
      timing = await sound.playSingleTaunt({
        fromLeft,
        useFirstBuzz,
        onEnded: () => {
          if (!running || myToken !== encounterToken) return;
          if (mosquitoes.length > 0) {
            mosquitoes = [];
            recordMiss();
          }
          encounter.phase = "idle";
          encounter.speedFactor = 0;
          spawnTimer = 0.9 + Math.random() * 1.4;
        },
      });
    } catch (err) {
      console.warn("Mosquito audio failed to start, retrying cleanly:", err);
      if (running && myToken === encounterToken) {
        encounter.phase = "idle";
        spawnTimer = 0.7;
      }
      return;
    }

    if (!running || myToken !== encounterToken) {
      sound.stopMosquitoTaunt();
      return;
    }

    const duration = Math.max(0.8, (timing && timing.duration) || 2.6);
    const rawPeak = Math.max(duration * 0.25, Math.min(duration * 0.75, (timing && timing.peakTime) || duration * 0.5));
    const leadSec = FLYBY_LEAD_MS / 1000;
    const peakTime = Math.max(0.25, Math.min(duration - 0.12, rawPeak - leadSec));
    // Flyby window centered on the exact audio spike (audio plays BEFORE mosquito appears!)
    const maxAllowedHalf = Math.min(peakTime * 0.78, (duration - peakTime) * 0.92);
    const halfFlyby = Math.max(0.28, Math.min(MAX_HALF_FLYBY_SEC, duration * 0.28, maxAllowedHalf));

    encounter.duration = duration;
    encounter.peakTime = peakTime;
    encounter.enterTime = Math.max(0.18, peakTime - halfFlyby);
    encounter.exitTime = Math.min(duration - 0.04, peakTime + halfFlyby);
    encounter.phase = "approach";
  }

  function spawnFlybyMosquito() {
    const m = getSceneMetrics();
    const r = Math.max(22, 24 * m.scale);
    const fromLeft = encounter.fromLeft;
    encounter.shotFired = false; // Reload fresh single bullet for this mosquito!
    mosquitoes = [
      {
        id: Math.random(),
        x: fromLeft ? -48 : width + 48,
        y: encounter.baseY,
        baseY: encounter.baseY,
        dir: fromLeft ? 1 : -1,
        r,
        wingPhase: Math.random() * 10,
        tauntText: TAUNTS[Math.floor(Math.random() * TAUNTS.length)],
        seed: Math.floor(Math.random() * 1000),
      },
    ];
    updateAmmoHud();
  }

  function fireShot(targetX, targetY) {
    if (!running) return;
    if (typeof targetX === "number" && typeof targetY === "number") {
      updateAimFromPoint(targetX, targetY);
    }

    // Prevent rapid firing: strictly 1 bullet per active mosquito!
    if (!isShotReady()) {
      const nowMs = performance.now();
      if (nowMs - lastEmptyFeedbackMs > 380) {
        lastEmptyFeedbackMs = nowMs;
        if (ammoBadge) {
          ammoBadge.classList.remove("shake");
          void ammoBadge.offsetWidth;
          ammoBadge.classList.add("shake");
        }
        const mEmpty = getSceneMetrics();
        const tipEmpty = getBumpTip(mEmpty);
        popups.push({
          x: tipEmpty.x + Math.cos(aimAngle) * 18 * mEmpty.scale,
          y: tipEmpty.y + Math.sin(aimAngle) * 18 * mEmpty.scale - 10,
          text: encounter.shotFired ? "1 SHOT ONLY!" : "WAIT FOR BUZZ!",
          color: "#ff6e78",
          life: 0.45,
          maxLife: 0.45,
          vy: -28,
          scale: 0.72,
        });
      }
      return;
    }

    encounter.shotFired = true;
    updateAmmoHud();

    const m = getSceneMetrics();
    const tip = getBumpTip(m);
    // Boost projectile speed on wider desktop screens so long shots feel snappy & fair
    const desktopBoost = width >= 760 ? Math.min(1.68, 1 + (width - 600) / 880) : 1.0;
    const speed = 980 * Math.max(0.85, m.scale) * desktopBoost;

    projectiles.push({
      x: tip.x,
      y: tip.y,
      prevX: tip.x,
      prevY: tip.y,
      vx: Math.cos(aimAngle) * speed,
      vy: Math.sin(aimAngle) * speed,
      r: 7.5 * m.scale,
      life: 1.6,
      seed: Math.floor(Math.random() * 500),
    });

    shotsFired += 1;
    levelShots += 1;
    recoil = 1;
    sound.playGunShot();

    // Small glossy white liquid splash droplets spraying from the tip on fire
    for (let i = 0; i < 8; i++) {
      const spread = aimAngle + (Math.random() - 0.5) * 0.92;
      const spd = (65 + Math.random() * 145) * m.scale;
      particles.push({
        x: tip.x,
        y: tip.y,
        vx: Math.cos(spread) * spd,
        vy: Math.sin(spread) * spd,
        life: 0.34 + Math.random() * 0.22,
        maxLife: 0.56,
        size: (2.8 + Math.random() * 3.6) * Math.max(0.85, m.scale),
        color: "#ffffff",
        outline: true,
        teardrop: true,
      });
    }
    // Tiny white splash flash at the nozzle
    splats.push({
      x: tip.x + Math.cos(aimAngle) * 6 * m.scale,
      y: tip.y + Math.sin(aimAngle) * 6 * m.scale,
      r: 10 * m.scale,
      life: 0.16,
      maxLife: 0.16,
      seed: Math.floor(Math.random() * 500),
      isNozzleFlash: true,
    });

    // Comic "PEW!" word bubble
    const word = SHOT_WORDS[Math.floor(Math.random() * SHOT_WORDS.length)];
    popups.push({
      x: tip.x + Math.cos(aimAngle) * 20 * m.scale,
      y: tip.y + Math.sin(aimAngle) * 18 * m.scale - 6,
      text: word,
      color: "#2d62a3",
      life: 0.48,
      maxLife: 0.48,
      vy: -36,
      scale: 0.85,
    });
  }

  // Distance from point (cx, cy) to segment (x1, y1)-(x2, y2) for tunnel-free hit detection
  function pointToSegmentDist(cx, cy, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 0.0001) return Math.hypot(cx - x1, cy - y1);
    const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lenSq));
    return Math.hypot(cx - (x1 + t * dx), cy - (y1 + t * dy));
  }

  function handleHit(mq) {
    score += 1;
    levelHits += 1;
    consecutiveMisses = 0; // Hit breaks any continuous miss streak!
    if (score > best) {
      best = score;
      localStorage.setItem(STORAGE_KEY, String(best));
      if (currentPlayer && window.GoonAPI?.request) {
        window.GoonAPI.request("/api/player/score", {
          method: "POST",
          body: JSON.stringify({ score: best }),
        }).catch(() => {});
      }
    }
    hitFlash = 1;
    headExpression = "smug";
    expressionTimer = 0.95;

    // Immediately stop the mosquito buzz audio
    sound.stopMosquitoTaunt();
    resetEncounter();
    sound.playHit();

    splats.push({
      x: mq.x,
      y: mq.y,
      r: mq.r * 1.35,
      dir: mq.dir,
      life: 1.05,
      maxLife: 1.05,
      seed: mq.seed + 7,
      rot: (Math.random() - 0.5) * 0.35,
      drips: [
        { ox: -0.52, len: 18 + Math.random() * 16, w: 5.5 },
        { ox: -0.14, len: 26 + Math.random() * 20, w: 6.8 },
        { ox: 0.24, len: 20 + Math.random() * 18, w: 5.8 },
        { ox: 0.56, len: 14 + Math.random() * 12, w: 4.5 },
      ],
    });

    popups.push({
      x: mq.x,
      y: mq.y - 18,
      text: "+1!",
      color: "#d93b48",
      life: 0.85,
      maxLife: 0.85,
      vy: -56,
      scale: 1.25,
    });

    // Flying glossy white liquid splash droplets bursting off the mosquito
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.24;
      const spd = 80 + Math.random() * 195;
      particles.push({
        x: mq.x,
        y: mq.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        life: 0.52 + Math.random() * 0.38,
        maxLife: 0.9,
        size: 3.4 + Math.random() * 5.6,
        color: i % 6 === 0 ? "#eef6ff" : "#ffffff",
        outline: true,
        teardrop: true,
      });
    }

    // Drop a big, realistic crumpled tissue paper ball right below the stickman's hand!
    const m = getSceneMetrics();
    const tip = getBumpTip(m);
    const gripDist = tip.len * 0.48;
    const startX = m.pivotX + Math.cos(aimAngle) * gripDist;
    const startY = m.pivotY + Math.sin(aimAngle) * gripDist;
    const targetFloorX = Math.max(
      m.bedLeft + 26 * m.scale,
      Math.min(m.bedRight - 36 * m.scale, startX + (Math.random() - 0.5) * 58 * m.scale)
    );
    const flightTime = 0.56 + Math.random() * 0.14;
    const grav = 640 * Math.max(0.85, m.scale);
    const landY = m.floorY - (6 + Math.random() * 10) * m.scale;
    const vx = (targetFloorX - startX) / flightTime;
    const vy = (landY - startY - 0.5 * grav * flightTime * flightTime) / flightTime - 25 * m.scale;
    flyingTissues.push({
      x: startX,
      y: startY,
      vx,
      vy,
      grav,
      landY,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() < 0.5 ? -1 : 1) * (3.2 + Math.random() * 3.5),
      r: (11 + Math.random() * 3.5) * Math.max(0.84, m.scale),
      seed: Math.floor(Math.random() * 999),
      bounced: false,
    });

    updateHud();
    triggerMeterBump();

    if (levelHits >= levelTarget) {
      completeLevel();
      return;
    }

    persistProgress({ level, levelHits, levelShots, levelMissed, score, shotsFired, mosquitoesMissed, inProgress: true, attemptId: currentAttemptId }, true);
    spawnTimer = 1.1 + Math.random() * 1.25;
  }

  // ---------------------------------------------------------
  // Simulation step
  // ---------------------------------------------------------
  function update(dt) {
    elapsed += dt;
    boilAccum += dt;
    if (boilAccum >= 0.14) {
      boilAccum = 0;
      boilFrame = (boilFrame + 1) % 1000;
    }

    recoil = Math.max(0, recoil - dt * 5.2);
    hitFlash = Math.max(0, hitFlash - dt * 4.5);
    aimMotion = Math.max(0, aimMotion - dt * 1.9);

    // Subtle hand sliding rhythm when actively moving aim or when hype climbs near 100%
    const hypeIdleMotion = running ? getProgressRatio() * 0.28 : 0.08;
    handSlidePhase += dt * (4.2 + (aimMotion + hypeIdleMotion) * 16.0);

    // Natural blinking clock
    if (blinkDuration > 0) {
      blinkDuration -= dt;
    } else {
      blinkTimer -= dt;
      if (blinkTimer <= 0) {
        blinkDuration = 0.13;
        blinkTimer = 2.4 + Math.random() * 3.1;
      }
    }

    // Celebratory white comic splash fountain droplets
    for (let i = splashFountain.length - 1; i >= 0; i--) {
      const drop = splashFountain[i];
      drop.life -= dt;
      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
      drop.vy += 420 * dt;
      drop.vx *= 0.992;
      if (drop.life <= 0) splashFountain.splice(i, 1);
    }

    if (expressionTimer > 0) {
      expressionTimer -= dt;
      if (expressionTimer <= 0) {
        headExpression = encounter.phase === "approach" || encounter.phase === "flyby" ? "annoyed" : "chill";
      }
    }

    if (running) {
      // STRICTLY ONE mosquito encounter at a time
      if (encounter.phase === "idle") {
        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          startMosquitoEncounter();
        }
      } else if (encounter.phase === "starting") {
        // Watchdog guarantees an audio promise can never stall the game forever
        startingWatchdog += dt;
        if (startingWatchdog > 2.5) {
          resetEncounter();
          spawnTimer = 0.6;
        }
      } else if (encounter.phase === "approach" || encounter.phase === "flyby") {
        const t = sound.getTauntTime();
        encounter.audioTime = t;
        encounter.audioLevel = sound.getTauntLevel(t);

        if (encounter.phase === "approach") {
          // Keep audio panned to the incoming edge while mosquito is off-screen
          sound.setTauntPan(encounter.fromLeft ? -0.9 : 0.9);
          if (t >= encounter.enterTime) {
            encounter.phase = "flyby";
            spawnFlybyMosquito();
          }
        }

        if (encounter.phase === "flyby" && mosquitoes.length > 0) {
          const mq = mosquitoes[0];
          const span = Math.max(0.25, encounter.exitTime - encounter.enterTime);
          const u = (t - encounter.enterTime) / span;
          const eased = dopplerEase(u);
          encounter.speedFactor = dopplerSpeedNorm(u);

          const startX = encounter.fromLeft ? -52 : width + 52;
          const endX = encounter.fromLeft ? width + 52 : -52;
          mq.x = startX + (endX - startX) * eased;
          mq.y = encounter.baseY + Math.sin(elapsed * encounter.waveFreq + encounter.phaseOffset) * encounter.waveAmp;
          mq.wingPhase += dt * (44 + encounter.speedFactor * 42);

          // Live stereo racing-car pan synced directly to horizontal screen position
          const pan = Math.max(-0.95, Math.min(0.95, (mq.x / Math.max(1, width)) * 1.9 - 0.95));
          sound.setTauntPan(pan);

          // Exited far side without being shot
          if (u >= 1.0 && !encounter.escaped) {
            encounter.escaped = true;
            mosquitoes = [];
            recordMiss();
            // Let the rest of the audio finish smoothly before onEnded resets encounter to idle
            encounter.phase = "tail";
            encounter.speedFactor = 0;
            updateAmmoHud();
          }
        }
      } else if (encounter.phase === "tail") {
        // Safety guard in case onEnded doesn't fire quickly enough
        if (!sound.isTauntPlaying()) {
          encounter.phase = "idle";
          spawnTimer = 0.85 + Math.random() * 1.3;
        }
      }

      // Update projectiles & check swept collision
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.prevX = p.x;
        p.prevY = p.y;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;

        let hit = false;
        for (let j = mosquitoes.length - 1; j >= 0; j--) {
          const mq = mosquitoes[j];
          // Slightly generous touch-friendly hitbox for the fast Doppler zoom
          const dist = pointToSegmentDist(mq.x, mq.y, p.prevX, p.prevY, p.x, p.y);
          if (dist <= mq.r + p.r + 14) {
            mosquitoes.splice(j, 1);
            handleHit(mq);
            hit = true;
            break;
          }
        }

        if (hit || p.life <= 0 || p.x < -60 || p.x > width + 60 || p.y < -60 || p.y > height + 60) {
          projectiles.splice(i, 1);
        }
      }
    }

    // Splats
    for (let i = splats.length - 1; i >= 0; i--) {
      splats[i].life -= dt;
      if (splats[i].life <= 0) splats.splice(i, 1);
    }

    // Popups
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.life -= dt;
      pop.y += pop.vy * dt;
      pop.vy *= 0.94;
      if (pop.life <= 0) popups.splice(i, 1);
    }

    // Tossed crumpled tissue paper balls arching to the floor
    for (let i = flyingTissues.length - 1; i >= 0; i--) {
      const t = flyingTissues[i];
      t.vy += t.grav * dt;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.rot += t.vRot * dt;
      t.x = Math.max(12, Math.min(width - 12, t.x));

      if (t.y >= t.landY && t.vy > 0) {
        t.y = t.landY;
        if (!t.bounced) {
          t.bounced = true;
          t.vy = -t.vy * 0.28;
          t.vx *= 0.42;
          t.vRot *= 0.45;
        } else {
          flyingTissues.splice(i, 1);
          floorTissues.push({
            x: t.x,
            y: t.landY,
            r: t.r,
            rot: t.rot,
            seed: t.seed,
          });
          if (floorTissues.length > 36) {
            floorTissues.shift();
          }
        }
      }
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 180 * dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }
  }

  // ---------------------------------------------------------
  // Rendering (100% hand-drawn ink aesthetic)
  // ---------------------------------------------------------
  function drawTissueBox(tx, ty, scale) {
    const bw = 38 * scale;
    const bh = 20 * scale;
    // Update secret clickable hitbox (includes fluttering tissues + comfortable touch padding)
    const pad = Math.max(10, 14 * scale);
    tissueBoxRect = {
      x: tx - pad,
      y: ty - 22 * scale - pad * 0.5,
      w: bw + pad * 2,
      h: bh + 22 * scale + pad,
    };

    // Two soft fluttering white tissues poking out the top slot
    const flutter = Math.sin(elapsed * 2.8) * 2.2 * scale;
    ctx.fillStyle = "#fffdf6";
    ctx.beginPath();
    ctx.moveTo(tx + bw * 0.28, ty + 2 * scale);
    ctx.quadraticCurveTo(tx + bw * 0.12, ty - 16 * scale + flutter, tx + bw * 0.42, ty - 20 * scale + flutter);
    ctx.quadraticCurveTo(tx + bw * 0.56, ty - 10 * scale, tx + bw * 0.52, ty + 2 * scale);
    ctx.closePath();
    ctx.fill();
    setInk("#1e2329", 1.8);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(tx + bw * 0.46, ty + 2 * scale);
    ctx.quadraticCurveTo(tx + bw * 0.62, ty - 15 * scale - flutter * 0.7, tx + bw * 0.84, ty - 13 * scale - flutter * 0.7);
    ctx.quadraticCurveTo(tx + bw * 0.76, ty - 4 * scale, tx + bw * 0.72, ty + 2 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Box body (pastel sky-blue hand-drawn tissue box)
    ctx.fillStyle = "#d9ecff";
    ctx.fillRect(tx, ty, bw, bh);
    setInk("#1e2329", 2.1);
    wobblePoly(
      [
        [tx, ty],
        [tx + bw, ty],
        [tx + bw, ty + bh],
        [tx, ty + bh],
      ],
      true,
      61,
      0.8
    );
    // Cute decorative stripe across the box
    setInk("#2d62a3", 2.0);
    wobbleLine(tx + 2, ty + bh * 0.56, tx + bw - 2, ty + bh * 0.56, 62, 0.5);
    // Top oval opening
    ctx.fillStyle = "#2b3b55";
    wobbleEllipse(tx + bw * 0.5, ty + 2.5 * scale, bw * 0.28, 3 * scale, 63, 0.4, 10);
    ctx.fill();
  }

  function drawRoomDoodles(m) {
    // 1. Modern Gen-Z ceiling LED accent strip + warm fairy lights draped across top
    const sag = Math.min(44, height * 0.075);
    const stringY = Math.max(54, height * 0.09);

    // Subtle RGB edge LED bar glow near ceiling
    const ledGrad = ctx.createLinearGradient(0, 0, width, 0);
    ledGrad.addColorStop(0, "rgba(102, 166, 255, 0.35)");
    ledGrad.addColorStop(0.5, "rgba(255, 224, 150, 0.22)");
    ledGrad.addColorStop(1, "rgba(190, 125, 255, 0.35)");
    ctx.fillStyle = ledGrad;
    ctx.fillRect(0, 0, width, 4);

    setInk("rgba(255, 240, 200, 0.38)", 1.5);
    ctx.beginPath();
    ctx.moveTo(0, stringY - 8);
    ctx.quadraticCurveTo(width * 0.5, stringY + sag, width, stringY - 12);
    ctx.stroke();

    const bulbCount = Math.max(7, Math.floor(width / 115));
    for (let i = 1; i < bulbCount; i++) {
      const t = i / bulbCount;
      const inv = 1 - t;
      const bx = inv * inv * 0 + 2 * inv * t * (width * 0.5) + t * t * width;
      const by = inv * inv * (stringY - 8) + 2 * inv * t * (stringY + sag) + t * t * (stringY - 12);
      const twinkle = 0.68 + 0.32 * Math.sin(elapsed * 2.6 + i * 1.9);

      const glow = ctx.createRadialGradient(bx, by + 5, 1, bx, by + 5, 18 * twinkle);
      glow.addColorStop(0, `rgba(255, 224, 140, ${0.4 * twinkle})`);
      glow.addColorStop(1, "rgba(255, 200, 100, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(bx, by + 5, 18 * twinkle, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = i % 2 === 0 ? "#ffe596" : "#ffd0b5";
      ctx.beginPath();
      ctx.arc(bx, by + 5, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Signature Kerala Bedroom Ceiling Fan (slowly spinning gently overhead!)
    {
      const fanX = width * 0.5;
      const fanY = Math.max(76, height * 0.145);
      const fanR = Math.min(82, Math.max(46, width * 0.085));
      // Ceiling rod
      setInk("rgba(235, 230, 220, 0.38)", 2.6);
      wobbleLine(fanX, 0, fanX, fanY, 15, 0.6);
      // Canopy cup
      ctx.fillStyle = "#39485e";
      ctx.beginPath();
      ctx.ellipse(fanX, 4, 14, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      // 3 perspective spinning blades
      for (let b = 0; b < 3; b++) {
        const ang = elapsed * 2.6 + (b * Math.PI * 2) / 3;
        const bx = Math.cos(ang) * fanR;
        const by = Math.sin(ang) * (fanR * 0.14);
        ctx.fillStyle = "rgba(220, 226, 234, 0.24)";
        ctx.strokeStyle = "rgba(240, 238, 228, 0.42)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(fanX, fanY);
        ctx.quadraticCurveTo(fanX + bx * 0.6, fanY + by * 0.6 - 4, fanX + bx, fanY + by);
        ctx.quadraticCurveTo(fanX + bx * 0.6, fanY + by * 0.6 + 5, fanX, fanY + 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // Center motor hub
      ctx.fillStyle = "#4c5b72";
      ctx.strokeStyle = "rgba(240, 238, 228, 0.55)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(fanX, fanY, 13, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 3. Modern Vitrified Tile Skirting Baseboard + Floor
    const skirtH = 12 * Math.max(0.85, m.scale);
    ctx.fillStyle = "rgba(255, 248, 235, 0.12)";
    ctx.fillRect(0, m.floorY - skirtH, width, skirtH);
    setInk("rgba(255, 244, 222, 0.28)", 1.3);
    ctx.beginPath();
    ctx.moveTo(0, m.floorY - skirtH);
    ctx.lineTo(width, m.floorY - skirtH);
    ctx.stroke();

    ctx.fillStyle = "#1d2330";
    ctx.fillRect(0, m.floorY, width, height - m.floorY);
    setInk("rgba(255, 238, 205, 0.55)", 2.2);
    wobbleLine(0, m.floorY, width, m.floorY, 10, 1.4);
    // Subtle tile seam lines on floor
    setInk("rgba(255, 238, 215, 0.12)", 1.2);
    for (let x = 26; x < width; x += 64) {
      wobbleLine(x, m.floorY + 3, x - 22, m.floorY + 24, x, 0.8);
    }

    // 4. Kerala House Window (with slim grill bars, crescent moon, stars & coconut palm silhouette!)
    {
      const isNarrow = width < 520;
      const winScale = isNarrow ? Math.max(0.72, m.scale * 0.88) : m.scale;
      const ww = 82 * winScale;
      const wh = 88 * winScale;
      const wx = isNarrow ? width - ww - 16 : width * (width >= 760 ? 0.8 : 0.75);
      const wy = isNarrow ? Math.max(132, height * 0.22) : Math.max(88, height * 0.2);

      // Soft blue moonlight beam angling into the room
      const moonBeam = ctx.createLinearGradient(wx, wy, wx - 160 * winScale, m.floorY);
      moonBeam.addColorStop(0, "rgba(170, 205, 255, 0.15)");
      moonBeam.addColorStop(1, "rgba(170, 205, 255, 0)");
      ctx.fillStyle = moonBeam;
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + ww, wy);
      ctx.lineTo(wx - 40 * winScale, m.floorY);
      ctx.lineTo(wx - 175 * winScale, m.floorY);
      ctx.closePath();
      ctx.fill();

      // Deep night sky inside window
      ctx.save();
      ctx.beginPath();
      ctx.rect(wx, wy, ww, wh);
      ctx.clip();
      ctx.fillStyle = "#10182d";
      ctx.fillRect(wx, wy, ww, wh);

      // Twinkling stars
      const stars = [
        [0.24, 0.24, 1.7],
        [0.39, 0.65, 1.3],
        [0.76, 0.64, 1.5],
        [0.18, 0.56, 1.2],
      ];
      for (let i = 0; i < stars.length; i++) {
        const [sx, sy, sr] = stars[i];
        const a = 0.45 + 0.55 * Math.sin(elapsed * 3.1 + i * 2.1);
        ctx.fillStyle = `rgba(255, 250, 220, ${a})`;
        ctx.beginPath();
        ctx.arc(wx + ww * sx, wy + wh * sy, sr * Math.max(0.8, winScale), 0, Math.PI * 2);
        ctx.fill();
      }

      // Crescent moon
      const mx = wx + ww * 0.72;
      const my = wy + wh * 0.27;
      const mr = 9.5 * winScale;
      ctx.fillStyle = "#fff1b3";
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#10182d";
      ctx.beginPath();
      ctx.arc(mx - mr * 0.36, my - mr * 0.12, mr * 0.82, 0, Math.PI * 2);
      ctx.fill();

      // Gently swaying Kerala coconut palm frond silhouette in the bottom corner!
      const sway = Math.sin(elapsed * 1.4) * 3 * winScale;
      ctx.strokeStyle = "#080d1a";
      ctx.lineWidth = 2.6 * winScale;
      ctx.beginPath();
      ctx.moveTo(wx - 4, wy + wh + 6);
      ctx.quadraticCurveTo(wx + ww * 0.22, wy + wh * 0.74, wx + ww * 0.46 + sway, wy + wh * 0.82);
      ctx.stroke();
      ctx.lineWidth = 1.6 * winScale;
      for (let f = 0; f < 4; f++) {
        const fx = wx + ww * (0.14 + f * 0.09) + sway * 0.6;
        const fy = wy + wh * (0.86 - f * 0.03);
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx - 4 * winScale, fy + 16 * winScale);
        ctx.stroke();
      }

      // Classic modern Kerala slim horizontal aluminum window grill bars
      ctx.strokeStyle = "rgba(225, 232, 240, 0.34)";
      ctx.lineWidth = 1.3;
      for (let g = 1; g <= 3; g++) {
        const gy = wy + (wh * g) / 4;
        ctx.beginPath();
        ctx.moveTo(wx, gy);
        ctx.lineTo(wx + ww, gy);
        ctx.stroke();
      }
      ctx.restore();

      // Window frame & center mullion
      setInk("#e9e2d2", 2.5);
      wobblePoly(
        [
          [wx, wy],
          [wx + ww, wy],
          [wx + ww, wy + wh],
          [wx, wy + wh],
        ],
        true,
        41,
        1.2
      );
      wobbleLine(wx + ww * 0.5, wy, wx + ww * 0.5, wy + wh, 42, 0.9);
      wobbleLine(wx - 7 * winScale, wy + wh + 2, wx + ww + 7 * winScale, wy + wh + 2, 44, 0.8);
    }

    // 5. Gen-Z Wall Decor: Football Jersey Poster (#10) + Music Poster + Floating Shelf with Plant & Headphones!
    if (width >= 600) {
      // Football #10 Jersey pinned to the left-center wall
      const jx = width * 0.14;
      const jy = Math.max(108, height * 0.25);
      const js = m.scale * 0.95;
      ctx.save();
      ctx.translate(jx, jy);
      ctx.rotate(-0.04);
      // Poster sheet backing
      ctx.fillStyle = "rgba(255, 248, 232, 0.12)";
      ctx.fillRect(-30 * js, -26 * js, 60 * js, 74 * js);
      setInk("rgba(255, 244, 218, 0.42)", 1.7);
      wobblePoly(
        [
          [-30 * js, -26 * js],
          [30 * js, -26 * js],
          [30 * js, 48 * js],
          [-30 * js, 48 * js],
        ],
        true,
        47,
        0.9
      );
      // Tiny football jersey icon (Argentina/Kerala football fan classic!)
      ctx.fillStyle = "rgba(114, 180, 255, 0.55)";
      ctx.beginPath();
      ctx.moveTo(-11 * js, -12 * js);
      ctx.lineTo(-22 * js, -2 * js);
      ctx.lineTo(-16 * js, 7 * js);
      ctx.lineTo(-11 * js, 4 * js);
      ctx.lineTo(-11 * js, 28 * js);
      ctx.lineTo(11 * js, 28 * js);
      ctx.lineTo(11 * js, 4 * js);
      ctx.lineTo(16 * js, 7 * js);
      ctx.lineTo(22 * js, -2 * js);
      ctx.lineTo(11 * js, -12 * js);
      ctx.closePath();
      ctx.fill();
      setInk("rgba(255, 248, 232, 0.65)", 1.4);
      ctx.stroke();
      ctx.fillStyle = "#fff6dc";
      ctx.font = `900 ${Math.round(13 * js)}px "Segoe Print", cursive`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("10", 0, 10 * js);
      ctx.restore();

      // Floating wooden wall shelf on the right-mid wall (with money plant + books + hanging headphones!)
      const sx = width * 0.62;
      const sy = Math.max(150, height * 0.34);
      const sw = 104 * m.scale;
      ctx.fillStyle = "rgba(112, 82, 58, 0.72)";
      ctx.fillRect(sx, sy, sw, 8 * m.scale);
      setInk("rgba(255, 240, 210, 0.45)", 1.6);
      wobbleLine(sx, sy, sx + sw, sy, 55, 0.6);

      // Stack of 2 books on shelf
      ctx.fillStyle = "rgba(217, 95, 105, 0.55)";
      ctx.fillRect(sx + 8 * m.scale, sy - 11 * m.scale, 30 * m.scale, 11 * m.scale);
      ctx.fillStyle = "rgba(95, 150, 215, 0.55)";
      ctx.fillRect(sx + 11 * m.scale, sy - 20 * m.scale, 25 * m.scale, 9 * m.scale);

      // Little potted trailing money plant
      const plX = sx + 66 * m.scale;
      ctx.fillStyle = "#c97b5d";
      ctx.beginPath();
      ctx.moveTo(plX - 9 * m.scale, sy - 14 * m.scale);
      ctx.lineTo(plX + 9 * m.scale, sy - 14 * m.scale);
      ctx.lineTo(plX + 7 * m.scale, sy);
      ctx.lineTo(plX - 7 * m.scale, sy);
      ctx.closePath();
      ctx.fill();
      setInk("rgba(110, 200, 130, 0.78)", 2.0);
      wobbleQuad(plX - 4 * m.scale, sy - 14 * m.scale, plX - 16 * m.scale, sy - 24 * m.scale, plX - 12 * m.scale, sy - 6 * m.scale, 56, 0.8);
      wobbleQuad(plX + 4 * m.scale, sy - 14 * m.scale, plX + 18 * m.scale, sy + 2 * m.scale, plX + 13 * m.scale, sy + 22 * m.scale, 57, 0.9);
      ctx.fillStyle = "rgba(110, 200, 130, 0.75)";
      for (const [lx, ly] of [[-12, -16], [10, -22], [15, 6], [14, 18]]) {
        ctx.beginPath();
        ctx.ellipse(plX + lx * m.scale, sy + ly * m.scale, 4.5 * m.scale, 3 * m.scale, 0.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Over-ear headphones hanging off the right side of the shelf!
      const hx = sx + sw - 12 * m.scale;
      setInk("rgba(240, 238, 230, 0.58)", 2.2);
      ctx.beginPath();
      ctx.arc(hx, sy + 14 * m.scale, 10 * m.scale, Math.PI, 0, false);
      ctx.stroke();
      ctx.fillStyle = "rgba(40, 48, 66, 0.85)";
      // Compatible rounded rectangle earcups (avoids ctx.roundRect crash on older mobile browsers)
      const drawCup = (cx, cy, cw, ch, cr) => {
        ctx.beginPath();
        ctx.moveTo(cx + cr, cy);
        ctx.lineTo(cx + cw - cr, cy);
        ctx.quadraticCurveTo(cx + cw, cy, cx + cw, cy + cr);
        ctx.lineTo(cx + cw, cy + ch - cr);
        ctx.quadraticCurveTo(cx + cw, cy + ch, cx + cw - cr, cy + ch);
        ctx.lineTo(cx + cr, cy + ch);
        ctx.quadraticCurveTo(cx, cy + ch, cx, cy + ch - cr);
        ctx.lineTo(cx, cy + cr);
        ctx.quadraticCurveTo(cx, cy, cx + cr, cy);
        ctx.closePath();
        ctx.fill();
      };
      drawCup(hx - 13 * m.scale, sy + 12 * m.scale, 6 * m.scale, 12 * m.scale, 2.5 * m.scale);
      drawCup(hx + 7 * m.scale, sy + 12 * m.scale, 6 * m.scale, 12 * m.scale, 2.5 * m.scale);
    }

    // 6. Classic Indian Wall Switchboard + Phone Charger Plugged In!
    {
      const sbX = m.bedLeft > 78 ? m.bedLeft - 14 * m.scale : Math.max(12, m.bedLeft + 4);
      const sbY = m.headY - 82 * m.scale;
      const sbW = 34 * Math.max(0.78, m.scale);
      const sbH = 22 * Math.max(0.78, m.scale);
      if (sbY > 90) {
        ctx.fillStyle = "rgba(248, 245, 236, 0.78)";
        ctx.fillRect(sbX, sbY, sbW, sbH);
        setInk("rgba(30, 35, 41, 0.65)", 1.5);
        ctx.strokeRect(sbX, sbY, sbW, sbH);
        // Tiny rocker switch lines
        for (let s = 0; s < 3; s++) {
          ctx.strokeRect(sbX + 4 + s * 6, sbY + 5, 4, 8);
        }
        // Tiny red indicator LED
        ctx.fillStyle = "#ff4d5a";
        ctx.beginPath();
        ctx.arc(sbX + sbW - 6, sbY + 6, 1.8, 0, Math.PI * 2);
        ctx.fill();
        // Plugged-in phone charger brick + drooping cable curving toward the bed
        ctx.fillStyle = "#fffdf6";
        ctx.fillRect(sbX + sbW - 11, sbY + 11, 7, 10);
        setInk("rgba(245, 242, 232, 0.55)", 1.5);
        ctx.beginPath();
        ctx.moveTo(sbX + sbW - 7.5, sbY + 21);
        ctx.quadraticCurveTo(sbX + sbW + 6, m.headY - 12 * m.scale, m.headX - 8 * m.scale, m.mattressTop - 6 * m.scale);
        ctx.stroke();
      }
    }

    // 7. Nightstand + Warm Glowing Lamp + Tissue Box + Steel Water Bottle!
    if (m.bedLeft > 78) {
      const nx = m.bedLeft - 86 * m.scale;
      const ny = m.floorY - 64 * m.scale;
      const nw = 74 * m.scale;
      const nh = 64 * m.scale;

      // Lamp coordinates on left side of nightstand
      const lx = nx + nw * 0.34;
      const bulbY = ny - 32 * m.scale;

      // Cozy warm lamp glow radiating across the bed & stickman!
      const lampPulse = 0.94 + 0.06 * Math.sin(elapsed * 3.5);
      const wallGlow = ctx.createRadialGradient(lx, bulbY, 8 * m.scale, lx + 40 * m.scale, bulbY + 20 * m.scale, 260 * m.scale * lampPulse);
      wallGlow.addColorStop(0, "rgba(255, 214, 120, 0.42)");
      wallGlow.addColorStop(0.38, "rgba(255, 190, 95, 0.18)");
      wallGlow.addColorStop(1, "rgba(255, 175, 80, 0)");
      ctx.fillStyle = wallGlow;
      ctx.beginPath();
      ctx.arc(lx + 40 * m.scale, bulbY + 20 * m.scale, 260 * m.scale * lampPulse, 0, Math.PI * 2);
      ctx.fill();

      const cone = ctx.createLinearGradient(lx, ny - 24 * m.scale, lx, ny + 4);
      cone.addColorStop(0, "rgba(255, 232, 150, 0.46)");
      cone.addColorStop(1, "rgba(255, 210, 110, 0)");
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(lx - 17 * m.scale, ny - 24 * m.scale);
      ctx.lineTo(lx + 17 * m.scale, ny - 24 * m.scale);
      ctx.lineTo(lx + 34 * m.scale, ny + 4);
      ctx.lineTo(lx - 34 * m.scale, ny + 4);
      ctx.closePath();
      ctx.fill();

      // Nightstand body
      ctx.fillStyle = "#5b483b";
      ctx.fillRect(nx, ny, nw, nh);
      setInk("#1e2329", 2.4);
      wobblePoly(
        [
          [nx, ny],
          [nx + nw, ny],
          [nx + nw, ny + nh],
          [nx, ny + nh],
        ],
        true,
        51,
        1.2
      );
      wobbleLine(nx + 4, ny + nh * 0.46, nx + nw - 4, ny + nh * 0.46, 52, 0.9);
      ctx.fillStyle = "#ffe285";
      ctx.beginPath();
      ctx.arc(nx + nw * 0.5, ny + nh * 0.24, 3 * m.scale, 0, Math.PI * 2);
      ctx.arc(nx + nw * 0.5, ny + nh * 0.72, 3 * m.scale, 0, Math.PI * 2);
      ctx.fill();

      // Lamp stem & warm lit shade
      setInk("#1e2329", 2.4);
      wobbleLine(lx, ny, lx, ny - 24 * m.scale, 53, 0.9);
      ctx.fillStyle = "#ffe494";
      ctx.beginPath();
      ctx.moveTo(lx - 18 * m.scale, ny - 24 * m.scale);
      ctx.lineTo(lx + 18 * m.scale, ny - 24 * m.scale);
      ctx.lineTo(lx + 11 * m.scale, ny - 46 * m.scale);
      ctx.lineTo(lx - 11 * m.scale, ny - 46 * m.scale);
      ctx.closePath();
      ctx.fill();
      setInk("#1e2329", 2.2);
      wobblePoly(
        [
          [lx - 18 * m.scale, ny - 24 * m.scale],
          [lx + 18 * m.scale, ny - 24 * m.scale],
          [lx + 11 * m.scale, ny - 46 * m.scale],
          [lx - 11 * m.scale, ny - 46 * m.scale],
        ],
        true,
        54,
        1.2
      );

      // Steel water bottle beside nightstand on floor (classic Kerala bedroom staple!)
      const btlX = nx - 16 * m.scale;
      if (btlX > 10) {
        ctx.fillStyle = "#c9d4de";
        ctx.fillRect(btlX, m.floorY - 30 * m.scale, 10 * m.scale, 30 * m.scale);
        ctx.fillStyle = "#485463";
        ctx.fillRect(btlX + 1.5 * m.scale, m.floorY - 34 * m.scale, 7 * m.scale, 4 * m.scale);
        setInk("#1e2329", 1.4);
        ctx.strokeRect(btlX, m.floorY - 30 * m.scale, 10 * m.scale, 30 * m.scale);
      }

      // Hand-drawn Tissue Box sitting right beside the lamp on the nightstand (SECRET 3-TAP TRIGGER!)
      drawTissueBox(nx + nw * 0.46, ny - 20 * m.scale, m.scale * 0.96);
    } else {
      // Narrow mobile screen: warm glow + tiny #10 poster + tissue box tucked under right bed foot
      const mobileGlow = ctx.createRadialGradient(width * 0.16, m.headY - 20, 8, width * 0.28, m.headY, 200);
      mobileGlow.addColorStop(0, "rgba(255, 214, 120, 0.34)");
      mobileGlow.addColorStop(1, "rgba(255, 190, 95, 0)");
      ctx.fillStyle = mobileGlow;
      ctx.beginPath();
      ctx.arc(width * 0.28, m.headY, 200, 0, Math.PI * 2);
      ctx.fill();

      // Compact football #10 mini-poster on left wall for mobile Gen-Z Mallu vibe!
      const jx = 46;
      const jy = Math.max(150, height * 0.26);
      ctx.save();
      ctx.translate(jx, jy);
      ctx.rotate(-0.04);
      ctx.fillStyle = "rgba(255, 248, 232, 0.1)";
      ctx.fillRect(-20, -20, 40, 50);
      setInk("rgba(255, 244, 218, 0.36)", 1.3);
      ctx.strokeRect(-20, -20, 40, 50);
      ctx.fillStyle = "rgba(114, 180, 255, 0.55)";
      ctx.beginPath();
      ctx.moveTo(-8, -8);
      ctx.lineTo(-14, 0);
      ctx.lineTo(-10, 6);
      ctx.lineTo(-8, 4);
      ctx.lineTo(-8, 20);
      ctx.lineTo(8, 20);
      ctx.lineTo(8, 4);
      ctx.lineTo(10, 6);
      ctx.lineTo(14, 0);
      ctx.lineTo(8, -8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#fff6dc";
      ctx.font = '900 10px "Segoe Print", cursive';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("10", 0, 7);
      ctx.restore();

      // Cute tissue box perched under the right side of the bed (SECRET 3-TAP TRIGGER!)
      drawTissueBox(m.bedRight - 46 * m.scale, m.floorY - 20 * m.scale, m.scale * 0.92);
    }
  }

  function drawAimGuide(m) {
    if (!running) return;
    const tip = getBumpTip(m);
    const dx = Math.cos(aimAngle);
    const dy = Math.sin(aimAngle);

    // Raycast all the way across the screen to the exact viewport edge!
    let tMax = Math.max(width, height) * 1.5;
    if (dx > 0.0001) tMax = Math.min(tMax, (width - tip.x) / dx);
    else if (dx < -0.0001) tMax = Math.min(tMax, -tip.x / dx);
    if (dy > 0.0001) tMax = Math.min(tMax, (height - tip.y) / dy);
    else if (dy < -0.0001) tMax = Math.min(tMax, -tip.y / dy);
    tMax = Math.max(40, tMax);

    const endX = tip.x + dx * tMax;
    const endY = tip.y + dy * tMax;

    // Soft glowing backing stroke so full-screen aim line pops cleanly on the night wall
    const ready = isShotReady();
    ctx.save();
    ctx.lineDashOffset = -(elapsed * 44);
    setInk(ready ? "rgba(114, 180, 255, 0.22)" : "rgba(180, 190, 205, 0.10)", 5.0, [10, 10]);
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Crisp continuous dashed aiming line from bump tip all the way to the screen edge
    setInk(ready ? "rgba(255, 248, 225, 0.85)" : "rgba(220, 225, 232, 0.36)", 2.2, [10, 10]);
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.restore();
    ctx.setLineDash([]);

    // Quirky hand-drawn crosshair reticle
    const rx = hasPointer ? aimX : tip.x + dx * 180 * m.scale;
    const ry = hasPointer ? Math.min(m.pivotY - 12, aimY) : tip.y + dy * 180 * m.scale;
    const cr = 13.5 * Math.max(0.85, m.scale);
    setInk(ready ? "#ff5c6a" : "rgba(195, 205, 218, 0.55)", 2.4);
    wobbleEllipse(rx, ry, cr, cr, 71, 1.0, 14);
    ctx.stroke();
    wobbleLine(rx - cr - 6, ry, rx - 4, ry, 72, 0.6);
    wobbleLine(rx + 4, ry, rx + cr + 6, ry, 73, 0.6);
    wobbleLine(rx, ry - cr - 6, rx, ry - 4, 74, 0.6);
    wobbleLine(rx, ry + 4, rx, ry + cr + 6, 75, 0.6);
  }

  function drawBedAndStickman(m) {
    const { scale, bedLeft, bedRight, floorY, bedH, mattressTop, headboardTop, footboardTop, headX, headY, headR, blanketLeft, pivotX, pivotY } = m;

    // 1. Bed legs & frame posts (back ink)
    setInk("#1e2329", 3.0);
    // Headboard left post & arched panel
    wobbleLine(bedLeft, floorY, bedLeft, headboardTop, 101, 1.7);
    wobbleLine(bedLeft + 14 * scale, floorY - bedH - 36 * scale, bedLeft + 14 * scale, headboardTop, 102, 1.4);
    wobbleQuad(
      bedLeft,
      headboardTop,
      bedLeft + 7 * scale,
      headboardTop - 16 * scale,
      bedLeft + 14 * scale,
      headboardTop,
      103,
      1.1
    );
    // Footboard post
    wobbleLine(bedRight, floorY, bedRight, footboardTop, 104, 1.7);
    wobbleLine(bedRight - 10 * scale, floorY - bedH - 36 * scale, bedRight - 10 * scale, footboardTop, 105, 1.3);
    wobbleQuad(
      bedRight - 10 * scale,
      footboardTop,
      bedRight - 5 * scale,
      footboardTop - 12 * scale,
      bedRight,
      footboardTop,
      106,
      1.0
    );

    // Bed box frame under mattress
    const frameTop = mattressTop + bedH * 0.48;
    const frameBot = mattressTop + bedH;
    ctx.fillStyle = "#fffdf6";
    ctx.beginPath();
    ctx.rect(bedLeft, frameTop, bedRight - bedLeft, frameBot - frameTop);
    ctx.fill();
    setInk("#1e2329", 2.8);
    wobbleLine(bedLeft, frameTop, bedRight, frameTop, 107, 1.6);
    wobbleLine(bedLeft, frameBot, bedRight, frameBot, 108, 1.7);

    // Cross-hatch wooden frame shading
    setInk("rgba(30, 35, 41, 0.2)", 1.3);
    for (let x = bedLeft + 18; x < bedRight - 14; x += 26 * scale) {
      wobbleLine(x, frameTop + 4, x - 8 * scale, frameBot - 3, x, 0.9);
    }

    // 2. Mattress (clean hand-drawn rectangle so lines behind stay crisp)
    ctx.fillStyle = "#faf6ec";
    ctx.fillRect(bedLeft + 10 * scale, mattressTop, bedRight - bedLeft - 18 * scale, frameTop - mattressTop);
    setInk("#1e2329", 2.6);
    wobbleLine(bedLeft + 10 * scale, mattressTop, bedRight - 8 * scale, mattressTop, 110, 1.7);
    wobbleLine(bedLeft + 10 * scale, mattressTop, bedLeft + 10 * scale, frameTop, 111, 1.3);
    wobbleLine(bedRight - 8 * scale, mattressTop, bedRight - 8 * scale, frameTop, 112, 1.3);

    // 3. Puffy hand-drawn pillow on the left
    const pilCx = headX - 6 * scale;
    const pilCy = mattressTop - 10 * scale;
    ctx.fillStyle = "#fffdf6";
    wobbleEllipse(pilCx, pilCy, 44 * scale, 18 * scale, 120, 2.0, 16, -0.09);
    ctx.fill();
    setInk("#1e2329", 2.5);
    ctx.stroke();
    // Pillow crease lines
    setInk("rgba(30, 35, 41, 0.45)", 1.5);
    wobbleLine(pilCx - 30 * scale, pilCy + 2 * scale, pilCx - 16 * scale, pilCy + 4 * scale, 121, 0.9);
    wobbleLine(pilCx + 24 * scale, pilCy - 3 * scale, pilCx + 36 * scale, pilCy - 1 * scale, 122, 0.9);

    // 4. Stickman lying down — Head + Neck + Arm behind head + messy hair
    // Stick arm propped playfully behind head
    setInk("#1e2329", 3.0);
    wobbleLine(headX - 4 * scale, headY + headR * 0.85, headX - 30 * scale, headY + 4 * scale, 130, 1.5);
    wobbleLine(headX - 30 * scale, headY + 4 * scale, headX - 8 * scale, headY - headR * 0.8, 131, 1.5);

    // Stickman neck/shoulders peeking out before blanket
    wobbleLine(headX + headR * 0.65, headY + headR * 0.55, blanketLeft + 8 * scale, mattressTop - 4 * scale, 132, 1.3);

    // Head: either Admin's uploaded WhatsApp-style cutout face sticker OR classic hand-drawn face
    const progress = getProgressRatio();
    const hypeShake = levelCompleted
      ? Math.sin(elapsed * 20) * 1.4 * scale
      : progress >= 0.8
      ? Math.sin(elapsed * 26) * 1.0 * scale
      : 0;

    if (faceStickerImg) {
      const faceScale = Math.max(0.6, Math.min(1.8, Number(serverConfig.faceScale) || 1.05));
      const stickerSize = headR * 2.55 * faceScale;
      const headTilt = levelCompleted
        ? Math.sin(elapsed * 12) * 0.14
        : headExpression === "annoyed"
        ? -0.08 + Math.sin(elapsed * 22) * 0.025
        : headExpression === "shock"
        ? -0.18
        : headExpression === "smug"
        ? 0.09
        : Math.sin(elapsed * 2.4) * 0.035;

      ctx.save();
      ctx.translate(headX, headY - headR * 0.14 + hypeShake);
      ctx.rotate(headTilt);
      ctx.drawImage(faceStickerImg, -stickerSize * 0.5, -stickerSize * 0.5, stickerSize, stickerSize);
      ctx.restore();

      // Overlay playful comic reaction badges around the sticker face
      if (levelCompleted || headExpression === "ecstatic") {
        ctx.save();
        ctx.font = `900 ${Math.round(15 * scale)}px "Segoe Print", cursive`;
        ctx.fillStyle = "#ffd338";
        ctx.fillText("★", headX - headR * 1.25, headY - headR * 0.85 + Math.sin(elapsed * 8) * 3);
        ctx.fillText("★", headX + headR * 0.9, headY - headR * 1.1 + Math.cos(elapsed * 7) * 3);
        ctx.restore();
      } else if (headExpression === "annoyed") {
        setInk("#ff5c6a", 2.4);
        const vx = headX - headR * 0.78;
        const vy = headY - headR * 0.98;
        wobbleQuad(vx - 5, vy - 5, vx, vy, vx + 5, vy - 5, 143, 0.4, 4);
        wobbleQuad(vx - 5, vy + 5, vx, vy, vx + 5, vy + 5, 144, 0.4, 4);
      }
    } else {
      // Classic hand-drawn head circle (filled paper-white so lines behind stay crisp)
      ctx.fillStyle = "#fffdf6";
      wobbleEllipse(headX, headY, headR, headR * 0.96, 133, 1.4, 20);
      ctx.fill();
      setInk("#1e2329", 3.0);
      ctx.stroke();

      // Messy hand-drawn hair tufts
      setInk("#1e2329", 2.2);
      wobbleQuad(headX - headR * 0.72, headY - headR * 0.5, headX - headR * 1.05, headY - headR * 1.05, headX - headR * 0.45, headY - headR * 0.82, 134, 0.9);
      wobbleQuad(headX - headR * 0.4, headY - headR * 0.88, headX - headR * 0.45, headY - headR * 1.32, headX - headR * 0.05, headY - headR * 0.95, 135, 0.9);
      wobbleQuad(headX - headR * 0.05, headY - headR * 0.92, headX + headR * 0.12, headY - headR * 1.28, headX + headR * 0.32, headY - headR * 0.85, 136, 0.9);

      // Expressive eyes tracking mosquito, incoming audio cue, or aim direction
      let lookX = Math.cos(aimAngle);
      let lookY = Math.sin(aimAngle);
      if (mosquitoes.length > 0) {
        const target = mosquitoes[0];
        const ang = Math.atan2(target.y - headY, target.x - headX);
        lookX = Math.cos(ang);
        lookY = Math.sin(ang);
      } else if (running && encounter.phase === "approach") {
        const edgeX = encounter.fromLeft ? 0 : width;
        const ang = Math.atan2(encounter.baseY - headY, edgeX - headX);
        lookX = Math.cos(ang);
        lookY = Math.sin(ang);
      }

      const eye1X = headX + headR * 0.1;
      const eye2X = headX + headR * 0.48;
      const eyeY = headY - headR * 0.16;
      const blinkingNow = blinkDuration > 0 && !levelCompleted && headExpression !== "shock";

      setInk("#1e2329", 2.0);
      if (blinkingNow) {
        wobbleLine(eye1X - 4 * scale, eyeY, eye1X + 4 * scale, eyeY, 137, 0.4);
        wobbleLine(eye2X - 4 * scale, eyeY, eye2X + 4 * scale, eyeY, 138, 0.4);
      } else if (levelCompleted || headExpression === "ecstatic") {
        ctx.save();
        ctx.font = `900 ${Math.round(13 * scale)}px "Segoe Print", cursive`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#e8a317";
        ctx.fillText("★", eye1X, eyeY);
        ctx.fillText("★", eye2X, eyeY);
        ctx.restore();
      } else {
        const eyeScale = headExpression === "shock" ? 1.22 : 1;
        wobbleEllipse(eye1X, eyeY, 4.5 * scale * eyeScale, 5.2 * scale * eyeScale, 137, 0.5, 10);
        ctx.stroke();
        wobbleEllipse(eye2X, eyeY, 4.2 * scale * eyeScale, 5 * scale * eyeScale, 138, 0.5, 10);
        ctx.stroke();

        ctx.fillStyle = "#1e2329";
        ctx.beginPath();
        const pupilR = headExpression === "shock" ? 1.5 * scale : 2.1 * scale;
        ctx.arc(eye1X + lookX * 2.1 * scale, eyeY + lookY * 2.1 * scale, pupilR, 0, Math.PI * 2);
        ctx.arc(eye2X + lookX * 2.1 * scale, eyeY + lookY * 2.1 * scale, pupilR * 0.95, 0, Math.PI * 2);
        ctx.fill();
      }

      // Eyebrows, mouth & escalating meter-driven stickman expressions!
      setInk("#1e2329", 2.2);
      if (levelCompleted || headExpression === "ecstatic") {
        wobbleLine(eye1X - 4 * scale, eyeY - 10 * scale, eye1X + 4 * scale, eyeY - 11 * scale, 145, 0.5);
        wobbleLine(eye2X - 4 * scale, eyeY - 11 * scale, eye2X + 4 * scale, eyeY - 10 * scale, 146, 0.5);
        wobbleQuad(headX + headR * 0.02, headY + headR * 0.36 + hypeShake, headX + headR * 0.3, headY + headR * 0.78 + hypeShake, headX + headR * 0.58, headY + headR * 0.32 + hypeShake, 147, 0.7);
        ctx.save();
        ctx.font = `900 ${Math.round(14 * scale)}px "Segoe Print", cursive`;
        ctx.fillStyle = "#e8a317";
        ctx.fillText("★", headX - headR * 1.2, headY - headR * 0.7 + Math.sin(elapsed * 8) * 3);
        ctx.fillText("★", headX + headR * 0.8, headY - headR * 1.05 + Math.cos(elapsed * 7) * 3);
        ctx.restore();
      } else if (headExpression === "annoyed") {
        wobbleLine(eye1X - 4 * scale, eyeY - 9 * scale, eye1X + 4 * scale, eyeY - 6 * scale, 140, 0.6);
        wobbleLine(eye2X - 4 * scale, eyeY - 6 * scale, eye2X + 4 * scale, eyeY - 9 * scale, 141, 0.6);
        wobbleLine(headX + headR * 0.1, headY + headR * 0.45, headX + headR * 0.46, headY + headR * 0.4, 142, 0.8);
        setInk("#d93b48", 2.0);
        const vx = headX - headR * 0.55;
        const vy = headY - headR * 0.72;
        wobbleQuad(vx - 5, vy - 5, vx, vy, vx + 5, vy - 5, 143, 0.4, 4);
        wobbleQuad(vx - 5, vy + 5, vx, vy, vx + 5, vy + 5, 144, 0.4, 4);
      } else if (headExpression === "smug") {
        wobbleLine(eye1X - 4 * scale, eyeY - 8 * scale, eye1X + 4 * scale, eyeY - 9 * scale, 145, 0.6);
        wobbleLine(eye2X - 4 * scale, eyeY - 9 * scale, eye2X + 4 * scale, eyeY - 8 * scale, 146, 0.6);
        wobbleQuad(headX + headR * 0.08, headY + headR * 0.42, headX + headR * 0.3, headY + headR * 0.62, headX + headR * 0.52, headY + headR * 0.36, 147, 0.7);
      } else if (headExpression === "shock") {
        wobbleLine(eye1X - 4 * scale, eyeY - 10 * scale, eye1X + 4 * scale, eyeY - 12 * scale, 148, 0.5);
        wobbleLine(eye2X - 4 * scale, eyeY - 12 * scale, eye2X + 4 * scale, eyeY - 10 * scale, 149, 0.5);
        wobbleEllipse(headX + headR * 0.3, headY + headR * 0.45, 4.5 * scale, 5.5 * scale, 150, 0.6, 10);
        ctx.stroke();
      } else if (progress >= 0.8) {
        wobbleLine(eye1X - 5 * scale, eyeY - 10 * scale, eye1X + 5 * scale, eyeY - 12 * scale, 151, 0.5);
        wobbleLine(eye2X - 5 * scale, eyeY - 12 * scale, eye2X + 5 * scale, eyeY - 10 * scale, 152, 0.5);
        wobbleEllipse(headX + headR * 0.28, headY + headR * 0.47 + hypeShake, 6.5 * scale, 4.8 * scale, 153, 0.6, 10);
        ctx.stroke();
      } else if (progress >= 0.4) {
        wobbleLine(eye1X - 4 * scale, eyeY - 8 * scale, eye1X + 4 * scale, eyeY - 7 * scale, 151, 0.5);
        wobbleLine(eye2X - 4 * scale, eyeY - 7 * scale, eye2X + 4 * scale, eyeY - 8 * scale, 152, 0.5);
        wobbleQuad(headX + headR * 0.05, headY + headR * 0.4, headX + headR * 0.29, headY + headR * 0.62, headX + headR * 0.52, headY + headR * 0.36, 153, 0.7);
      } else {
        wobbleQuad(headX + headR * 0.06, headY + headR * 0.42, headX + headR * 0.28, headY + headR * 0.56, headX + headR * 0.5, headY + headR * 0.4, 151, 0.7);
      }
    }

    // Playful cartoon sweat drops as meter climbs past 40% / 80%!
    if (progress >= 0.4 && !levelCompleted) {
      setInk("#2d62a3", 1.7);
      ctx.fillStyle = "#d9ecff";
      const dropY = headY - headR * 0.55 + ((elapsed * 18) % 6) * scale;
      ctx.beginPath();
      ctx.moveTo(headX - headR * 0.78, dropY - 5 * scale);
      ctx.quadraticCurveTo(headX - headR * 0.94, dropY + 3 * scale, headX - headR * 0.78, dropY + 4 * scale);
      ctx.quadraticCurveTo(headX - headR * 0.62, dropY + 3 * scale, headX - headR * 0.78, dropY - 5 * scale);
      ctx.fill();
      ctx.stroke();

      if (progress >= 0.8) {
        const drop2Y = headY - headR * 0.35 + ((elapsed * 22 + 3) % 7) * scale;
        ctx.beginPath();
        ctx.moveTo(headX + headR * 0.92, drop2Y - 5 * scale);
        ctx.quadraticCurveTo(headX + headR * 1.07, drop2Y + 3 * scale, headX + headR * 0.92, drop2Y + 4 * scale);
        ctx.quadraticCurveTo(headX + headR * 0.77, drop2Y + 3 * scale, headX + headR * 0.92, drop2Y - 5 * scale);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 5. Hand-drawn blanket sheet with the pivoting comedic cartoon tent/bump!
    // Everything is purely stylized cloth-line stickman cartoon silhouette.
    const tip = getBumpTip(m);
    const perpX = -Math.sin(aimAngle);
    const perpY = Math.cos(aimAngle);
    const baseHalfW = 19 * scale;
    const tipHalfW = 10.5 * scale;

    // Breathing gentle rise when idle
    const breathe = Math.sin(elapsed * 2.4) * 2.5 * scale;

    const footRight = bedRight - 14 * scale;
    const footPeakY = mattressTop - 25 * scale; // feet sticking up at end of bed

    // Base points of the blanket bump on the bedsheet line
    const bLeftX = pivotX - Math.abs(perpX) * baseHalfW - baseHalfW * 0.35;
    const bLeftY = pivotY + 2 * scale;
    const bRightX = pivotX + Math.abs(perpX) * baseHalfW + baseHalfW * 0.35;
    const bRightY = pivotY + 2 * scale;

    // Rounded tent peak control points pointing strictly along aimAngle
    const tL = { x: tip.x + perpX * tipHalfW, y: tip.y + perpY * tipHalfW };
    const tR = { x: tip.x - perpX * tipHalfW, y: tip.y - perpY * tipHalfW };
    const tTop = { x: tip.x + Math.cos(aimAngle) * 10 * scale, y: tip.y + Math.sin(aimAngle) * 10 * scale };

    // Order left/right sides cleanly so the silhouette never self-twists regardless of aim side
    const sideLeft = (tL.x - bLeftX) * (tL.x - bLeftX) + (tL.y - bLeftY) * (tL.y - bLeftY)
      < (tR.x - bLeftX) * (tR.x - bLeftX) + (tR.y - bLeftY) * (tR.y - bLeftY)
      ? tL
      : tR;
    const sideRight = sideLeft === tL ? tR : tL;

    // Fill blanket silhouette in crisp paper white so it occludes lines behind it
    ctx.fillStyle = "#fffdf6";
    ctx.beginPath();
    ctx.moveTo(blanketLeft, mattressTop + 26 * scale);
    ctx.quadraticCurveTo(blanketLeft + 2 * scale, mattressTop - 16 * scale + breathe, blanketLeft + 34 * scale, mattressTop - 14 * scale + breathe);
    ctx.quadraticCurveTo(bLeftX - 8 * scale, mattressTop - 6 * scale, bLeftX, bLeftY);
    // Rise up into the pivoting cartoon bump tent under the sheet
    ctx.quadraticCurveTo(bLeftX * 0.45 + sideLeft.x * 0.55, bLeftY * 0.45 + sideLeft.y * 0.55, sideLeft.x, sideLeft.y);
    ctx.quadraticCurveTo(tTop.x, tTop.y, sideRight.x, sideRight.y);
    ctx.quadraticCurveTo(bRightX * 0.45 + sideRight.x * 0.55, bRightY * 0.45 + sideRight.y * 0.55, bRightX, bRightY);
    // Continue over feet lump to footboard
    ctx.quadraticCurveTo(footRight - 55 * scale, mattressTop - 6 * scale, footRight - 14 * scale, footPeakY);
    ctx.quadraticCurveTo(footRight + 8 * scale, footPeakY - 2 * scale, footRight + 4 * scale, mattressTop + 28 * scale);
    ctx.quadraticCurveTo(pivotX, mattressTop + 34 * scale, blanketLeft, mattressTop + 26 * scale);
    ctx.closePath();
    ctx.fill();

    // Draw outer blanket ink outline with hand-drawn wobble
    setInk("#1e2329", 3.1);
    wobbleQuad(blanketLeft, mattressTop + 26 * scale, blanketLeft + 2 * scale, mattressTop - 16 * scale + breathe, blanketLeft + 34 * scale, mattressTop - 14 * scale + breathe, 160, 1.4);
    wobbleQuad(blanketLeft + 34 * scale, mattressTop - 14 * scale + breathe, bLeftX - 6 * scale, mattressTop - 6 * scale, bLeftX, bLeftY, 161, 1.3);

    // Tent bump contour lines
    wobbleQuad(bLeftX, bLeftY, bLeftX * 0.45 + sideLeft.x * 0.55, bLeftY * 0.45 + sideLeft.y * 0.55, sideLeft.x, sideLeft.y, 162, 1.3);
    wobbleQuad(sideLeft.x, sideLeft.y, tTop.x, tTop.y, sideRight.x, sideRight.y, 163, 1.2);
    wobbleQuad(sideRight.x, sideRight.y, bRightX * 0.45 + sideRight.x * 0.55, bRightY * 0.45 + sideRight.y * 0.55, bRightX, bRightY, 164, 1.3);

    // Feet end contour & blanket drape edge
    wobbleQuad(bRightX, bRightY, footRight - 55 * scale, mattressTop - 6 * scale, footRight - 14 * scale, footPeakY, 165, 1.4);
    wobbleQuad(footRight - 14 * scale, footPeakY, footRight + 8 * scale, footPeakY - 2 * scale, footRight + 4 * scale, mattressTop + 28 * scale, 166, 1.3);
    wobbleQuad(footRight + 4 * scale, mattressTop + 28 * scale, pivotX, mattressTop + 34 * scale, blanketLeft, mattressTop + 26 * scale, 167, 1.7);

    // Subtle hand-drawn cloth crease / tension lines on the blanket
    setInk("rgba(30, 35, 41, 0.4)", 1.6);
    wobbleLine(blanketLeft + 20 * scale, mattressTop - 8 * scale, blanketLeft + 28 * scale, mattressTop + 20 * scale, 170, 1.0);
    wobbleLine(bLeftX + 6 * scale, bLeftY + 8 * scale, pivotX + Math.cos(aimAngle) * 28 * scale, pivotY + Math.sin(aimAngle) * 28 * scale, 171, 1.1);
    wobbleLine(bRightX - 6 * scale, bRightY + 10 * scale, pivotX + Math.cos(aimAngle) * 22 * scale, pivotY + Math.sin(aimAngle) * 22 * scale, 172, 1.0);
    // Cute blanket stripes / doodle stitching near the hem
    wobbleQuad(blanketLeft + 8 * scale, mattressTop + 17 * scale, pivotX, mattressTop + 25 * scale, footRight - 4 * scale, mattressTop + 19 * scale, 173, 1.2);

    // Recoil action lines around the tent tip when firing
    if (recoil > 0.25) {
      setInk("rgba(217, 59, 72, 0.85)", 2.2);
      for (const offset of [-0.55, 0, 0.55]) {
        const a = aimAngle + offset;
        wobbleLine(
          tTop.x + Math.cos(a) * 10 * scale,
          tTop.y + Math.sin(a) * 10 * scale,
          tTop.x + Math.cos(a) * (24 + recoil * 10) * scale,
          tTop.y + Math.sin(a) * (24 + recoil * 10) * scale,
          180 + Math.round(offset * 10),
          0.9
        );
      }
    }

    // Stickman arm with detailed cartoon palm & fingers sliding dynamically along the blanket bump!
    const shoulderX = headX + headR * 0.92;
    const shoulderY = mattressTop - 10 * scale + breathe;
    const slideAmp = (0.04 + aimMotion * 0.12 + getProgressRatio() * 0.05) * (running ? 1 : 0.35);
    const gripRatio = Math.max(0.32, Math.min(0.68, 0.49 + Math.sin(handSlidePhase) * slideAmp - recoil * 0.1));
    const gripDist = tip.len * gripRatio;
    const gripX = pivotX + Math.cos(aimAngle) * gripDist;
    const gripY = pivotY + Math.sin(aimAngle) * gripDist;

    // Natural 2-segment stickman elbow bend tracking the sliding hand
    const armMidX = (shoulderX + gripX) * 0.5;
    const armMidY = (shoulderY + gripY) * 0.5;
    const reachDist = Math.hypot(gripX - shoulderX, gripY - shoulderY);
    const bendAmt = Math.max(8 * scale, Math.min(26 * scale, reachDist * 0.24));
    const elbowX = armMidX - 6 * scale;
    const elbowY = Math.min(mattressTop + 8 * scale, armMidY + bendAmt);

    // Slight white backing stroke so the stick arm pops cleanly over blanket creases
    setInk("#fffdf6", 6.2);
    wobbleLine(shoulderX, shoulderY, elbowX, elbowY, 174, 1.0);
    wobbleLine(elbowX, elbowY, gripX, gripY, 175, 1.0);

    // Stickman arm ink strokes
    setInk("#1e2329", 3.0);
    wobbleLine(shoulderX, shoulderY, elbowX, elbowY, 174, 1.0);
    wobbleLine(elbowX, elbowY, gripX, gripY, 175, 1.0);

    // Detailed cartoon palm with thumb + 4 curved wrapping fingers gripping the bump shaft
    ctx.save();
    ctx.translate(gripX, gripY);
    ctx.rotate(aimAngle);

    // Palm base
    ctx.fillStyle = "#fffdf6";
    wobbleEllipse(-1.5 * scale, 1.5 * scale, 9.2 * scale, 11.2 * scale, 176, 0.55, 12);
    ctx.fill();
    setInk("#1e2329", 2.3);
    ctx.stroke();

    // Thumb curled diagonally along the underside toward the tip
    ctx.fillStyle = "#fffdf6";
    wobbleEllipse(6.8 * scale, 8.6 * scale, 5.2 * scale, 3.3 * scale, 180, 0.45, 10, -0.45);
    ctx.fill();
    setInk("#1e2329", 2.0);
    ctx.stroke();

    // 4 distinct rounded fingers wrapping cleanly across the blanket bump
    const fingerYs = [-7.8, -2.7, 2.4, 7.2];
    const fingerLens = [5.4, 6.2, 5.9, 4.9];
    for (let f = 0; f < 4; f++) {
      const fy = fingerYs[f] * scale;
      const fw = fingerLens[f] * scale;
      ctx.fillStyle = "#fffdf6";
      wobbleEllipse(2.2 * scale, fy, fw, 2.65 * scale, 181 + f, 0.35, 10, 0.08);
      ctx.fill();
      setInk("#1e2329", 1.9);
      ctx.stroke();
      // Subtle fingernail / knuckle crease tick
      setInk("rgba(30, 35, 41, 0.48)", 1.2);
      wobbleLine(1.5 * scale, fy - 1.1 * scale, 1.5 * scale, fy + 1.1 * scale, 185 + f, 0.25);
    }

    ctx.restore();
  }

  function drawApproachCue(m) {
    if (!running || encounter.phase !== "approach") return;
    const fromLeft = encounter.fromLeft;
    const edgeX = fromLeft ? 10 : width - 10;
    const y = encounter.baseY;
    const lvl = 0.35 + encounter.audioLevel * 0.65;
    const pulse = (elapsed * 5.2) % 1;

    ctx.save();
    // Pulsing hand-drawn incoming sound arcs from the side the audio starts on
    for (let i = 0; i < 3; i++) {
      const p = (pulse + i * 0.33) % 1;
      const rad = 14 + p * 38 * lvl;
      const alpha = (1 - p) * (0.42 + lvl * 0.45);
      setInk(`rgba(217, 59, 72, ${alpha})`, 2.4);
      ctx.beginPath();
      if (fromLeft) ctx.arc(edgeX, y, rad, -0.78, 0.78);
      else ctx.arc(edgeX, y, rad, Math.PI - 0.78, Math.PI + 0.78);
      ctx.stroke();
    }

    // Little hand-drawn "BZZZ!" warning text near the incoming edge
    ctx.font = `900 ${Math.round(14.5 * Math.max(0.9, m.scale))}px "Segoe Print", "Chalkboard SE", "Comic Sans MS", cursive`;
    ctx.textAlign = fromLeft ? "left" : "right";
    ctx.textBaseline = "middle";
    const jitter = Math.sin(elapsed * 28) * 2 * lvl;
    const labelX = fromLeft ? 28 : width - 28;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(20, 26, 40, 0.85)";
    ctx.strokeText("BZZZ!", labelX + jitter, y - 34);
    ctx.fillStyle = "#ff7a86";
    ctx.fillText("BZZZ!", labelX + jitter, y - 34);
    ctx.restore();
  }

  function drawMosquito(mq) {
    const s = mq.r / 22;
    const boost = encounter.speedFactor || 0;

    // Hand-drawn racing-car Doppler speed lines trailing behind the mosquito!
    if (boost > 0.12) {
      ctx.save();
      const tailDir = -mq.dir;
      const lineCount = 4;
      for (let i = 0; i < lineCount; i++) {
        const yOff = (i - 1.5) * 11 * s;
        const len = (24 + boost * 82 + (i % 2) * 16) * s;
        const alpha = Math.min(0.78, 0.22 + boost * 0.56);
        setInk(`rgba(217, 59, 72, ${alpha})`, 1.8 + boost * 1.1);
        wobbleLine(
          mq.x + tailDir * (14 * s),
          mq.y + yOff,
          mq.x + tailDir * (14 * s + len),
          mq.y + yOff,
          mq.seed + 50 + i,
          0.9
        );
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(mq.x, mq.y);

    // Flip horizontally depending on direction + subtle racing stretch on audio spike!
    ctx.scale(mq.dir * (1 + boost * 0.22), 1 - boost * 0.08);

    const wingUp = Math.sin(mq.wingPhase);

    // Pulsing sound-wave taunt arcs around mosquito
    const wavePulse = (elapsed * 4 + mq.seed) % 1;
    setInk(`rgba(217, 59, 72, ${0.65 - wavePulse * 0.55})`, 1.9);
    ctx.beginPath();
    ctx.arc(10 * s, -4 * s, (16 + wavePulse * 14) * s, -0.7, 0.65);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(10 * s, -4 * s, (23 + wavePulse * 16) * s, -0.55, 0.5);
    ctx.stroke();

    // Buzzing wings (drawn as rapid hand-drawn loops)
    setInk("#2d62a3", 1.9);
    ctx.fillStyle = "rgba(220, 236, 255, 0.55)";
    wobbleEllipse(-4 * s, (-14 - wingUp * 7) * s, 14 * s, 6.5 * s, mq.seed + 1, 0.9, 10, -0.45 + wingUp * 0.28);
    ctx.fill();
    ctx.stroke();
    wobbleEllipse(-10 * s, (-11 + wingUp * 6) * s, 11 * s, 5 * s, mq.seed + 2, 0.8, 10, -0.75 - wingUp * 0.24);
    ctx.fill();
    ctx.stroke();

    // Dangling skinny legs
    setInk("#1e2329", 1.8);
    wobbleQuad(-4 * s, 4 * s, -12 * s, 16 * s, -18 * s, 21 * s, mq.seed + 3, 0.7, 5);
    wobbleQuad(0, 5 * s, -2 * s, 17 * s, -6 * s, 24 * s, mq.seed + 4, 0.7, 5);
    wobbleQuad(4 * s, 4 * s, 10 * s, 14 * s, 12 * s, 20 * s, mq.seed + 5, 0.7, 5);

    // Striped abdomen
    ctx.fillStyle = "#fffdf6";
    wobbleEllipse(-12 * s, 3 * s, 12 * s, 6.5 * s, mq.seed + 6, 0.9, 12, -0.18);
    ctx.fill();
    setInk("#1e2329", 2.3);
    ctx.stroke();
    setInk("#1e2329", 1.8);
    wobbleLine(-10 * s, -2 * s, -12 * s, 8 * s, mq.seed + 7, 0.4);
    wobbleLine(-16 * s, -1 * s, -17 * s, 7 * s, mq.seed + 8, 0.4);

    // Thorax & cheeky head
    ctx.fillStyle = "#fffdf6";
    wobbleEllipse(2 * s, 0, 8 * s, 7 * s, mq.seed + 9, 0.7, 12);
    ctx.fill();
    setInk("#1e2329", 2.3);
    ctx.stroke();

    // Sharp pointy proboscis nose
    setInk("#d93b48", 2.1);
    wobbleLine(10 * s, 1 * s, 23 * s, 5 * s, mq.seed + 10, 0.5);

    // Cheeky mocking eyes + grin
    setInk("#1e2329", 1.7);
    ctx.fillStyle = "#1e2329";
    ctx.beginPath();
    ctx.arc(5 * s, -2 * s, 2.2 * s, 0, Math.PI * 2);
    ctx.fill();
    wobbleLine(2 * s, -6 * s, 8 * s, -4 * s, mq.seed + 11, 0.4);
    wobbleQuad(2 * s, 3 * s, 6 * s, 5.5 * s, 9 * s, 2.5 * s, mq.seed + 12, 0.4, 4);

    ctx.restore();

    // Floating mocking speech bubble (unflipped so text reads cleanly!)
    ctx.save();
    const bx = mq.x;
    const by = mq.y - 42 * s;
    ctx.font = `800 ${Math.round(12 * Math.max(0.88, s))}px "Segoe Print", "Chalkboard SE", "Comic Sans MS", cursive`;
    const textW = ctx.measureText(mq.tauntText).width;
    const bw = textW + 14;
    const bh = 22;

    ctx.fillStyle = "#fffdf6";
    wobbleEllipse(bx, by, bw * 0.56, bh * 0.62, mq.seed + 20, 0.9, 14);
    ctx.fill();
    setInk("#d93b48", 1.7);
    ctx.stroke();

    ctx.fillStyle = "#d93b48";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(mq.tauntText, bx, by + 0.5);
    ctx.restore();
  }

  function drawProjectiles() {
    for (const p of projectiles) {
      const ang = Math.atan2(p.vy, p.vx);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);

      // Sleek white cartoon teardrop dart with glowing wavy tail
      const tailLen = 36;
      const segs = 12;

      // Soft outer glow tail
      ctx.beginPath();
      ctx.moveTo(-p.r * 0.75, 0);
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const x = -p.r * 0.75 - t * tailLen;
        const y = Math.sin(elapsed * 30 - t * 7.2 + p.seed) * (4.4 * t + 0.6);
        ctx.lineTo(x, y);
      }
      setInk("rgba(255, 255, 255, 0.35)", 6.5);
      ctx.stroke();

      // Crisp white ribbon tail
      ctx.beginPath();
      ctx.moveTo(-p.r * 0.75, 0);
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const x = -p.r * 0.75 - t * tailLen;
        const y = Math.sin(elapsed * 30 - t * 7.2 + p.seed) * (4.4 * t + 0.6);
        ctx.lineTo(x, y);
      }
      setInk("#ffffff", 2.8);
      ctx.stroke();

      // Teardrop head glow + crisp ink outline
      const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, p.r * 2.1);
      glow.addColorStop(0, "rgba(255, 255, 255, 0.65)");
      glow.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, p.r * 2.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(p.r * 1.35, 0);
      ctx.bezierCurveTo(p.r * 0.85, -p.r * 0.95, -p.r * 0.85, -p.r * 0.85, -p.r * 0.95, 0);
      ctx.bezierCurveTo(-p.r * 0.85, p.r * 0.85, p.r * 0.85, p.r * 0.95, p.r * 1.35, 0);
      ctx.closePath();
      ctx.fill();
      setInk("#1e2329", 2.2);
      ctx.stroke();

      // Little glossy highlight dot
      ctx.fillStyle = "rgba(200, 228, 255, 0.65)";
      ctx.beginPath();
      ctx.arc(p.r * 0.25, -p.r * 0.28, p.r * 0.26, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  function drawSplatsAndEffects() {
    // Celebratory white comic splash fountain droplets on level complete!
    for (const drop of splashFountain) {
      const alpha = Math.max(0, drop.life / drop.maxLife);
      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha * 1.25);
      const ang = Math.atan2(drop.vy, drop.vx);
      ctx.translate(drop.x, drop.y);
      ctx.rotate(ang);
      ctx.fillStyle = "#fffdf6";
      wobbleEllipse(0, 0, drop.r * 1.35, drop.r * 0.85, drop.seed, 0.6, 10);
      ctx.fill();
      setInk("rgba(30, 35, 41, 0.55)", 1.7);
      ctx.stroke();
      ctx.restore();
    }

    // Glossy white comic liquid splats (nozzle splash flash + dripping mosquito splat!)
    for (const sp of splats) {
      const progress = 1 - Math.max(0, sp.life / sp.maxLife);
      const alpha = Math.max(0, Math.min(1, (sp.life / sp.maxLife) * 1.45));
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.globalAlpha = alpha;

      if (sp.isNozzleFlash) {
        // Quick glossy white pop-splash flash right at the nozzle tip on fire
        ctx.fillStyle = "#ffffff";
        wobbleEllipse(0, 0, sp.r * (0.9 + progress * 0.65), sp.r * (0.65 + progress * 0.45), sp.seed, 1.3, 10);
        ctx.fill();
        setInk("rgba(30, 35, 41, 0.45)", 1.5);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      // 1. Stunned mosquito silhouette peeking out from under the white splash!
      ctx.save();
      ctx.rotate(sp.rot + progress * 0.35);
      ctx.scale(sp.dir || 1, -1); // flipped upside-down
      const ms = sp.r / 28;
      setInk("rgba(30, 35, 41, 0.72)", 1.8);
      // Wings & dangling legs poking out beyond the splat
      wobbleEllipse(-8 * ms, -16 * ms, 13 * ms, 5.5 * ms, sp.seed + 10, 0.8, 10, -0.5);
      ctx.fillStyle = "rgba(215, 232, 255, 0.6)";
      ctx.fill();
      ctx.stroke();
      wobbleLine(-14 * ms, 8 * ms, -26 * ms, 20 * ms, sp.seed + 11, 0.6);
      wobbleLine(-4 * ms, 10 * ms, -9 * ms, 27 * ms, sp.seed + 12, 0.6);
      wobbleLine(10 * ms, 8 * ms, 18 * ms, 24 * ms, sp.seed + 13, 0.6);
      // Pointy nose sticking out
      setInk("#d93b48", 2.0);
      wobbleLine(16 * ms, 0, 29 * ms, 4 * ms, sp.seed + 14, 0.5);
      ctx.restore();

      // 2. Organic glossy white liquid blob with rounded splash lobes + oozing gravity drips!
      ctx.save();
      ctx.rotate(sp.rot * 0.35);
      const dropY = progress * 10; // slight downward sag as it drips
      ctx.translate(0, dropY);

      // Gravity-oozing white drips hanging downward
      const dripGrow = Math.min(1, progress * 1.9);
      const drips = sp.drips || [];
      for (let i = 0; i < drips.length; i++) {
        const d = drips[i];
        const dx = d.ox * sp.r * 1.15;
        const dLen = d.len * (0.35 + dripGrow * 0.95);
        const dw = d.w;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(dx - dw * 0.55, sp.r * 0.25);
        ctx.quadraticCurveTo(dx - dw * 0.35, sp.r * 0.35 + dLen * 0.65, dx - dw * 0.6, sp.r * 0.35 + dLen);
        ctx.arc(dx, sp.r * 0.35 + dLen, dw * 0.62, Math.PI, 0, true);
        ctx.quadraticCurveTo(dx + dw * 0.35, sp.r * 0.35 + dLen * 0.65, dx + dw * 0.55, sp.r * 0.25);
        ctx.closePath();
        ctx.fill();
        setInk("rgba(30, 35, 41, 0.72)", 1.9);
        ctx.stroke();

        // Tiny glossy sheen dot on the drip tip
        ctx.fillStyle = "rgba(210, 232, 255, 0.75)";
        ctx.beginPath();
        ctx.arc(dx - dw * 0.16, sp.r * 0.35 + dLen - dw * 0.08, dw * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }

      // Main rounded organic white splash blob (smooth bezier lobes, not sharp spikes!)
      const lobes = 8;
      const pts = [];
      for (let i = 0; i < lobes * 2; i++) {
        const a = (i / (lobes * 2)) * Math.PI * 2;
        const wave = 1 + 0.28 * Math.sin(a * lobes + sp.seed);
        const rad = sp.r * (0.86 + progress * 0.12) * wave * (i % 2 === 0 ? 1.05 : 0.76);
        pts.push([Math.cos(a) * rad, Math.sin(a) * rad * 0.86]);
      }
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const next = pts[(i + 1) % pts.length];
        const mx = (p[0] + next[0]) * 0.5;
        const my = (p[1] + next[1]) * 0.5;
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.quadraticCurveTo(p[0], p[1], mx, my);
      }
      ctx.closePath();
      ctx.fill();
      setInk("rgba(30, 35, 41, 0.78)", 2.2);
      ctx.stroke();

      // Inner soft glossy blue-white sheen arcs for a wet liquid comic look
      setInk("rgba(205, 228, 255, 0.85)", 3.0);
      ctx.beginPath();
      ctx.arc(-sp.r * 0.22, -sp.r * 0.18, sp.r * 0.38, Math.PI * 1.05, Math.PI * 1.62);
      ctx.stroke();
      ctx.fillStyle = "rgba(215, 235, 255, 0.75)";
      ctx.beginPath();
      ctx.ellipse(sp.r * 0.28, -sp.r * 0.22, sp.r * 0.15, sp.r * 0.09, -0.5, 0, Math.PI * 2);
      ctx.fill();

      // Tiny dizzy X-eyes stamped right through the splash
      setInk("#1e2329", 2.0);
      wobbleLine(-8, -5, -2, 1, sp.seed + 2, 0.4);
      wobbleLine(-2, -5, -8, 1, sp.seed + 3, 0.4);
      wobbleLine(3, -5, 9, 1, sp.seed + 4, 0.4);
      wobbleLine(9, -5, 3, 1, sp.seed + 5, 0.4);

      ctx.restore();
      ctx.restore();
    }

    // Floating particles / glossy white teardrop splash droplets
    for (const pt of particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha * 1.25);
      ctx.translate(pt.x, pt.y);
      if (pt.teardrop) {
        const ang = Math.atan2(pt.vy, pt.vx);
        ctx.rotate(ang);
        ctx.fillStyle = pt.color || "#ffffff";
        ctx.beginPath();
        ctx.moveTo(pt.size * 1.45, 0);
        ctx.quadraticCurveTo(0, -pt.size * 0.95, -pt.size * 1.1, 0);
        ctx.quadraticCurveTo(0, pt.size * 0.95, pt.size * 1.45, 0);
        ctx.closePath();
        ctx.fill();
        if (pt.outline) {
          setInk("rgba(30, 35, 41, 0.62)", 1.35);
          ctx.stroke();
        }
        // Tiny shine dot
        ctx.fillStyle = "rgba(210, 232, 255, 0.8)";
        ctx.beginPath();
        ctx.arc(pt.size * 0.25, -pt.size * 0.22, pt.size * 0.22, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = pt.color || "#fffdf6";
        ctx.beginPath();
        ctx.arc(0, 0, pt.size, 0, Math.PI * 2);
        ctx.fill();
        if (pt.outline) {
          setInk("rgba(30, 35, 41, 0.65)", 1.3);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Comic text popups ("PEW!", "+1!")
    for (const pop of popups) {
      const alpha = Math.max(0, pop.life / pop.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pop.x, pop.y);
      ctx.rotate(-0.08);
      ctx.font = `900 ${Math.round(20 * (pop.scale || 1))}px "Segoe Print", "Chalkboard SE", "Comic Sans MS", cursive`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#fffdf6";
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
  }

  function drawCrumpledTissue(x, y, r, rot, seed, onFloor = false) {
    ctx.save();
    ctx.translate(x, y);

    // Soft ground shadow underneath resting tissue balls
    if (onFloor) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
      ctx.beginPath();
      ctx.ellipse(0, r * 0.44, r * 0.92, r * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.rotate(rot);

    // Helper for smooth irregular ruffled tissue lobe path
    const makeLobePath = (scaleR, seedOff, stretchX = 1.08, stretchY = 0.86) => {
      const n = 12;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const crinkle = 0.72 + 0.42 * Math.abs(hash(seed + seedOff, i, 13));
        pts.push([Math.cos(a) * r * scaleR * stretchX * crinkle, Math.sin(a) * r * scaleR * stretchY * crinkle]);
      }
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        const next = pts[(i + 1) % n];
        const mx = (p[0] + next[0]) * 0.5;
        const my = (p[1] + next[1]) * 0.5;
        if (i === 0) ctx.moveTo(mx, my);
        else ctx.quadraticCurveTo(p[0], p[1], mx, my);
      }
      ctx.closePath();
    };

    // 1. Back ruffled paper layer (slightly darker warm-cool gray for realistic depth)
    makeLobePath(1.04, 1, 1.12, 0.88);
    ctx.fillStyle = "#e6ebf0";
    ctx.fill();
    setInk("#1e2329", 1.9);
    ctx.stroke();

    // 2. Two curled outer tissue flap corners sticking out
    const drawFlap = (ang, lenMul, seedOff) => {
      ctx.save();
      ctx.rotate(ang);
      ctx.fillStyle = "#f9fafc";
      ctx.beginPath();
      ctx.moveTo(r * 0.25, -r * 0.28);
      ctx.quadraticCurveTo(r * lenMul * 0.95, -r * 0.52, r * lenMul, -r * 0.08 + hash(seed, seedOff, 3) * 3);
      ctx.quadraticCurveTo(r * lenMul * 0.8, r * 0.36, r * 0.2, r * 0.26);
      ctx.closePath();
      ctx.fill();
      setInk("rgba(30, 35, 41, 0.82)", 1.6);
      ctx.stroke();
      ctx.restore();
    };
    drawFlap(hash(seed, 1, 2) * 0.8 - 0.3, 1.18, 1);
    drawFlap(Math.PI * 0.72 + hash(seed, 2, 2) * 0.7, 1.12, 2);

    // 3. Main plump white crumpled body
    makeLobePath(0.88, 7, 1.0, 0.86);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    setInk("#1e2329", 1.9);
    ctx.stroke();

    // 4. Shaded inner crumpled pocket valleys (makes it instantly read as wrinkled tissue!)
    ctx.fillStyle = "rgba(182, 198, 214, 0.48)";
    ctx.beginPath();
    ctx.moveTo(-r * 0.34, -r * 0.14);
    ctx.quadraticCurveTo(-r * 0.06, r * 0.08, r * 0.26, -r * 0.22);
    ctx.quadraticCurveTo(r * 0.06, r * 0.24, -r * 0.2, r * 0.28);
    ctx.closePath();
    ctx.fill();

    // 5. Crisp organic inner fold creases
    setInk("rgba(30, 35, 41, 0.48)", 1.4);
    wobbleQuad(-r * 0.54, -r * 0.12, -r * 0.14, r * 0.06, r * 0.28, -r * 0.26, seed + 4, 0.6, 6);
    wobbleQuad(-r * 0.26, r * 0.38, r * 0.04, r * 0.06, r * 0.44, r * 0.22, seed + 5, 0.6, 6);
    wobbleQuad(-r * 0.16, -r * 0.44, r * 0.06, -r * 0.08, -r * 0.3, r * 0.2, seed + 6, 0.5, 5);

    // Soft bright paper highlight on top fold
    setInk("rgba(255, 255, 255, 0.9)", 2.2);
    ctx.beginPath();
    ctx.arc(-r * 0.12, -r * 0.26, r * 0.24, Math.PI * 1.08, Math.PI * 1.65);
    ctx.stroke();

    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, width, height);

    // Subtle hit-flash tint
    if (hitFlash > 0) {
      ctx.fillStyle = `rgba(255, 226, 133, ${hitFlash * 0.16})`;
      ctx.fillRect(0, 0, width, height);
    }

    const m = getSceneMetrics();
    drawRoomDoodles(m);
    drawAimGuide(m);
    drawBedAndStickman(m);
    for (const ft of floorTissues) {
      drawCrumpledTissue(ft.x, ft.y, ft.r, ft.rot, ft.seed, true);
    }
    drawApproachCue(m);
    drawProjectiles();
    for (const mq of mosquitoes) {
      drawMosquito(mq);
    }
    drawSplatsAndEffects();
    for (const tt of flyingTissues) {
      drawCrumpledTissue(tt.x, tt.y, tt.r, tt.rot, tt.seed);
    }
  }

  function loop(ts) {
    // Always schedule next frame FIRST so a transient error can NEVER freeze the game permanently!
    requestAnimationFrame(loop);
    if (!lastTimestamp) lastTimestamp = ts;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTimestamp) / 1000));
    lastTimestamp = ts;

    try {
      update(dt);
      render();
    } catch (err) {
      console.error("Frame loop error recovered:", err);
    }
  }

  requestAnimationFrame(loop);

  // ---------------------------------------------------------
  // Pointer / Touch / Keyboard input (Desktop + Mobile)
  // ---------------------------------------------------------
  function canvasCoords(ev) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ev.clientX - rect.left,
      y: ev.clientY - rect.top,
    };
  }

  canvas.addEventListener("pointermove", (ev) => {
    const pt = canvasCoords(ev);
    updateAimFromPoint(pt.x, pt.y);
    if (ev.pointerType === "touch" && pointerDown) {
      dragStarted = true;
    }
  });

  function isPointInTissueBox(px, py) {
    return (
      tissueBoxRect.w > 0 &&
      px >= tissueBoxRect.x &&
      px <= tissueBoxRect.x + tissueBoxRect.w &&
      py >= tissueBoxRect.y &&
      py <= tissueBoxRect.y + tissueBoxRect.h
    );
  }

  function registerTissueTap() {
    const now = performance.now();
    if (now - lastTissueTapMs > 1500) {
      tissueTapCount = 0;
    }
    lastTissueTapMs = now;
    tissueTapCount += 1;
    if (tissueTapCount >= 3) {
      tissueTapCount = 0;
      lastTissueTapMs = 0;
      if (running) stopGame();
      window.GoonAdmin?.openModal?.();
      return true;
    }
    return false;
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    sound.unlock();
    const pt = canvasCoords(ev);

    // Check secret 3-tap tissue box trigger first (doesn't shoot gun!)
    if (isPointInTissueBox(pt.x, pt.y)) {
      ev.preventDefault();
      tissueTapHandledThisPointer = true;
      activePointerId = ev.pointerId;
      return;
    }

    tissueTapHandledThisPointer = false;
    updateAimFromPoint(pt.x, pt.y);
    pointerDown = true;
    dragStarted = false;
    activePointerId = ev.pointerId;
    canvas.setPointerCapture?.(ev.pointerId);

    // Wait until release (pointerup) on both desktop trackpad/mouse & mobile touch
    // so you can hold, drag/fine-tune your aim, and lift to shoot accurately!
  });

  canvas.addEventListener("pointerup", (ev) => {
    if (ev.pointerId !== activePointerId) return;
    if (tissueTapHandledThisPointer) {
      ev.preventDefault();
      tissueTapHandledThisPointer = false;
      activePointerId = null;
      // Fire trigger on finger release so synthesized touch clicks never close the modal!
      registerTissueTap();
      return;
    }
    const pt = canvasCoords(ev);
    updateAimFromPoint(pt.x, pt.y);

    // Both desktop (lift finger from trackpad / release mouse) and mobile (lift touch) shoot on release
    if (running) {
      fireShot(pt.x, pt.y);
    }
    pointerDown = false;
    dragStarted = false;
    activePointerId = null;
  });

  canvas.addEventListener("pointercancel", () => {
    pointerDown = false;
    dragStarted = false;
    activePointerId = null;
  });

  window.addEventListener("keydown", (ev) => {
    const tag = (ev.target && ev.target.tagName) || "";
    const adminOpen = !document.getElementById("adminModal")?.hidden;
    const loginOpen = playerLoginModal && !playerLoginModal.hidden;
    const lbOpen = leaderboardModal && !leaderboardModal.hidden;
    const pdOpen = playerDetailModal && !playerDetailModal.hidden;
    if (ev.code === "Escape" && pdOpen) {
      closePlayerDetail();
      return;
    }
    if (ev.code === "Escape" && lbOpen) {
      closeLeaderboard();
      return;
    }
    if (adminOpen || loginOpen || lbOpen || pdOpen || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (ev.code === "Space" && running) {
      ev.preventDefault();
      if (ev.repeat) return;
      fireShot();
    } else if (ev.code === "Enter" && !running) {
      startGame();
    } else if (ev.code === "Escape" && running) {
      stopGame();
    }
  });

  // ---------------------------------------------------------
  // HUD Controls & Live Admin Bridge
  // ---------------------------------------------------------
  startBtn.addEventListener("click", startGame);
  nextLevelBtn.addEventListener("click", startNextLevel);
  if (continueBtn) continueBtn.addEventListener("click", continueSavedGame);
  overlayStartBtn.addEventListener("click", () => {
    if (overlayStartBtn.dataset.mode === "replay") replayCurrentLevel();
    else startGame();
  });
  stopBtn.addEventListener("click", stopGame);

  // Auto-save mid-level progress when player leaves/hides tab
  window.addEventListener("pagehide", () => {
    if (running) {
      persistProgress({ level, levelHits, levelShots, levelMissed, score, shotsFired, mosquitoesMissed, inProgress: true, attemptId: currentAttemptId }, true);
    }
  });

  muteBtn.addEventListener("click", () => {
    const muted = sound.toggleMute();
    muteBtn.setAttribute("aria-pressed", String(muted));
    muteIcon.textContent = muted ? "🔇" : "🔊";
  });

  function isFullscreenActive() {
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function syncFullscreenButton() {
    if (!fullscreenBtn || !fullscreenIcon) return;
    const active = isFullscreenActive();
    fullscreenBtn.setAttribute("aria-pressed", String(active));
    fullscreenBtn.title = active ? "Exit fullscreen" : "Enter fullscreen";
    fullscreenIcon.textContent = active ? "🗗" : "⛶";
  }

  if (fullscreenBtn) {
    fullscreenBtn.addEventListener("click", async () => {
      const root = document.documentElement;
      try {
        if (isFullscreenActive()) {
          if (document.exitFullscreen) await document.exitFullscreen();
          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        } else {
          if (root.requestFullscreen) await root.requestFullscreen();
          else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
          else showPlayerNotice("Fullscreen isn't supported here — use Add to Home Screen on iPhone!", 4200);
        }
      } catch (_) {
        showPlayerNotice("Could not toggle fullscreen on this browser.", 3500);
      }
      syncFullscreenButton();
    });
    document.addEventListener("fullscreenchange", syncFullscreenButton);
    document.addEventListener("webkitfullscreenchange", syncFullscreenButton);
    syncFullscreenButton();
  }

  // ---------------------------------------------------------
  // Player Session (Unified Login + Auto-Signup)
  // ---------------------------------------------------------
  function showPlayerNotice(text, durationMs = 4600) {
    if (!playerNotice) return;
    playerNotice.textContent = text;
    playerNotice.hidden = false;
    if (noticeTimer) window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
      playerNotice.hidden = true;
    }, durationMs);
  }

  function clearLocalProgressForUser(username) {
    if (!username) return;
    try {
      localStorage.removeItem(`gs_progress_v1_${String(username).toLowerCase()}`);
    } catch (_) {}
  }

  function resetInMemoryProgress() {
    savedProgress = null;
    level = 1;
    levelTarget = getTargetForLevel(1);
    levelHits = 0;
    levelShots = 0;
    levelMissed = 0;
    score = 0;
    shotsFired = 0;
    mosquitoesMissed = 0;
    currentAttemptId = "";
    flyingTissues = [];
    floorTissues = [];
  }

  function setCurrentUser(user, { isNewUser = false } = {}) {
    currentPlayer = user || null;
    if (currentPlayer) {
      if (playerNameText) playerNameText.textContent = currentPlayer.username;
      if (playerChip) playerChip.hidden = false;
      best = typeof currentPlayer.bestScore === "number" ? currentPlayer.bestScore : 0;
      localStorage.setItem(STORAGE_KEY, String(best));

      const myAccountId = currentPlayer.accountId ? String(currentPlayer.accountId) : "";
      const srvProg = currentPlayer.progress || null;
      let locProg = loadLocalProgress();

      // Never revive stale localStorage progress from a deleted account that reused the same name!
      const isStaleLocal =
        isNewUser ||
        (locProg && myAccountId && locProg.accountId && String(locProg.accountId) !== myAccountId) ||
        (locProg && myAccountId && !locProg.accountId && !srvProg);
      if (isStaleLocal) {
        clearLocalProgressForUser(currentPlayer.username);
        locProg = null;
      }

      if (isNewUser) {
        resetInMemoryProgress();
      } else if (srvProg && locProg) {
        savedProgress = (srvProg.updatedAt || 0) >= (locProg.updatedAt || 0) ? srvProg : locProg;
      } else {
        savedProgress = srvProg || locProg || null;
      }

      if (playerLoginModal) playerLoginModal.hidden = true;
      renderIdleOverlayFromProgress();
      updateHud();
    } else {
      resetInMemoryProgress();
      best = 0;
      if (playerChip) playerChip.hidden = true;
      renderIdleOverlayFromProgress();
      updateHud();
      if (playerLoginModal) {
        playerLoginModal.hidden = false;
        playerLoginError.textContent = "";
        playerNicknameInput?.focus();
      }
    }
  }

  function onPlayerDeleted(username) {
    clearLocalProgressForUser(username);
    if (currentPlayer && currentPlayer.username.toLowerCase() === String(username || "").toLowerCase()) {
      setCurrentUser(null);
    }
  }

  async function checkPlayerSession() {
    try {
      const data = window.GoonAPI?.request
        ? await window.GoonAPI.request("/api/auth/me", { method: "GET" })
        : await (await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" })).json();
      setCurrentUser(data.user || null);
    } catch (_) {
      setCurrentUser(null);
    }
  }

  if (playerLoginForm) {
    playerLoginForm.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      playerLoginError.textContent = "";
      const username = (playerNicknameInput.value || "").trim();
      const password = playerPasswordInput.value || "";

      if (!username) {
        playerLoginError.textContent = "Please enter a nickname to play!";
        playerNicknameInput.focus();
        return;
      }

      try {
        const data = window.GoonAPI?.request
          ? await window.GoonAPI.request("/api/auth/login", {
              method: "POST",
              body: JSON.stringify({ username, password }),
            })
          : await (async () => {
              const resp = await fetch("/api/auth/login", {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username, password }),
              });
              const d = await resp.json();
              if (!resp.ok) throw new Error(d.error || "Could not sign in.");
              return d;
            })();
        playerPasswordInput.value = "";
        setCurrentUser(data.user, { isNewUser: Boolean(data.created) });

        if (data.created && data.usedDefaultPassword) {
          showPlayerNotice(`Welcome ${data.user.username}! No password entered — your password is set to 1234.`, 6500);
        } else if (data.created) {
          showPlayerNotice(`Signed up & logged in as ${data.user.username}!`, 4000);
        } else if (data.usedDefaultPassword) {
          showPlayerNotice(`Welcome back ${data.user.username}! Logged in with default password 1234.`, 4800);
        } else {
          showPlayerNotice(`Welcome back, ${data.user.username}!`, 3500);
        }
      } catch (err) {
        playerLoginError.textContent = (err && err.message) || "Could not sign in.";
      }
    });
  }

  function openProfileModal() {
    if (!currentPlayer || !playerProfileModal) return;
    if (profileNameVal) profileNameVal.textContent = currentPlayer.username;
    if (profileRoleVal) profileRoleVal.textContent = currentPlayer.role === "admin" ? "Admin Account" : "Player Account";
    if (profileBestVal) profileBestVal.textContent = String(best);
    if (profileProgressVal) {
      profileProgressVal.textContent = savedProgress
        ? `Saved Progress: Level ${savedProgress.level}${savedProgress.inProgress && savedProgress.levelHits > 0 ? ` (${savedProgress.levelHits}/${getTargetForLevel(savedProgress.level)})` : ""}`
        : "Saved Progress: Level 1";
    }
    playerProfileModal.hidden = false;
  }

  function closeProfileModal() {
    if (playerProfileModal) playerProfileModal.hidden = true;
  }

  if (playerChip) {
    playerChip.addEventListener("click", openProfileModal);
  }
  if (profileCloseBtn) {
    profileCloseBtn.addEventListener("click", closeProfileModal);
  }
  if (playerProfileModal) {
    playerProfileModal.addEventListener("click", (ev) => {
      if (ev.target === playerProfileModal) closeProfileModal();
    });
  }
  if (profileLogoutBtn) {
    profileLogoutBtn.addEventListener("click", async () => {
      closeProfileModal();
      if (running) stopGame();
      try {
        if (window.GoonAPI?.request) await window.GoonAPI.request("/api/auth/logout", { method: "POST" });
        else await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
      } catch (_) {}
      setCurrentUser(null);
    });
  }

  // ---------------------------------------------------------
  // Top-10 Leaderboard Modal
  // ---------------------------------------------------------
  function medalForRank(r) {
    if (r === 1) return "🥇";
    if (r === 2) return "🥈";
    if (r === 3) return "🥉";
    return `#${r}`;
  }

  function formatAttemptTime(tsSec) {
    if (!tsSec) return "—";
    try {
      const d = new Date(tsSec * 1000);
      return d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch (_) {
      return "—";
    }
  }

  function appendStatBox(parent, label, value, tone = "") {
    const box = document.createElement("div");
    box.className = "pd-stat";
    const k = document.createElement("span");
    k.className = "pd-stat-k";
    k.textContent = label;
    const v = document.createElement("span");
    v.className = `pd-stat-v${tone ? ` ${tone}` : ""}`;
    v.textContent = String(value);
    box.appendChild(k);
    box.appendChild(v);
    parent.appendChild(box);
  }

  async function openPlayerDetail(username) {
    if (!playerDetailModal || !pdBody || !pdTitle) return;
    pdTitle.textContent = username;
    pdBody.innerHTML = "";
    const loading = document.createElement("p");
    loading.className = "admin-desc small";
    loading.textContent = "Loading player gameplay history…";
    pdBody.appendChild(loading);
    playerDetailModal.hidden = false;

    try {
      const url = `/api/leaderboard/player/${encodeURIComponent(username)}`;
      const data = window.GoonAPI?.request
        ? await window.GoonAPI.request(url, { method: "GET" })
        : await (await fetch(url, { cache: "no-store" })).json();

      const p = data.player || {};
      const levels = Array.isArray(data.levels) ? data.levels : [];
      const attempts = Array.isArray(data.attempts) ? data.attempts : [];

      pdTitle.textContent = p.rank ? `${medalForRank(p.rank)} ${p.username}` : (p.username || username);
      pdBody.innerHTML = "";

      // Summary grid
      const grid = document.createElement("div");
      grid.className = "pd-summary-grid";
      appendStatBox(grid, "Score", p.rating ?? 0, "accent");
      appendStatBox(grid, "Accuracy", p.totalShots > 0 ? `${p.accuracy}%` : "—");
      appendStatBox(grid, "Hits", p.totalHits ?? 0, "good");
      appendStatBox(grid, "Bullets Missed", p.bulletsMissed ?? 0, "bad");
      appendStatBox(grid, "Total Shots", p.totalShots ?? 0);
      appendStatBox(grid, "Best Level", `Lvl ${p.highestLevel ?? 0}`);
      appendStatBox(grid, "Level Clears", p.levelsCompleted ?? 0);
      appendStatBox(grid, "Total Plays", p.totalPlays ?? 0);
      appendStatBox(grid, "Stars", `★${p.totalStars ?? 0}`);
      appendStatBox(grid, "Mosq. Escaped", p.mosquitoesMissed ?? 0);
      pdBody.appendChild(grid);

      // Per-level breakdown table
      const lvlHeading = document.createElement("h3");
      lvlHeading.className = "pd-section-title";
      lvlHeading.textContent = "Per-Level Breakdown";
      pdBody.appendChild(lvlHeading);

      if (levels.length === 0) {
        const empty = document.createElement("p");
        empty.className = "pd-empty-note";
        empty.textContent = "No per-level stats recorded yet for this player.";
        pdBody.appendChild(empty);
      } else {
        const tbl = document.createElement("table");
        tbl.className = "pd-level-table";
        tbl.innerHTML = "<thead><tr><th>Lvl</th><th>Plays</th><th>Clears</th><th>Hits</th><th>Miss</th><th>Acc</th><th>Best ★</th></tr></thead>";
        const tbody = document.createElement("tbody");
        for (const lv of levels) {
          const tr = document.createElement("tr");
          const cells = [
            [`Lvl ${lv.level}`, ""],
            [lv.plays, ""],
            [lv.clears, ""],
            [lv.hits, "lb-hit-num"],
            [lv.bulletsMissed, "lb-miss-num"],
            [lv.shots > 0 ? `${lv.accuracy}%` : "—", ""],
            [lv.bestStars > 0 ? `★${lv.bestStars}` : "—", ""],
          ];
          cells.forEach(([txt, cls]) => {
            const td = document.createElement("td");
            td.textContent = String(txt);
            if (cls) td.className = cls;
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        }
        tbl.appendChild(tbody);
        pdBody.appendChild(tbl);
      }

      // Full attempt history
      const histHeading = document.createElement("h3");
      histHeading.className = "pd-section-title";
      histHeading.textContent = `Match History (${attempts.length})`;
      pdBody.appendChild(histHeading);

      if (attempts.length === 0) {
        const empty = document.createElement("p");
        empty.className = "pd-empty-note";
        empty.textContent = "Detailed per-attempt history records automatically for every game played after this update.";
        pdBody.appendChild(empty);
      } else {
        const list = document.createElement("div");
        list.className = "pd-attempts";
        for (const at of attempts) {
          const card = document.createElement("div");
          const res = at.result === "cleared" ? "cleared" : "stopped";
          card.className = `pd-attempt ${res}`;

          const top = document.createElement("div");
          top.className = "pd-attempt-top";

          const left = document.createElement("span");
          const starsTxt = res === "cleared" && at.stars > 0 ? ` ${"★".repeat(at.stars)}` : "";
          left.textContent = `Level ${at.level}${starsTxt}`;

          const badge = document.createElement("span");
          badge.className = `pd-attempt-badge ${res}`;
          badge.textContent = res === "cleared" ? "Cleared" : "Stopped";

          const timeEl = document.createElement("span");
          timeEl.className = "pd-attempt-time";
          timeEl.textContent = formatAttemptTime(at.at);

          const leftWrap = document.createElement("span");
          leftWrap.style.display = "inline-flex";
          leftWrap.style.alignItems = "center";
          leftWrap.style.gap = "6px";
          leftWrap.appendChild(left);
          leftWrap.appendChild(badge);
          top.appendChild(leftWrap);
          top.appendChild(timeEl);

          const metrics = document.createElement("div");
          metrics.className = "pd-attempt-metrics";
          const pairs = [
            ["Hits", at.hits ?? 0],
            ["Shots", at.shots ?? 0],
            ["Bullets Missed", at.bulletsMissed ?? Math.max(0, (at.shots || 0) - (at.hits || 0))],
            ["Acc", at.shots > 0 ? `${at.accuracy ?? 0}%` : "—"],
            ["Mosq. Escaped", at.mosquitoesMissed ?? 0],
            ["Score", at.score ?? 0],
          ];
          pairs.forEach(([lbl, val]) => {
            const sp = document.createElement("span");
            sp.textContent = `${lbl}: `;
            const st = document.createElement("strong");
            st.textContent = String(val);
            sp.appendChild(st);
            metrics.appendChild(sp);
          });

          card.appendChild(top);
          card.appendChild(metrics);
          list.appendChild(card);
        }
        pdBody.appendChild(list);
      }
    } catch (err) {
      pdBody.innerHTML = "";
      const e = document.createElement("p");
      e.className = "pd-empty-note";
      e.textContent = `Could not load player details: ${err.message}`;
      pdBody.appendChild(e);
    }
  }

  function closePlayerDetail() {
    if (playerDetailModal) playerDetailModal.hidden = true;
  }

  async function renderLeaderboard() {
    if (!lbList) return;
    lbList.innerHTML = "";
    if (lbFooter) lbFooter.textContent = "Loading rankings…";

    try {
      const data = window.GoonAPI?.request
        ? await window.GoonAPI.request("/api/leaderboard", { method: "GET" })
        : await (await fetch("/api/leaderboard", { cache: "no-store" })).json();

      const rows = Array.isArray(data.leaderboard) ? data.leaderboard : [];
      for (let slot = 1; slot <= 10; slot++) {
        const entry = rows[slot - 1];
        const row = document.createElement("div");

        if (!entry) {
          row.className = "lb-row empty";
          row.innerHTML = `<span class="lb-c-rank">#${slot}</span><span class="lb-c-name">Open spot — play to claim!</span><span class="lb-c-lvl">—</span><span class="lb-c-hm">—</span><span class="lb-c-acc">—</span><span class="lb-c-score">—</span>`;
          lbList.appendChild(row);
          continue;
        }

        row.className = `lb-row${slot <= 3 ? ` rank-${slot}` : ""}${entry.isMe ? " is-me" : ""}`;
        row.title = `View full gameplay history for ${entry.username}`;

        const rankEl = document.createElement("span");
        rankEl.className = "lb-c-rank";
        rankEl.textContent = medalForRank(entry.rank || slot);

        const nameEl = document.createElement("span");
        nameEl.className = "lb-c-name";
        const nameBtn = document.createElement("button");
        nameBtn.type = "button";
        nameBtn.className = "lb-name-btn";
        const nameTxt = document.createElement("span");
        nameTxt.className = "lb-name-txt";
        nameTxt.textContent = entry.username; // safe textContent for arbitrary slang/characters
        nameBtn.appendChild(nameTxt);
        nameBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          openPlayerDetail(entry.username);
        });
        nameEl.appendChild(nameBtn);
        if (entry.isMe) {
          const you = document.createElement("span");
          you.className = "lb-you-pill";
          you.textContent = "YOU";
          nameEl.appendChild(you);
        }

        const lvlEl = document.createElement("span");
        lvlEl.className = "lb-c-lvl";
        lvlEl.textContent = `Lvl ${entry.highestLevel}`;
        if (entry.totalStars > 0) {
          const stSub = document.createElement("span");
          stSub.className = "lb-stars-sub";
          stSub.textContent = `★${entry.totalStars}`;
          lvlEl.appendChild(stSub);
        }

        const hmEl = document.createElement("span");
        hmEl.className = "lb-c-hm";
        const hSpan = document.createElement("span");
        hSpan.className = "lb-hit-num";
        hSpan.textContent = String(entry.totalHits ?? 0);
        const sep = document.createTextNode("/");
        const mSpan = document.createElement("span");
        mSpan.className = "lb-miss-num";
        mSpan.textContent = String(entry.bulletsMissed ?? 0);
        hmEl.appendChild(hSpan);
        hmEl.appendChild(sep);
        hmEl.appendChild(mSpan);
        hmEl.title = `${entry.totalHits ?? 0} hits, ${entry.bulletsMissed ?? 0} bullets missed`;

        const accEl = document.createElement("span");
        accEl.className = "lb-c-acc";
        accEl.textContent = entry.totalShots > 0 ? `${entry.accuracy}%` : "—";

        const scoreEl = document.createElement("span");
        scoreEl.className = "lb-c-score";
        scoreEl.textContent = String(entry.rating);

        row.addEventListener("click", () => openPlayerDetail(entry.username));
        row.appendChild(rankEl);
        row.appendChild(nameEl);
        row.appendChild(lvlEl);
        row.appendChild(hmEl);
        row.appendChild(accEl);
        row.appendChild(scoreEl);
        lbList.appendChild(row);
      }

      if (lbFooter) {
        const total = data.totalRanked || rows.length;
        if (data.myEntry && data.myEntry.rank > 10) {
          lbFooter.textContent = `Your rank: #${data.myEntry.rank} of ${total} (${data.myEntry.rating} pts)`;
        } else {
          const suffix = window.GoonAPI?.isStaticMode?.() ? " • Saved in this browser" : "";
          lbFooter.textContent = `${total} ranked player${total === 1 ? "" : "s"}${suffix}`;
        }
      }
    } catch (err) {
      if (lbFooter) lbFooter.textContent = `Could not load leaderboard: ${err.message}`;
    }
  }

  function openLeaderboard() {
    if (!leaderboardModal) return;
    leaderboardModal.hidden = false;
    renderLeaderboard();
  }

  function closeLeaderboard() {
    closePlayerDetail();
    if (leaderboardModal) leaderboardModal.hidden = true;
  }

  leaderboardBtn?.addEventListener("click", openLeaderboard);
  overlayLbBtn?.addEventListener("click", openLeaderboard);
  lbRefreshBtn?.addEventListener("click", renderLeaderboard);
  lbCloseBtn?.addEventListener("click", closeLeaderboard);
  leaderboardModal?.addEventListener("click", (ev) => {
    if (ev.target === leaderboardModal) closeLeaderboard();
  });
  pdBackBtn?.addEventListener("click", closePlayerDetail);
  pdCloseBtn?.addEventListener("click", closePlayerDetail);
  playerDetailModal?.addEventListener("click", (ev) => {
    if (ev.target === playerDetailModal) closePlayerDetail();
  });

  window.GoonGame = {
    applyConfig,
    reloadAudio: () => sound.reloadFolders(),
    setCurrentUser,
    onPlayerDeleted,
  };

  updateHud();
  fetchServerConfig();
  checkPlayerSession();
})();
