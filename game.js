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
  const overlayFeedbackBtn = document.getElementById("overlayFeedbackBtn");
  const feedbackModal = document.getElementById("feedbackModal");
  const feedbackCloseBtn = document.getElementById("feedbackCloseBtn");
  const feedbackForm = document.getElementById("feedbackForm");
  const feedbackMessageInput = document.getElementById("feedbackMessageInput");
  const feedbackCharCount = document.getElementById("feedbackCharCount");
  const feedbackError = document.getElementById("feedbackError");
  const feedbackSendBtn = document.getElementById("feedbackSendBtn");
  const feedbackSentView = document.getElementById("feedbackSentView");
  const feedbackSentPreview = document.getElementById("feedbackSentPreview");
  const feedbackAgainBtn = document.getElementById("feedbackAgainBtn");
  const feedbackDoneBtn = document.getElementById("feedbackDoneBtn");
  const feedbackCatBtns = Array.from(document.querySelectorAll(".fb-cat-btn"));
  let selectedFeedbackCat = "bug";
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
  const playerChipIcon = document.getElementById("playerChipIcon");
  const themePill = document.getElementById("themePill");
  const bossPill = document.getElementById("bossPill");
  const powerCutPill = document.getElementById("powerCutPill");
  const streakPill = document.getElementById("streakPill");
  const strikesPill = document.getElementById("strikesPill");
  const overtakeToast = document.getElementById("overtakeToast");
  const overtakeToastText = document.getElementById("overtakeToastText");
  const overtakeToastClose = document.getElementById("overtakeToastClose");
  const powerDock = document.getElementById("powerDock");
  const powerBtns = {
    slow: document.getElementById("powerSlowBtn"),
    magnet: document.getElementById("powerMagnetBtn"),
    zap: document.getElementById("powerZapBtn"),
    flash: document.getElementById("powerFlashBtn"),
  };
  const notifBtn = document.getElementById("notifBtn");
  const notifBadge = document.getElementById("notifBadge");
  const notifModal = document.getElementById("notifModal");
  const notifClearBtn = document.getElementById("notifClearBtn");
  const notifCloseBtn = document.getElementById("notifCloseBtn");
  const notifList = document.getElementById("notifList");
  const adminQuickBtn = document.getElementById("adminQuickBtn");
  const guideBtn = document.getElementById("guideBtn");
  const rankChangePopup = document.getElementById("rankChangePopup");
  const rankChangeIcon = document.getElementById("rankChangeIcon");
  const rankChangeTitle = document.getElementById("rankChangeTitle");
  const rankChangeSub = document.getElementById("rankChangeSub");
  const tutorialBar = document.getElementById("tutorialBar");
  const tutTitle = document.getElementById("tutTitle");
  const tutDesc = document.getElementById("tutDesc");
  const tutSkipBtn = document.getElementById("tutSkipBtn");
  const tutorialDoneModal = document.getElementById("tutorialDoneModal");
  const tutPlayNowBtn = document.getElementById("tutPlayNowBtn");
  const hudMenuBtn = document.getElementById("hudMenuBtn");
  const hudMenuPopover = document.getElementById("hudMenuPopover");
  const hudMenuDot = document.getElementById("hudMenuDot");
  const powerChoiceBar = document.getElementById("powerChoiceBar");
  const powerChoiceTitle = document.getElementById("powerChoiceTitle");
  const powerChoiceBtns = document.getElementById("powerChoiceBtns");
  const rewardBanner = document.getElementById("rewardBanner");
  const rewardBannerIcon = document.getElementById("rewardBannerIcon");
  const rewardBannerText = document.getElementById("rewardBannerText");
  const rewardBannerSub = document.getElementById("rewardBannerSub");
  const bossHpBar = document.getElementById("bossHpBar");
  const bossHpName = document.getElementById("bossHpName");
  const bossHpNums = document.getElementById("bossHpNums");
  const bossHpFill = document.getElementById("bossHpFill");
  const playerChipImg = document.getElementById("playerChipImg");
  const profileAvatarImg = document.getElementById("profileAvatarImg");
  const profileAvatarFallback = document.getElementById("profileAvatarFallback");
  const profileAvatarInput = document.getElementById("profileAvatarInput");
  const profileAvatarPickBtn = document.getElementById("profileAvatarPickBtn");
  const profileAvatarResetBtn = document.getElementById("profileAvatarResetBtn");
  const profileDoneVal = document.getElementById("profileDoneVal");
  const profileLeftVal = document.getElementById("profileLeftVal");
  const profileLevelsList = document.getElementById("profileLevelsList");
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
  const profileDeleteBtn = document.getElementById("profileDeleteBtn");
  const deleteAccountModal = document.getElementById("deleteAccountModal");
  const deleteAccCloseBtn = document.getElementById("deleteAccCloseBtn");
  const deleteAccCancelBtn = document.getElementById("deleteAccCancelBtn");
  const deleteAccInput = document.getElementById("deleteAccInput");
  const deleteAccConfirmBtn = document.getElementById("deleteAccConfirmBtn");
  const deleteAccError = document.getElementById("deleteAccError");
  const playerNotice = document.getElementById("playerNotice");
  const playerLoginModal = document.getElementById("playerLoginModal");
  const playerLoginForm = document.getElementById("playerLoginForm");
  const playerNicknameInput = document.getElementById("playerNicknameInput");
  const playerPasswordInput = document.getElementById("playerPasswordInput");
  const playerLoginError = document.getElementById("playerLoginError");
  let playNickCtrl = null;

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
  let activeFaceScale = 1.05;
  const profileCustomFaceBtn = document.getElementById("profileCustomFaceBtn");
  const playerFaceModal = document.getElementById("playerFaceModal");
  const pfCloseBtn = document.getElementById("pfCloseBtn");
  const pfStickerCanvas = document.getElementById("pfStickerCanvas");
  const pfCtx = pfStickerCanvas ? pfStickerCanvas.getContext("2d") : null;
  const pfFileInput = document.getElementById("pfFileInput");
  const pfPickBtn = document.getElementById("pfPickBtn");
  const pfMirrorBtn = document.getElementById("pfMirrorBtn");
  const pfZoomInput = document.getElementById("pfZoomInput");
  const pfZoomVal = document.getElementById("pfZoomVal");
  const pfRotInput = document.getElementById("pfRotInput");
  const pfRotVal = document.getElementById("pfRotVal");
  const pfShapeSelect = document.getElementById("pfShapeSelect");
  const pfBorderInput = document.getElementById("pfBorderInput");
  const pfBorderVal = document.getElementById("pfBorderVal");
  const pfScaleInput = document.getElementById("pfScaleInput");
  const pfScaleVal = document.getElementById("pfScaleVal");
  const pfSaveBtn = document.getElementById("pfSaveBtn");
  const pfResetBtn = document.getElementById("pfResetBtn");
  const pfFeedback = document.getElementById("pfFeedback");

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

  // Live Top-3 Leaderboard Rank (gives in-game crown/cape/headband/cap; lost immediately when overtaken!)
  let myLiveRank = null; // 1 | 2 | 3 | null
  let liveRankInitialized = false;
  let rankPopupTimer = null;
  let rankPopupFadeTimer = null;
  let rankSyncTimer = null;
  let overtakeToastTimer = null;
  const TUTORIAL_KEY_PREFIX = "gs_tutorial_done_v2_";
  const SEEN_ANN_KEY_PREFIX = "gs_seen_anns_v2_";
  function getTutorialKey() {
    const k = currentPlayer ? String(currentPlayer.accountId || currentPlayer.username || "").trim().toLowerCase() : "";
    return k ? `${TUTORIAL_KEY_PREFIX}${k}` : `${TUTORIAL_KEY_PREFIX}guest`;
  }
  function getSeenAnnKey() {
    const k = currentPlayer ? String(currentPlayer.accountId || currentPlayer.username || "").trim().toLowerCase() : "";
    return k ? `${SEEN_ANN_KEY_PREFIX}${k}` : `${SEEN_ANN_KEY_PREFIX}guest`;
  }
  let tutorial = {
    active: false,
    step: 0, // 0=off, 1=lead shot, 2=tap Zap power, 3=shoot with Zap
    vx: 135,
    mqDir: 1,
    respawnTimer: 0,
  };
  const SEEN_ANN_KEY = "gs_seen_anns_v1";
  const CLEARED_ANN_KEY_PREFIX = "gs_cleared_anns_v1_";
  const MAX_NOTIFS = 7;

  // 30-level mechanics state: combo streak, strikes, boss, superpowers, decoy, storm
  let hitStreak = 0;
  let strikesLeft = 0;
  let strikesMax = 0;
  let decoyPending = false;
  let decoyTimer = 0;
  let decoyFromLeft = true;
  let lightningAlpha = 0;
  let nextLightningTimer = 4.5;
  // Chaya Kada Rooftop random light-off state (only window light remains while off!)
  let chayaLightsOff = false;
  let chayaLightTimer = 2.6;
  let chayaDimLevel = 0; // smooth 0..1 fade for natural flicker transition
  let chayaFlickerTimer = 0;
  // Theme-specific challenge states
  let rgbPulsePhase = 0;
  let rgbTrail = []; // recent mosquito positions for RGB neon afterimage ghosts (Theme 3)
  let sleepyTimer = 4.2;
  let sleepyState = "awake"; // "awake" | "yawn" | "blink"
  let sleepyClose = 0; // 0 = open, 1 = eyes shut
  let sleepyHold = 0;
  let stormGustTimer = 3.2;
  let stormGustActive = 0; // 0..1 wind surge intensity (Theme 6)
  let stormGustDir = 1; // +1 right, -1 left
  // Stackable streak-earned superpower charges (NO cooldowns! Carry across levels; max 5 per type!)
  // Hierarchy: #1 Aim (magnet, L16) > #2 Coil (slow, L11) > #3 Flash (flash, L6) > #4 Zap (zap, L1 starter)
  let powerCharges = { slow: 0, magnet: 0, flash: 0, zap: 1 };
  let isReplayMode = false;
  let replayReturnProgress = null;
  let armedPowers = { slow: false, magnet: false, flash: false, zap: false };
  let activeEncounterPowers = { slow: false, magnet: false, flash: false, zap: false };
  let slowFlybyProgress = 0; // tracks stretched slow-mo flyby cleanly
  let cachedAnnouncements = [];
  let pendingChoiceCount = 0;
  let choiceReason = "streak"; // "streak" | "boss"
  let rewardPauseTimer = 0;
  let rewardBannerTimer = null;
  let zapNextShot = false;
  let forceNextBoss = false;
  let foughtBossThisLevel = false;

  // Admin-only cheat toggles (completely blocked for non-admin players!)
  const adminCheats = {
    infiniteAmmo: false,
    infinitePowers: false,
    godMode: false,
    slowMo: false,
    powerCutOverride: false,
    themeOverride: 0,
  };

  const ADMIN_INF_POWERS_KEY = "gs_admin_inf_powers_v1";

  function resetAdminCheats(clearStorage = true) {
    adminCheats.infiniteAmmo = false;
    adminCheats.infinitePowers = false;
    adminCheats.godMode = false;
    adminCheats.slowMo = false;
    adminCheats.powerCutOverride = false;
    adminCheats.themeOverride = 0;
    if (clearStorage) {
      try { sessionStorage.removeItem(ADMIN_INF_POWERS_KEY); } catch (_) {}
    }
  }

  function getLevelsApi() {
    return window.GoonLevels || null;
  }

  function getCurrentBlueprint(lvl = level) {
    const api = getLevelsApi();
    if (api && api.getLevelBlueprint) {
      return api.getLevelBlueprint(lvl, serverConfig.levels, serverConfig.defaultTargetIncrement);
    }
    return {
      level: lvl,
      target: getTargetForLevel(lvl),
      halfFlybySec: MAX_HALF_FLYBY_SEC,
      waveAmp: 16,
      waveFreq: 3.4,
      pathStyle: "sine",
      variants: ["normal"],
      powerCut: false,
      fanGust: false,
      decoyChance: 0,
      strikes: 0,
      boss: false,
      bossName: null,
      theme: { id: 1, name: "Hostel Night", icon: "🏠", wallTop: "#1f2b3e", wallMid: "#2b384b", wallBot: "#344156", rain: false, lightning: false, neon: false },
    };
  }

  function getCurrentTheme() {
    const api = getLevelsApi();
    if (api && api.getThemeForLevel) {
      return api.getThemeForLevel(level, isAdminPlayer() ? adminCheats.themeOverride : 0);
    }
    return getCurrentBlueprint().theme;
  }

  let adminSessionActive = false;

  function isAdminPlayer() {
    return Boolean(adminSessionActive && currentPlayer && currentPlayer.role === "admin");
  }

  function setAdminSession(active) {
    const allowed = Boolean(active && currentPlayer && currentPlayer.role === "admin");
    adminSessionActive = allowed;
    if (adminSessionActive) {
      try {
        adminCheats.infinitePowers = sessionStorage.getItem(ADMIN_INF_POWERS_KEY) === "1";
      } catch (_) {}
      window.GoonAPI?.ensureAdminScript?.().catch(() => {});
    } else {
      resetAdminCheats(true);
    }
    if (adminQuickBtn) adminQuickBtn.hidden = !adminSessionActive;
    updateAmmoHud();
    updatePowersHud();
    updateStageMetaHud();
  }

  function isPowerCutActive() {
    if (activeEncounterPowers.flash) return false;
    if (isAdminPlayer() && adminCheats.powerCutOverride) return true;
    return Boolean(getCurrentBlueprint().powerCut);
  }

  function isSlowMoActive() {
    return activeEncounterPowers.slow || (isAdminPlayer() && adminCheats.slowMo);
  }

  // Dynamic slow-mo speed factor: lower levels get VERY slow; faster higher levels get dramatically slowed too!
  function getDynamicSlowScale() {
    if (!isSlowMoActive()) return 1.0;
    const bpHalf = getCurrentBlueprint().halfFlybySec || MAX_HALF_FLYBY_SEC;
    const targetHalf = level <= 5 ? 1.85 : level <= 15 ? 1.55 : 1.32;
    return Math.max(0.22, Math.min(0.42, bpHalf / targetHalf));
  }

  function getUnlockedPowerIds() {
    const api = getLevelsApi();
    if (api && api.getUnlockedPowers) {
      return api.getUnlockedPowers(level, isAdminPlayer());
    }
    return ["slow"];
  }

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
    audioEnded: false,
    shotsLeft: 2, // STRICTLY 2 bullets per mosquito / swarm boss wave!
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
  let fallingBodies = []; // dead normal mosquitoes tumbling onto the open floor (off bed/stickman!)
  let floorBodies = []; // max 4 dead normal mosquitoes on the floor (auto-fade one by one!)
  let shelfTrophies = []; // permanent Boss Trophies on the wall shelf above the bed (max 4, never vanish!)
  let floorBossTrophy = null; // fallen dead boss body on the floor (stays through next level, vanishes on 2nd level after boss!)
  let lastKillPos = null; // tracks exact spot of final boss kill so the dead boss tumbles realistically from there!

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
    const bumpLen = 50 * scale;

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
    const api = getLevelsApi();
    if (api && api.getLevelBlueprint) {
      return api.getLevelBlueprint(lvl, serverConfig.levels, serverConfig.defaultTargetIncrement).target;
    }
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

    // Apply active face sticker: player's OWN custom face ALWAYS takes priority over admin default!
    syncActiveFaceSticker();
    updateHud();
  }

  function syncActiveFaceSticker() {
    const playerFace = currentPlayer && currentPlayer.customFace ? String(currentPlayer.customFace) : "";
    const adminFace = serverConfig && serverConfig.faceSticker ? String(serverConfig.faceSticker) : "";
    const chosenRaw = playerFace || adminFace;
    activeFaceScale = playerFace
      ? Math.max(0.5, Math.min(2.0, Number(currentPlayer.customFaceScale) || 1.05))
      : Math.max(0.5, Math.min(2.0, Number(serverConfig.faceScale) || 1.05));

    if (chosenRaw) {
      const src = chosenRaw.startsWith("data:") ? chosenRaw : `${chosenRaw}?v=${serverConfig.faceVersion || 1}`;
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
    const bpHud = getCurrentBlueprint();
    const isBossFight = running && Boolean(bpHud.boss || mosquitoes.some((mq) => mq.variant === "boss"));
    if (meterBar) {
      meterBar.classList.toggle("boss-mode", isBossFight);
    }
    if (isBossFight) {
      const remaining = Math.max(0, levelTarget - levelHits);
      const hpPct = Math.max(0, Math.min(100, (remaining / Math.max(1, levelTarget)) * 100));
      levelBadge.textContent = `LVL ${level} • 👑 ${bpHud.bossName || "BOSS"}`;
      meterFill.style.width = `${hpPct}%`;
      meterFill.classList.remove("warm", "hot");
      if (meterBar) {
        meterBar.classList.remove("warm-glow", "hot-glow");
      }
      meterText.textContent = `${remaining} / ${levelTarget}`;
      if (meterTrack) {
        meterTrack.setAttribute("aria-valuemax", String(levelTarget));
        meterTrack.setAttribute("aria-valuenow", String(remaining));
      }
    } else {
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
    }
    updateAmmoHud();
    updateStageMetaHud();
    updatePowersHud();
  }

  function updateStageMetaHud() {
    const bp = getCurrentBlueprint();
    const theme = getCurrentTheme();
    if (themePill && theme) {
      themePill.textContent = bp.name ? `${theme.icon} ${bp.name}` : `${theme.icon} ${theme.name}`;
      themePill.title = `${theme.name} • Level ${level}`;
    }
    if (bossPill) {
      bossPill.hidden = !(bp.boss || forceNextBoss);
      if (!bossPill.hidden) {
        bossPill.textContent = `👑 ${bp.bossName || `Boss Lv.${level}`}`;
      }
    }
    if (powerCutPill) {
      const thPill = getCurrentTheme();
      if (isPowerCutActive()) {
        powerCutPill.textContent = "⚡ Power Cut";
        powerCutPill.hidden = false;
      } else if (thPill?.windowLightFlicker && chayaLightsOff && running && !activeEncounterPowers.flash) {
        powerCutPill.textContent = "🪟 Window Light";
        powerCutPill.hidden = false;
      } else if (thPill?.rgbGlare && running) {
        powerCutPill.textContent = "🌈 RGB Glare";
        powerCutPill.hidden = false;
      } else if (thPill?.sleepyBlink && running && !activeEncounterPowers.flash) {
        powerCutPill.textContent = sleepyState === "blink" ? "😴 Blinking!" : "🥱 3 AM Eyes";
        powerCutPill.hidden = false;
      } else if (thPill?.stormTurbulence && running) {
        powerCutPill.textContent = stormGustActive > 0.25 ? "🌪️ Wind Surge!" : "🌧️ Storm Gusts";
        powerCutPill.hidden = false;
      } else if (thPill?.fanBreeze && running) {
        powerCutPill.textContent = "💨 Fan Breeze";
        powerCutPill.hidden = false;
      } else {
        powerCutPill.hidden = true;
      }
    }
    if (streakPill) {
      streakPill.hidden = hitStreak < 3;
      if (hitStreak >= 3) streakPill.textContent = `🔥 ${hitStreak}× STREAK`;
    }
    if (strikesPill) {
      const activeStrikes = strikesMax > 0 && !(isAdminPlayer() && adminCheats.godMode);
      strikesPill.hidden = !activeStrikes;
      if (activeStrikes) {
        strikesPill.textContent = "❤️".repeat(Math.max(0, strikesLeft)) + "🖤".repeat(Math.max(0, strikesMax - strikesLeft));
      }
    }
    // Live Top-3 header chip flair & profile avatar thumbnail!
    if (playerChip && playerChipIcon) {
      playerChip.classList.remove("rank-1", "rank-2", "rank-3");
      if (myLiveRank === 1) {
        playerChip.classList.add("rank-1");
        playerChipIcon.textContent = "👑";
      } else if (myLiveRank === 2) {
        playerChip.classList.add("rank-2");
        playerChipIcon.textContent = "🥈";
      } else if (myLiveRank === 3) {
        playerChip.classList.add("rank-3");
        playerChipIcon.textContent = "🥉";
      } else {
        playerChipIcon.textContent = "👤";
      }
      const av = currentPlayer && currentPlayer.avatar ? String(currentPlayer.avatar) : "";
      if (playerChipImg) {
        if (av && myLiveRank == null) {
          playerChipImg.src = av;
          playerChipImg.hidden = false;
          playerChipIcon.hidden = true;
        } else if (av) {
          playerChipImg.src = av;
          playerChipImg.hidden = false;
          playerChipIcon.hidden = false;
        } else {
          playerChipImg.hidden = true;
          playerChipIcon.hidden = false;
        }
      }
    }

    // Unified Boss Health Bar lives directly inside #meterBar now (no duplicate bar!).
    if (bossHpBar) bossHpBar.hidden = true;
  }

  function updatePowersHud() {
    if (!powerDock) return;
    const powers = getLevelsApi()?.POWERS;
    if (!powers) {
      powerDock.hidden = true;
      return;
    }
    const unlockedIds = getUnlockedPowerIds();
    const infP = isAdminPlayer() && adminCheats.infinitePowers;
    let anyShown = false;
    for (const [id, def] of Object.entries(powers)) {
      const btn = powerBtns[id];
      if (!btn) continue;
      const unlocked = unlockedIds.includes(id);
      btn.classList.toggle("locked", !unlocked);
      if (!unlocked) continue;
      anyShown = true;
      const count = infP ? 99 : Math.max(0, Number(powerCharges[id]) || 0);
      const isArmed = Boolean(armedPowers[id]);
      const isActive = Boolean(activeEncounterPowers[id]) || (id === "zap" && zapNextShot);
      btn.classList.toggle("armed", isArmed && !isActive);
      btn.classList.toggle("active", isActive);
      btn.classList.toggle("cooldown", false);
      btn.classList.toggle("empty-charge", count <= 0 && !isArmed && !isActive);
      btn.disabled = !running || (count <= 0 && !isArmed && !isActive);
      const cdEl = btn.querySelector(".power-cd");
      if (cdEl) {
        if (isActive) cdEl.textContent = "ON";
        else if (isArmed) cdEl.textContent = "WAIT";
        else if (infP) cdEl.textContent = "∞";
        else cdEl.textContent = `×${count}`;
      }
    }
    powerDock.hidden = !anyShown || !running;
    if (adminQuickBtn) adminQuickBtn.hidden = !isAdminPlayer();
  }

  function activatePowerOnLiveMosquito(id) {
    const def = getLevelsApi()?.POWERS?.[id];
    if (!def) return;
    activeEncounterPowers[id] = true;
    if (id === "zap") {
      zapNextShot = true;
      showPlayerNotice(`⚡ ${def.name} ON — wide zap ready!`, 1800);
    } else if (id === "slow") {
      showPlayerNotice(`🌀 ${def.name} ON — ultra slow-mo!`, 1800);
    } else if (id === "magnet") {
      showPlayerNotice(`🧲 ${def.name} LOCKED — bullet follows target!`, 1800);
    } else if (id === "flash") {
      showPlayerNotice(`💡 ${def.name} ON — lights restored!`, 1800);
    }
    updatePowersHud();
    updateStageMetaHud();
  }

  function consumeArmedPowersForFlyby() {
    for (const id of Object.keys(armedPowers)) {
      if (armedPowers[id]) {
        armedPowers[id] = false;
        activatePowerOnLiveMosquito(id);
      }
    }
  }

  function triggerPower(id) {
    if (tutorial.active) {
      if (tutorial.step === 2 && id === "zap") {
        powerBtns.zap?.classList.remove("tutorial-pulse");
        zapNextShot = true;
        activeEncounterPowers.zap = true;
        tutorial.step = 3;
        if (tutTitle) tutTitle.textContent = "Step 2/2 — Fire Your Zap Shot!";
        if (tutDesc) tutDesc.textContent = "Aim near the golden lead ring & shoot — feel the wider electric blast!";
        spawnTutorialMosquito();
        updatePowersHud();
      }
      return;
    }
    if (!running) return;
    const def = getLevelsApi()?.POWERS?.[id];
    if (!def) return;
    if (!getUnlockedPowerIds().includes(id)) return;
    const infP = isAdminPlayer() && adminCheats.infinitePowers;

    // Allow toggling OFF while armed (refunds the charge cleanly!)
    if (armedPowers[id]) {
      armedPowers[id] = false;
      if (!infP) powerCharges[id] = (Number(powerCharges[id]) || 0) + 1;
      showPlayerNotice(`${def.icon} ${def.name} disarmed (charge saved).`, 1600);
      updatePowersHud();
      return;
    }

    if (activeEncounterPowers[id]) return;
    if (!infP && (Number(powerCharges[id]) || 0) <= 0) {
      const req = getStreakRequiredForLevel(level);
      showPlayerNotice(`Hit ${req} in a row to earn ${def.icon} ${def.label}!`, 1800);
      return;
    }

    if (!infP) powerCharges[id] = Math.max(0, (Number(powerCharges[id]) || 0) - 1);

    // CRITICAL: Only ACTIVATE when a mosquito is actually on screen! Otherwise ARM it patiently!
    if (encounter.phase === "flyby" && mosquitoes.length > 0) {
      activatePowerOnLiveMosquito(id);
    } else {
      armedPowers[id] = true;
      showPlayerNotice(`${def.icon} ${def.label} ARMED — activates when mosquito appears!`, 2000);
    }
    updatePowersHud();
    updateStageMetaHud();
  }

  function showRewardBanner(icon, title, subtitle, isHeart = false, durationMs = 1150) {
    if (!rewardBanner) return;
    if (rewardBannerIcon) rewardBannerIcon.textContent = icon;
    if (rewardBannerText) rewardBannerText.textContent = title;
    if (rewardBannerSub) rewardBannerSub.textContent = subtitle || "";
    rewardBanner.classList.toggle("heart-theme", Boolean(isHeart));
    rewardBanner.hidden = false;
    // Brief celebratory freeze so players feel the hype & see the animation clearly!
    rewardPauseTimer = Math.max(rewardPauseTimer, durationMs / 1000);
    clearTimeout(rewardBannerTimer);
    rewardBannerTimer = setTimeout(() => {
      if (rewardBanner) rewardBanner.hidden = true;
    }, durationMs);
  }

  function burstCelebrationParticles(cx, cy, colorList = ["#ffd338", "#fde047", "#fb923c", "#ffffff"]) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
      const spd = 110 + Math.random() * 220;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 40,
        life: 0.6 + Math.random() * 0.45,
        maxLife: 1.05,
        size: 4 + Math.random() * 5,
        color: colorList[i % colorList.length],
      });
    }
  }

  function getStreakRequiredForLevel(lvl = level) {
    return Number(lvl) <= 10 ? 3 : 2;
  }

  function getMaxPowerCap(target = levelTarget) {
    // Max 5 of the same power when level target is 10+ (scales down proportionally for lower targets)
    return Math.max(1, Math.min(5, Math.ceil((Math.max(1, Number(target) || 10) / 10) * 5)));
  }

  function grantStreakPowerReward() {
    const unlocked = getUnlockedPowerIds();
    const powers = getLevelsApi()?.POWERS || {};
    const cap = getMaxPowerCap(levelTarget);
    const req = getStreakRequiredForLevel(level);

    // When admin's Infinite Powers cheat is ON, keep real powerCharges untouched and don't pause gameplay!
    if (isAdminPlayer() && adminCheats.infinitePowers) {
      showRewardBanner("∞", `${hitStreak}-HIT STREAK!`, "Infinite Powers ON", false, 950);
      burstCelebrationParticles(width * 0.5, height * 0.42);
      updatePowersHud();
      return;
    }

    // Filter to powers that still have room under the per-type cap
    const available = unlocked.filter((id) => (Number(powerCharges[id]) || 0) < cap);
    if (available.length === 0) {
      showRewardBanner("✨", `${hitStreak}-HIT STREAK!`, `All Powers at MAX (${cap})!`, false, 1050);
      burstCelebrationParticles(width * 0.5, height * 0.42);
      return;
    }

    if (unlocked.length <= 1) {
      const onlyId = unlocked[0];
      const def = powers[onlyId] || { icon: "⚡", label: "Zap" };
      powerCharges[onlyId] = Math.min(cap, (Number(powerCharges[onlyId]) || 0) + 1);
      showRewardBanner(
        def.icon,
        `${hitStreak}-HIT STREAK!`,
        `+1 ${def.label} Earned (×${powerCharges[onlyId]}/${cap})`,
        false,
        1150
      );
      burstCelebrationParticles(width * 0.5, height * 0.42);
      updatePowersHud();
      return;
    }
    // 2+ powers unlocked: pause encounter cleanly until player picks their reward!
    choiceReason = "streak";
    pendingChoiceCount += 1;
    rewardPauseTimer = 0.85;
    showRewardBanner("🔥", `${hitStreak}-HIT STREAK!`, `Choose +1 Superpower! (${req}-hit streak)`, false, 950);
    burstCelebrationParticles(width * 0.5, height * 0.42);
    renderPowerChoicePicker();
  }

  function renderPowerChoicePicker() {
    if (!powerChoiceBar || !powerChoiceBtns) return;
    if (pendingChoiceCount <= 0) {
      powerChoiceBar.hidden = true;
      return;
    }
    const powers = getLevelsApi()?.POWERS || {};
    const unlocked = getUnlockedPowerIds();
    const cap = getMaxPowerCap(levelTarget);
    const req = getStreakRequiredForLevel(level);
    // Keep picker ordered by hierarchy (#1 Aim -> #2 Coil -> #3 Flash -> #4 Zap)
    const ordered = unlocked
      .slice()
      .sort((a, b) => ((powers[a]?.rank || 9) - (powers[b]?.rank || 9)));

    const anyRoom = ordered.some((id) => (Number(powerCharges[id]) || 0) < cap);
    if (!anyRoom) {
      pendingChoiceCount = 0;
      powerChoiceBar.hidden = true;
      showPlayerNotice(`All powers are at MAX (${cap}/${cap})!`, 1800);
      return;
    }

    if (powerChoiceTitle) {
      if (choiceReason === "boss") {
        powerChoiceTitle.textContent = `👑 Boss Prep! Pick ${pendingChoiceCount} Power${pendingChoiceCount === 1 ? "" : "s"} (Max ${cap}):`;
      } else {
        powerChoiceTitle.textContent =
          pendingChoiceCount > 1
            ? `🔥 Streak Reward! Pick +1 Power (${pendingChoiceCount} left, Max ${cap}):`
            : `🔥 ${req}-Hit Streak! Pick +1 Power (Max ${cap}):`;
      }
    }
    powerChoiceBtns.innerHTML = "";
    ordered.forEach((id) => {
      const def = powers[id];
      if (!def) return;
      const cur = Number(powerCharges[id]) || 0;
      const isFull = cur >= cap;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "power-choice-btn";
      b.disabled = isFull;
      b.textContent = isFull
        ? `${def.icon} ${def.label} (MAX)`
        : `${def.icon} ${def.label} (×${cur}/${cap})`;
      b.title = isFull ? `Maximum ${cap} held` : (def.shortDesc || def.name);
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if ((Number(powerCharges[id]) || 0) >= cap) return;
        powerCharges[id] = Math.min(cap, (Number(powerCharges[id]) || 0) + 1);
        pendingChoiceCount = Math.max(0, pendingChoiceCount - 1);
        showPlayerNotice(`+1 ${def.icon} ${def.name} (×${powerCharges[id]}/${cap})!`, 1800);
        if (pendingChoiceCount === 0) {
          spawnTimer = Math.max(0.45, spawnTimer);
        }
        renderPowerChoicePicker();
        updatePowersHud();
      });
      powerChoiceBtns.appendChild(b);
    });
    powerChoiceBar.hidden = false;
  }

  Object.entries(powerBtns).forEach(([id, btn]) => {
    btn?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      triggerPower(id);
    });
  });

  function newAttemptId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function isShotReady() {
    if (isAdminPlayer() && adminCheats.infiniteAmmo && running && encounter.phase === "flyby" && mosquitoes.length > 0) {
      return true;
    }
    return running && encounter.phase === "flyby" && mosquitoes.length > 0 && encounter.shotsLeft > 0;
  }

  function updateAmmoHud() {
    if (!ammoBadge) return;
    if (adminCheats.infiniteAmmo && isAdminPlayer()) {
      ammoBadge.textContent = "∞ AMMO";
      ammoBadge.classList.add("ready");
      ammoBadge.classList.remove("empty");
      return;
    }
    const ready = isShotReady();
    const left = Math.max(0, Math.min(2, Number(encounter.shotsLeft) || 0));
    const showDots = running && encounter.phase === "flyby" && mosquitoes.length > 0;
    const shown = showDots ? left : 0;
    ammoBadge.textContent = `${"●".repeat(shown)}${"○".repeat(2 - shown)} ${shown}/2`;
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
    encounter.audioEnded = false;
    encounter.shotsLeft = 2;
    activeEncounterPowers = { slow: false, magnet: false, flash: false, zap: false };
    slowFlybyProgress = 0;
    startingWatchdog = 0;
    updateAmmoHud();
  }

  function progressKey() {
    const uname = currentPlayer && currentPlayer.username ? currentPlayer.username.toLowerCase() : "__guest__";
    return `gs_progress_v1_${uname}`;
  }

  function persistProgress(snapshot, immediate = false) {
    // Protect furthest campaign progress when retrying an earlier won level from Profile!
    if (isReplayMode && replayReturnProgress && Number(snapshot.level) < Number(replayReturnProgress.level)) {
      return;
    }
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
    // Smart write batching: localStorage updates immediately; server flushes on Stop / level clear / pagehide / 30s!
    if (!immediate && now - lastProgressSaveMs < 30000) return;
    lastProgressSaveMs = now;

    if (currentPlayer && window.GoonAPI?.request) {
      window.GoonAPI.request("/api/player/progress", {
        method: "POST",
        body: JSON.stringify(savedProgress),
      }).catch(() => {});
    }
  }

  // Safety flush on tab close / app switch so player progress is never lost
  window.addEventListener("pagehide", () => {
    if (!currentPlayer || !savedProgress) return;
    try {
      const payload = JSON.stringify({ ...savedProgress, updatedAt: Math.floor(Date.now() / 1000) });
      if (navigator.sendBeacon && !window.GoonAPI?.isStaticMode?.()) {
        navigator.sendBeacon("/api/player/progress", new Blob([payload], { type: "application/json" }));
      }
    } catch (_) {}
  });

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

  function beginLevel(lvl, { resetTotalScore = false, resumeState = null, fromProfileRetry = false } = {}) {
    sound.unlock();
    const targetLvl = Math.max(1, lvl);
    if (fromProfileRetry && savedProgress && Number(savedProgress.level) > targetLvl) {
      isReplayMode = true;
      replayReturnProgress = { ...savedProgress };
    } else {
      isReplayMode = false;
      replayReturnProgress = null;
    }
    level = targetLvl;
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
        // Fresh Level 1 start: begin with 1 starter Zap (#4 power)
        powerCharges = { slow: 0, magnet: 0, flash: 0, zap: 1 };
      }
    }

    consecutiveMisses = 0;
    nextMissTrigger = Math.random() < 0.5 ? 2 : 3;
    isFirstBuzzInRun = true; // ALWAYS play buzz1.mp3 first when starting a game or level!
    levelCompleted = false;
    hitStreak = 0;
    decoyPending = false;
    decoyTimer = 0;
    zapNextShot = false;
    activeEncounterPowers = { slow: false, magnet: false, flash: false, zap: false };
    slowFlybyProgress = 0;
    forceNextBoss = false;
    foughtBossThisLevel = false;
    // Reset Chaya Kada Rooftop & all theme challenge timers cleanly at level start
    chayaLightsOff = false;
    chayaDimLevel = 0;
    chayaFlickerTimer = 0;
    chayaLightTimer = 2.4 + Math.random() * 2.2;
    rgbTrail = [];
    sleepyTimer = 3.8 + Math.random() * 2.0;
    sleepyState = "awake";
    sleepyClose = 0;
    sleepyHold = 0;
    stormGustTimer = 2.6 + Math.random() * 2.0;
    stormGustActive = 0;

    const bp = getCurrentBlueprint(level);
    strikesMax = bp.strikes || 0;
    strikesLeft = strikesMax;
    if (bp.unlockThemeBanner && !resumeState) {
      if (!(isAdminPlayer() && adminCheats.infinitePowers)) {
        const capNow = getMaxPowerCap(levelTarget);
        if (level === 6 && powerCharges.flash < 1) {
          powerCharges.flash = Math.min(capNow, 1);
        } else if (level === 11 && powerCharges.slow < 1) {
          powerCharges.slow = Math.min(capNow, 1);
        } else if (level === 16 && powerCharges.magnet < 1) {
          powerCharges.magnet = Math.min(capNow, 1);
        }
      }
      showPlayerNotice(`✨ ${bp.unlockThemeBanner}`, 2400);
    }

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

    // Boss Trophy vanish scheduling: stays on floor through the very next level,
    // and vanishes at a random time shortly after starting the 2nd level after the boss!
    if (floorBossTrophy && floorBossTrophy.clearedNextLevel && level >= floorBossTrophy.bossLevel + 2 && floorBossTrophy.vanishTimer < 0) {
      floorBossTrophy.vanishTimer = 1.6 + Math.random() * 2.8;
    }

    // High-level Boss Pre-Fight Draft: let player choose 3 superpowers before the boss starts!
    if (bp.boss && level >= 15 && !resumeState) {
      choiceReason = "boss";
      pendingChoiceCount = 3;
      showRewardBanner("👑", `${bp.bossName || "BOSS"}!`, "Pick 3 Powers before battle!", false, 1300);
      renderPowerChoicePicker();
    } else {
      pendingChoiceCount = 0;
      if (powerChoiceBar) powerChoiceBar.hidden = true;
    }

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
    if (isReplayMode && replayReturnProgress) {
      const ret = replayReturnProgress;
      isReplayMode = false;
      replayReturnProgress = null;
      savedProgress = ret;
      continueSavedGame();
      return;
    }
    beginLevel(level + 1, { resetTotalScore: false });
  }

  function replayCurrentLevel() {
    beginLevel(level, { resetTotalScore: false, fromProfileRetry: isReplayMode });
  }

  function completeLevel() {
    running = false;
    levelCompleted = true;
    pendingChoiceCount = 0;
    renderPowerChoicePicker();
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
    if (currentPlayer) {
      currentPlayer.highestLevel = Math.max(Number(currentPlayer.highestLevel) || 0, level);
      currentPlayer.levelsCompleted = (Number(currentPlayer.levelsCompleted) || 0) + 1;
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

    if (isReplayMode && replayReturnProgress) {
      nextLevelBtn.textContent = `Back to Lvl ${replayReturnProgress.level} →`;
      nextLevelBtn.hidden = false;
      if (continueBtn) continueBtn.hidden = true;
      overlayStartBtn.hidden = false;
      overlayStartBtn.textContent = `Retry Level ${level}`;
      overlayStartBtn.dataset.mode = "replay";
    } else {
      nextLevelBtn.textContent = `Level ${level + 1} →`;
      nextLevelBtn.hidden = false;
      if (continueBtn) continueBtn.hidden = true;
      overlayStartBtn.hidden = false;
      overlayStartBtn.textContent = "Replay Level";
    }
    overlayStartBtn.dataset.mode = "replay";
    overlay.classList.remove("hidden");

    const bpDone = getCurrentBlueprint(level);
    if (bpDone.boss || foughtBossThisLevel) {
      const mBoss = getSceneMetrics();
      const bDef = bpDone.bossDef || getLevelsApi()?.BOSS_DEFS?.[30] || { kind: "bat_king", name: bpDone.bossName || "Boss" };
      const bKind = bDef.kind || "bat_king";
      const bName = bDef.name || bpDone.bossName || "Boss";

      // 1) Add a PERMANENT detailed Trophy to the wall shelf above the character (max 4; never vanishes!)
      shelfTrophies.push({
        bossKind: bKind,
        bossName: bName,
        level,
        seed: Math.floor(Math.random() * 999),
      });
      if (shelfTrophies.length > 4) {
        shelfTrophies.shift();
      }

      // 2) Tumble the dead Boss body down onto the open floor beside the bed (never covering stickman!)
      const sideRight = mBoss.bedRight + 38 * mBoss.scale < width - 34;
      const landX = sideRight ? Math.min(width - 44, mBoss.bedRight + 50 * mBoss.scale) : Math.max(44, mBoss.bedLeft - 50 * mBoss.scale);
      const startX = lastKillPos ? lastKillPos.x : landX;
      const startY = lastKillPos ? lastKillPos.y : Math.max(90, mBoss.floorY - 180 * mBoss.scale);
      const landY = mBoss.floorY - 12 * mBoss.scale;
      const fallT = 0.65;
      floorBossTrophy = {
        bossKind: bKind,
        bossName: bName,
        bossLevel: level,
        x: startX,
        y: startY,
        vx: (landX - startX) / fallT,
        vy: -95 * mBoss.scale,
        grav: 740 * Math.max(0.85, mBoss.scale),
        landX,
        landY,
        falling: true,
        r: 32 * Math.max(0.85, mBoss.scale),
        rot: 0,
        vRot: (sideRight ? 1 : -1) * 3.8,
        seed: Math.floor(Math.random() * 999),
        clearedNextLevel: false,
        vanishTimer: -1,
        vanishing: false,
        vanishProgress: 0,
      };
      lastKillPos = null;
    } else if (floorBossTrophy && level === floorBossTrophy.bossLevel + 1) {
      floorBossTrophy.clearedNextLevel = true;
    }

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
    // Refresh live rank & broadcast any overtake announcement to everyone!
    setTimeout(() => syncRankAndAnnouncements(), 350);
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

  function recordMiss(attemptedShot = true) {
    mosquitoesMissed += 1;
    levelMissed += 1;
    consecutiveMisses += 1;
    hitStreak = 0;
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

    // Fair Heart Rule: ONLY remove a heart if the player actually attempted to shoot and missed!
    const godActive = isAdminPlayer() && adminCheats.godMode;
    if (strikesMax > 0 && attemptedShot && !godActive) {
      strikesLeft = Math.max(0, strikesLeft - 1);
      if (strikesLeft <= 0) {
        updateStageMetaHud();
        triggerDengueFail();
        return;
      }
    } else if (strikesMax > 0 && !attemptedShot && !godActive) {
      showPlayerNotice("No shot fired — heart saved!", 1400);
    }
    updateStageMetaHud();
    persistProgress({ level, levelHits, levelShots, levelMissed, score, shotsFired, mosquitoesMissed, inProgress: true, attemptId: currentAttemptId }, false);
  }

  function triggerDengueFail() {
    running = false;
    levelCompleted = false;
    pendingChoiceCount = 0;
    renderPowerChoicePicker();
    sound.stopMosquitoTaunt();
    resetEncounter();
    mosquitoes = [];
    projectiles = [];
    const acc = levelShots > 0 ? Math.round((levelHits / levelShots) * 100) : 0;
    overlayTitle.textContent = "🦟 Dengue Warning!";
    overlaySubtitle.textContent = `Out of strikes on Level ${level} (${levelHits}/${levelTarget}). Shake it off and retry!`;
    starRow.hidden = true;
    nextLevelBtn.hidden = true;
    if (continueBtn) continueBtn.hidden = true;
    statHitsLabel.textContent = "Hits";
    statHits.textContent = `${levelHits}/${levelTarget}`;
    statShots.textContent = String(levelShots);
    statMissed.textContent = String(levelMissed);
    statAccuracy.textContent = `${acc}%`;
    summaryStats.hidden = false;
    overlayStartBtn.hidden = false;
    overlayStartBtn.textContent = `Retry Level ${level}`;
    overlayStartBtn.dataset.mode = "replay";
    overlay.classList.remove("hidden");
    updateHud();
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

    const bp = getCurrentBlueprint();
    encounter.phase = "starting";
    encounter.fromLeft = fromLeft;
    encounter.baseY = baseY;
    encounter.waveAmp = (bp.waveAmp || 14) * m.scale;
    encounter.waveFreq = bp.waveFreq || 3.2;
    encounter.pathStyle = bp.pathStyle || "sine";
    encounter.diveDelta = encounter.pathStyle === "dive" ? (Math.random() < 0.5 ? 1 : -1) * Math.min(85, height * 0.14) : 0;
    encounter.fanGust = bp.fanGust ? (Math.random() < 0.5 ? -1 : 1) * (16 + Math.random() * 14) * m.scale : 0;
    encounter.phaseOffset = Math.random() * Math.PI * 2;
    encounter.audioTime = 0;
    encounter.audioLevel = 0;
    encounter.speedFactor = 0;
    encounter.escaped = false;
    encounter.audioEnded = false;

    // Optional faint Decoy Ghost Buzz on higher levels (rewards listening!)
    if (bp.decoyChance > 0 && !decoyPending && Math.random() < bp.decoyChance) {
      decoyFromLeft = !fromLeft;
      decoyTimer = 0.75;
    }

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
          // NEVER vanish a mosquito mid-flight if audio finishes early (e.g., Coil slow-mo)!
          if (encounter.phase === "flyby" && mosquitoes.length > 0) {
            encounter.audioEnded = true;
            return;
          }
          if (encounter.phase === "approach") {
            encounter.phase = "flyby";
            encounter.audioEnded = true;
            spawnFlybyMosquito();
            return;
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
    const bpHalf = (getCurrentBlueprint().halfFlybySec || MAX_HALF_FLYBY_SEC) * (isSlowMoActive() ? 1.55 : 1.0);
    const halfFlyby = Math.max(0.28, Math.min(bpHalf, duration * 0.34, maxAllowedHalf));

    encounter.duration = duration;
    encounter.peakTime = peakTime;
    encounter.enterTime = Math.max(0.18, peakTime - halfFlyby);
    encounter.exitTime = Math.min(duration - 0.04, peakTime + halfFlyby);
    encounter.phase = "approach";
  }

  function pickMosquitoVariant(bp) {
    if (bp.boss || forceNextBoss) return "boss";
    const pool = Array.isArray(bp.variants) && bp.variants.length ? bp.variants : ["normal"];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function spawnFlybyMosquito() {
    const m = getSceneMetrics();
    const bp = getCurrentBlueprint();
    const variant = pickMosquitoVariant(bp);
    const isBoss = variant === "boss";
    if (isBoss) foughtBossThisLevel = true;
    forceNextBoss = false;

    // Activate any ARMED superpowers the EXACT instant the enemy appears!
    activeEncounterPowers = { slow: false, magnet: false, flash: false, zap: false };
    slowFlybyProgress = 0;
    consumeArmedPowersForFlyby();

    const bossDef = isBoss ? (bp.bossDef || getLevelsApi()?.BOSS_DEFS?.[30] || { name: bp.bossName || "Boss", kind: "bat_king", count: 1, taunts: ["BOW DOWN!"] }) : null;
    const bossKind = bossDef ? bossDef.kind : null;
    const fromLeft = encounter.fromLeft;
    encounter.shotsLeft = 2; // Reload fresh 2 bullets for this mosquito / swarm boss wave!

    if (isBoss && bossKind === "swarm") {
      // Group / Swarm boss! Multiple mini-enemies flying together in tight formation
      const cnt = Math.min(bossDef.count || 3, Math.max(1, levelTarget - levelHits));
      mosquitoes = [];
      for (let idx = 0; idx < cnt; idx++) {
        const yOff = (idx - (cnt - 1) / 2) * 44 * m.scale;
        const xOff = (idx - (cnt - 1) / 2) * -32 * (fromLeft ? 1 : -1) * m.scale;
        mosquitoes.push({
          id: Math.random(),
          variant: "boss",
          bossKind: "swarm",
          isLeader: idx === 0,
          offsetX: xOff,
          offsetY: yOff,
          hp: 1,
          maxHp: Math.max(levelTarget, cnt),
          scoreVal: 2,
          bossName: bossDef.name,
          x: (fromLeft ? -48 : width + 48) + xOff,
          y: Math.max(66, Math.min(height * 0.58, encounter.baseY + yOff)),
          baseY: encounter.baseY,
          dir: fromLeft ? 1 : -1,
          r: Math.max(20, 22 * m.scale),
          wingPhase: Math.random() * 10,
          tauntText: idx === 0 ? bossDef.taunts[Math.floor(Math.random() * bossDef.taunts.length)] : "BZZ!",
          seed: Math.floor(Math.random() * 1000) + idx * 17,
        });
      }
    } else {
      const baseR = isBoss ? (bossKind === "bat" || bossKind === "bat_king" ? 38 : 42) : variant === "fat" ? 31 : variant === "sprinter" ? 17 : 24;
      const r = Math.max(isBoss ? 34 : 16, baseR * m.scale);
      const hp = isBoss ? Math.max(1, levelTarget - levelHits) : variant === "fat" ? 2 : 1;
      const scoreVal = isBoss ? 2 : variant === "sprinter" ? 2 : variant === "fat" ? 2 : 1;
      mosquitoes = [
        {
          id: Math.random(),
          variant,
          bossKind,
          hp,
          maxHp: isBoss ? Math.max(levelTarget, hp) : hp,
          scoreVal,
          bossName: bossDef ? bossDef.name : null,
          x: fromLeft ? -48 : width + 48,
          y: encounter.baseY,
          baseY: encounter.baseY,
          dir: fromLeft ? 1 : -1,
          r,
          wingPhase: Math.random() * 10,
          tauntText: bossDef
            ? bossDef.taunts[Math.floor(Math.random() * bossDef.taunts.length)]
            : variant === "fat"
            ? "THADIYAN!"
            : variant === "sprinter"
            ? "ZOOOM!"
            : TAUNTS[Math.floor(Math.random() * TAUNTS.length)],
          seed: Math.floor(Math.random() * 1000),
        },
      ];
    }
    updateAmmoHud();
    updateStageMetaHud();
    updatePowersHud();
  }

  function startTutorial() {
    tutorial.active = true;
    tutorial.step = 1;
    tutorial.respawnTimer = 0;
    running = false;
    sound.stopMosquitoTaunt();
    resetEncounter();
    mosquitoes = [];
    projectiles = [];
    splats = [];
    popups = [];
    particles = [];
    zapNextShot = false;
    activeEncounterPowers = { slow: false, magnet: false, flash: false, zap: false };
    powerCharges = { ...powerCharges, zap: Math.max(1, Number(powerCharges.zap) || 0) };
    overlay?.classList.add("hidden");
    if (tutorialDoneModal) tutorialDoneModal.hidden = true;
    if (tutorialBar) tutorialBar.hidden = false;
    if (tutTitle) tutTitle.textContent = "Step 1/2 — Shoot AHEAD of the Mosquito!";
    if (tutDesc) tutDesc.textContent = "Don't wait until it's on your aim line. Aim at the yellow dashed ring ahead & shoot!";
    if (powerDock) powerDock.hidden = true;
    powerBtns.zap?.classList.remove("tutorial-pulse");
    spawnTutorialMosquito();
  }

  function spawnTutorialMosquito() {
    const m = getSceneMetrics();
    const goRight = Math.random() < 0.5;
    const baseY = Math.max(110, Math.min(height * 0.42, m.mattressTop - 135 * m.scale));
    tutorial.mqDir = goRight ? 1 : -1;
    const spd = Math.max(95, Math.min(185, width * 0.24));
    tutorial.vx = spd * tutorial.mqDir;
    mosquitoes = [
      {
        id: Math.random(),
        variant: "normal",
        isTutorial: true,
        hp: 1,
        maxHp: 1,
        scoreVal: 0,
        x: goRight ? -38 : width + 38,
        y: baseY,
        baseY,
        dir: tutorial.mqDir,
        r: Math.max(20, 24 * m.scale),
        wingPhase: 0,
        tauntText: tutorial.step === 3 ? "ZAP ME!" : "LEAD IT!",
        seed: 77,
      },
    ];
  }

  function endTutorial(completed = false) {
    tutorial.active = false;
    tutorial.step = 0;
    mosquitoes = [];
    projectiles = [];
    zapNextShot = false;
    activeEncounterPowers = { slow: false, magnet: false, flash: false, zap: false };
    powerBtns.zap?.classList.remove("tutorial-pulse");
    if (tutorialBar) tutorialBar.hidden = true;
    if (powerDock) powerDock.hidden = true;
    try {
      localStorage.setItem(getTutorialKey(), "1");
    } catch (_) {}
    if (completed && tutorialDoneModal) {
      tutorialDoneModal.hidden = false;
    } else {
      overlay?.classList.remove("hidden");
      renderIdleOverlayFromProgress();
      updateHud();
    }
  }

  function drawTutorialGuide(m) {
    if (!tutorial.active || mosquitoes.length === 0) return;
    const mq = mosquitoes[0];
    if (!mq) return;
    // Compute exact realistic lead spot using the real bullet speed!
    const tip = getBumpTip(m);
    const desktopBoost = width >= 760 ? Math.min(1.68, 1 + (width - 600) / 880) : 1.0;
    const speed = 980 * Math.max(0.85, m.scale) * desktopBoost;
    const dist = Math.hypot(mq.x - tip.x, mq.y - tip.y);
    const travelTime = Math.min(0.85, dist / Math.max(320, speed));
    const leadX = Math.max(30, Math.min(width - 30, mq.x + tutorial.vx * travelTime));
    const leadY = mq.y;
    const pulse = 1 + Math.sin(elapsed * 8) * 0.1;

    ctx.save();
    // Subtle connector arrow from mosquito -> lead ring
    setInk("rgba(255, 226, 133, 0.75)", 2.2, [5, 5]);
    ctx.beginPath();
    ctx.moveTo(mq.x, mq.y);
    ctx.lineTo(leadX, leadY);
    ctx.stroke();

    // Pulsing golden dashed lead-target circle
    ctx.strokeStyle = "#ffd34d";
    ctx.lineWidth = 2.8;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.arc(leadX, leadY, 26 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "rgba(255, 211, 77, 0.14)";
    ctx.fill();

    // Tiny crisp label
    ctx.font = "900 11px Nunito, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffe285";
    ctx.fillText("AIM HERE!", leadX, leadY - 34 * pulse);
    ctx.restore();
  }

  function showRankChangePopup(prevRank, nextRank) {
    if (!rankChangePopup || !rankChangeIcon || !rankChangeTitle || !rankChangeSub) return;
    if (prevRank === nextRank) return;
    const flairMap = getLevelsApi()?.RANK_FLAIR || {};
    const enteredOrClimbed =
      nextRank != null && (prevRank == null || nextRank < prevRank);

    rankChangePopup.className = "rank-change-popup";
    if (enteredOrClimbed) {
      const f = flairMap[nextRank] || { icon: "🏆", title: `#${nextRank}` };
      rankChangePopup.classList.add("gain", `r${nextRank}`);
      rankChangeIcon.textContent = f.icon;
      rankChangeTitle.textContent = `You're #${nextRank} ${f.title}!`;
      rankChangeSub.textContent =
        nextRank === 1
          ? "Royal Crown, Velvet Cape & Aviators equipped!"
          : nextRank === 2
          ? "Silver Headband & Medal equipped!"
          : "Bronze Street Cap & Shield equipped!";
    } else {
      rankChangePopup.classList.add("loss");
      rankChangeIcon.textContent = nextRank != null ? "📊" : "🤝";
      if (nextRank != null) {
        const f = flairMap[nextRank] || { title: `#${nextRank}` };
        rankChangeTitle.textContent = `Rank Updated — Now #${nextRank}`;
        rankChangeSub.textContent = `Wearing ${f.title} gear. One great run reclaims #${prevRank}!`;
      } else {
        rankChangeTitle.textContent = `Left Top 3 (was #${prevRank})`;
        rankChangeSub.textContent = "Great run! A sharp comeback puts your gear right back on.";
      }
    }

    rankChangePopup.hidden = false;
    clearTimeout(rankPopupTimer);
    clearTimeout(rankPopupFadeTimer);
    rankPopupTimer = setTimeout(() => {
      if (!rankChangePopup) return;
      rankChangePopup.classList.add("is-hiding");
      rankPopupFadeTimer = setTimeout(() => {
        rankChangePopup.classList.remove("is-hiding");
        rankChangePopup.hidden = true;
      }, 340);
    }, 3200);
  }

  function fireShot(targetX, targetY) {
    if (tutorial.active) {
      if (tutorial.step !== 1 && tutorial.step !== 3) return;
      if (typeof targetX === "number" && typeof targetY === "number") {
        updateAimFromPoint(targetX, targetY);
      }
      const mTut = getSceneMetrics();
      const tipTut = getBumpTip(mTut);
      const dBoost = width >= 760 ? Math.min(1.68, 1 + (width - 600) / 880) : 1.0;
      const spdTut = 980 * Math.max(0.85, mTut.scale) * dBoost;
      const isZapTut = tutorial.step === 3;
      projectiles.push({
        x: tipTut.x,
        y: tipTut.y,
        prevX: tipTut.x,
        prevY: tipTut.y,
        vx: Math.cos(aimAngle) * spdTut,
        vy: Math.sin(aimAngle) * spdTut,
        speed: spdTut,
        r: (isZapTut ? 14 : 7.5) * mTut.scale,
        zapMaxR: isZapTut ? (width < 720 ? 38 : 58) * mTut.scale : 0,
        isZap: isZapTut,
        isTutorial: true,
        life: 1.8,
        seed: Math.floor(Math.random() * 500),
      });
      recoil = 1;
      sound.playGunShot();
      return;
    }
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
          text: encounter.shotsLeft <= 0 ? "NO BULLETS!" : "WAIT FOR BUZZ!",
          color: "#ff6e78",
          life: 0.45,
          maxLife: 0.45,
          vy: -28,
          scale: 0.72,
        });
      }
      return;
    }

    if (!(isAdminPlayer() && adminCheats.infiniteAmmo)) {
      encounter.shotsLeft = Math.max(0, (Number(encounter.shotsLeft) || 0) - 1);
    }
    const isZap = zapNextShot || activeEncounterPowers.zap;
    const isHoming = Boolean(activeEncounterPowers.magnet);
    zapNextShot = false;
    updateAmmoHud();
    updatePowersHud();

    const m = getSceneMetrics();
    const tip = getBumpTip(m);
    const bp = getCurrentBlueprint();
    // Dynamic bullet speed scaling: matches faster mosquitoes on higher levels + extra boost in Power Cut darkness!
    const desktopBoost = width >= 760 ? Math.min(1.68, 1 + (width - 600) / 880) : 1.0;
    const levelSpeedScale = Math.max(1.0, Math.min(1.65, 0.72 / Math.max(0.39, bp.halfFlybySec || MAX_HALF_FLYBY_SEC)));
    const darkBoost = isPowerCutActive() ? 1.15 : 1.0;
    const homingBoost = isHoming ? 1.25 : 1.0;
    const speed = 980 * Math.max(0.85, m.scale) * desktopBoost * levelSpeedScale * darkBoost * homingBoost;

    const isMobileZap = width < 720;
    projectiles.push({
      x: tip.x,
      y: tip.y,
      prevX: tip.x,
      prevY: tip.y,
      vx: Math.cos(aimAngle) * speed,
      vy: Math.sin(aimAngle) * speed,
      speed,
      r: (isZap ? 14 : 7.5) * m.scale,
      zapMaxR: isZap ? (isMobileZap ? 38 : 58) * m.scale : 0,
      isZap,
      homing: isHoming,
      life: 1.8,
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

  let bestScoreSyncTimer = null;
  function queueBestScoreSync(newBest) {
    if (!currentPlayer || !window.GoonAPI?.request) return;
    currentPlayer.bestScore = newBest;
    if (bestScoreSyncTimer) return;
    bestScoreSyncTimer = setTimeout(() => {
      bestScoreSyncTimer = null;
      if (currentPlayer && window.GoonAPI?.request) {
        window.GoonAPI.request("/api/player/score", {
          method: "POST",
          body: JSON.stringify({ score: best }),
        }).catch(() => {});
      }
    }, 2500);
  }

  function handleHit(mq) {
    hitStreak += 1;
    const streakBonus = hitStreak >= 3 ? 1 : 0;
    const pts = (mq.scoreVal || 1) + streakBonus;
    score += pts;
    levelHits += 1;
    consecutiveMisses = 0; // Hit breaks any continuous miss streak!
    if (score > best) {
      best = score;
      localStorage.setItem(STORAGE_KEY, String(best));
      queueBestScoreSync(best);
    }
    hitFlash = 1;
    headExpression = "smug";
    expressionTimer = 0.95;

    // If more enemies remain in a Swarm Boss wave, keep them flying (2 bullets TOTAL for the whole swarm!)
    if (mosquitoes.length === 0) {
      sound.stopMosquitoTaunt();
      resetEncounter();
    } else {
      updateAmmoHud();
    }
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
      text: hitStreak >= 3 ? `+${pts} 🔥${hitStreak}×` : pts > 1 ? `+${pts}!` : "+1!",
      color: hitStreak >= 3 ? "#f97316" : "#d93b48",
      life: 0.85,
      maxLife: 0.85,
      vy: -56,
      scale: hitStreak >= 3 ? 1.38 : 1.25,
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

    // Pick a realistic scattered floor X that avoids piling onto existing items
    function pickScatteredX(minX, maxX, preferredX, spreadHalf, existingItems, minGap) {
      const lo = Math.min(minX, maxX);
      const hi = Math.max(minX, maxX);
      if (hi - lo <= 12) return lo;
      const winLo = Math.max(lo, preferredX - spreadHalf);
      const winHi = Math.min(hi, preferredX + spreadHalf);
      let bestX = winLo + Math.random() * Math.max(1, winHi - winLo);
      let bestNearest = -1;
      for (let attempt = 0; attempt < 18; attempt++) {
        // Mostly scatter within the natural spread window, occasionally a bit wider inside bounds
        const useFull = attempt >= 12;
        const a = useFull ? lo : winLo;
        const b = useFull ? hi : winHi;
        const cand = a + Math.random() * Math.max(1, b - a);
        let nearest = 99999;
        for (const it of existingItems) {
          if (!it || it.fading) continue;
          const d = Math.abs(cand - (it.targetX != null ? it.targetX : it.x));
          if (d < nearest) nearest = d;
        }
        if (nearest >= minGap) return cand;
        if (nearest > bestNearest) {
          bestNearest = nearest;
          bestX = cand;
        }
      }
      return bestX;
    }

    // Drop a fallen normal mosquito scattered realistically on the floor (never stacked on one pixel!)
    const m = getSceneMetrics();
    lastKillPos = { x: mq.x, y: mq.y };
    if (mq.variant !== "boss") {
      const rightOpen = width - m.bedRight;
      const leftOpen = m.bedLeft;
      const existingMosqs = [...floorBodies, ...fallingBodies];
      const mqMinGap = 34 * Math.max(0.85, m.scale);
      let targetX;
      if (rightOpen < 62 && leftOpen < 62) {
        // Narrow mobile viewport: scatter across the visible floor strip (not jammed into one corner!)
        const pref = Math.max(30, Math.min(width - 30, mq.x + (Math.random() - 0.5) * 90));
        targetX = pickScatteredX(28, width - 28, pref, width * 0.34, existingMosqs, mqMinGap);
      } else {
        // Desktop / tablet: scatter across open floor on whichever side is closest (with occasional opposite side)
        const useRight = (mq.x >= (m.bedLeft + m.bedRight) * 0.5 && rightOpen >= 62) || leftOpen < 62;
        const zLo = useRight ? m.bedRight + 22 : 28;
        const zHi = useRight ? width - 28 : m.bedLeft - 22;
        const pref = Math.max(zLo, Math.min(zHi, mq.x));
        targetX = pickScatteredX(zLo, zHi, pref, Math.max(85, (zHi - zLo) * 0.65), existingMosqs, mqMinGap);
      }
      const landBY = m.floorY - (6 + Math.random() * 11) * Math.max(0.85, m.scale);
      const dyFall = Math.max(60, landBY - mq.y);
      const gBody = 860 * Math.max(0.85, m.scale);
      const vyStart = -90 * m.scale;
      // Solve exact flight time from y0 + vy*t + 0.5*g*t^2 = landBY so vx hits targetX accurately!
      const fallTime = Math.max(0.35, (-vyStart + Math.sqrt(vyStart * vyStart + 2 * gBody * dyFall)) / gBody);
      fallingBodies.push({
        x: mq.x,
        y: mq.y,
        targetX,
        vx: (targetX - mq.x) / fallTime,
        vy: vyStart,
        grav: gBody,
        landY: landBY,
        dir: mq.dir || 1,
        r: Math.max(18, mq.r * 0.92),
        rot: 0,
        vRot: (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 4),
        variant: mq.variant || "normal",
        seed: mq.seed,
      });
    }

    // Drop a crumpled tissue paper ball scattered naturally under the hand/bed (no piling!)
    const tip = getBumpTip(m);
    const gripDist = tip.len * 0.48;
    const startX = m.pivotX + Math.cos(aimAngle) * gripDist;
    const startY = m.pivotY + Math.sin(aimAngle) * gripDist;
    const existingTissues = [...floorTissues, ...flyingTissues];
    const tissueMinX = Math.max(24, m.bedLeft + 18 * m.scale);
    const tissueMaxX = Math.min(width - 24, m.bedRight - 22 * m.scale);
    const tissueSpread = Math.max(92 * m.scale, (tissueMaxX - tissueMinX) * 0.42);
    const targetFloorX = pickScatteredX(tissueMinX, tissueMaxX, startX, tissueSpread, existingTissues, 30 * Math.max(0.82, m.scale));
    const flightTime = 0.56 + Math.random() * 0.16;
    const grav = 640 * Math.max(0.85, m.scale);
    const landY = m.floorY - (4 + Math.random() * 14) * m.scale;
    const vx = (targetFloorX - startX) / flightTime;
    const vy = (landY - startY - 0.5 * grav * flightTime * flightTime) / flightTime - 25 * m.scale;
    flyingTissues.push({
      x: startX,
      y: startY,
      targetX: targetFloorX,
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

    // Every 3-hit streak earns +1 Heart (up to max 6 on strike levels)!
    if (strikesMax > 0 && hitStreak > 0 && hitStreak % 3 === 0 && levelHits < levelTarget) {
      const maxCap = Math.max(strikesMax, 6);
      if (strikesLeft < maxCap) {
        strikesLeft += 1;
        showRewardBanner("❤️", `${hitStreak}-HIT STREAK!`, "+1 Heart Recovered!", true, 1150);
        burstCelebrationParticles(width * 0.5, height * 0.42, ["#fb7185", "#fda4af", "#ffd338", "#ffffff"]);
        updateStageMetaHud();
      }
    }

    // Streak power reward: every 3 consecutive hits on Levels 1–10, every 2 hits after Level 10!
    const streakReq = getStreakRequiredForLevel(level);
    if (hitStreak > 0 && hitStreak % streakReq === 0 && levelHits < levelTarget) {
      grantStreakPowerReward();
    }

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

    // Tick decoy cue & update powers HUD
    // Tutorial practice mosquito step update (never affects real stats/progress!)
    if (tutorial.active) {
      if (mosquitoes.length > 0) {
        const mq = mosquitoes[0];
        mq.x += tutorial.vx * dt;
        mq.y = mq.baseY + Math.sin(elapsed * 2.5) * 8;
        mq.wingPhase += dt * 42;
        if ((tutorial.mqDir > 0 && mq.x > width + 48) || (tutorial.mqDir < 0 && mq.x < -48)) {
          spawnTutorialMosquito();
        }
      } else if (tutorial.respawnTimer > 0) {
        tutorial.respawnTimer -= dt;
        if (tutorial.respawnTimer <= 0 && (tutorial.step === 1 || tutorial.step === 3)) {
          spawnTutorialMosquito();
        }
      }

      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.prevX = p.x;
        p.prevY = p.y;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.isZap && p.zapMaxR > p.r) {
          p.r = Math.min(p.zapMaxR, p.r + 360 * Math.max(0.8, getSceneMetrics().scale) * dt);
        }
        let hit = false;
        for (let j = mosquitoes.length - 1; j >= 0; j--) {
          const mq = mosquitoes[j];
          const dist = pointToSegmentDist(mq.x, mq.y, p.prevX, p.prevY, p.x, p.y);
          if (dist <= mq.r + p.r + (p.isZap ? 6 : 14)) {
            mosquitoes.splice(j, 1);
            sound.playHit();
            splats.push({ x: mq.x, y: mq.y, r: mq.r * 1.35, dir: mq.dir, life: 0.9, maxLife: 0.9, seed: 11, rot: 0 });
            burstCelebrationParticles(mq.x, mq.y, ["#ffe285", "#ffffff", "#38bdf8"]);
            hit = true;
            if (tutorial.step === 1) {
              tutorial.step = 2;
              if (tutTitle) tutTitle.textContent = "Step 2/2 — Tap ⚡ Zap Power!";
              if (tutDesc) tutDesc.textContent = "Nice lead shot! Now tap the glowing Zap button below (or press 4).";
              if (powerDock) powerDock.hidden = false;
              Object.entries(powerBtns).forEach(([pid, btn]) => {
                if (!btn) return;
                btn.classList.toggle("locked", pid !== "zap");
                btn.disabled = pid !== "zap";
                const cd = btn.querySelector(".power-cd");
                if (pid === "zap" && cd) cd.textContent = "×1";
              });
              powerBtns.zap?.classList.add("tutorial-pulse");
            } else if (tutorial.step === 3) {
              endTutorial(true);
            }
            break;
          }
        }
        if (hit || p.life <= 0 || p.x < -60 || p.x > width + 60 || p.y < -60 || p.y > height + 60) {
          projectiles.splice(i, 1);
        }
      }
      // Update splats & particles smoothly during tutorial
      for (let i = splats.length - 1; i >= 0; i--) {
        splats[i].life -= dt;
        if (splats[i].life <= 0) splats.splice(i, 1);
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.life -= dt;
        if (pt.life <= 0) particles.splice(i, 1);
      }
      return;
    }

    if (running) {
      // Decoy Ghost Buzz cue
      if (decoyTimer > 0) {
        decoyTimer -= dt;
        if (decoyTimer <= 0) {
          const ex = decoyFromLeft ? 28 : width - 28;
          popups.push({
            x: ex,
            y: Math.max(95, height * 0.25),
            text: "bzz?!",
            color: "rgba(180, 210, 255, 0.72)",
            life: 0.55,
            maxLife: 0.55,
            vy: -18,
            scale: 0.85,
          });
        }
      }
    }

    // Monsoon lightning timer
    const themeNow = getCurrentTheme();
    if (themeNow && themeNow.lightning) {
      nextLightningTimer -= dt;
      if (nextLightningTimer <= 0) {
        lightningAlpha = 0.42;
        nextLightningTimer = 4.2 + Math.random() * 5.8;
      }
    }
    if (lightningAlpha > 0) lightningAlpha = Math.max(0, lightningAlpha - dt * 1.6);

    // Chaya Kada Rooftop (Theme 4): randomly turn room lights OFF so only window light illuminates the room!
    if (themeNow && themeNow.windowLightFlicker && running && !isPowerCutActive() && !activeEncounterPowers.flash) {
      chayaLightTimer -= dt;
      if (chayaLightTimer <= 0) {
        chayaLightsOff = !chayaLightsOff;
        chayaFlickerTimer = 0.28; // quick realistic switch/bulb flicker
        chayaLightTimer = chayaLightsOff
          ? 2.4 + Math.random() * 2.2 // dark with window light only for ~2.4–4.6s
          : 2.8 + Math.random() * 2.6; // lights back on for ~2.8–5.4s
        updateStageMetaHud();
      }
      if (chayaFlickerTimer > 0) {
        chayaFlickerTimer = Math.max(0, chayaFlickerTimer - dt);
      }
      const targetDim = chayaLightsOff ? 1 : 0;
      chayaDimLevel += (targetDim - chayaDimLevel) * Math.min(1, dt * 11);
    } else {
      if (chayaLightsOff) {
        chayaLightsOff = false;
        updateStageMetaHud();
      }
      chayaDimLevel = Math.max(0, chayaDimLevel - dt * 8);
      chayaFlickerTimer = 0;
    }

    // Theme 3 (PG Late-Night Grind): RGB gaming strip glare + trailing neon afterimage ghosts!
    if (themeNow && themeNow.rgbGlare && running) {
      rgbPulsePhase += dt * 3.4;
      if (mosquitoes.length > 0 && encounter.phase === "flyby") {
        const lead = mosquitoes[0];
        rgbTrail.push({ x: lead.x, y: lead.y, r: lead.r, dir: lead.dir, life: 0.34, seed: lead.seed });
        if (rgbTrail.length > 10) rgbTrail.shift();
      }
      for (let i = rgbTrail.length - 1; i >= 0; i--) {
        rgbTrail[i].life -= dt;
        if (rgbTrail[i].life <= 0) rgbTrail.splice(i, 1);
      }
    } else if (rgbTrail.length > 0) {
      rgbTrail = [];
    }

    // Theme 5 (Exam Week 3 AM): drowsy eyelids droop & briefly blink shut!
    if (themeNow && themeNow.sleepyBlink && running && !isPowerCutActive() && !activeEncounterPowers.flash) {
      if (sleepyState === "awake") {
        sleepyClose = Math.max(0, sleepyClose - dt * 4.5);
        sleepyTimer -= dt;
        if (sleepyTimer <= 0) {
          sleepyState = "yawn";
          sleepyHold = 0.65;
          popups.push({
            x: width * 0.25,
            y: Math.max(96, height * 0.6),
            text: "*yawn...*",
            color: "#fde047",
            life: 0.75,
            maxLife: 0.75,
            vy: -20,
            scale: 0.9,
          });
        }
      } else if (sleepyState === "yawn") {
        sleepyClose = Math.min(0.32, sleepyClose + dt * 0.9);
        sleepyHold -= dt;
        if (sleepyHold <= 0) {
          sleepyState = "blink";
          sleepyHold = 0.7 + Math.random() * 0.28;
          updateStageMetaHud();
        }
      } else {
        sleepyClose = Math.min(1.0, sleepyClose + dt * 6.5);
        sleepyHold -= dt;
        if (sleepyHold <= 0) {
          sleepyState = "awake";
          sleepyTimer = 3.8 + Math.random() * 2.2;
          updateStageMetaHud();
        }
      }
    } else {
      if (sleepyState !== "awake") {
        sleepyState = "awake";
        updateStageMetaHud();
      }
      sleepyClose = Math.max(0, sleepyClose - dt * 6);
    }

    // Theme 6 (Ernakulam Rain Storm): periodic heavy cross-wind surges whip rain & mosquitoes!
    if (themeNow && themeNow.stormTurbulence && running) {
      stormGustTimer -= dt;
      if (stormGustTimer <= 0 && stormGustActive <= 0.05) {
        stormGustActive = 1.0;
        stormGustDir = Math.random() < 0.5 ? 1 : -1;
        stormGustTimer = 3.2 + Math.random() * 2.4;
        updateStageMetaHud();
      }
      if (stormGustActive > 0) {
        stormGustActive = Math.max(0, stormGustActive - dt * 0.65);
        if (stormGustActive <= 0) updateStageMetaHud();
      }
    } else {
      stormGustActive = 0;
    }

    // Hold encounter spawning cleanly during brief streak celebration or power draft choice!
    if (rewardPauseTimer > 0) {
      rewardPauseTimer = Math.max(0, rewardPauseTimer - dt);
    }

    if (running) {
      // STRICTLY ONE mosquito encounter at a time (paused while picking powers or celebrating!)
      if (encounter.phase === "idle") {
        if (rewardPauseTimer <= 0 && pendingChoiceCount <= 0) {
          spawnTimer -= dt;
          if (spawnTimer <= 0) {
            startMosquitoEncounter();
          }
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
          const span = Math.max(0.25, encounter.exitTime - encounter.enterTime);
          const slowScale = getDynamicSlowScale();
          let u;
          if (slowScale < 1.0 || encounter.audioEnded) {
            // Decouple from audio clock during Coil slow-mo OR after audio ends so mosquito
            // always crosses smoothly to the opposite edge of the screen before disappearing!
            slowFlybyProgress += (dt / span) * slowScale;
            u = slowFlybyProgress;
          } else {
            u = (t - encounter.enterTime) / span;
            slowFlybyProgress = u;
          }
          const eased = dopplerEase(u);
          encounter.speedFactor = dopplerSpeedNorm(u) * (slowScale < 1 ? 0.55 : 1.0);

          const startX = encounter.fromLeft ? -52 : width + 52;
          const endX = encounter.fromLeft ? width + 52 : -52;
          const leadX = startX + (endX - startX) * eased;

          for (const mq of mosquitoes) {
            // Theme 6 (Storm Wind Surge): slight sideways whip push!
            const stormPush = stormGustActive > 0 ? Math.sin(elapsed * 16 + mq.seed) * stormGustActive * 18 * stormGustDir : 0;
            mq.x = leadX + (mq.offsetX || 0) + stormPush;
            let dyOffset = Math.sin(elapsed * encounter.waveFreq + encounter.phaseOffset + (mq.seed % 7) * 0.2) * encounter.waveAmp;
            if (encounter.pathStyle === "straight") dyOffset *= 0.2;
            else if (encounter.pathStyle === "dive") dyOffset += (eased - 0.5) * (encounter.diveDelta || 0);
            else if (encounter.pathStyle === "drunk") {
              dyOffset += Math.sin(elapsed * 7.5 + mq.seed) * encounter.waveAmp * 0.42;
            }
            // Theme 1 (Hostel Night): gentle visible ceiling-fan breeze sway!
            if (themeNow && themeNow.fanBreeze) {
              dyOffset += Math.sin(elapsed * 3.2 + mq.seed) * 10 * Math.max(0.8, getSceneMetrics().scale);
            }
            if (encounter.fanGust) {
              dyOffset += Math.sin(eased * Math.PI) * encounter.fanGust;
            }
            if (stormGustActive > 0) {
              dyOffset += Math.cos(elapsed * 11 + mq.seed) * 18 * stormGustActive;
            }
            mq.y = Math.max(66, Math.min(height * 0.62, encounter.baseY + (mq.offsetY || 0) + dyOffset));
            mq.wingPhase += dt * (44 + encounter.speedFactor * 42) * slowScale;
          }

          // Odomos Homing Aim Lock superpower: reticle tracks the lead target live
          if (activeEncounterPowers.magnet && mosquitoes.length > 0) {
            updateAimFromPoint(mosquitoes[0].x, mosquitoes[0].y);
          }

          // Live stereo racing-car pan synced directly to horizontal screen position
          const pan = Math.max(-0.95, Math.min(0.95, (leadX / Math.max(1, width)) * 1.9 - 0.95));
          sound.setTauntPan(pan);

          // Exited far side without being shot
          if (u >= 1.0 && !encounter.escaped) {
            const didAttempt = encounter.shotsLeft < 2;
            encounter.escaped = true;
            mosquitoes = [];
            activeEncounterPowers = { slow: false, magnet: false, flash: false, zap: false };
            recordMiss(didAttempt);
            encounter.phase = encounter.audioEnded ? "idle" : "tail";
            if (encounter.audioEnded) {
              spawnTimer = 0.85 + Math.random() * 1.3;
            }
            encounter.speedFactor = 0;
            updateAmmoHud();
            updatePowersHud();
          }
        }
      } else if (encounter.phase === "tail") {
        if (!sound.isTauntPlaying()) {
          encounter.phase = "idle";
          spawnTimer = 0.85 + Math.random() * 1.3;
        }
      }

      // Update projectiles (including TRUE homing steering for Odomos Aim!) & swept collision
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.prevX = p.x;
        p.prevY = p.y;

        if (p.homing && mosquitoes.length > 0) {
          const target = mosquitoes[0];
          const dx = target.x - p.x;
          const dy = target.y - p.y;
          const distToTarget = Math.hypot(dx, dy);
          if (distToTarget > 1) {
            const desiredSpeed = p.speed || Math.hypot(p.vx, p.vy) || 1200;
            p.vx = (dx / distToTarget) * desiredSpeed;
            p.vy = (dy / distToTarget) * desiredSpeed;
          }
        }

        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;

        // Electric Racket Zap expands briskly into a helpful easier-shot ring (not guaranteed like Aim!)
        if (p.isZap && p.zapMaxR > p.r) {
          const mNow = getSceneMetrics();
          p.r = Math.min(p.zapMaxR, p.r + 360 * Math.max(0.8, mNow.scale) * dt);
        }

        let hit = false;
        for (let j = mosquitoes.length - 1; j >= 0; j--) {
          const mq = mosquitoes[j];
          // Generous touch-friendly hitbox (tighter extra pad on Zap so you still have to aim!)
          const dist = pointToSegmentDist(mq.x, mq.y, p.prevX, p.prevY, p.x, p.y);
          const pad = p.isZap ? 6 : 14;
          if (dist <= mq.r + p.r + pad) {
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
            alpha: 1,
            fading: false,
          });
          // FIFO cap: keep at most 5 crumpled tissues on the floor; oldest fades away first!
          const activeTissues = floorTissues.filter((ft) => !ft.fading);
          if (activeTissues.length > 5) {
            activeTissues[0].fading = true;
          }
        }
      }
    }

    // Smoothly fade oldest tissues out
    for (let i = floorTissues.length - 1; i >= 0; i--) {
      const ft = floorTissues[i];
      if (ft.fading) {
        ft.alpha = Math.max(0, (ft.alpha ?? 1) - dt * 1.4);
        if (ft.alpha <= 0) floorTissues.splice(i, 1);
      }
    }

    // Falling dead normal mosquitoes landing on the open floor (off bed/stickman!)
    for (let i = fallingBodies.length - 1; i >= 0; i--) {
      const fb = fallingBodies[i];
      fb.vy += fb.grav * dt;
      fb.x += fb.vx * dt;
      fb.y += fb.vy * dt;
      fb.rot += fb.vRot * dt;
      // Clamp x smoothly inside screen so falling dead mosquitoes are ALWAYS visible
      fb.x = Math.max(24, Math.min(width - 24, fb.x));
      if (fb.y >= fb.landY && fb.vy > 0) {
        fallingBodies.splice(i, 1);
        floorBodies.push({
          x: Math.max(24, Math.min(width - 24, fb.x)),
          y: fb.landY,
          r: fb.r,
          dir: fb.dir || 1,
          rot: (Math.random() - 0.5) * 0.25, // settles upside down nicely on floor
          variant: fb.variant,
          seed: fb.seed,
          life: 9 + Math.random() * 4, // automatically disappears one by one over time!
          alpha: 1,
          fading: false,
        });
        // FIFO cap: keep at most 4 dead mosquitoes on the floor; oldest disappears first!
        const activeBodies = floorBodies.filter((b) => !b.fading);
        if (activeBodies.length > 4) {
          activeBodies[0].fading = true;
        }
      }
    }

    for (let i = floorBodies.length - 1; i >= 0; i--) {
      const fb = floorBodies[i];
      if (!fb.fading && typeof fb.life === "number") {
        fb.life -= dt;
        if (fb.life <= 0) fb.fading = true;
      }
      if (fb.fading) {
        fb.alpha = Math.max(0, (fb.alpha ?? 1) - dt * 1.4);
        if (fb.alpha <= 0) floorBodies.splice(i, 1);
      }
    }

    // Dead Boss body physics: tumbles from kill spot onto the open floor like a regular mosquito!
    if (floorBossTrophy && floorBossTrophy.falling) {
      floorBossTrophy.vy += floorBossTrophy.grav * dt;
      floorBossTrophy.x += floorBossTrophy.vx * dt;
      floorBossTrophy.y += floorBossTrophy.vy * dt;
      floorBossTrophy.rot += floorBossTrophy.vRot * dt;
      if (floorBossTrophy.y >= floorBossTrophy.landY && floorBossTrophy.vy > 0) {
        floorBossTrophy.y = floorBossTrophy.landY;
        floorBossTrophy.x = Math.max(36, Math.min(width - 36, floorBossTrophy.x));
        floorBossTrophy.falling = false;
        floorBossTrophy.rot = (Math.random() - 0.5) * 0.16;
      }
    }

    // Boss Trophy random vanish countdown & unique per-monster vanish animation!
    if (floorBossTrophy && running && floorBossTrophy.vanishTimer > 0) {
      floorBossTrophy.vanishTimer -= dt;
      if (floorBossTrophy.vanishTimer <= 0) {
        floorBossTrophy.vanishing = true;
        // Spawn unique thematic particles depending on the monster type!
        const k = floorBossTrophy.bossKind;
        const colors =
          k === "zombie"
            ? ["#a3e635", "#65a30d", "#bef264", "#3f6212"]
            : k === "ghost"
            ? ["#e0f2fe", "#38bdf8", "#7dd3fc", "#ffffff"]
            : k === "swarm"
            ? ["#ffd338", "#f97316", "#fde047", "#ffffff"]
            : ["#c084fc", "#7f1d1d", "#fde047", "#450a0a"];
        for (let i = 0; i < 28; i++) {
          const ang = -Math.PI * 0.1 - Math.random() * Math.PI * 0.8;
          const spd = 45 + Math.random() * 145;
          particles.push({
            x: floorBossTrophy.x + (Math.random() - 0.5) * 34,
            y: floorBossTrophy.y - Math.random() * 14,
            vx: Math.cos(ang) * spd * (k === "ghost" ? 0.5 : 1),
            vy: Math.sin(ang) * spd * (k === "zombie" ? 0.4 : 1.1),
            life: 0.9 + Math.random() * 0.7,
            maxLife: 1.6,
            size: 4 + Math.random() * 6,
            color: colors[i % colors.length],
          });
        }
        popups.push({
          x: floorBossTrophy.x,
          y: floorBossTrophy.y - 26,
          text:
            k === "zombie"
              ? "MELTED!"
              : k === "ghost"
              ? "POOF!"
              : k === "swarm"
              ? "SCATTERED!"
              : "BANISHED!",
          color: colors[0],
          life: 1.1,
          maxLife: 1.1,
          vy: -36,
          scale: 1.1,
        });
      }
    }
    if (floorBossTrophy && floorBossTrophy.vanishing) {
      floorBossTrophy.vanishProgress += dt * 0.95;
      if (floorBossTrophy.vanishProgress >= 1) {
        floorBossTrophy = null;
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
      ctx.font = `900 ${Math.round(13 * js)}px "Fredoka", "Nunito", system-ui, sans-serif`;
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
      ctx.font = '900 10px "Fredoka", "Nunito", system-ui, sans-serif';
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
      const faceScale = Math.max(0.6, Math.min(1.8, Number(activeFaceScale) || 1.05));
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
        ctx.font = `900 ${Math.round(15 * scale)}px "Fredoka", "Nunito", system-ui, sans-serif`;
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
        ctx.font = `900 ${Math.round(13 * scale)}px "Fredoka", "Nunito", system-ui, sans-serif`;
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
        ctx.font = `900 ${Math.round(14 * scale)}px "Fredoka", "Nunito", system-ui, sans-serif`;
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

    // ---------------------------------------------------------
    // Live Top-3 Leaderboard Character Accessories!
    // (If someone overtakes you, your crown/cape/headband/cap disappears immediately!)
    // ---------------------------------------------------------
    if (myLiveRank === 1) {
      // #1 KING SNIPER: Shimmering Royal 3D Crown + Ermine Velvet Cape + Reflective Gold Aviators + Orbiting Sparkles!
      ctx.save();
      const kingAura = ctx.createRadialGradient(headX, headY, headR * 0.55, headX, headY, headR * 2.25);
      kingAura.addColorStop(0, "rgba(255, 211, 56, 0.42)");
      kingAura.addColorStop(0.6, "rgba(255, 190, 40, 0.14)");
      kingAura.addColorStop(1, "rgba(255, 211, 56, 0)");
      ctx.fillStyle = kingAura;
      ctx.beginPath();
      ctx.arc(headX, headY, headR * 2.25, 0, Math.PI * 2);
      ctx.fill();

      // Orbiting golden sparkles
      for (let sp = 0; sp < 4; sp++) {
        const sa = elapsed * 1.8 + sp * (Math.PI * 0.5);
        const sx = headX + Math.cos(sa) * headR * 1.48;
        const sy = headY - headR * 0.25 + Math.sin(sa) * headR * 0.95;
        const sr = (1.6 + Math.sin(elapsed * 6 + sp) * 0.8) * scale;
        ctx.fillStyle = "#fff8c5";
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(0.8, sr), 0, Math.PI * 2);
        ctx.fill();
      }

      // Royal velvet crimson cape draped across neck/shoulder with ermine fur collar & gold clasp
      const capeGrad = ctx.createLinearGradient(headX, headY + headR * 0.4, blanketLeft + 34 * scale, mattressTop + 10 * scale);
      capeGrad.addColorStop(0, "#dc2626");
      capeGrad.addColorStop(0.55, "#991b1b");
      capeGrad.addColorStop(1, "#5c0b10");
      ctx.fillStyle = capeGrad;
      ctx.beginPath();
      ctx.moveTo(headX + headR * 0.35, headY + headR * 0.55);
      ctx.quadraticCurveTo(blanketLeft + 26 * scale, mattressTop - 16 * scale, blanketLeft + 34 * scale, mattressTop + 8 * scale);
      ctx.lineTo(blanketLeft + 4 * scale, mattressTop + 12 * scale);
      ctx.lineTo(headX + headR * 0.08, headY + headR * 0.96);
      ctx.closePath();
      ctx.fill();
      setInk("#ffd338", 2.0);
      ctx.stroke();
      // White ermine fur trim + tiny dark spots
      ctx.fillStyle = "#fffdf6";
      ctx.beginPath();
      ctx.ellipse(headX + headR * 0.3, headY + headR * 0.86, 13 * scale, 5.2 * scale, 0.25, 0, Math.PI * 2);
      ctx.fill();
      setInk("#cbd5e1", 1.1);
      ctx.stroke();
      ctx.fillStyle = "#ffd338";
      ctx.beginPath();
      ctx.arc(headX + headR * 0.52, headY + headR * 0.82, 3.6 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Reflective Gold Aviator Sunglasses (only on drawn stickman face, skip over photo sticker)
      if (!faceStickerImg) {
        const lensY = headY - headR * 0.22;
        const lGrad = ctx.createLinearGradient(0, lensY, 0, lensY + headR * 0.28);
        lGrad.addColorStop(0, "#1e293b");
        lGrad.addColorStop(0.55, "#090d16");
        lGrad.addColorStop(1, "#334155");
        [headX + headR * 0.02, headX + headR * 0.44].forEach((lx) => {
          ctx.fillStyle = lGrad;
          ctx.beginPath();
          ctx.roundRect(lx, lensY, headR * 0.38, headR * 0.25, [3 * scale, 3 * scale, 7 * scale, 7 * scale]);
          ctx.fill();
          setInk("#ffd338", 1.9);
          ctx.stroke();
          // Lens specular diagonal glint
          ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
          ctx.lineWidth = 1.4 * scale;
          ctx.beginPath();
          ctx.moveTo(lx + 3 * scale, lensY + 3 * scale);
          ctx.lineTo(lx + 7 * scale, lensY + 8 * scale);
          ctx.stroke();
        });
        setInk("#ffd338", 2.0);
        ctx.beginPath();
        ctx.moveTo(headX + headR * 0.4, lensY + headR * 0.08);
        ctx.lineTo(headX + headR * 0.44, lensY + headR * 0.08);
        ctx.stroke();
      }

      // 3D-shaded Royal Metallic Gold Crown with velvet inner cushion & jeweled band!
      const cy = headY - headR * 0.98 + hypeShake;
      const cw = headR * 1.42;
      const ch = headR * 0.84;
      // Velvet inner crown cap
      ctx.fillStyle = "#991b1b";
      ctx.beginPath();
      ctx.ellipse(headX, cy - ch * 0.25, cw * 0.42, ch * 0.48, 0, Math.PI, 0);
      ctx.fill();
      // Gold body gradient
      const crownGrad = ctx.createLinearGradient(headX - cw * 0.55, cy - ch, headX + cw * 0.55, cy);
      crownGrad.addColorStop(0, "#f59e0b");
      crownGrad.addColorStop(0.35, "#fff3b0");
      crownGrad.addColorStop(0.65, "#ffd338");
      crownGrad.addColorStop(1, "#b45309");
      ctx.fillStyle = crownGrad;
      ctx.beginPath();
      ctx.moveTo(headX - cw * 0.5, cy);
      ctx.lineTo(headX - cw * 0.62, cy - ch * 0.92);
      ctx.lineTo(headX - cw * 0.22, cy - ch * 0.46);
      ctx.lineTo(headX, cy - ch * 1.18);
      ctx.lineTo(headX + cw * 0.22, cy - ch * 0.46);
      ctx.lineTo(headX + cw * 0.62, cy - ch * 0.92);
      ctx.lineTo(headX + cw * 0.5, cy);
      ctx.closePath();
      ctx.fill();
      setInk("#713f12", 2.0);
      ctx.stroke();
      // Pearl tips & jewel band
      [
        [headX - cw * 0.62, cy - ch * 0.94, 2.5],
        [headX, cy - ch * 1.2, 3.0],
        [headX + cw * 0.62, cy - ch * 0.94, 2.5],
      ].forEach(([px, py, pr]) => {
        ctx.fillStyle = "#fffdf6";
        ctx.beginPath(); ctx.arc(px, py, pr * scale, 0, Math.PI * 2); ctx.fill();
      });
      ctx.fillStyle = "#ef4444";
      ctx.beginPath(); ctx.arc(headX, cy - ch * 0.28, 3.1 * scale, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#3b82f6";
      ctx.beginPath(); ctx.arc(headX - cw * 0.3, cy - ch * 0.24, 2.2 * scale, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#22c55e";
      ctx.beginPath(); ctx.arc(headX + cw * 0.3, cy - ch * 0.24, 2.2 * scale, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (myLiveRank === 2) {
      // #2 SILVER SWATTER: Brushed Metallic Headband + Twin Fluttering Ribbons + Silk-Strap Silver Medal!
      ctx.save();
      const sAura = ctx.createRadialGradient(headX, headY, headR * 0.65, headX, headY, headR * 2.0);
      sAura.addColorStop(0, "rgba(191, 219, 254, 0.38)");
      sAura.addColorStop(1, "rgba(191, 219, 254, 0)");
      ctx.fillStyle = sAura;
      ctx.beginPath();
      ctx.arc(headX, headY, headR * 2.0, 0, Math.PI * 2);
      ctx.fill();

      // Twin animated silk ribbons streaming back
      const wave1 = Math.sin(elapsed * 8.5) * 6.5 * scale;
      const wave2 = Math.cos(elapsed * 7.2) * 5.2 * scale;
      setInk("#3b82f6", 4.2 * scale);
      wobbleQuad(headX - headR * 0.9, headY - headR * 0.42, headX - headR * 1.48, headY - headR * 0.6 + wave1, headX - headR * 2.05, headY - headR * 0.32 + wave1, 181, 0.7);
      setInk("#93c5fd", 3.2 * scale);
      wobbleQuad(headX - headR * 0.9, headY - headR * 0.36, headX - headR * 1.42, headY - headR * 0.16 + wave2, headX - headR * 1.92, headY + headR * 0.04 + wave2, 182, 0.7);

      // Shaded metallic headband
      const hbGrad = ctx.createLinearGradient(headX - headR, headY, headX + headR, headY);
      hbGrad.addColorStop(0, "#1d4ed8");
      hbGrad.addColorStop(0.5, "#dbeafe");
      hbGrad.addColorStop(1, "#1e40af");
      setInk(hbGrad, 6.2 * scale);
      ctx.beginPath();
      ctx.moveTo(headX - headR * 0.94, headY - headR * 0.42 + hypeShake);
      ctx.quadraticCurveTo(headX, headY - headR * 0.66 + hypeShake, headX + headR * 0.94, headY - headR * 0.4 + hypeShake);
      ctx.stroke();
      // Forehead metallic star plate
      ctx.fillStyle = "#e2e8f0";
      ctx.beginPath();
      ctx.roundRect(headX + headR * 0.18, headY - headR * 0.66 + hypeShake, headR * 0.42, headR * 0.24, 3 * scale);
      ctx.fill();
      setInk("#1e3a8a", 1.3);
      ctx.stroke();

      // Silver Olympic Medal on blue V-ribbon resting on shoulder
      setInk("#2563eb", 3.2 * scale);
      ctx.beginPath();
      ctx.moveTo(headX + headR * 0.18, headY + headR * 0.72);
      ctx.lineTo(blanketLeft + 5 * scale, mattressTop - 7 * scale);
      ctx.stroke();
      const medGrad = ctx.createRadialGradient(blanketLeft + 2 * scale, mattressTop - 9 * scale, 1, blanketLeft + 5 * scale, mattressTop - 6 * scale, 8 * scale);
      medGrad.addColorStop(0, "#ffffff");
      medGrad.addColorStop(0.55, "#cbd5e1");
      medGrad.addColorStop(1, "#64748b");
      ctx.fillStyle = medGrad;
      ctx.beginPath();
      ctx.arc(blanketLeft + 5 * scale, mattressTop - 5 * scale, 7.6 * scale, 0, Math.PI * 2);
      ctx.fill();
      setInk("#1e3a8a", 1.8);
      ctx.stroke();
      ctx.fillStyle = "#1e3a8a";
      ctx.font = `900 ${Math.round(8 * scale)}px Nunito, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("2", blanketLeft + 5 * scale, mattressTop - 4.5 * scale);
      ctx.restore();
    } else if (myLiveRank === 3) {
      // #3 BRONZE CLAPPER: Two-Tone Shaded Backward Street Cap + Metallic Bronze Shield Badge!
      ctx.save();
      const bAura = ctx.createRadialGradient(headX, headY, headR * 0.6, headX, headY, headR * 1.9);
      bAura.addColorStop(0, "rgba(251, 146, 60, 0.30)");
      bAura.addColorStop(1, "rgba(251, 146, 60, 0)");
      ctx.fillStyle = bAura;
      ctx.beginPath();
      ctx.arc(headX, headY, headR * 1.9, 0, Math.PI * 2);
      ctx.fill();

      const capY = headY - headR * 0.56 + hypeShake;
      const capGrad = ctx.createLinearGradient(headX - headR, capY - headR, headX + headR, capY);
      capGrad.addColorStop(0, "#9a3412");
      capGrad.addColorStop(0.5, "#ea580c");
      capGrad.addColorStop(1, "#fdba74");
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.arc(headX, capY, headR * 0.96, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      setInk("#431407", 2.1);
      ctx.stroke();
      // Seam panel line & top button
      setInk("rgba(67, 20, 7, 0.45)", 1.3);
      ctx.beginPath();
      ctx.moveTo(headX, capY - headR * 0.96);
      ctx.quadraticCurveTo(headX + headR * 0.28, capY - headR * 0.5, headX + headR * 0.24, capY);
      ctx.stroke();
      ctx.fillStyle = "#fed7aa";
      ctx.beginPath(); ctx.arc(headX, capY - headR * 0.98, 2.6 * scale, 0, Math.PI * 2); ctx.fill();
      // Curved backward visor
      ctx.fillStyle = "#7c2d12";
      ctx.beginPath();
      ctx.moveTo(headX - headR * 0.78, capY - 2 * scale);
      ctx.quadraticCurveTo(headX - headR * 1.35, capY - 1 * scale, headX - headR * 1.56, capY + 4 * scale);
      ctx.lineTo(headX - headR * 1.46, capY + 8.5 * scale);
      ctx.quadraticCurveTo(headX - headR * 1.05, capY + 5 * scale, headX - headR * 0.65, capY + 4.5 * scale);
      ctx.closePath();
      ctx.fill();
      setInk("#431407", 1.8);
      ctx.stroke();
      // Bronze shield badge on shoulder
      const bx = blanketLeft + 5 * scale;
      const by = mattressTop - 6 * scale;
      const brGrad = ctx.createLinearGradient(bx - 6 * scale, by - 6 * scale, bx + 6 * scale, by + 6 * scale);
      brGrad.addColorStop(0, "#fed7aa");
      brGrad.addColorStop(0.55, "#c2410c");
      brGrad.addColorStop(1, "#7c2d12");
      ctx.fillStyle = brGrad;
      ctx.beginPath();
      ctx.moveTo(bx - 6.5 * scale, by - 5.5 * scale);
      ctx.lineTo(bx + 6.5 * scale, by - 5.5 * scale);
      ctx.lineTo(bx + 6.5 * scale, by + 0.5 * scale);
      ctx.lineTo(bx, by + 7.5 * scale);
      ctx.lineTo(bx - 6.5 * scale, by + 0.5 * scale);
      ctx.closePath();
      ctx.fill();
      setInk("#431407", 1.7);
      ctx.stroke();
      ctx.fillStyle = "#fff7ed";
      ctx.font = `900 ${Math.round(7.5 * scale)}px Nunito, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("3", bx, by - 0.2 * scale);
      ctx.restore();
    }

    // 5. Hand-drawn blanket sheet with a uniform-width pivoting cartoon bump!
    // Kept purely as a stylized covered cloth-line stickman cartoon silhouette.
    const tip = getBumpTip(m);
    const dirX = Math.cos(aimAngle);
    const dirY = Math.sin(aimAngle);
    const perpX = -dirY;
    const perpY = dirX;
    // Equal width at base and top so pointing straight up looks like a smooth rounded cloth bump (not a cone!)
    const shaftHalfW = 9.5 * scale;

    // Breathing gentle rise when idle
    const breathe = Math.sin(elapsed * 2.4) * 2.5 * scale;

    const footRight = bedRight - 14 * scale;
    const footPeakY = mattressTop - 25 * scale; // feet sticking up at end of bed

    // Parallel base offsets perpendicular to aimAngle (same width as tip!)
    const baseC = { x: pivotX, y: pivotY + 2 * scale };
    const b1 = { x: baseC.x + perpX * shaftHalfW, y: baseC.y + perpY * shaftHalfW };
    const b2 = { x: baseC.x - perpX * shaftHalfW, y: baseC.y - perpY * shaftHalfW };
    // Clamp base Y slightly inside mattress so angled aims stay neatly tucked under the sheet
    const bL_raw = b1.x <= b2.x ? b1 : b2;
    const bR_raw = b1.x <= b2.x ? b2 : b1;
    const bLeftX = bL_raw.x;
    const bLeftY = Math.max(mattressTop - 10 * scale, bL_raw.y);
    const bRightX = bR_raw.x;
    const bRightY = Math.max(mattressTop - 10 * scale, bR_raw.y);

    // Parallel top shoulder points matching the base width + rounded dome cap
    const domeTipLen = (8.5 - recoil * 2.0) * scale;
    const t1 = { x: tip.x + perpX * shaftHalfW, y: tip.y + perpY * shaftHalfW };
    const t2 = { x: tip.x - perpX * shaftHalfW, y: tip.y - perpY * shaftHalfW };
    const tTop = { x: tip.x + dirX * domeTipLen, y: tip.y + dirY * domeTipLen };

    // Order left/right sides cleanly so the silhouette never self-twists regardless of aim side
    const sideLeft = (t1.x - bLeftX) * (t1.x - bLeftX) + (t1.y - bLeftY) * (t1.y - bLeftY)
      < (t2.x - bLeftX) * (t2.x - bLeftX) + (t2.y - bLeftY) * (t2.y - bLeftY)
      ? t1
      : t2;
    const sideRight = sideLeft === t1 ? t2 : t1;

    // Subtle mid-shaft bezier bulge so it reads smoothly like cloth pushed straight up
    const bulge = (0.8 + recoil * 1.4) * scale;
    const midLeftX = (bLeftX + sideLeft.x) * 0.5 - dirY * bulge * (sideLeft.x <= sideRight.x ? -1 : 1);
    const midLeftY = (bLeftY + sideLeft.y) * 0.5;
    const midRightX = (bRightX + sideRight.x) * 0.5 + dirY * bulge * (sideLeft.x <= sideRight.x ? -1 : 1);
    const midRightY = (bRightY + sideRight.y) * 0.5;

    // Fill blanket silhouette in crisp paper white so it occludes lines behind it
    ctx.fillStyle = "#fffdf6";
    ctx.beginPath();
    ctx.moveTo(blanketLeft, mattressTop + 26 * scale);
    ctx.quadraticCurveTo(blanketLeft + 2 * scale, mattressTop - 16 * scale + breathe, blanketLeft + 34 * scale, mattressTop - 14 * scale + breathe);
    ctx.quadraticCurveTo(bLeftX - 8 * scale, mattressTop - 6 * scale, bLeftX, bLeftY);
    // Straight parallel rise up into rounded cloth cap
    ctx.quadraticCurveTo(midLeftX, midLeftY, sideLeft.x, sideLeft.y);
    ctx.quadraticCurveTo(tTop.x, tTop.y, sideRight.x, sideRight.y);
    ctx.quadraticCurveTo(midRightX, midRightY, bRightX, bRightY);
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

    // Uniform-width cloth column & rounded dome contour lines
    wobbleQuad(bLeftX, bLeftY, midLeftX, midLeftY, sideLeft.x, sideLeft.y, 162, 1.15);
    wobbleQuad(sideLeft.x, sideLeft.y, tTop.x, tTop.y, sideRight.x, sideRight.y, 163, 1.15);
    wobbleQuad(sideRight.x, sideRight.y, midRightX, midRightY, bRightX, bRightY, 164, 1.15);

    // Feet end contour & blanket drape edge
    wobbleQuad(bRightX, bRightY, footRight - 55 * scale, mattressTop - 6 * scale, footRight - 14 * scale, footPeakY, 165, 1.4);
    wobbleQuad(footRight - 14 * scale, footPeakY, footRight + 8 * scale, footPeakY - 2 * scale, footRight + 4 * scale, mattressTop + 28 * scale, 166, 1.3);
    wobbleQuad(footRight + 4 * scale, mattressTop + 28 * scale, pivotX, mattressTop + 34 * scale, blanketLeft, mattressTop + 26 * scale, 167, 1.7);

    // Subtle hand-drawn cloth crease / tension lines along the straight column
    setInk("rgba(30, 35, 41, 0.36)", 1.5);
    wobbleLine(blanketLeft + 20 * scale, mattressTop - 8 * scale, blanketLeft + 28 * scale, mattressTop + 20 * scale, 170, 1.0);
    wobbleLine(bLeftX + 3 * scale, bLeftY + 2 * scale, sideLeft.x - dirX * 14 * scale + (sideRight.x - sideLeft.x) * 0.14, sideLeft.y - dirY * 14 * scale, 171, 0.9);
    wobbleLine(bRightX - 3 * scale, bRightY + 2 * scale, sideRight.x - dirX * 14 * scale - (sideRight.x - sideLeft.x) * 0.14, sideRight.y - dirY * 14 * scale, 172, 0.9);
    // Cute blanket stripes / doodle stitching near the hem
    wobbleQuad(blanketLeft + 8 * scale, mattressTop + 17 * scale, pivotX, mattressTop + 25 * scale, footRight - 4 * scale, mattressTop + 19 * scale, 173, 1.2);

    // Recoil action lines around the rounded tip when firing
    if (recoil > 0.2) {
      setInk("rgba(217, 59, 72, 0.85)", 2.2);
      for (const offset of [-0.5, 0, 0.5]) {
        const a = aimAngle + offset;
        wobbleLine(
          tTop.x + Math.cos(a) * 10 * scale,
          tTop.y + Math.sin(a) * 10 * scale,
          tTop.x + Math.cos(a) * (24 + recoil * 12) * scale,
          tTop.y + Math.sin(a) * (24 + recoil * 12) * scale,
          180 + Math.round(offset * 10),
          0.9
        );
      }
    }

    // Stickman arm with detailed cartoon palm & fingers sliding smoothly along the uniform bump!
    const shoulderX = headX + headR * 0.92;
    const shoulderY = mattressTop - 10 * scale + breathe;
    const slideAmp = (0.045 + aimMotion * 0.14 + getProgressRatio() * 0.06) * (running ? 1 : 0.35);
    const gripRatio = Math.max(0.28, Math.min(0.72, 0.5 + Math.sin(handSlidePhase) * slideAmp - recoil * 0.14));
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
    ctx.font = `900 ${Math.round(14.5 * Math.max(0.9, m.scale))}px "Fredoka", "Nunito", system-ui, sans-serif`;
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

    // Distinct Boss Renderers: Vampire Bat, Zombie Mosquito, Phantom Ghost Moth!
    if (mq.bossKind === "bat" || mq.bossKind === "bat_king") {
      const isKing = mq.bossKind === "bat_king";
      ctx.save();
      ctx.translate(mq.x, mq.y);
      ctx.scale(mq.dir, 1);
      const flap = Math.sin(mq.wingPhase * 0.6) * 14 * s;
      // Leathery bat wings
      ctx.fillStyle = isKing ? "#450a0a" : "#2e1065";
      setInk(isKing ? "#ffd338" : "#c084fc", 2.2);
      ctx.beginPath();
      ctx.moveTo(0, -2 * s);
      ctx.quadraticCurveTo(-18 * s, -28 * s + flap, -40 * s, -8 * s + flap);
      ctx.quadraticCurveTo(-24 * s, 8 * s, -12 * s, 6 * s);
      ctx.quadraticCurveTo(-8 * s, 14 * s, 0, 8 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Body & fangs
      ctx.fillStyle = isKing ? "#7f1d1d" : "#3b0764";
      wobbleEllipse(2 * s, 2 * s, 13 * s, 15 * s, mq.seed + 1, 0.7, 12);
      ctx.fill();
      ctx.stroke();
      // Pointy ears + optional royal crown
      ctx.beginPath();
      ctx.moveTo(-4 * s, -10 * s); ctx.lineTo(-9 * s, -24 * s); ctx.lineTo(2 * s, -13 * s);
      ctx.moveTo(5 * s, -12 * s); ctx.lineTo(12 * s, -25 * s); ctx.lineTo(12 * s, -9 * s);
      ctx.fill(); ctx.stroke();
      if (isKing) {
        ctx.fillStyle = "#ffd338";
        ctx.beginPath();
        ctx.moveTo(-6 * s, -14 * s); ctx.lineTo(-7 * s, -28 * s); ctx.lineTo(0, -21 * s);
        ctx.lineTo(4 * s, -30 * s); ctx.lineTo(9 * s, -20 * s); ctx.lineTo(12 * s, -14 * s);
        ctx.closePath(); ctx.fill();
        setInk("#7a4a00", 1.8); ctx.stroke();
      }
      // Glowing eyes & white vampire fangs
      ctx.fillStyle = "#fde047";
      ctx.beginPath(); ctx.arc(6 * s, -3 * s, 3.2 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.moveTo(5 * s, 7 * s); ctx.lineTo(7 * s, 14 * s); ctx.lineTo(9 * s, 7 * s); ctx.fill();
      ctx.restore();
      drawTauntAndHp(mq, s);
      return;
    }

    if (mq.bossKind === "ghost") {
      ctx.save();
      ctx.globalAlpha = 0.42 + 0.48 * Math.abs(Math.sin(elapsed * 4.5 + mq.seed));
      ctx.translate(mq.x, mq.y);
      ctx.scale(mq.dir, 1);
      const wingUp = Math.sin(mq.wingPhase * 0.6) * 8 * s;
      ctx.fillStyle = "#e0f2fe";
      setInk("#38bdf8", 2.4);
      wobbleEllipse(-8 * s, -10 * s - wingUp, 18 * s, 9 * s, mq.seed + 1, 1.0, 12, -0.35);
      ctx.fill(); ctx.stroke();
      wobbleEllipse(2 * s, 2 * s, 15 * s, 11 * s, mq.seed + 2, 1.2, 14);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#0ea5e9";
      ctx.beginPath(); ctx.arc(7 * s, -2 * s, 3.2 * s, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      drawTauntAndHp(mq, s);
      return;
    }

    if (mq.bossKind === "zombie") {
      ctx.save();
      ctx.translate(mq.x, mq.y);
      ctx.scale(mq.dir, 1);
      const wingUp = Math.sin(mq.wingPhase) * 6 * s;
      ctx.fillStyle = "rgba(134, 239, 172, 0.55)";
      setInk("#166534", 2.2);
      wobbleEllipse(-5 * s, -14 * s - wingUp, 15 * s, 7 * s, mq.seed + 1, 1.2, 10, -0.45);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#4d7c0f";
      wobbleEllipse(-12 * s, 3 * s, 14 * s, 8 * s, mq.seed + 6, 1.2, 12, -0.15);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#65a30d";
      wobbleEllipse(3 * s, 0, 9.5 * s, 8 * s, mq.seed + 9, 1.0, 12);
      ctx.fill(); ctx.stroke();
      // Glowing green zombie eye & stitched X
      ctx.fillStyle = "#bef264";
      ctx.beginPath(); ctx.arc(6 * s, -2 * s, 3.1 * s, 0, Math.PI * 2); ctx.fill();
      setInk("#1a2e05", 1.8);
      wobbleLine(-14 * s, -2 * s, -8 * s, 7 * s, mq.seed + 11, 0.4);
      wobbleLine(-8 * s, -2 * s, -14 * s, 7 * s, mq.seed + 12, 0.4);
      setInk("#84cc16", 2.3);
      wobbleLine(11 * s, 1 * s, 25 * s, 5 * s, mq.seed + 10, 0.5);
      ctx.restore();
      drawTauntAndHp(mq, s);
      return;
    }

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

    // Striped abdomen (tinted per variant: sprinter cyan, fat dark, boss crimson-gold!)
    const abFill = mq.variant === "boss" ? "#7f1d1d" : mq.variant === "fat" ? "#475569" : mq.variant === "sprinter" ? "#cffafe" : "#fffdf6";
    ctx.fillStyle = abFill;
    wobbleEllipse(-12 * s, 3 * s, (mq.variant === "fat" ? 15 : 12) * s, (mq.variant === "fat" ? 9.5 : 6.5) * s, mq.seed + 6, 0.9, 12, -0.18);
    ctx.fill();
    setInk(mq.variant === "boss" ? "#ffd338" : "#1e2329", mq.variant === "boss" ? 2.8 : 2.3);
    ctx.stroke();
    setInk(mq.variant === "boss" ? "#fde047" : "#1e2329", 1.8);
    wobbleLine(-10 * s, -2 * s, -12 * s, 8 * s, mq.seed + 7, 0.4);
    wobbleLine(-16 * s, -1 * s, -17 * s, 7 * s, mq.seed + 8, 0.4);

    // Thorax & cheeky head
    ctx.fillStyle = mq.variant === "boss" ? "#991b1b" : "#fffdf6";
    wobbleEllipse(2 * s, 0, 8 * s, 7 * s, mq.seed + 9, 0.7, 12);
    ctx.fill();
    setInk(mq.variant === "boss" ? "#ffd338" : "#1e2329", 2.3);
    ctx.stroke();

    // Boss crown!
    if (mq.variant === "boss") {
      ctx.fillStyle = "#ffd338";
      ctx.beginPath();
      ctx.moveTo(-4 * s, -8 * s);
      ctx.lineTo(-5 * s, -18 * s);
      ctx.lineTo(0, -13 * s);
      ctx.lineTo(3 * s, -20 * s);
      ctx.lineTo(6 * s, -13 * s);
      ctx.lineTo(10 * s, -17 * s);
      ctx.lineTo(8 * s, -8 * s);
      ctx.closePath();
      ctx.fill();
      setInk("#7a4a00", 1.8);
      ctx.stroke();
    }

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

    // Floating mocking speech bubble & Boss HP bar
    drawTauntAndHp(mq, s);
  }

  function drawTauntAndHp(mq, s) {
    // Floating mocking speech bubble (unflipped so text reads cleanly!) — Boss HP Bar is now static at top!
    ctx.save();
    const bx = mq.x;
    const by = mq.y - 42 * s;
    ctx.font = `800 ${Math.round(12 * Math.max(0.88, s))}px "Fredoka", "Nunito", system-ui, sans-serif`;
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

      // Electric Racket fast-expanding huge zap blast field!
      if (p.isZap) {
        ctx.save();
        const zGlow = ctx.createRadialGradient(0, 0, p.r * 0.12, 0, 0, p.r * 1.15);
        zGlow.addColorStop(0, "rgba(56, 189, 248, 0.28)");
        zGlow.addColorStop(0.75, "rgba(56, 189, 248, 0.10)");
        zGlow.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = zGlow;
        ctx.beginPath();
        ctx.arc(0, 0, p.r * 1.15, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = "#fef08a";
        ctx.lineWidth = 2.0;
        for (let z = 0; z < 8; z++) {
          const za = (z / 8) * Math.PI * 2 + elapsed * 24;
          const r1 = p.r * 0.62;
          const rMid = p.r * 0.88;
          const r2 = p.r * 1.16;
          ctx.beginPath();
          ctx.moveTo(Math.cos(za) * r1, Math.sin(za) * r1);
          ctx.lineTo(Math.cos(za + 0.14) * rMid, Math.sin(za + 0.14) * rMid);
          ctx.lineTo(Math.cos(za - 0.08) * r2, Math.sin(za - 0.08) * r2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Keep the white teardrop dart sleek even when Zap field expands huge!
      const drawR = p.isZap ? Math.min(p.r, 11) : p.r;
      const tailLen = 36;
      const segs = 12;

      // Soft outer glow tail
      ctx.beginPath();
      ctx.moveTo(-drawR * 0.75, 0);
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const x = -drawR * 0.75 - t * tailLen;
        const y = Math.sin(elapsed * 30 - t * 7.2 + p.seed) * (4.4 * t + 0.6);
        ctx.lineTo(x, y);
      }
      setInk("rgba(255, 255, 255, 0.35)", 6.5);
      ctx.stroke();

      // Crisp white ribbon tail
      ctx.beginPath();
      ctx.moveTo(-drawR * 0.75, 0);
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const x = -drawR * 0.75 - t * tailLen;
        const y = Math.sin(elapsed * 30 - t * 7.2 + p.seed) * (4.4 * t + 0.6);
        ctx.lineTo(x, y);
      }
      setInk("#ffffff", 2.8);
      ctx.stroke();

      // Teardrop head glow + crisp ink outline
      const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, drawR * 2.1);
      glow.addColorStop(0, "rgba(255, 255, 255, 0.65)");
      glow.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, drawR * 2.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(drawR * 1.35, 0);
      ctx.bezierCurveTo(drawR * 0.85, -drawR * 0.95, -drawR * 0.85, -drawR * 0.85, -drawR * 0.95, 0);
      ctx.bezierCurveTo(-drawR * 0.85, drawR * 0.85, drawR * 0.85, drawR * 0.95, drawR * 1.35, 0);
      ctx.closePath();
      ctx.fill();
      setInk("#1e2329", 2.2);
      ctx.stroke();

      // Little glossy highlight dot
      ctx.fillStyle = "rgba(200, 228, 255, 0.65)";
      ctx.beginPath();
      ctx.arc(drawR * 0.25, -drawR * 0.28, drawR * 0.26, 0, Math.PI * 2);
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
      ctx.font = `900 ${Math.round(20 * (pop.scale || 1))}px "Fredoka", "Nunito", system-ui, sans-serif`;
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

  function drawThemeBackdrop() {
    const th = getCurrentTheme();
    if (!th) return;
    const wallGrad = ctx.createLinearGradient(0, 0, 0, height);
    wallGrad.addColorStop(0, th.wallTop || "#1f2b3e");
    wallGrad.addColorStop(0.58, th.wallMid || "#2b384b");
    wallGrad.addColorStop(1, th.wallBot || "#344156");
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, width, height);

    // Theme LED / mood washes
    if (th.ledLeft) {
      const gL = ctx.createRadialGradient(width * 0.14, height * 0.12, 10, width * 0.14, height * 0.12, width * 0.48);
      gL.addColorStop(0, th.ledLeft);
      gL.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gL;
      ctx.fillRect(0, 0, width, height);
    }
    if (th.ledRight) {
      const gR = ctx.createRadialGradient(width * 0.86, height * 0.12, 10, width * 0.86, height * 0.12, width * 0.48);
      gR.addColorStop(0, th.ledRight);
      gR.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gR;
      ctx.fillRect(0, 0, width, height);
    }

    // Monsoon rain streaks (Themes 2 & 6)
    if (th.rain) {
      ctx.save();
      ctx.strokeStyle = "rgba(186, 230, 253, 0.22)";
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 36; i++) {
        const rx = ((i * 97 + elapsed * 140) % (width + 120)) - 60;
        const ry = ((i * 173 + elapsed * 520) % (height + 80)) - 40;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 10, ry + 26);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Lightning flash
    if (lightningAlpha > 0) {
      ctx.fillStyle = `rgba(224, 242, 254, ${lightningAlpha})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  function drawWindowOnlyLightOverlay(m) {
    // Theme 4 (Chaya Kada Rooftop): when lights randomly switch off, ONLY light from the window stays!
    if (!running || isPowerCutActive() || activeEncounterPowers.flash) return;
    if (!getCurrentTheme()?.windowLightFlicker) return;
    if (chayaDimLevel <= 0.02) return;

    // Match exact window coordinates from drawRoomDoodles(m)
    const isNarrow = width < 520;
    const winScale = isNarrow ? Math.max(0.72, m.scale * 0.88) : m.scale;
    const ww = 82 * winScale;
    const wh = 88 * winScale;
    const wx = isNarrow ? width - ww - 16 : width * (width >= 760 ? 0.8 : 0.75);
    const wy = isNarrow ? Math.max(132, height * 0.22) : Math.max(88, height * 0.2);

    // Subtle bulb-switch flicker right when toggling; completely pitch-black outside window light!
    const flickerMod = chayaFlickerTimer > 0 ? (Math.sin(elapsed * 58) > 0.15 ? 1 : 0.35) : 1;
    const dimAlpha = 1.0 * chayaDimLevel * flickerMod;

    // Widening diagonal light shaft cast from the window down into the room
    const beamTopL = wx;
    const beamTopR = wx + ww;
    const beamBotL = Math.max(0, wx - 250 * winScale);
    const beamBotR = Math.min(width, wx + ww - 22 * winScale);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    // Cut out the bright window pane itself
    ctx.rect(wx - 4, wy - 4, ww + 8, wh + 8);
    // Cut out the full angled light shaft spilling from the window onto the room/bed
    ctx.moveTo(beamTopL, wy);
    ctx.lineTo(beamTopR, wy);
    ctx.lineTo(beamTopR, wy + wh);
    ctx.lineTo(beamBotR, m.floorY);
    ctx.lineTo(beamBotL, m.floorY);
    ctx.closePath();
    ctx.fillStyle = `rgba(0, 0, 0, ${dimAlpha})`;
    ctx.fill("evenodd");

    // Soft warm-twilight Chaya Kada streetlamp + moonlight wash inside the window beam
    const shaftGrad = ctx.createLinearGradient(wx + ww * 0.5, wy, beamBotL + (beamBotR - beamBotL) * 0.4, m.floorY);
    shaftGrad.addColorStop(0, `rgba(255, 224, 168, ${0.26 * chayaDimLevel * flickerMod})`);
    shaftGrad.addColorStop(0.55, `rgba(255, 206, 145, ${0.12 * chayaDimLevel * flickerMod})`);
    shaftGrad.addColorStop(1, "rgba(255, 206, 145, 0)");
    ctx.fillStyle = shaftGrad;
    ctx.beginPath();
    ctx.moveTo(beamTopL, wy);
    ctx.lineTo(beamTopR, wy);
    ctx.lineTo(beamTopR, wy + wh);
    ctx.lineTo(beamBotR, m.floorY);
    ctx.lineTo(beamBotL, m.floorY);
    ctx.closePath();
    ctx.fill();

    // Subtle soft glow halo right around the window frame
    const winHalo = ctx.createRadialGradient(wx + ww * 0.5, wy + wh * 0.5, ww * 0.2, wx + ww * 0.5, wy + wh * 0.5, ww * 1.65);
    winHalo.addColorStop(0, `rgba(255, 232, 184, ${0.22 * chayaDimLevel * flickerMod})`);
    winHalo.addColorStop(1, "rgba(255, 232, 184, 0)");
    ctx.fillStyle = winHalo;
    ctx.beginPath();
    ctx.arc(wx + ww * 0.5, wy + wh * 0.5, ww * 1.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawThemeChallengeFX(m) {
    const th = getCurrentTheme();
    if (!th || !running) return;

    // Theme 1 (Hostel Night): cute subtle swirling breeze ribbons under the ceiling fan
    if (th.fanBreeze) {
      ctx.save();
      ctx.strokeStyle = "rgba(186, 230, 253, 0.22)";
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        const yB = Math.max(105, height * 0.2 + i * 54);
        const shift = ((elapsed * 65 + i * 190) % (width + 160)) - 80;
        ctx.beginPath();
        ctx.moveTo(shift - 36, yB);
        ctx.quadraticCurveTo(shift, yB + Math.sin(elapsed * 3 + i) * 10, shift + 42, yB - 4);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Theme 3 (PG Late-Night Grind): RGB gaming strip glare + cyan/magenta ghost afterimages!
    if (th.rgbGlare) {
      const pulse = 0.5 + 0.5 * Math.sin(rgbPulsePhase);
      if (pulse > 0.65) {
        ctx.save();
        const isCyan = Math.sin(rgbPulsePhase * 0.5) >= 0;
        ctx.fillStyle = isCyan
          ? `rgba(34, 211, 238, ${(pulse - 0.65) * 0.34})`
          : `rgba(232, 121, 249, ${(pulse - 0.65) * 0.34})`;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
      for (const tr of rgbTrail) {
        const a = Math.max(0, (tr.life / 0.34) * 0.36);
        ctx.save();
        ctx.globalAlpha = a;
        ctx.fillStyle = tr.seed % 2 === 0 ? "#22d3ee" : "#e879f9";
        ctx.beginPath();
        ctx.ellipse(tr.x - tr.dir * 6, tr.y, tr.r * 0.9, tr.r * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Theme 6 (Ernakulam Rain Storm): slanted monsoon wind-surge sheets + subtle Kochi Metro neon flash!
    if (th.stormTurbulence && stormGustActive > 0.08) {
      ctx.save();
      ctx.strokeStyle = `rgba(186, 230, 253, ${0.42 * stormGustActive})`;
      ctx.lineWidth = 2.0;
      for (let i = 0; i < 24; i++) {
        const rx = ((i * 83 + elapsed * 420 * stormGustDir) % (width + 140) + (width + 140)) % (width + 140) - 70;
        const ry = (i * 91 + elapsed * 240) % height;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + stormGustDir * 52, ry + 14);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Theme 5 (Exam Week 3 AM): sleepy drooping eyelids briefly blinking shut!
    if (th.sleepyBlink && sleepyClose > 0.02 && !isPowerCutActive() && !activeEncounterPowers.flash) {
      const lidH = (height * 0.52) * sleepyClose;
      ctx.save();
      ctx.fillStyle = `rgba(6, 5, 10, ${Math.min(0.98, 0.4 + sleepyClose * 0.58)})`;
      // Top eyelid curving downward
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(width, 0);
      ctx.lineTo(width, lidH * 0.85);
      ctx.quadraticCurveTo(width * 0.5, lidH * 1.18, 0, lidH * 0.85);
      ctx.closePath();
      ctx.fill();
      // Bottom eyelid curving upward
      ctx.beginPath();
      ctx.moveTo(0, height);
      ctx.lineTo(width, height);
      ctx.lineTo(width, height - lidH * 0.85);
      ctx.quadraticCurveTo(width * 0.5, height - lidH * 1.18, 0, height - lidH * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPowerCutOverlay(m) {
    drawThemeChallengeFX(m);
    if (!isPowerCutActive() || !running) {
      drawWindowOnlyLightOverlay(m);
      return;
    }
    const tip = getBumpTip(m);
    const coneLen = Math.max(width, height) * 1.3;
    const halfSpread = 0.21;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    // Cut out focused flashlight cone pointing along aimAngle!
    ctx.moveTo(tip.x, tip.y);
    ctx.arc(tip.x, tip.y, coneLen, aimAngle - halfSpread, aimAngle + halfSpread, false);
    ctx.closePath();
    // Near pitch-black darkness outside the flashlight beam (true KSEB blackout challenge!)
    ctx.fillStyle = "rgba(2, 4, 12, 0.965)";
    ctx.fill("evenodd");

    // Soft glowing warm flashlight beam inside cone
    const beam = ctx.createRadialGradient(tip.x, tip.y, 12, tip.x, tip.y, coneLen * 0.72);
    beam.addColorStop(0, "rgba(255, 248, 200, 0.24)");
    beam.addColorStop(1, "rgba(255, 248, 200, 0)");
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.arc(tip.x, tip.y, coneLen, aimAngle - halfSpread, aimAngle + halfSpread, false);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Glowing enemy eyes ON TOP of darkness so player can predict & track position!
    for (const mq of mosquitoes) {
      const eyeColor =
        mq.bossKind === "zombie"
          ? "#a3e635"
          : mq.bossKind === "ghost"
          ? "#38bdf8"
          : mq.bossKind === "bat" || mq.bossKind === "bat_king"
          ? "#fde047"
          : "#ff4d5a";
      const glowColor =
        mq.bossKind === "zombie"
          ? "rgba(163, 230, 53, 0.35)"
          : mq.bossKind === "ghost"
          ? "rgba(56, 189, 248, 0.35)"
          : mq.bossKind === "bat" || mq.bossKind === "bat_king"
          ? "rgba(253, 224, 71, 0.38)"
          : "rgba(255, 77, 90, 0.38)";
      const ex = mq.x + mq.dir * Math.max(4, mq.r * 0.22);
      const ey = mq.y - Math.max(1, mq.r * 0.08);
      const pulse = 1 + 0.18 * Math.sin(elapsed * 14 + mq.seed);
      ctx.save();
      ctx.fillStyle = glowColor;
      ctx.beginPath();
      ctx.arc(ex, ey, 11 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = eyeColor;
      ctx.beginPath();
      ctx.arc(ex, ey, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawDeadMosquito(b) {
    // Draw the ACTUAL hand-drawn mosquito knocked out upside-down (wings, legs, striped abdomen, proboscis, X eye!)
    ctx.save();
    ctx.globalAlpha = b.alpha == null ? 1 : b.alpha;
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rot || 0);
    ctx.scale((b.dir || 1), -1); // knocked-out upside down!
    const s = (b.r || 22) / 22;

    // Limp wings
    setInk("#2d62a3", 1.7);
    ctx.fillStyle = "rgba(220, 236, 255, 0.48)";
    wobbleEllipse(-4 * s, -11 * s, 13 * s, 5.5 * s, (b.seed || 1) + 1, 0.7, 10, -0.35);
    ctx.fill();
    ctx.stroke();

    // Curled legs sticking up
    setInk("#1e2329", 1.8);
    wobbleQuad(-4 * s, 4 * s, -10 * s, 14 * s, -15 * s, 17 * s, (b.seed || 1) + 3, 0.6, 5);
    wobbleQuad(1 * s, 5 * s, 0, 15 * s, -4 * s, 19 * s, (b.seed || 1) + 4, 0.6, 5);
    wobbleQuad(5 * s, 4 * s, 9 * s, 13 * s, 13 * s, 15 * s, (b.seed || 1) + 5, 0.6, 5);

    // Striped abdomen (matches variant colors!)
    ctx.fillStyle = b.variant === "fat" ? "#475569" : b.variant === "sprinter" ? "#cffafe" : "#fffdf6";
    wobbleEllipse(-12 * s, 3 * s, (b.variant === "fat" ? 15 : 12) * s, (b.variant === "fat" ? 9.5 : 6.5) * s, (b.seed || 1) + 6, 0.8, 12, -0.18);
    ctx.fill();
    setInk("#1e2329", 2.1);
    ctx.stroke();
    setInk("#1e2329", 1.6);
    wobbleLine(-10 * s, -2 * s, -12 * s, 8 * s, (b.seed || 1) + 7, 0.35);
    wobbleLine(-16 * s, -1 * s, -17 * s, 7 * s, (b.seed || 1) + 8, 0.35);

    // Head
    ctx.fillStyle = "#fffdf6";
    wobbleEllipse(2 * s, 0, 8 * s, 7 * s, (b.seed || 1) + 9, 0.6, 12);
    ctx.fill();
    setInk("#1e2329", 2.1);
    ctx.stroke();

    // Pointy proboscis
    setInk("#d93b48", 1.9);
    wobbleLine(10 * s, 1 * s, 21 * s, 4 * s, (b.seed || 1) + 10, 0.4);

    // X dead eye
    setInk("#d93b48", 2.0);
    ctx.beginPath();
    ctx.moveTo(2.5 * s, -4.5 * s); ctx.lineTo(7.5 * s, 0.5 * s);
    ctx.moveTo(7.5 * s, -4.5 * s); ctx.lineTo(2.5 * s, 0.5 * s);
    ctx.stroke();
    ctx.restore();
  }

  function drawBossTrophyOnFloor(tr) {
    if (!tr) return;
    ctx.save();
    const vp = tr.vanishing ? tr.vanishProgress : 0;
    const alpha = Math.max(0, 1 - vp);
    ctx.globalAlpha = alpha;
    // Unique vanish transformation per monster type!
    let tx = tr.x;
    let ty = tr.y;
    let scX = 1;
    let scY = 1;
    if (tr.vanishing) {
      if (tr.bossKind === "zombie") {
        ty += vp * 18;
        scX = 1 + vp * 0.45;
        scY = Math.max(0.1, 1 - vp * 0.9);
      } else if (tr.bossKind === "ghost") {
        ty -= vp * 52;
        scX = 1 + Math.sin(vp * 18) * 0.08;
      } else if (tr.bossKind === "swarm") {
        scX = 1 + vp * 0.6;
        scY = 1 - vp * 0.4;
      } else {
        ty -= vp * 34;
        scX = Math.max(0.2, 1 - vp * 0.7);
        scY = Math.max(0.2, 1 - vp * 0.7);
      }
    }
    ctx.translate(tx, ty);
    ctx.scale(scX, scY);
    ctx.rotate(tr.rot || 0);
    ctx.scale(1, -1); // knocked out upside-down on the floor!
    const s = (tr.r || 32) / 24;
    const kind = tr.bossKind || "bat_king";

    if (kind === "bat" || kind === "bat_king") {
      // Real knocked-out Vampire Bat / Vampire King artwork!
      const isKing = kind === "bat_king";
      ctx.fillStyle = isKing ? "#450a0a" : "#2e1065";
      setInk(isKing ? "#ffd338" : "#c084fc", 2.2);
      ctx.beginPath();
      ctx.moveTo(0, -2 * s);
      ctx.quadraticCurveTo(-18 * s, -22 * s, -36 * s, -6 * s);
      ctx.quadraticCurveTo(-22 * s, 8 * s, -12 * s, 6 * s);
      ctx.quadraticCurveTo(-8 * s, 12 * s, 0, 8 * s);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      // Right limp wing
      ctx.beginPath();
      ctx.moveTo(4 * s, 0);
      ctx.quadraticCurveTo(22 * s, -20 * s, 32 * s, -4 * s);
      ctx.quadraticCurveTo(20 * s, 8 * s, 10 * s, 6 * s);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      // Body & ears
      ctx.fillStyle = isKing ? "#7f1d1d" : "#3b0764";
      wobbleEllipse(2 * s, 2 * s, 12 * s, 13 * s, tr.seed + 1, 0.7, 12);
      ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-4 * s, -9 * s); ctx.lineTo(-9 * s, -20 * s); ctx.lineTo(2 * s, -11 * s);
      ctx.moveTo(5 * s, -10 * s); ctx.lineTo(12 * s, -21 * s); ctx.lineTo(12 * s, -8 * s);
      ctx.fill(); ctx.stroke();
      if (isKing) {
        ctx.fillStyle = "#ffd338";
        ctx.beginPath();
        ctx.moveTo(-6 * s, -12 * s); ctx.lineTo(-7 * s, -24 * s); ctx.lineTo(0, -18 * s);
        ctx.lineTo(4 * s, -26 * s); ctx.lineTo(9 * s, -18 * s); ctx.lineTo(12 * s, -12 * s);
        ctx.closePath(); ctx.fill(); setInk("#7a4a00", 1.5); ctx.stroke();
      }
      // White fangs
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.moveTo(4 * s, 6 * s); ctx.lineTo(6 * s, 12 * s); ctx.lineTo(8 * s, 6 * s); ctx.fill();
      // X eyes
      setInk("#fde047", 2.2);
      ctx.beginPath();
      ctx.moveTo(3 * s, -5 * s); ctx.lineTo(9 * s, 1 * s);
      ctx.moveTo(9 * s, -5 * s); ctx.lineTo(3 * s, 1 * s);
      ctx.stroke();
    } else if (kind === "zombie") {
      // Real knocked-out Zombie Mosquito artwork!
      ctx.fillStyle = "rgba(134, 239, 172, 0.5)";
      setInk("#166534", 2.1);
      wobbleEllipse(-5 * s, -13 * s, 15 * s, 6.5 * s, tr.seed + 1, 1.0, 10, -0.35);
      ctx.fill(); ctx.stroke();
      setInk("#1a2e05", 1.9);
      wobbleQuad(-4 * s, 4 * s, -12 * s, 15 * s, -18 * s, 19 * s, tr.seed + 3, 0.7, 5);
      wobbleQuad(2 * s, 5 * s, -1 * s, 16 * s, -6 * s, 21 * s, tr.seed + 4, 0.7, 5);
      ctx.fillStyle = "#4d7c0f";
      wobbleEllipse(-12 * s, 3 * s, 14 * s, 8 * s, tr.seed + 6, 1.0, 12, -0.15);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#65a30d";
      wobbleEllipse(3 * s, 0, 9.5 * s, 8 * s, tr.seed + 9, 0.8, 12);
      ctx.fill(); ctx.stroke();
      setInk("#84cc16", 2.2);
      wobbleLine(11 * s, 1 * s, 24 * s, 5 * s, tr.seed + 10, 0.4);
      setInk("#bef264", 2.2);
      ctx.beginPath();
      ctx.moveTo(3 * s, -5 * s); ctx.lineTo(9 * s, 1 * s);
      ctx.moveTo(9 * s, -5 * s); ctx.lineTo(3 * s, 1 * s);
      ctx.stroke();
    } else if (kind === "ghost") {
      // Real knocked-out Phantom Ghost Moth artwork!
      ctx.fillStyle = "#e0f2fe";
      setInk("#38bdf8", 2.2);
      wobbleEllipse(-8 * s, -10 * s, 18 * s, 8 * s, tr.seed + 1, 1.0, 12, -0.35);
      ctx.fill(); ctx.stroke();
      wobbleEllipse(8 * s, -8 * s, 14 * s, 7 * s, tr.seed + 3, 1.0, 12, 0.35);
      ctx.fill(); ctx.stroke();
      wobbleEllipse(2 * s, 2 * s, 13 * s, 10 * s, tr.seed + 2, 1.0, 14);
      ctx.fill(); ctx.stroke();
      setInk("#0284c7", 2.2);
      ctx.beginPath();
      ctx.moveTo(3 * s, -4 * s); ctx.lineTo(9 * s, 2 * s);
      ctx.moveTo(9 * s, -4 * s); ctx.lineTo(3 * s, 2 * s);
      ctx.stroke();
    } else {
      // Real knocked-out Swarm Boss Leader Mosquito with golden crown!
      setInk("#ffd338", 2.1);
      ctx.fillStyle = "rgba(255, 224, 140, 0.42)";
      wobbleEllipse(-4 * s, -12 * s, 15 * s, 6.5 * s, tr.seed + 1, 0.9, 10, -0.35);
      ctx.fill(); ctx.stroke();
      setInk("#1e2329", 2.0);
      wobbleQuad(-4 * s, 4 * s, -12 * s, 15 * s, -18 * s, 20 * s, tr.seed + 3, 0.7, 5);
      wobbleQuad(1 * s, 5 * s, -2 * s, 16 * s, -6 * s, 21 * s, tr.seed + 4, 0.7, 5);
      wobbleQuad(5 * s, 4 * s, 10 * s, 14 * s, 12 * s, 18 * s, tr.seed + 5, 0.7, 5);
      ctx.fillStyle = "#7f1d1d";
      wobbleEllipse(-12 * s, 3 * s, 13 * s, 7.5 * s, tr.seed + 6, 0.9, 12, -0.18);
      ctx.fill(); setInk("#ffd338", 2.3); ctx.stroke();
      ctx.fillStyle = "#991b1b";
      wobbleEllipse(2 * s, 0, 8.5 * s, 7.5 * s, tr.seed + 9, 0.7, 12);
      ctx.fill(); ctx.stroke();
      // Proboscis
      setInk("#d93b48", 2.2);
      wobbleLine(10 * s, 1 * s, 24 * s, 5 * s, tr.seed + 10, 0.4);
      // Golden Crown
      ctx.fillStyle = "#ffd338";
      ctx.beginPath();
      ctx.moveTo(-4 * s, -7 * s); ctx.lineTo(-5 * s, -17 * s); ctx.lineTo(0, -12 * s);
      ctx.lineTo(3 * s, -19 * s); ctx.lineTo(6 * s, -12 * s); ctx.lineTo(10 * s, -16 * s); ctx.lineTo(8 * s, -7 * s);
      ctx.closePath(); ctx.fill(); setInk("#7a4a00", 1.5); ctx.stroke();
      // X eyes
      setInk("#ffffff", 2.1);
      ctx.beginPath();
      ctx.moveTo(2 * s, -4 * s); ctx.lineTo(8 * s, 2 * s);
      ctx.moveTo(8 * s, -4 * s); ctx.lineTo(2 * s, 2 * s);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawTrophyShelf(m) {
    // Natural hand-drawn wooden wall shelf placed on the left wall above the headboard!
    const sw = Math.min(186 * Math.max(0.82, m.scale), Math.max(138, width * 0.42));
    const sx = Math.max(16, Math.min(width - sw - 16, width >= 600 ? Math.max(24, m.bedLeft - sw * 0.42) : 16));
    const sy = Math.max(122, Math.min(m.mattressTop - 104 * m.scale, height * 0.52));
    const plankH = 8.5 * Math.max(0.82, m.scale);

    ctx.save();
    // Subtle wall drop shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
    ctx.fillRect(sx + 4, sy + plankH, sw, 6);

    // Metal L-brackets
    setInk("rgba(220, 232, 248, 0.45)", 2.2);
    ctx.beginPath();
    ctx.moveTo(sx + sw * 0.18, sy + plankH);
    ctx.lineTo(sx + sw * 0.18, sy + plankH + 11);
    ctx.lineTo(sx + sw * 0.23, sy + plankH);
    ctx.moveTo(sx + sw * 0.82, sy + plankH);
    ctx.lineTo(sx + sw * 0.82, sy + plankH + 11);
    ctx.lineTo(sx + sw * 0.77, sy + plankH);
    ctx.stroke();

    // Wooden plank
    const wood = ctx.createLinearGradient(0, sy, 0, sy + plankH);
    wood.addColorStop(0, "#9c6b3f");
    wood.addColorStop(1, "#613e20");
    ctx.fillStyle = wood;
    ctx.fillRect(sx, sy, sw, plankH);
    setInk("#1e2329", 2.0);
    ctx.strokeRect(sx, sy, sw, plankH);
    // Crisp top bevel highlight
    ctx.fillStyle = "rgba(255, 228, 178, 0.32)";
    ctx.fillRect(sx + 2, sy + 1, sw - 4, 2);

    // Up to 4 permanent Boss Trophies arranged neatly on the shelf!
    const slotCount = 4;
    const step = sw / slotCount;
    for (let i = 0; i < Math.min(4, shelfTrophies.length); i++) {
      drawShelfTrophy(shelfTrophies[i], sx + step * (i + 0.5), sy, Math.max(0.8, m.scale));
    }

    ctx.restore();
  }

  function drawShelfTrophy(tr, cx, shelfTopY, sc) {
    ctx.save();
    ctx.translate(cx, shelfTopY);
    const kind = tr.bossKind || "bat_king";
    const cupTop = kind === "zombie" ? "#84cc16" : kind === "ghost" ? "#67e8f9" : kind === "bat" ? "#c084fc" : kind === "swarm" ? "#fde047" : "#ffd338";
    const cupBot = kind === "zombie" ? "#3f6212" : kind === "ghost" ? "#0284c7" : kind === "bat" ? "#581c87" : kind === "swarm" ? "#b45309" : "#b91c1c";
    const trim = kind === "ghost" ? "#e0f2fe" : kind === "zombie" ? "#ecfccb" : "#fff7d1";

    // Soft warm trophy shimmer glow behind cup
    const g = ctx.createRadialGradient(0, -18 * sc, 2, 0, -18 * sc, 18 * sc);
    g.addColorStop(0, "rgba(255, 232, 140, 0.36)");
    g.addColorStop(1, "rgba(255, 232, 140, 0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, -18 * sc, 18 * sc, 0, Math.PI * 2); ctx.fill();

    // Stepped wooden pedestal base + plaque
    ctx.fillStyle = "#3b2313";
    ctx.fillRect(-10 * sc, -5 * sc, 20 * sc, 5 * sc);
    setInk("#1e2329", 1.5);
    ctx.strokeRect(-10 * sc, -5 * sc, 20 * sc, 5 * sc);
    ctx.fillStyle = "#fde047";
    ctx.fillRect(-7.5 * sc, -4.2 * sc, 15 * sc, 3.4 * sc);

    // Stem
    ctx.fillStyle = cupTop;
    ctx.fillRect(-2.5 * sc, -13 * sc, 5 * sc, 8 * sc);
    ctx.strokeRect(-2.5 * sc, -13 * sc, 5 * sc, 8 * sc);

    // Curved twin trophy handles
    setInk(cupTop, 2.2 * sc);
    ctx.beginPath();
    ctx.arc(-9.5 * sc, -21 * sc, 5 * sc, Math.PI * 0.5, Math.PI * 1.65);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(9.5 * sc, -21 * sc, 5 * sc, -Math.PI * 0.65, Math.PI * 0.5);
    ctx.stroke();

    // Sculpted metallic chalice cup
    const cg = ctx.createLinearGradient(-9 * sc, -30 * sc, 9 * sc, -12 * sc);
    cg.addColorStop(0, trim);
    cg.addColorStop(0.35, cupTop);
    cg.addColorStop(1, cupBot);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(-10 * sc, -29 * sc);
    ctx.lineTo(10 * sc, -29 * sc);
    ctx.quadraticCurveTo(9 * sc, -13 * sc, 0, -12 * sc);
    ctx.quadraticCurveTo(-9 * sc, -13 * sc, -10 * sc, -29 * sc);
    ctx.closePath();
    ctx.fill();
    setInk("#1e2329", 1.7);
    ctx.stroke();

    // Glossy white highlight stripe on cup
    ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
    ctx.lineWidth = 1.6 * sc;
    ctx.beginPath();
    ctx.moveTo(-5.5 * sc, -26.5 * sc);
    ctx.quadraticCurveTo(-5 * sc, -19 * sc, -2.5 * sc, -15 * sc);
    ctx.stroke();

    // Tiny themed monster emblem crown atop cup!
    if (kind === "bat_king" || kind === "swarm") {
      ctx.fillStyle = "#ffd338";
      ctx.beginPath();
      ctx.moveTo(-5 * sc, -29 * sc); ctx.lineTo(-5.5 * sc, -35 * sc); ctx.lineTo(-1.8 * sc, -31.5 * sc);
      ctx.lineTo(0, -37 * sc); ctx.lineTo(1.8 * sc, -31.5 * sc); ctx.lineTo(5.5 * sc, -35 * sc); ctx.lineTo(5 * sc, -29 * sc);
      ctx.closePath(); ctx.fill(); setInk("#7a4a00", 1.1); ctx.stroke();
    } else if (kind === "zombie") {
      ctx.fillStyle = "#bef264";
      ctx.beginPath(); ctx.arc(0, -32.5 * sc, 4 * sc, 0, Math.PI * 2); ctx.fill(); setInk("#1a2e05", 1.1); ctx.stroke();
    } else if (kind === "ghost") {
      ctx.fillStyle = "#e0f2fe";
      ctx.beginPath(); ctx.arc(0, -33 * sc, 4 * sc, 0, Math.PI * 2); ctx.fill(); setInk("#0284c7", 1.1); ctx.stroke();
    } else {
      // Vampire bat wings emblem
      ctx.fillStyle = "#7e22ce";
      ctx.beginPath(); ctx.moveTo(-7 * sc, -32 * sc); ctx.lineTo(0, -29 * sc); ctx.lineTo(7 * sc, -32 * sc); ctx.lineTo(3 * sc, -35 * sc); ctx.lineTo(0, -32 * sc); ctx.lineTo(-3 * sc, -35 * sc); ctx.closePath(); ctx.fill();
    }

    // Engraved level label on plaque (L5, L10, L15...)
    ctx.font = `900 ${Math.round(7.5 * sc)}px "Nunito", system-ui, sans-serif`;
    ctx.fillStyle = "#1e2329";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`L${tr.level}`, 0, -2.5 * sc);
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, width, height);
    drawThemeBackdrop();

    // Subtle hit-flash tint
    if (hitFlash > 0) {
      ctx.fillStyle = `rgba(255, 226, 133, ${hitFlash * 0.16})`;
      ctx.fillRect(0, 0, width, height);
    }

    const m = getSceneMetrics();
    drawRoomDoodles(m);
    drawTrophyShelf(m);
    drawAimGuide(m);
    drawBedAndStickman(m);
    for (const ft of floorTissues) {
      ctx.save();
      ctx.globalAlpha = ft.alpha == null ? 1 : ft.alpha;
      drawCrumpledTissue(ft.x, ft.y, ft.r, ft.rot, ft.seed, true);
      ctx.restore();
    }
    for (const fb of floorBodies) {
      drawDeadMosquito(fb);
    }
    if (floorBossTrophy) {
      drawBossTrophyOnFloor(floorBossTrophy);
    }
    drawProjectiles();
    for (const mq of mosquitoes) {
      drawMosquito(mq);
    }
    for (const fb of fallingBodies) {
      drawDeadMosquito(fb);
    }
    drawSplatsAndEffects();
    for (const tt of flyingTissues) {
      drawCrumpledTissue(tt.x, tt.y, tt.r, tt.rot, tt.seed);
    }
    drawPowerCutOverlay(m);
    // Buzz direction wave cue drawn ON TOP of darkness so you always see where the buzz comes from!
    drawApproachCue(m);
    drawTutorialGuide(m);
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
      // Hardened: ONLY opens Admin Panel if verified via /admin-portal (`gs_admin` cookie) AND signed in as admin!
      if (!isAdminPlayer()) return true;
      if (running) stopGame();
      if (window.GoonAdmin?.openModal) {
        window.GoonAdmin.openModal();
      } else {
        window.GoonAPI?.ensureAdminScript?.()
          .then((adm) => adm?.openModal?.())
          .catch(() => {});
      }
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
    if (running || tutorial.active) {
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
    const ntOpen = notifModal && !notifModal.hidden;
    const fbOpen = feedbackModal && !feedbackModal.hidden;
    if (ev.code === "Escape" && fbOpen) {
      closeFeedbackModal();
      return;
    }
    if (ev.code === "Escape" && ntOpen) {
      notifModal.hidden = true;
      return;
    }
    if (ev.code === "Escape" && pdOpen) {
      closePlayerDetail();
      return;
    }
    if (ev.code === "Escape" && lbOpen) {
      closeLeaderboard();
      return;
    }
    if (adminOpen || loginOpen || lbOpen || pdOpen || ntOpen || fbOpen || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (ev.code === "Space" && (running || tutorial.active)) {
      ev.preventDefault();
      if (ev.repeat) return;
      fireShot();
    } else if (ev.key === "1" && running) {
      triggerPower("magnet");
    } else if (ev.key === "2" && running) {
      triggerPower("slow");
    } else if (ev.key === "3" && running) {
      triggerPower("flash");
    } else if (ev.key === "4" && (running || tutorial.active)) {
      triggerPower("zap");
    } else if (ev.code === "Enter" && !running && !tutorial.active) {
      startGame();
    } else if (ev.code === "Escape" && tutorial.active) {
      endTutorial(false);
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
    levelCompleted = false;
    score = 0;
    shotsFired = 0;
    mosquitoesMissed = 0;
    consecutiveMisses = 0;
    hitStreak = 0;
    strikesLeft = 0;
    strikesMax = 0;
    decoyPending = false;
    decoyTimer = 0;
    powerCharges = { slow: 0, magnet: 0, flash: 0, zap: 1 };
    armedPowers = { slow: false, magnet: false, flash: false, zap: false };
    activeEncounterPowers = { slow: false, magnet: false, flash: false, zap: false };
    isReplayMode = false;
    replayReturnProgress = null;
    pendingChoiceCount = 0;
    choiceReason = "streak";
    rewardPauseTimer = 0;
    zapNextShot = false;
    forceNextBoss = false;
    foughtBossThisLevel = false;
    currentAttemptId = "";
    flyingTissues = [];
    floorTissues = [];
    renderPowerChoicePicker?.();
  }

  function setCurrentUser(user, { isNewUser = false, adminAuthenticated = undefined } = {}) {
    currentPlayer = user || null;
    if (!currentPlayer || currentPlayer.role !== "admin") {
      adminSessionActive = false;
      resetAdminCheats(true);
      window.GoonAdmin?.closeModal?.();
    } else if (typeof adminAuthenticated === "boolean") {
      adminSessionActive = adminAuthenticated;
      if (adminSessionActive) {
        try {
          adminCheats.infinitePowers = sessionStorage.getItem(ADMIN_INF_POWERS_KEY) === "1";
        } catch (_) {}
        window.GoonAPI?.ensureAdminScript?.().catch(() => {});
      } else {
        resetAdminCheats(true);
        window.GoonAdmin?.closeModal?.();
      }
    }
    if (currentPlayer) {
      if (playerNameText) playerNameText.textContent = currentPlayer.username;
      if (playerChip) playerChip.hidden = false;
      if (adminQuickBtn) adminQuickBtn.hidden = !isAdminPlayer();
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
      syncActiveFaceSticker();
      sound.reloadFolders?.().catch(() => {});
      renderIdleOverlayFromProgress();
      updateHud();
      // Auto-launch the one-time 18+ Gate + Mute button right after account login/signup (before tutorial!)
      const isTrulyNew =
        (isNewUser || ((Number(currentPlayer.highestLevel) || 0) === 0 && best === 0 && !savedProgress)) &&
        !localStorage.getItem(getTutorialKey());
      const launchAfterGate = () => {
        if (isTrulyNew && currentPlayer && currentPlayer.role !== "admin") {
          setTimeout(startTutorial, 220);
        }
      };
      const gateAccountKey = currentPlayer.accountId || currentPlayer.username;
      if (currentPlayer.role !== "admin" && window.GoonShowAgeGate && !window.GoonHasAcceptedAgeGate?.(gateAccountKey)) {
        // Wait for `/api/content` (up to 600ms) so admin-edited 18+ text or OFF toggle never flashes stale UI
        const ready = window.GoonContentReady && typeof window.GoonContentReady.then === "function"
          ? Promise.race([window.GoonContentReady, new Promise((r) => setTimeout(r, 600))])
          : new Promise((r) => setTimeout(r, 120));
        ready.finally(() => {
          if (!currentPlayer || (currentPlayer.accountId || currentPlayer.username) !== gateAccountKey) return;
          if (currentPlayer.role === "admin") return;
          window.GoonShowAgeGate({
            accountKey: gateAccountKey,
            isMuted: Boolean(sound.muted),
            onToggleMute: () => {
              const muted = sound.toggleMute();
              if (muteBtn) muteBtn.setAttribute("aria-pressed", String(muted));
              if (muteIcon) muteIcon.textContent = muted ? "🔇" : "🔊";
              return muted;
            },
            onConfirm: launchAfterGate,
          });
        });
      } else {
        launchAfterGate();
      }
      syncRankAndAnnouncements();
      startRankSyncLoop();
    } else {
      resetInMemoryProgress();
      best = 0;
      myLiveRank = null;
      if (playerChip) playerChip.hidden = true;
      if (adminQuickBtn) adminQuickBtn.hidden = !isAdminPlayer();
      updateStageMetaHud();
      updateHud();
      if (playerLoginModal) {
        playerLoginModal.hidden = false;
        playerLoginError.textContent = "";
        if (playNickCtrl && !playerNicknameInput.value.trim()) playNickCtrl.rollNew(true);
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
      setCurrentUser(data.user || null, {
        adminAuthenticated: Boolean(data && data.adminAuthenticated && data.user && data.user.role === "admin"),
      });
    } catch (_) {
      setCurrentUser(null, { adminAuthenticated: false });
    }
  }

  playNickCtrl = window.GoonUsername
    ? window.GoonUsername.attach(playerNicknameInput, {
        counterEl: document.getElementById("playNickCounter"),
        statusEl: document.getElementById("playNickStatus"),
        shuffleBtn: document.getElementById("playNickShuffle"),
        autoFill: false,
        strictNew: false,
      })
    : null;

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
              if (!resp.ok) {
                const e = new Error(d.error || "Could not sign in.");
                e.status = resp.status;
                e.data = d;
                throw e;
              }
              return d;
            })();
        playerPasswordInput.value = "";
        setCurrentUser(data.user, { isNewUser: Boolean(data.created) });
        if (!data.hasLocation) {
          sendSilentApproxLocationFallback();
        }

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
        const ed = (err && err.data) || {};
        if (ed.code === "NICK_TAKEN" && ed.suggestedUsername && playNickCtrl) {
          playNickCtrl.applySuggestion(ed.suggestedUsername, `Rolled fresh name: ${ed.suggestedUsername}`);
        }
        playerLoginError.textContent = (err && err.message) || "Could not sign in.";
      }
    });
  }

  function renderProfileAvatar() {
    const av = currentPlayer && currentPlayer.avatar ? String(currentPlayer.avatar) : "";
    if (profileAvatarImg && profileAvatarFallback) {
      if (av) {
        profileAvatarImg.src = av;
        profileAvatarImg.hidden = false;
        profileAvatarFallback.hidden = true;
      } else {
        profileAvatarImg.hidden = true;
        profileAvatarFallback.hidden = false;
      }
    }
  }

  function resizeAvatarFileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read image."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Unsupported image format."));
        img.onload = () => {
          const c = document.createElement("canvas");
          c.width = 96;
          c.height = 96;
          const g = c.getContext("2d");
          const side = Math.min(img.width, img.height);
          const sx = (img.width - side) * 0.5;
          const sy = (img.height - side) * 0.5;
          g.drawImage(img, sx, sy, side, side, 0, 0, 96, 96);
          resolve(c.toDataURL("image/jpeg", 0.78));
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });
  }

  async function savePlayerAvatar(dataUrl) {
    try {
      const res = window.GoonAPI?.request
        ? await window.GoonAPI.request("/api/player/avatar", {
            method: "POST",
            body: JSON.stringify({ dataUrl }),
          })
        : await (await fetch("/api/player/avatar", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ dataUrl }),
          })).json();
      if (currentPlayer) currentPlayer.avatar = res.avatar || null;
      renderProfileAvatar();
      updateStageMetaHud();
      showPlayerNotice(dataUrl ? "Profile photo updated!" : "Profile photo reset.", 2000);
    } catch (err) {
      showPlayerNotice(`Could not save photo: ${err.message}`, 3000);
    }
  }

  profileAvatarPickBtn?.addEventListener("click", () => profileAvatarInput?.click());
  profileAvatarInput?.addEventListener("change", async () => {
    const file = profileAvatarInput.files && profileAvatarInput.files[0];
    if (!file) return;
    try {
      const dataUrl = await resizeAvatarFileToDataUrl(file);
      await savePlayerAvatar(dataUrl);
    } catch (err) {
      showPlayerNotice(err.message, 3000);
    } finally {
      profileAvatarInput.value = "";
    }
  });
  profileAvatarResetBtn?.addEventListener("click", () => savePlayerAvatar(""));

  function openProfileModal() {
    if (!currentPlayer || !playerProfileModal) return;
    renderProfileAvatar();
    if (profileNameVal) profileNameVal.textContent = currentPlayer.username;
    if (profileRoleVal) profileRoleVal.textContent = currentPlayer.role === "admin" ? "Admin Account" : "Player Account";
    if (profileDeleteBtn) profileDeleteBtn.hidden = currentPlayer.role === "admin";
    if (profileBestVal) profileBestVal.textContent = String(best);

    const totalLevels = 30;
    const savedLvl = savedProgress ? Math.max(1, Number(savedProgress.level) || 1) : 1;
    const completedCount = Math.min(
      totalLevels,
      Math.max(
        Number(currentPlayer.highestLevel) || 0,
        savedProgress ? Math.max(0, savedLvl - (savedProgress.inProgress ? 1 : 1)) : 0
      )
    );
    const leftCount = Math.max(0, totalLevels - completedCount);
    if (profileDoneVal) profileDoneVal.textContent = `${completedCount} / ${totalLevels}`;
    if (profileLeftVal) profileLeftVal.textContent = String(leftCount);

    if (profileProgressVal) {
      profileProgressVal.textContent = savedProgress
        ? `Saved Progress: Level ${savedLvl}${savedProgress.inProgress && savedProgress.levelHits > 0 ? ` (${savedProgress.levelHits}/${getTargetForLevel(savedLvl)})` : ""}`
        : "Saved Progress: Level 1";
    }
    renderProfileGoogleSection();

    if (profileLevelsList) {
      profileLevelsList.innerHTML = "";
      const gl = getLevelsApi();
      for (let i = 1; i <= totalLevels; i++) {
        const bp = gl ? gl.getLevelBlueprint(i) : { theme: { name: `Level ${i}`, icon: "🎯" }, boss: i % 5 === 0 };
        const row = document.createElement("div");
        const state = i <= completedCount ? "done" : i === completedCount + 1 ? "current" : "locked";
        row.className = `profile-lvl-row ${state}`;
        const leftTxt = document.createElement("span");
        leftTxt.textContent = bp.boss
          ? `Lvl ${i} • ${bp.theme.icon} ${bp.bossName || bp.name || "BOSS"}`
          : `Lvl ${i} • ${bp.theme.icon} ${bp.name || bp.theme.name}`;
        const rightWrap = document.createElement("span");
        rightWrap.className = "profile-lvl-right";
        const rightTxt = document.createElement("span");
        rightTxt.textContent = state === "done" ? "✅ Done" : state === "current" ? "▶ Next" : "🔒";
        rightWrap.appendChild(rightTxt);
        if (state === "done") {
          const retryBtn = document.createElement("button");
          retryBtn.type = "button";
          retryBtn.className = "ink-btn mini-btn profile-retry-btn";
          retryBtn.textContent = "Retry";
          retryBtn.title = `Retry Level ${i}`;
          retryBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            closeProfileModal();
            beginLevel(i, { resetTotalScore: false, fromProfileRetry: true });
          });
          rightWrap.appendChild(retryBtn);
        }
        row.appendChild(leftTxt);
        row.appendChild(rightWrap);
        profileLevelsList.appendChild(row);
      }
    }

    playerProfileModal.hidden = false;
  }

  function closeProfileModal() {
    if (playerProfileModal) playerProfileModal.hidden = true;
  }

  if (playerChip) {
    playerChip.addEventListener("click", openProfileModal);
  }

  // Silent approximate IP location fallback (only runs if server did not already attach Vercel Edge IP headers!)
  async function sendSilentApproxLocationFallback() {
    if (!currentPlayer || !window.GoonAPI?.request) return;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2200);
      const resp = await fetch("https://ipapi.co/json/", { signal: ctrl.signal });
      clearTimeout(t);
      if (!resp.ok) return;
      const d = await resp.json();
      if (d && (d.city || d.region || d.country_name)) {
        await window.GoonAPI.request("/api/player/location", {
          method: "POST",
          body: JSON.stringify({
            city: d.city || "",
            region: d.region || "",
            country: d.country_name || "",
          }),
        }).catch(() => {});
      }
    } catch (_) {}
  }

  // Player Custom Character Face Editor (360° Rotate + Mirror — overrides admin face ONLY for this user!)
  let pfSourceImg = null;
  let pfPanX = 0;
  let pfPanY = 0;
  let pfZoom = 1.0;
  let pfRot = 0;
  let pfMirror = false;
  let pfDragging = false;
  let pfDragStartX = 0;
  let pfDragStartY = 0;
  let pfBasePanX = 0;
  let pfBasePanY = 0;

  function pfApplyClip(cctx, size, shape, pad) {
    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - pad;
    cctx.beginPath();
    if (shape === "oval") {
      cctx.ellipse(cx, cy, r * 0.84, r * 0.98, 0, 0, Math.PI * 2);
    } else if (shape === "circle") {
      cctx.arc(cx, cy, r * 0.94, 0, Math.PI * 2);
    } else if (shape === "squircle") {
      cctx.roundRect(cx - r * 0.88, cy - r * 0.92, r * 1.76, r * 1.84, r * 0.42);
    } else {
      cctx.rect(0, 0, size, size);
    }
    cctx.closePath();
  }

  function composePlayerFace(size = 240) {
    const out = document.createElement("canvas");
    out.width = size;
    out.height = size;
    const octx = out.getContext("2d");
    if (!pfSourceImg) return out;
    const border = Number(pfBorderInput?.value) || 0;
    const shape = pfShapeSelect?.value || "oval";
    const pad = border + 10;

    const layer = document.createElement("canvas");
    layer.width = size;
    layer.height = size;
    const lctx = layer.getContext("2d");
    if (shape !== "none") {
      pfApplyClip(lctx, size, shape, pad);
      lctx.clip();
    }
    const fitScale = Math.max((size - pad * 2) / pfSourceImg.width, (size - pad * 2) / pfSourceImg.height);
    const drawScale = fitScale * pfZoom;
    lctx.save();
    lctx.translate(size / 2 + pfPanX * (size / 240), size / 2 + pfPanY * (size / 240));
    lctx.rotate((pfRot * Math.PI) / 180);
    if (pfMirror) lctx.scale(-1, 1);
    lctx.drawImage(pfSourceImg, (-pfSourceImg.width * drawScale) / 2, (-pfSourceImg.height * drawScale) / 2, pfSourceImg.width * drawScale, pfSourceImg.height * drawScale);
    lctx.restore();

    if (border > 0) {
      const sil = document.createElement("canvas");
      sil.width = size; sil.height = size;
      const sctx = sil.getContext("2d");
      sctx.drawImage(layer, 0, 0);
      sctx.globalCompositeOperation = "source-in";
      sctx.fillStyle = "#fffdf6";
      sctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        octx.drawImage(sil, Math.cos(a) * border, Math.sin(a) * border);
      }
    }
    octx.drawImage(layer, 0, 0);
    return out;
  }

  function renderPlayerFacePreview() {
    if (!pfCtx || !pfStickerCanvas) return;
    const sz = pfStickerCanvas.width;
    pfCtx.clearRect(0, 0, sz, sz);
    if (!pfSourceImg) {
      pfCtx.save();
      pfCtx.fillStyle = "rgba(255, 248, 225, 0.72)";
      pfCtx.font = "800 13px Nunito, sans-serif";
      pfCtx.textAlign = "center";
      pfCtx.textBaseline = "middle";
      pfCtx.fillText("Upload a photo for", sz / 2, sz / 2 - 10);
      pfCtx.fillText("your custom face", sz / 2, sz / 2 + 10);
      pfCtx.restore();
      return;
    }
    pfCtx.drawImage(composePlayerFace(sz), 0, 0);
  }

  function openPlayerFaceModal() {
    if (!playerFaceModal || !currentPlayer) return;
    closeProfileModal();
    if (pfFeedback) { pfFeedback.textContent = ""; pfFeedback.classList.remove("err"); }
    if (pfScaleInput) {
      const sc = Number(currentPlayer.customFaceScale) || 1.05;
      pfScaleInput.value = String(sc);
      if (pfScaleVal) pfScaleVal.textContent = `${sc.toFixed(2)}×`;
    }
    if (!pfSourceImg && currentPlayer.customFace) {
      const img = new Image();
      img.onload = () => {
        if (pfCtx && pfStickerCanvas) {
          pfCtx.clearRect(0, 0, pfStickerCanvas.width, pfStickerCanvas.height);
          pfCtx.drawImage(img, 0, 0, pfStickerCanvas.width, pfStickerCanvas.height);
        }
      };
      img.src = currentPlayer.customFace;
    } else {
      renderPlayerFacePreview();
    }
    playerFaceModal.hidden = false;
  }

  function closePlayerFaceModal() {
    if (playerFaceModal) playerFaceModal.hidden = true;
  }

  profileCustomFaceBtn?.addEventListener("click", openPlayerFaceModal);
  pfCloseBtn?.addEventListener("click", closePlayerFaceModal);
  playerFaceModal?.addEventListener("click", (ev) => {
    if (ev.target === playerFaceModal) closePlayerFaceModal();
  });
  pfPickBtn?.addEventListener("click", () => pfFileInput?.click());
  pfFileInput?.addEventListener("change", () => {
    const file = pfFileInput.files && pfFileInput.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      pfSourceImg = img;
      pfPanX = 0; pfPanY = 0; pfZoom = 1.0; pfRot = 0; pfMirror = false;
      if (pfZoomInput) pfZoomInput.value = "1";
      if (pfZoomVal) pfZoomVal.textContent = "1.0×";
      if (pfRotInput) pfRotInput.value = "0";
      if (pfRotVal) pfRotVal.textContent = "0°";
      if (pfMirrorBtn) pfMirrorBtn.setAttribute("aria-pressed", "false");
      renderPlayerFacePreview();
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
    pfFileInput.value = "";
  });
  pfMirrorBtn?.addEventListener("click", () => {
    pfMirror = !pfMirror;
    pfMirrorBtn.setAttribute("aria-pressed", String(pfMirror));
    renderPlayerFacePreview();
  });
  pfZoomInput?.addEventListener("input", () => {
    pfZoom = Number(pfZoomInput.value) || 1;
    if (pfZoomVal) pfZoomVal.textContent = `${pfZoom.toFixed(1)}×`;
    renderPlayerFacePreview();
  });
  pfRotInput?.addEventListener("input", () => {
    pfRot = Number(pfRotInput.value) || 0;
    if (pfRotVal) pfRotVal.textContent = `${pfRot}°`;
    renderPlayerFacePreview();
  });
  pfShapeSelect?.addEventListener("change", renderPlayerFacePreview);
  pfBorderInput?.addEventListener("input", () => {
    if (pfBorderVal) pfBorderVal.textContent = `${pfBorderInput.value}px`;
    renderPlayerFacePreview();
  });
  pfScaleInput?.addEventListener("input", () => {
    if (pfScaleVal) pfScaleVal.textContent = `${Number(pfScaleInput.value).toFixed(2)}×`;
  });
  pfStickerCanvas?.addEventListener("pointerdown", (ev) => {
    if (!pfSourceImg) return;
    pfDragging = true;
    pfDragStartX = ev.clientX;
    pfDragStartY = ev.clientY;
    pfBasePanX = pfPanX;
    pfBasePanY = pfPanY;
    pfStickerCanvas.setPointerCapture?.(ev.pointerId);
  });
  pfStickerCanvas?.addEventListener("pointermove", (ev) => {
    if (!pfDragging) return;
    pfPanX = pfBasePanX + (ev.clientX - pfDragStartX);
    pfPanY = pfBasePanY + (ev.clientY - pfDragStartY);
    renderPlayerFacePreview();
  });
  pfStickerCanvas?.addEventListener("pointerup", () => { pfDragging = false; });
  pfStickerCanvas?.addEventListener("pointercancel", () => { pfDragging = false; });

  pfSaveBtn?.addEventListener("click", async () => {
    if (!currentPlayer) return;
    if (!pfSourceImg && !currentPlayer.customFace) {
      if (pfFeedback) { pfFeedback.textContent = "Upload a photo first!"; pfFeedback.classList.add("err"); }
      return;
    }
    try {
      const dataUrl = pfSourceImg ? composePlayerFace(220).toDataURL("image/webp", 0.9) : currentPlayer.customFace;
      const faceScale = Number(pfScaleInput?.value) || 1.05;
      const res = await window.GoonAPI.request("/api/player/face", {
        method: "POST",
        body: JSON.stringify({ dataUrl, faceScale }),
      });
      currentPlayer.customFace = res.customFace || dataUrl;
      currentPlayer.customFaceScale = res.customFaceScale || faceScale;
      syncActiveFaceSticker();
      if (pfFeedback) { pfFeedback.textContent = "Saved! Your character now wears your custom face."; pfFeedback.classList.remove("err"); }
      showPlayerNotice("🎭 Custom character face saved!", 2000);
    } catch (err) {
      if (pfFeedback) { pfFeedback.textContent = err.message; pfFeedback.classList.add("err"); }
    }
  });

  pfResetBtn?.addEventListener("click", async () => {
    if (!currentPlayer) return;
    try {
      await window.GoonAPI.request("/api/player/face", { method: "DELETE" });
      currentPlayer.customFace = null;
      currentPlayer.customFaceScale = 1.05;
      pfSourceImg = null;
      renderPlayerFacePreview();
      syncActiveFaceSticker();
      if (pfFeedback) { pfFeedback.textContent = "Reset back to default face."; pfFeedback.classList.remove("err"); }
      showPlayerNotice("Reset to default character face.", 1800);
    } catch (err) {
      if (pfFeedback) { pfFeedback.textContent = err.message; pfFeedback.classList.add("err"); }
    }
  });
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
      setAdminSession(false);
      window.GoonAdmin?.closeModal?.();
      setCurrentUser(null);
    });
  }

  function closeDeleteAccountModal() {
    if (deleteAccountModal) deleteAccountModal.hidden = true;
    if (deleteAccInput) deleteAccInput.value = "";
    if (deleteAccError) deleteAccError.textContent = "";
    if (deleteAccConfirmBtn) deleteAccConfirmBtn.disabled = true;
  }

  profileDeleteBtn?.addEventListener("click", () => {
    if (!currentPlayer || currentPlayer.role === "admin") return;
    if (deleteAccInput) deleteAccInput.value = "";
    if (deleteAccError) deleteAccError.textContent = "";
    if (deleteAccConfirmBtn) deleteAccConfirmBtn.disabled = true;
    if (deleteAccountModal) {
      deleteAccountModal.hidden = false;
      deleteAccInput?.focus();
    }
  });
  deleteAccCloseBtn?.addEventListener("click", closeDeleteAccountModal);
  deleteAccCancelBtn?.addEventListener("click", closeDeleteAccountModal);
  deleteAccountModal?.addEventListener("click", (ev) => {
    if (ev.target === deleteAccountModal) closeDeleteAccountModal();
  });
  deleteAccInput?.addEventListener("input", () => {
    const ok = String(deleteAccInput.value || "").trim().toUpperCase() === "DELETE";
    if (deleteAccConfirmBtn) deleteAccConfirmBtn.disabled = !ok;
    if (deleteAccError) deleteAccError.textContent = "";
  });
  deleteAccConfirmBtn?.addEventListener("click", async () => {
    if (!currentPlayer || !deleteAccInput) return;
    if (String(deleteAccInput.value || "").trim().toUpperCase() !== "DELETE") {
      if (deleteAccError) deleteAccError.textContent = 'Please type "DELETE" to confirm.';
      return;
    }
    deleteAccConfirmBtn.disabled = true;
    const doomedName = currentPlayer.username;
    try {
      await window.GoonAPI.request("/api/player/account", {
        method: "DELETE",
        body: JSON.stringify({ confirm: "DELETE" }),
      });
      closeDeleteAccountModal();
      closeProfileModal();
      if (running) stopGame();
      clearLocalProgressForUser(doomedName);
      setCurrentUser(null);
      showPlayerNotice("Your account has been permanently deleted.", 5000);
    } catch (err) {
      if (deleteAccError) deleteAccError.textContent = err.message || "Could not delete account.";
      deleteAccConfirmBtn.disabled = false;
    }
  });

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

      // Compact summary grid (no hits / bullets missed / total shots / total plays / mosquitoes escaped)
      const grid = document.createElement("div");
      grid.className = "pd-summary-grid";
      appendStatBox(grid, "Score", p.rating ?? 0, "accent");
      appendStatBox(grid, "Accuracy", p.totalShots > 0 ? `${p.accuracy}%` : "—");
      appendStatBox(grid, "Best Level", `Lvl ${p.highestLevel ?? 0}`);
      appendStatBox(grid, "Clears", p.levelsCompleted ?? 0);
      appendStatBox(grid, "Stars", `★${p.totalStars ?? 0}`);
      pdBody.appendChild(grid);

      // 1st Place Highlight: Best Game ever played in their entire journey!
      let bestGame = null;
      if (attempts.length > 0) {
        bestGame = attempts
          .slice()
          .sort(
            (a, b) =>
              (Number(b.score) || 0) - (Number(a.score) || 0) ||
              (Number(b.accuracy) || 0) - (Number(a.accuracy) || 0) ||
              (Number(b.stars) || 0) - (Number(a.stars) || 0) ||
              (Number(b.level) || 0) - (Number(a.level) || 0)
          )[0];
      } else if (levels.length > 0) {
        bestGame = levels
          .slice()
          .sort(
            (a, b) =>
              (Number(b.bestScore) || 0) - (Number(a.bestScore) || 0) ||
              (Number(b.accuracy) || 0) - (Number(a.accuracy) || 0) ||
              (Number(b.bestStars) || 0) - (Number(a.bestStars) || 0) ||
              (Number(b.level) || 0) - (Number(a.level) || 0)
          )[0];
      }

      if (bestGame) {
        const bestCard = document.createElement("div");
        bestCard.className = "pd-best-card";
        const bestHead = document.createElement("div");
        bestHead.className = "pd-best-head";
        const bhTitle = document.createElement("span");
        bhTitle.textContent = "👑 Best Game Ever";
        const bhSub = document.createElement("span");
        bhSub.textContent = bestGame.at ? formatAttemptTime(bestGame.at) : `Level ${bestGame.level}`;
        bestHead.appendChild(bhTitle);
        bestHead.appendChild(bhSub);

        const bestMetrics = document.createElement("div");
        bestMetrics.className = "pd-best-metrics";
        const bgScore = bestGame.score != null ? bestGame.score : (bestGame.bestScore ?? 0);
        const bgStars = bestGame.stars != null ? bestGame.stars : (bestGame.bestStars ?? 0);
        [
          ["Level", `Lvl ${bestGame.level}`],
          ["Score", bgScore],
          ["Accuracy", `${bestGame.accuracy ?? 0}%`],
          ["Stars", bgStars > 0 ? "★".repeat(bgStars) : "—"],
        ].forEach(([lbl, val]) => {
          const sp = document.createElement("span");
          sp.textContent = `${lbl}: `;
          const st = document.createElement("strong");
          st.textContent = String(val);
          sp.appendChild(st);
          bestMetrics.appendChild(sp);
        });
        bestCard.appendChild(bestHead);
        bestCard.appendChild(bestMetrics);
        pdBody.appendChild(bestCard);
      }

      // Previous 5 Levels breakdown (Score, Attempts, Accuracy, Stars — NO Match History!)
      const lvlHeading = document.createElement("h3");
      lvlHeading.className = "pd-section-title";
      lvlHeading.textContent = "Previous 5 Levels";
      pdBody.appendChild(lvlHeading);

      const recent5 = levels.slice(-5).reverse();
      if (recent5.length === 0) {
        const empty = document.createElement("p");
        empty.className = "pd-empty-note";
        empty.textContent = "No level stats recorded yet for this player.";
        pdBody.appendChild(empty);
      } else {
        const tbl = document.createElement("table");
        tbl.className = "pd-level-table";
        tbl.innerHTML = "<thead><tr><th>Lvl</th><th>Score</th><th>Attempts</th><th>Acc</th><th>Stars</th></tr></thead>";
        const tbody = document.createElement("tbody");
        for (const lv of recent5) {
          const tr = document.createElement("tr");
          const cells = [
            [`Lvl ${lv.level}`, ""],
            [lv.bestScore ?? 0, ""],
            [lv.plays ?? 0, ""],
            [lv.shots > 0 || lv.accuracy > 0 ? `${lv.accuracy}%` : "—", ""],
            [lv.bestStars > 0 ? "★".repeat(lv.bestStars) : "—", ""],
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

      const meLower = currentPlayer && currentPlayer.username ? currentPlayer.username.toLowerCase() : "";
      const rows = (Array.isArray(data.leaderboard) ? data.leaderboard : []).map((r) => ({
        ...r,
        isMe: Boolean(meLower && String(r.username || "").toLowerCase() === meLower),
      }));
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
        const nameTop = document.createElement("span");
        nameTop.className = "lb-name-top";
        const nameBtn = document.createElement("button");
        nameBtn.type = "button";
        nameBtn.className = "lb-name-btn";
        const nameTxt = document.createElement("span");
        nameTxt.className = "lb-name-txt";
        nameTxt.textContent = entry.username; // safe textContent for arbitrary slang/characters
        if (entry.avatar) {
          const avImg = document.createElement("img");
          avImg.src = entry.avatar;
          avImg.alt = "";
          avImg.className = "lb-row-avatar";
          nameBtn.appendChild(avImg);
        }
        nameBtn.appendChild(nameTxt);
        nameBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          openPlayerDetail(entry.username);
        });
        nameTop.appendChild(nameBtn);
        if (entry.isMe) {
          const you = document.createElement("span");
          you.className = "lb-you-pill";
          you.textContent = "YOU";
          nameTop.appendChild(you);
        }
        nameEl.appendChild(nameTop);
        const flair = getLevelsApi()?.RANK_FLAIR?.[entry.rank || slot];
        if (flair) {
          const rTag = document.createElement("span");
          rTag.className = `lb-rank-tag ${flair.tagClass}`;
          rTag.textContent = `${flair.icon} ${flair.title}`;
          rTag.title = flair.tagline;
          nameEl.appendChild(rTag);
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
    syncRankAndAnnouncements();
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

  let overtakeToastFadeTimer = null;
  function hideOvertakeToastImmediate() {
    clearTimeout(overtakeToastTimer);
    clearTimeout(overtakeToastFadeTimer);
    if (!overtakeToast) return;
    overtakeToast.classList.remove("is-hiding");
    overtakeToast.hidden = true;
  }

  function showOvertakeToast(message, isAdminAnn = false) {
    if (!overtakeToast || !overtakeToastText || !message) return;
    // Never interrupt when Admin Panel or Notifications modal is already open
    const adminOpen = !document.getElementById("adminModal")?.hidden;
    const notifOpen = notifModal && !notifModal.hidden;
    if (adminOpen || notifOpen) return;
    overtakeToastText.textContent = isAdminAnn && !message.startsWith("📢") ? `📢 ${message}` : message; // safe textContent!
    overtakeToast.classList.toggle("admin-ann", Boolean(isAdminAnn));
    overtakeToast.classList.remove("is-hiding");
    overtakeToast.hidden = false;
    clearTimeout(overtakeToastTimer);
    clearTimeout(overtakeToastFadeTimer);
    // Keep it super brief while actively playing so it never distracts; full text stays in Alerts!
    const displayMs = running
      ? (isAdminAnn ? 1800 : 1400)
      : (isAdminAnn ? 2600 : 2200);
    overtakeToastTimer = setTimeout(() => {
      if (!overtakeToast) return;
      overtakeToast.classList.add("is-hiding");
      overtakeToastFadeTimer = setTimeout(hideOvertakeToastImmediate, 190);
    }, displayMs);
  }

  overtakeToastClose?.addEventListener("click", hideOvertakeToastImmediate);

  function loadSeenAnnIds() {
    try {
      const arr = JSON.parse(localStorage.getItem(getSeenAnnKey()) || "[]");
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (_) {
      return new Set();
    }
  }

  function saveSeenAnnIds(setObj) {
    try {
      localStorage.setItem(getSeenAnnKey(), JSON.stringify(Array.from(setObj).slice(-40)));
    } catch (_) {}
  }

  function getClearedAnnKey() {
    const uname = currentPlayer && currentPlayer.username ? String(currentPlayer.username).trim().toLowerCase() : "guest";
    return `${CLEARED_ANN_KEY_PREFIX}${uname}`;
  }

  function loadClearedAnnIds() {
    try {
      const arr = JSON.parse(localStorage.getItem(getClearedAnnKey()) || "[]");
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (_) {
      return new Set();
    }
  }

  function saveClearedAnnIds(setObj) {
    try {
      localStorage.setItem(getClearedAnnKey(), JSON.stringify(Array.from(setObj).slice(-60)));
    } catch (_) {}
  }

  function getVisibleAnnouncements(rawAnns) {
    const cleared = loadClearedAnnIds();
    const list = Array.isArray(rawAnns) ? rawAnns : [];
    return list.filter((a) => a && (!a.id || !cleared.has(a.id))).slice(0, MAX_NOTIFS);
  }

  async function syncRankAndAnnouncements() {
    try {
      const data = window.GoonAPI?.request
        ? await window.GoonAPI.request("/api/leaderboard", { method: "GET" })
        : await (await fetch("/api/leaderboard", { cache: "no-store" })).json();

      // Update live Top-3 rank purely from CDN-cached leaderboard response (zero extra Redis reads!)
      const prevRank = myLiveRank;
      const meLower = currentPlayer && currentPlayer.username ? currentPlayer.username.toLowerCase() : "";
      const rows = Array.isArray(data && data.leaderboard) ? data.leaderboard : [];
      const myRow = meLower ? rows.find((r) => r && String(r.username || "").toLowerCase() === meLower) : null;
      const myRank = myRow && myRow.rank >= 1 && myRow.rank <= 3 ? myRow.rank : null;
      const nextRank = isAdminPlayer() ? null : myRank;
      myLiveRank = nextRank;
      if (liveRankInitialized && prevRank !== myLiveRank) {
        showRankChangePopup(prevRank, myLiveRank);
      }
      liveRankInitialized = true;
      if (prevRank !== myLiveRank) {
        updateStageMetaHud();
      }

      // Broadcast any new global announcements + personal @mention admin notifications ONCE live!
      let combinedAnns = Array.isArray(data && data.announcements) ? data.announcements.slice() : [];
      if (currentPlayer) {
        try {
          const meData = window.GoonAPI?.request
            ? await window.GoonAPI.request("/api/leaderboard/me", { method: "GET" })
            : await (await fetch("/api/leaderboard/me", { credentials: "same-origin", cache: "no-store" })).json();
          const priv = Array.isArray(meData && meData.privateNotifications) ? meData.privateNotifications : [];
          if (priv.length) {
            const seenIds = new Set(combinedAnns.map((x) => x && x.id).filter(Boolean));
            for (const p of priv) {
              if (p && (!p.id || !seenIds.has(p.id))) {
                combinedAnns.push(p);
                if (p.id) seenIds.add(p.id);
              }
            }
            combinedAnns.sort((a, b) => (Number(b && b.at) || 0) - (Number(a && a.at) || 0));
          }
        } catch (_) {}
      }
      const anns = getVisibleAnnouncements(combinedAnns);
      cachedAnnouncements = anns;
      const seen = loadSeenAnnIds();
      const unreadCount = anns.filter((a) => a && a.id && !seen.has(a.id)).length;
      if (notifBadge) {
        notifBadge.textContent = String(unreadCount > 9 ? "9+" : unreadCount);
        notifBadge.hidden = unreadCount <= 0;
      }
      if (hudMenuDot) hudMenuDot.hidden = unreadCount <= 0;
      if (anns.length > 0 && document.visibilityState === "visible") {
        const isFirstLoad = seen.size === 0;
        const fresh = anns.filter((a) => a && a.id && !seen.has(a.id));
        if (fresh.length > 0 && (!isFirstLoad || (Math.floor(Date.now() / 1000) - (fresh[0].at || 0) < 300))) {
          // Only show live toast immediately to players currently online/visible; keep unread in Notifications!
          showOvertakeToast(fresh[0].message, fresh[0].type === "admin" || fresh[0].type === "admin_dm");
          seen.add(fresh[0].id);
          saveSeenAnnIds(seen);
          const rem = anns.filter((a) => a && a.id && !seen.has(a.id)).length;
          if (notifBadge) {
            notifBadge.textContent = String(rem > 9 ? "9+" : rem);
            notifBadge.hidden = rem <= 0;
          }
          if (hudMenuDot) hudMenuDot.hidden = rem <= 0;
        }
      }
    } catch (_) {}
  }

  function renderNotificationsList() {
    if (!notifList) return;
    notifList.innerHTML = "";
    const visible = cachedAnnouncements.slice(0, MAX_NOTIFS);
    if (notifClearBtn) notifClearBtn.disabled = visible.length === 0;
    const seen = loadSeenAnnIds();
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "pd-empty-note";
      empty.textContent = "No notifications right now — beat someone in the Top 3 to make headlines!";
      notifList.appendChild(empty);
    } else {
      visible.forEach((a) => {
        if (a && a.id) seen.add(a.id);
        const card = document.createElement("div");
        const isAdminAnn = a.type === "admin";
        const isAdminDm = a.type === "admin_dm";
        card.className = `notif-item${a.rank === 1 ? " rank-1" : ""}${isAdminAnn ? " admin-ann" : ""}${isAdminDm ? " admin-dm" : ""}`;
        if (isAdminDm) {
          const badge = document.createElement("span");
          badge.className = "notif-admin-tag dm";
          badge.textContent = "🎯 Personal Message from Admin";
          card.appendChild(badge);
        } else if (isAdminAnn) {
          const badge = document.createElement("span");
          badge.className = "notif-admin-tag";
          badge.textContent = "📢 Admin Announcement";
          card.appendChild(badge);
        }
        const msg = document.createElement("span");
        msg.textContent = a.message || "";
        const tm = document.createElement("span");
        tm.className = "notif-item-time";
        tm.textContent = formatAttemptTime(a.at);
        card.appendChild(msg);
        card.appendChild(tm);
        notifList.appendChild(card);
      });
      saveSeenAnnIds(seen);
    }
    if (notifBadge) notifBadge.hidden = true;
    if (hudMenuDot) hudMenuDot.hidden = true;
  }

  function openNotificationsModal() {
    if (!notifModal || !notifList) return;
    renderNotificationsList();
    notifModal.hidden = false;
  }

  function clearUserNotifications() {
    const cleared = loadClearedAnnIds();
    const seen = loadSeenAnnIds();
    cachedAnnouncements.forEach((a) => {
      if (a && a.id) {
        cleared.add(a.id);
        seen.add(a.id);
      }
    });
    saveClearedAnnIds(cleared);
    saveSeenAnnIds(seen);
    cachedAnnouncements = [];
    renderNotificationsList();
    showPlayerNotice("Notifications cleared.", 1800);
  }

  // Player Feedback Modal
  function setFeedbackCategory(cat) {
    selectedFeedbackCat = ["bug", "idea", "message", "report"].includes(cat) ? cat : "bug";
    feedbackCatBtns.forEach((b) => b.classList.toggle("active", b.dataset.cat === selectedFeedbackCat));
  }

  function resetFeedbackForm() {
    if (feedbackForm) feedbackForm.hidden = false;
    if (feedbackSentView) feedbackSentView.hidden = true;
    if (feedbackMessageInput) feedbackMessageInput.value = "";
    if (feedbackCharCount) feedbackCharCount.textContent = "0 / 1000";
    if (feedbackError) feedbackError.textContent = "";
    if (feedbackSendBtn) {
      feedbackSendBtn.disabled = false;
      feedbackSendBtn.textContent = "Send Feedback";
    }
    setFeedbackCategory("bug");
  }

  function openFeedbackModal() {
    if (!feedbackModal) return;
    resetFeedbackForm();
    feedbackModal.hidden = false;
    setTimeout(() => feedbackMessageInput?.focus(), 60);
  }

  function closeFeedbackModal() {
    if (feedbackModal) feedbackModal.hidden = true;
  }

  overlayFeedbackBtn?.addEventListener("click", openFeedbackModal);
  feedbackCloseBtn?.addEventListener("click", closeFeedbackModal);
  feedbackDoneBtn?.addEventListener("click", closeFeedbackModal);
  feedbackAgainBtn?.addEventListener("click", () => {
    resetFeedbackForm();
    feedbackMessageInput?.focus();
  });
  feedbackModal?.addEventListener("click", (ev) => {
    if (ev.target === feedbackModal) closeFeedbackModal();
  });
  feedbackCatBtns.forEach((btn) => {
    btn.addEventListener("click", () => setFeedbackCategory(btn.dataset.cat));
  });
  feedbackMessageInput?.addEventListener("input", () => {
    const len = (feedbackMessageInput.value || "").length;
    if (feedbackCharCount) feedbackCharCount.textContent = `${len} / 1000`;
    if (feedbackError && feedbackError.textContent) feedbackError.textContent = "";
  });
  feedbackForm?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!feedbackMessageInput) return;
    const message = feedbackMessageInput.value.trim();
    if (!message) {
      if (feedbackError) feedbackError.textContent = "Please write a message before sending.";
      feedbackMessageInput.focus();
      return;
    }
    if (feedbackSendBtn) {
      feedbackSendBtn.disabled = true;
      feedbackSendBtn.textContent = "Sending...";
    }
    if (feedbackError) feedbackError.textContent = "";
    try {
      const payload = {
        category: selectedFeedbackCat,
        message,
        level,
      };
      if (window.GoonAPI?.request) {
        await window.GoonAPI.request("/api/feedback", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      } else {
        const resp = await fetch("/api/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(data.error || "Could not send feedback.");
      }
      if (feedbackSentPreview) {
        const lbl =
          selectedFeedbackCat === "bug"
            ? "🐞 Bug"
            : selectedFeedbackCat === "idea"
            ? "💡 Idea"
            : selectedFeedbackCat === "report"
            ? "🚩 Report"
            : "💬 Message";
        feedbackSentPreview.textContent = `[${lbl}] ${message}`;
      }
      if (feedbackForm) feedbackForm.hidden = true;
      if (feedbackSentView) feedbackSentView.hidden = false;
      showPlayerNotice("✅ Feedback sent to admin!", 2200);
    } catch (err) {
      if (feedbackError) feedbackError.textContent = (err && err.message) || "Failed to send feedback.";
      if (feedbackSendBtn) {
        feedbackSendBtn.disabled = false;
        feedbackSendBtn.textContent = "Send Feedback";
      }
    }
  });

  function closeHudMenu() {
    if (hudMenuPopover) hudMenuPopover.hidden = true;
    if (hudMenuBtn) hudMenuBtn.setAttribute("aria-expanded", "false");
  }

  hudMenuBtn?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    if (!hudMenuPopover) return;
    const willOpen = hudMenuPopover.hidden;
    hudMenuPopover.hidden = !willOpen;
    hudMenuBtn.setAttribute("aria-expanded", String(willOpen));
  });
  document.addEventListener("click", (ev) => {
    if (hudMenuPopover && !hudMenuPopover.hidden && !hudMenuPopover.contains(ev.target) && ev.target !== hudMenuBtn) {
      closeHudMenu();
    }
  });

  notifBtn?.addEventListener("click", () => {
    closeHudMenu();
    if (hudMenuDot) hudMenuDot.hidden = true;
    syncRankAndAnnouncements().finally(openNotificationsModal);
  });
  notifClearBtn?.addEventListener("click", clearUserNotifications);
  notifCloseBtn?.addEventListener("click", () => {
    if (notifModal) notifModal.hidden = true;
  });
  notifModal?.addEventListener("click", (ev) => {
    if (ev.target === notifModal) notifModal.hidden = true;
  });
  guideBtn?.addEventListener("click", () => {
    closeHudMenu();
    startTutorial();
  });
  tutSkipBtn?.addEventListener("click", () => endTutorial(false));
  tutPlayNowBtn?.addEventListener("click", () => {
    if (tutorialDoneModal) tutorialDoneModal.hidden = true;
    overlay?.classList.remove("hidden");
    renderIdleOverlayFromProgress();
    updateHud();
  });
  adminQuickBtn?.addEventListener("click", () => {
    closeHudMenu();
    if (!isAdminPlayer()) return;
    if (window.GoonAdmin?.openUsersTab) {
      window.GoonAdmin.openUsersTab();
    } else {
      window.GoonAPI?.ensureAdminScript?.()
        .then((adm) => adm?.openUsersTab?.())
        .catch(() => {});
    }
  });

  function startRankSyncLoop() {
    if (rankSyncTimer) return;
    rankSyncTimer = setInterval(() => {
      if (document.visibilityState === "visible") {
        syncRankAndAnnouncements();
      }
    }, 90000);
  }

  // If admin session is locked/expired in another tab (e.g. /admin-portal), drop cheats immediately on focus.
  let adminFocusCheckInFlight = false;
  window.addEventListener("focus", async () => {
    if (!adminSessionActive || adminFocusCheckInFlight) return;
    adminFocusCheckInFlight = true;
    try {
      const data = window.GoonAPI?.request
        ? await window.GoonAPI.request("/api/auth/me", { method: "GET" })
        : await (await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" })).json();
      const stillAdmin = Boolean(data && data.adminAuthenticated && data.user && data.user.role === "admin");
      if (!stillAdmin) {
        setAdminSession(false);
        window.GoonAdmin?.closeModal?.();
        if ((data?.user?.username || "") !== (currentPlayer?.username || "")) {
          setCurrentUser(data?.user || null, { adminAuthenticated: false });
        }
      }
    } catch (_) {}
    finally {
      adminFocusCheckInFlight = false;
    }
  });

  function getAdminCheatState() {
    if (!isAdminPlayer()) return {};
    return { ...adminCheats };
  }

  function execAdminCheat(rawCmd) {
    if (!isAdminPlayer()) {
      return { ok: false, error: "Cheats are strictly for admin testing." };
    }
    const parts = String(rawCmd || "").trim().toUpperCase().split(/\s+/);
    const cmd = parts[0];
    const arg = parts[1];

    if (cmd === "LVL" || cmd === "LEVEL") {
      const n = Math.max(1, Math.min(30, Number(arg) || 1));
      beginLevel(n, { resetTotalScore: false });
      return { ok: true, message: `Jumped to Level ${n} (${getCurrentTheme().name})!` };
    }
    if (cmd === "BOSS") {
      if (!running) beginLevel(level, { resetTotalScore: false });
      pendingChoiceCount = 0;
      renderPowerChoicePicker();
      forceNextBoss = true;
      resetEncounter();
      spawnTimer = 0.2;
      updateStageMetaHud();
      return { ok: true, message: "Boss mosquito spawning next!" };
    }
    if (cmd === "WIN") {
      if (!running) beginLevel(level, { resetTotalScore: false });
      levelHits = levelTarget;
      completeLevel();
      return { ok: true, message: `Level ${level} cleared!` };
    }
    if (cmd === "CUT") {
      adminCheats.powerCutOverride = !adminCheats.powerCutOverride;
      updateStageMetaHud();
      return { ok: true, message: `KSEB Power Cut: ${adminCheats.powerCutOverride ? "ON" : "OFF"}` };
    }
    if (cmd === "AMMO") {
      adminCheats.infiniteAmmo = !adminCheats.infiniteAmmo;
      updateAmmoHud();
      return { ok: true, message: `Infinite Ammo: ${adminCheats.infiniteAmmo ? "ON" : "OFF"}` };
    }
    if (cmd === "GOD") {
      adminCheats.godMode = !adminCheats.godMode;
      updateStageMetaHud();
      return { ok: true, message: `God Mode (Unlimited Strikes): ${adminCheats.godMode ? "ON" : "OFF"}` };
    }
    if (cmd === "POWERS" || cmd === "COOL" || cmd === "INFINITY") {
      adminCheats.infinitePowers = !adminCheats.infinitePowers;
      try {
        if (adminCheats.infinitePowers) sessionStorage.setItem(ADMIN_INF_POWERS_KEY, "1");
        else sessionStorage.removeItem(ADMIN_INF_POWERS_KEY);
      } catch (_) {}
      if (adminCheats.infinitePowers && pendingChoiceCount > 0) {
        pendingChoiceCount = 0;
        renderPowerChoicePicker();
      }
      updatePowersHud();
      return {
        ok: true,
        message: `Infinite Superpowers: ${adminCheats.infinitePowers ? "ON (stays ∞ until you turn it OFF!)" : "OFF (restored real charges)"}`,
      };
    }
    if (cmd === "SLOW") {
      adminCheats.slowMo = !adminCheats.slowMo;
      return { ok: true, message: `Slow-Mo: ${adminCheats.slowMo ? "ON" : "OFF"}` };
    }
    if (cmd === "THEME") {
      const t = Math.max(0, Math.min(6, Number(arg) || 0));
      adminCheats.themeOverride = t;
      updateStageMetaHud();
      return {
        ok: true,
        message: t === 0 ? "Theme set back to Auto (switches every 5 levels)." : `Previewing Theme #${t}: ${getCurrentTheme().name}`,
      };
    }
    return { ok: false, error: `Unknown cheat: ${cmd}. Try LVL 1-30, BOSS, CUT, WIN, AMMO, GOD, POWERS, SLOW, THEME 0-6.` };
  }

  window.GoonGame = {
    applyConfig,
    reloadAudio: () => sound.reloadFolders(),
    setCurrentUser,
    setAdminSession,
    onPlayerDeleted,
    execAdminCheat,
    getAdminCheatState,
    refreshAnnouncements: syncRankAndAnnouncements,
  };

  // ---------------------------------------------------------
  // Google Sign-In & Safe Existing-Account Linking (/play & Profile)
  // ---------------------------------------------------------
  let googleClientIdCache = "";
  let googleSdkLoaded = false;
  let googleGsiInitialized = false;
  let pendingPlayGoogleCred = "";

  function ensureGoogleInitialized(cid) {
    if (googleGsiInitialized || !window.google?.accounts?.id) return;
    googleGsiInitialized = true;
    window.google.accounts.id.initialize({
      client_id: cid,
      callback: (response) => {
        if (currentPlayer && playerProfileModal && !playerProfileModal.hidden) {
          return handleProfileGoogleLink(response);
        }
        return handlePlayGoogleLogin(response);
      },
    });
  }

  const profileGoogleBox = document.getElementById("profileGoogleBox");
  const profileGoogleStatus = document.getElementById("profileGoogleStatus");
  const profileGoogleBtnSlot = document.getElementById("profileGoogleBtnSlot");
  const playGoogleWrap = document.getElementById("playGoogleWrap");
  const playGoogleBtnSlot = document.getElementById("playGoogleBtnSlot");
  const playGoogleSetup = document.getElementById("playGoogleSetup");
  const playGoogleEmail = document.getElementById("playGoogleEmail");
  const playGTabCreate = document.getElementById("playGTabCreate");
  const playGTabLink = document.getElementById("playGTabLink");
  const playGCreateForm = document.getElementById("playGCreateForm");
  const playGLinkForm = document.getElementById("playGLinkForm");
  const playGNewNick = document.getElementById("playGNewNick");
  const playGLinkNick = document.getElementById("playGLinkNick");
  const playGLinkPass = document.getElementById("playGLinkPass");
  const playGCreateErr = document.getElementById("playGCreateErr");
  const playGLinkErr = document.getElementById("playGLinkErr");
  const playGBackBtn = document.getElementById("playGBackBtn");

  function setPlayGoogleTab(mode) {
    const isCreate = mode === "create";
    playGTabCreate?.classList.toggle("active", isCreate);
    playGTabLink?.classList.toggle("active", !isCreate);
    if (playGCreateForm) playGCreateForm.hidden = !isCreate;
    if (playGLinkForm) playGLinkForm.hidden = isCreate;
    if (playGCreateErr) playGCreateErr.textContent = "";
    if (playGLinkErr) playGLinkErr.textContent = "";
  }

  playGTabCreate?.addEventListener("click", () => setPlayGoogleTab("create"));
  playGTabLink?.addEventListener("click", () => setPlayGoogleTab("link"));
  playGBackBtn?.addEventListener("click", () => {
    pendingPlayGoogleCred = "";
    if (playGoogleSetup) playGoogleSetup.hidden = true;
    if (playerLoginForm) playerLoginForm.hidden = false;
    if (playGoogleWrap && googleClientIdCache) playGoogleWrap.hidden = false;
  });

  const playGNewNickCtrl = window.GoonUsername
    ? window.GoonUsername.attach(playGNewNick, {
        counterEl: document.getElementById("playGNewNickCounter"),
        statusEl: document.getElementById("playGNewNickStatus"),
        shuffleBtn: document.getElementById("playGNewNickShuffle"),
        autoFill: false,
        strictNew: true,
      })
    : null;

  playGCreateForm?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (playGCreateErr) playGCreateErr.textContent = "";
    if (playGNewNickCtrl) {
      const v = playGNewNickCtrl.validate();
      if (!v.valid) {
        if (playGCreateErr) playGCreateErr.textContent = v.error || "Choose a valid username (3–10 chars).";
        playGNewNick?.focus();
        return;
      }
    }
    try {
      const d = await window.GoonAPI.request("/api/auth/google", {
        method: "POST",
        body: JSON.stringify({ credential: pendingPlayGoogleCred, mode: "create", nickname: (playGNewNick?.value || "").trim() }),
      });
      if (playGoogleSetup) playGoogleSetup.hidden = true;
      if (playerLoginForm) playerLoginForm.hidden = false;
      setCurrentUser(d.user, { isNewUser: Boolean(d.created) });
      showPlayerNotice(`Welcome ${d.user.username}! Google account connected.`, 4500);
    } catch (e) {
      const ed = (e && e.data) || {};
      if (ed.code === "NICK_TAKEN" && ed.suggestedUsername && playGNewNickCtrl) {
        playGNewNickCtrl.applySuggestion(ed.suggestedUsername, `Rolled fresh name: ${ed.suggestedUsername}`);
      }
      if (playGCreateErr) playGCreateErr.textContent = e.message;
    }
  });

  playGLinkForm?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (playGLinkErr) playGLinkErr.textContent = "";
    try {
      const d = await window.GoonAPI.request("/api/auth/google", {
        method: "POST",
        body: JSON.stringify({
          credential: pendingPlayGoogleCred,
          mode: "link",
          linkUsername: (playGLinkNick?.value || "").trim(),
          linkPassword: playGLinkPass?.value || "",
        }),
      });
      if (playGoogleSetup) playGoogleSetup.hidden = true;
      if (playerLoginForm) playerLoginForm.hidden = false;
      setCurrentUser(d.user, { isNewUser: false });
      showPlayerNotice(`Google linked to ${d.user.username}! All progress kept.`, 4800);
    } catch (e) {
      if (playGLinkErr) playGLinkErr.textContent = e.message;
    }
  });

  async function ensureGoogleClientConfig() {
    if (googleClientIdCache) return googleClientIdCache;
    try {
      const cfg = await (await fetch("/api/public/auth-config")).json();
      if (cfg && cfg.googleEnabled && cfg.googleClientId) {
        googleClientIdCache = cfg.googleClientId;
      }
    } catch (_) {}
    return googleClientIdCache;
  }

  function loadGoogleSdk() {
    if (googleSdkLoaded && window.google?.accounts?.id) return Promise.resolve(true);
    return new Promise((resolve) => {
      const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (existing) {
        if (window.google?.accounts?.id) {
          googleSdkLoaded = true;
          return resolve(true);
        }
        existing.addEventListener("load", () => { googleSdkLoaded = true; resolve(true); });
        existing.addEventListener("error", () => resolve(false));
        return;
      }
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.defer = true;
      s.onload = () => { googleSdkLoaded = true; resolve(true); };
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  }

  async function handlePlayGoogleLogin(response) {
    if (playerLoginError) playerLoginError.textContent = "";
    try {
      const d = await window.GoonAPI.request("/api/auth/google", {
        method: "POST",
        body: JSON.stringify({ credential: response.credential }),
      });
      if (d.needsSetup) {
        pendingPlayGoogleCred = response.credential;
        if (playGoogleEmail) playGoogleEmail.textContent = d.message || d.googleEmail || "Google verified";
        const freshName = d.suggestedUsername || (window.GoonUsername ? window.GoonUsername.generateLocalCandidate("primary") : "");
        if (playGNewNickCtrl && freshName) {
          playGNewNickCtrl.applySuggestion(freshName, "Suggested for you — edit or tap 🎲");
        } else if (playGNewNick) {
          playGNewNick.value = freshName || d.suggestedName || "";
        }
        if (d.suggestLink && playGLinkNick) playGLinkNick.value = d.suggestedName || "";
        if (playerLoginForm) playerLoginForm.hidden = true;
        if (playGoogleWrap) playGoogleWrap.hidden = true;
        if (playGoogleSetup) playGoogleSetup.hidden = false;
        setPlayGoogleTab(d.suggestLink ? "link" : "create");
        return;
      }
      setCurrentUser(d.user, { isNewUser: Boolean(d.created) });
      showPlayerNotice(`Welcome back, ${d.user.username}!`, 3500);
    } catch (e) {
      if (playerLoginError) playerLoginError.textContent = e.message;
    }
  }

  async function handleProfileGoogleLink(response) {
    try {
      const d = await window.GoonAPI.request("/api/player/link-google", {
        method: "POST",
        body: JSON.stringify({ credential: response.credential }),
      });
      if (currentPlayer) {
        currentPlayer.googleLinked = true;
        currentPlayer.googleEmail = d.googleEmail || "";
      }
      if (profileGoogleStatus) {
        profileGoogleStatus.textContent = d.googleEmail
          ? `✅ Google Linked (${d.googleEmail})`
          : "✅ Google Account Linked";
      }
      if (profileGoogleBtnSlot) profileGoogleBtnSlot.innerHTML = "";
      showPlayerNotice("Google account linked! All progress & rank kept.", 4500);
    } catch (e) {
      showPlayerNotice(e.message || "Could not link Google account.", 4500);
    }
  }

  async function initPlayLoginGoogleButton() {
    if (!playGoogleWrap || !playGoogleBtnSlot) return;
    const cid = await ensureGoogleClientConfig();
    if (!cid) return;
    const ok = await loadGoogleSdk();
    if (!ok || !window.google?.accounts?.id) return;
    ensureGoogleInitialized(cid);
    playGoogleBtnSlot.innerHTML = "";
    playGoogleWrap.hidden = false;
    window.google.accounts.id.renderButton(playGoogleBtnSlot, {
      theme: "outline",
      size: "large",
      width: 260,
      shape: "pill",
    });
  }

  async function renderProfileGoogleSection() {
    if (!profileGoogleBox || !profileGoogleStatus || !profileGoogleBtnSlot) return;
    if (!currentPlayer || currentPlayer.role === "admin") {
      profileGoogleBox.hidden = true;
      return;
    }
    if (currentPlayer.googleLinked) {
      profileGoogleBox.hidden = false;
      profileGoogleStatus.textContent = currentPlayer.googleEmail
        ? `✅ Google Linked (${currentPlayer.googleEmail})`
        : "✅ Google Account Linked";
      profileGoogleBtnSlot.innerHTML = "";
      return;
    }
    const cid = await ensureGoogleClientConfig();
    if (!cid) {
      profileGoogleBox.hidden = true;
      return;
    }
    const ok = await loadGoogleSdk();
    if (!ok || !window.google?.accounts?.id) {
      profileGoogleBox.hidden = true;
      return;
    }
    profileGoogleBox.hidden = false;
    profileGoogleStatus.textContent = "Link Google for 1-tap login (keeps all progress):";
    profileGoogleBtnSlot.innerHTML = "";
    ensureGoogleInitialized(cid);
    window.google.accounts.id.renderButton(profileGoogleBtnSlot, {
      theme: "outline",
      size: "medium",
      width: 240,
      text: "continue_with",
      shape: "pill",
    });
  }

  initPlayLoginGoogleButton();

  updateHud();
  fetchServerConfig();
  checkPlayerSession();
})();
