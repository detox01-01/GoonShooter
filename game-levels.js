/**
 * Goon Shooter — 30-Level Progression, 6 Gen-Z Kerala Themes,
 * Mosquito Variants, 6 Distinct Bosses, Theme-Unlocked Streak Powers & Top-3 Flair.
 * Zero side effects; safe to import in both Browser and Node tests.
 */
((root) => {
  "use strict";

  const THEMES = [
    {
      id: 1,
      name: "Hostel Night",
      icon: "🏠",
      levels: "1–5",
      wallTop: "#1f2b3e",
      wallMid: "#2b384b",
      wallBot: "#344156",
      ledLeft: "rgba(96, 165, 250, 0.14)",
      ledRight: "rgba(192, 132, 252, 0.12)",
      lampGlow: "rgba(255, 206, 128, 0.18)",
      blanketFill: "#e9f0f8",
      blanketFold: "#9fb5cf",
      posterLabel: "#10",
      rain: false,
      neon: false,
      fanBreeze: true, // Theme 1 challenge: gentle ceiling fan breeze nudges mosquitoes!
      props: ["jersey", "shelf", "charger"],
    },
    {
      id: 2,
      name: "Monsoon Current-Cut",
      icon: "🌧️",
      levels: "6–10",
      wallTop: "#142230",
      wallMid: "#1e3042",
      wallBot: "#24374a",
      ledLeft: "rgba(45, 212, 191, 0.16)",
      ledRight: "rgba(56, 189, 248, 0.15)",
      lampGlow: "rgba(147, 224, 255, 0.14)",
      blanketFill: "#dceaf2",
      blanketFold: "#7fa4ba",
      posterLabel: "KSEB?",
      rain: true,
      lightning: true,
      neon: false,
      props: ["inverter", "rainWindow", "emergencyLight"],
    },
    {
      id: 3,
      name: "PG Late-Night Grind",
      icon: "🎮",
      levels: "11–15",
      wallTop: "#1e1635",
      wallMid: "#2a1f4a",
      wallBot: "#312456",
      ledLeft: "rgba(192, 132, 252, 0.24)",
      ledRight: "rgba(34, 211, 238, 0.22)",
      lampGlow: "rgba(244, 114, 182, 0.14)",
      blanketFill: "#ece6fb",
      blanketFold: "#9b85c9",
      posterLabel: "GG EZ",
      rain: false,
      neon: true,
      rgbGlare: true, // Theme 3 challenge: RGB gaming strip pulses + neon afterimage ghosts!
      props: ["rgbStrip", "noodleCup", "laptopGlow"],
    },
    {
      id: 4,
      name: "Chaya Kada Rooftop",
      icon: "☕",
      levels: "16–20",
      wallTop: "#1b1c36",
      wallMid: "#292242",
      wallBot: "#3a2c48",
      ledLeft: "rgba(251, 146, 60, 0.20)",
      ledRight: "rgba(244, 114, 182, 0.18)",
      lampGlow: "rgba(253, 186, 116, 0.22)",
      blanketFill: "#f6ece1",
      blanketFold: "#c49c78",
      posterLabel: "CHAYA",
      rain: false,
      neon: true,
      windowLightFlicker: true, // Lights randomly turn off; only window light remains!
      props: ["chayaGlass", "flexGlow", "streetLamp"],
    },
    {
      id: 5,
      name: "Exam Week 3 AM",
      icon: "📚",
      levels: "21–25",
      wallTop: "#241f18",
      wallMid: "#332a1f",
      wallBot: "#3f3324",
      ledLeft: "rgba(250, 204, 21, 0.14)",
      ledRight: "rgba(251, 191, 36, 0.12)",
      lampGlow: "rgba(254, 240, 138, 0.22)",
      blanketFill: "#f7f1de",
      blanketFold: "#c7b17b",
      posterLabel: "3 AM",
      rain: false,
      neon: false,
      sleepyBlink: true, // Theme 5 challenge: 3 AM drowsy eyelids briefly droop & blink shut!
      props: ["stickyNotes", "coffeeCan", "flickerLamp"],
    },
    {
      id: 6,
      name: "Ernakulam Rain Storm",
      icon: "⚡",
      levels: "26–30",
      wallTop: "#130f29",
      wallMid: "#1e1640",
      wallBot: "#261c4e",
      ledLeft: "rgba(56, 189, 248, 0.26)",
      ledRight: "rgba(168, 85, 247, 0.28)",
      lampGlow: "rgba(125, 211, 252, 0.18)",
      blanketFill: "#e4e6fc",
      blanketFold: "#7d88cc",
      posterLabel: "KOCHI",
      rain: true,
      lightning: true,
      neon: true,
      stormTurbulence: true, // Theme 6 challenge: monsoon cross-wind surges bend rain & whip mosquitoes!
      props: ["metroGlow", "stormWindow", "rgbStrip"],
    },
  ];

  // Power Hierarchy (1st = top tier, 4th = starter)
  // Unlocks one-by-one from 3rd -> 2nd -> 1st (with 4th Zap available at Level 1):
  //   4th: Zap   (L1)  -> 3rd: Flash (L6) -> 2nd: Coil (L11) -> 1st: Aim (L16)
  // NO cooldowns! Earned on streak (3 hits on L1-10, 2 hits on L11+) & carried across levels (max 5 per type).
  const POWERS = {
    magnet: {
      id: "magnet",
      rank: 1,
      key: "1",
      label: "Aim",
      name: "Odomos Homing Aim",
      shortDesc: "Bullet locks & follows target",
      icon: "🧲",
      unlockTheme: 4,
      unlockLevel: 16, // 1st (Top tier) — unlocked in Theme 4 (Levels 16-20)
    },
    slow: {
      id: "slow",
      rank: 2,
      key: "2",
      label: "Coil",
      name: "Good Knight Coil",
      shortDesc: "Dynamic ultra slow-mo",
      icon: "🌀",
      unlockTheme: 3,
      unlockLevel: 11, // 2nd — unlocked in Theme 3 (Levels 11-15)
    },
    flash: {
      id: "flash",
      rank: 3,
      key: "3",
      label: "Flash",
      name: "Emergency Flash",
      shortDesc: "Lights up Power Cut darkness",
      icon: "💡",
      unlockTheme: 2,
      unlockLevel: 6, // 3rd — unlocked in Theme 2 (Levels 6-10)
    },
    zap: {
      id: "zap",
      rank: 4,
      key: "4",
      label: "Zap",
      name: "Electric Racket",
      shortDesc: "Fast huge expanding zap blast",
      icon: "⚡",
      unlockTheme: 1,
      unlockLevel: 1, // 4th (Starter power) — available from Level 1
    },
  };

  // 6 distinct boss encounters across the 30 levels (NOT just one big mosquito!)
  const BOSS_DEFS = {
    5: { name: "Pothan Swarm", kind: "swarm", count: 3, taunts: ["WE ATTACK!", "NO ESCAPE!", "GROUP HUG!"] },
    10: { name: "Dracula Bat", kind: "bat", count: 1, taunts: ["SCREEE!", "NIGHT KING!", "BOO!"] },
    15: { name: "Zombie Mosquito", kind: "zombie", count: 1, taunts: ["BRAAAINZ!", "UNDYING!", "BZ-GRRR!"] },
    20: { name: "Phantom Moth", kind: "ghost", count: 1, taunts: ["NOW U SEE ME!", "SPOOKY!", "WHOOOSH!"] },
    25: { name: "Arrears Squad", kind: "swarm", count: 4, taunts: ["RE-EXAM!", "SUPPLY TIME!", "FAIL!"] },
    30: { name: "KSEB Vampire King", kind: "bat_king", count: 1, taunts: ["TOTAL DARK!", "FINAL BOSS!", "BOW DOWN!"] },
  };

  const BOSS_NAMES = Object.fromEntries(Object.entries(BOSS_DEFS).map(([k, v]) => [k, v.name]));

  const RANK_FLAIR = {
    1: { title: "King Sniper", tagline: "Undisputed Room Legend", icon: "👑", tagClass: "r1" },
    2: { title: "Silver Swatter", tagline: "Fastest Hand in Kerala", icon: "🥈", tagClass: "r2" },
    3: { title: "Bronze Clapper", tagline: "Mosquito Menace", icon: "🥉", tagClass: "r3" },
  };

  // Explicit 30-level handcrafted progression curve (Easy -> Legend)
  // Darkness + Torch (powerCut) is RESERVED ONLY for:
  //   - Theme 2: Monsoon Current-Cut (Levels 6-10) — the one theme matching the blackout vibe
  //   - Level 20: Phantom Moth (Ghost Boss)
  //   - Level 30: KSEB Vampire King (Final Boss)
  const LEVELS = [
    // Theme 1: Hostel Night (1-5) — Classic warm room, Easy (Only Coil power unlocked)
    { level: 1, name: "Roommate Snoring", target: 5, halfFlybySec: 0.72, waveAmp: 4, waveFreq: 2.0, pathStyle: "straight", variants: ["normal"], powerCut: false, fanGust: false, decoyChance: 0, strikes: 0, boss: false },
    { level: 2, name: "Ceiling Fan 5", target: 6, halfFlybySec: 0.68, waveAmp: 12, waveFreq: 2.8, pathStyle: "sine", variants: ["normal"], powerCut: false, fanGust: false, decoyChance: 0, strikes: 0, boss: false },
    { level: 3, name: "Hostel WiFi Cut", target: 7, halfFlybySec: 0.65, waveAmp: 15, waveFreq: 3.1, pathStyle: "sine", variants: ["normal", "sprinter"], powerCut: false, fanGust: false, decoyChance: 0, strikes: 0, boss: false },
    { level: 4, name: "Midnight Maggi", target: 7, halfFlybySec: 0.64, waveAmp: 18, waveFreq: 3.3, pathStyle: "dive", variants: ["normal", "sprinter"], powerCut: false, fanGust: false, decoyChance: 0, strikes: 0, boss: false },
    { level: 5, name: "Pothan Swarm", target: 8, halfFlybySec: 0.62, waveAmp: 18, waveFreq: 3.2, pathStyle: "dive", variants: ["normal"], powerCut: false, fanGust: false, decoyChance: 0, strikes: 0, boss: true, bossDef: BOSS_DEFS[5], bossName: BOSS_DEFS[5].name },

    // Theme 2: Monsoon Current-Cut (6-10) — THE DARKNESS + TORCH theme! (Unlocks #3 Flash)
    { level: 6, name: "KSEB Switched Off", target: 8, halfFlybySec: 0.61, waveAmp: 16, waveFreq: 3.2, pathStyle: "sine", variants: ["normal", "sprinter"], powerCut: true, fanGust: true, decoyChance: 0, strikes: 0, boss: false, unlockThemeBanner: "Theme 2: KSEB Blackout! #3 Flash Unlocked!" },
    { level: 7, name: "Inverter Beeping", target: 8, halfFlybySec: 0.60, waveAmp: 16, waveFreq: 3.2, pathStyle: "dive", variants: ["normal", "fat"], powerCut: true, fanGust: false, decoyChance: 0, strikes: 0, boss: false },
    { level: 8, name: "Phone Torch On", target: 9, halfFlybySec: 0.59, waveAmp: 17, waveFreq: 3.4, pathStyle: "sine", variants: ["normal", "sprinter"], powerCut: true, fanGust: true, decoyChance: 0, strikes: 0, boss: false },
    { level: 9, name: "Thunder & Chaya", target: 9, halfFlybySec: 0.58, waveAmp: 18, waveFreq: 3.5, pathStyle: "dive", variants: ["normal", "sprinter", "fat"], powerCut: true, fanGust: true, decoyChance: 0, strikes: 0, boss: false },
    { level: 10, name: "Dracula Bat", target: 10, halfFlybySec: 0.57, waveAmp: 20, waveFreq: 3.6, pathStyle: "dive", variants: ["normal"], powerCut: true, fanGust: true, decoyChance: 0, strikes: 0, boss: true, bossDef: BOSS_DEFS[10], bossName: BOSS_DEFS[10].name },

    // Theme 3: PG Late-Night Grind (11-15) — Bright RGB Neon + Fan Gusts + Decoy Buzz + Strikes (Unlocks #2 Coil)
    { level: 11, name: "Valo Lobby Lag", target: 10, halfFlybySec: 0.56, waveAmp: 18, waveFreq: 3.5, pathStyle: "sine", variants: ["normal", "sprinter"], powerCut: false, fanGust: false, decoyChance: 0.25, strikes: 5, boss: false, unlockThemeBanner: "Theme 3: #2 Coil Slow-Mo Unlocked! (2-hit streaks now!)" },
    { level: 12, name: "BGMI Final Zone", target: 10, halfFlybySec: 0.55, waveAmp: 18, waveFreq: 3.6, pathStyle: "dive", variants: ["normal", "sprinter"], powerCut: false, fanGust: true, decoyChance: 0.25, strikes: 5, boss: false },
    { level: 13, name: "RGB Full Bright", target: 11, halfFlybySec: 0.54, waveAmp: 20, waveFreq: 3.6, pathStyle: "sine", variants: ["normal", "fat", "sprinter"], powerCut: false, fanGust: true, decoyChance: 0.2, strikes: 5, boss: false },
    { level: 14, name: "Zomato Delayed", target: 11, halfFlybySec: 0.53, waveAmp: 22, waveFreq: 4.0, pathStyle: "drunk", variants: ["normal", "sprinter", "fat"], powerCut: false, fanGust: true, decoyChance: 0.3, strikes: 5, boss: false },
    { level: 15, name: "Zombie Mosquito", target: 12, halfFlybySec: 0.52, waveAmp: 22, waveFreq: 3.9, pathStyle: "drunk", variants: ["normal"], powerCut: false, fanGust: true, decoyChance: 0.35, strikes: 6, boss: true, bossDef: BOSS_DEFS[15], bossName: BOSS_DEFS[15].name },

    // Theme 4: Chaya Kada Rooftop (16-20) — Pitch-Black Window Light Only (Unlocks #1 Aim)
    { level: 16, name: "Strong Sulaimani", target: 12, halfFlybySec: 0.51, waveAmp: 20, waveFreq: 3.8, pathStyle: "dive", variants: ["normal", "sprinter"], powerCut: false, fanGust: true, decoyChance: 0.28, strikes: 5, boss: false, unlockThemeBanner: "Theme 4: #1 Homing Aim Unlocked!" },
    { level: 17, name: "Pazham Pori Run", target: 12, halfFlybySec: 0.50, waveAmp: 22, waveFreq: 4.0, pathStyle: "drunk", variants: ["sprinter", "fat", "normal"], powerCut: false, fanGust: true, decoyChance: 0.25, strikes: 5, boss: false },
    { level: 18, name: "Kattan & Gossip", target: 13, halfFlybySec: 0.49, waveAmp: 22, waveFreq: 4.1, pathStyle: "dive", variants: ["normal", "sprinter", "fat"], powerCut: false, fanGust: true, decoyChance: 0.35, strikes: 5, boss: false },
    { level: 19, name: "Streetlight Off", target: 13, halfFlybySec: 0.48, waveAmp: 23, waveFreq: 4.2, pathStyle: "drunk", variants: ["normal", "sprinter", "fat"], powerCut: false, fanGust: true, decoyChance: 0.35, strikes: 4, boss: false },
    { level: 20, name: "Phantom Moth", target: 14, halfFlybySec: 0.47, waveAmp: 24, waveFreq: 4.2, pathStyle: "drunk", variants: ["normal"], powerCut: true, fanGust: true, decoyChance: 0.4, strikes: 5, boss: true, bossDef: BOSS_DEFS[20], bossName: BOSS_DEFS[20].name },

    // Theme 5: Exam Week 3 AM (21-25) — Warm Study-Lamp Jitter & Sleepy Blink!
    { level: 21, name: "Syllabus Open", target: 14, halfFlybySec: 0.46, waveAmp: 24, waveFreq: 4.4, pathStyle: "drunk", variants: ["normal", "sprinter"], powerCut: false, fanGust: true, decoyChance: 0.35, strikes: 4, boss: false },
    { level: 22, name: "One Night Study", target: 14, halfFlybySec: 0.45, waveAmp: 24, waveFreq: 4.4, pathStyle: "dive", variants: ["sprinter", "fat"], powerCut: false, fanGust: true, decoyChance: 0.35, strikes: 4, boss: false },
    { level: 23, name: "PDF Won't Load", target: 15, halfFlybySec: 0.44, waveAmp: 24, waveFreq: 4.5, pathStyle: "drunk", variants: ["normal", "sprinter", "fat"], powerCut: false, fanGust: true, decoyChance: 0.45, strikes: 4, boss: false },
    { level: 24, name: "3 AM Regret", target: 15, halfFlybySec: 0.43, waveAmp: 24, waveFreq: 4.6, pathStyle: "drunk", variants: ["normal", "sprinter", "fat"], powerCut: false, fanGust: true, decoyChance: 0.42, strikes: 4, boss: false },
    { level: 25, name: "Arrears Squad", target: 16, halfFlybySec: 0.43, waveAmp: 25, waveFreq: 4.6, pathStyle: "drunk", variants: ["normal"], powerCut: false, fanGust: true, decoyChance: 0.45, strikes: 5, boss: true, bossDef: BOSS_DEFS[25], bossName: BOSS_DEFS[25].name },

    // Theme 6: Ernakulam Rain Storm (26-30) — Electric Storm Gusts (Darkness on Lvl 30 Final Boss!)
    { level: 26, name: "Lulu Traffic", target: 16, halfFlybySec: 0.42, waveAmp: 24, waveFreq: 4.6, pathStyle: "dive", variants: ["sprinter", "fat", "normal"], powerCut: false, fanGust: true, decoyChance: 0.4, strikes: 4, boss: false },
    { level: 27, name: "Infopark Flood", target: 16, halfFlybySec: 0.41, waveAmp: 25, waveFreq: 4.8, pathStyle: "drunk", variants: ["sprinter", "fat"], powerCut: false, fanGust: true, decoyChance: 0.45, strikes: 4, boss: false },
    { level: 28, name: "Kochi Metro Rush", target: 17, halfFlybySec: 0.41, waveAmp: 26, waveFreq: 4.8, pathStyle: "drunk", variants: ["sprinter", "fat", "normal"], powerCut: false, fanGust: true, decoyChance: 0.48, strikes: 4, boss: false },
    { level: 29, name: "Marine Drive Wind", target: 18, halfFlybySec: 0.40, waveAmp: 26, waveFreq: 5.0, pathStyle: "drunk", variants: ["sprinter", "fat"], powerCut: false, fanGust: true, decoyChance: 0.5, strikes: 3, boss: false },
    { level: 30, name: "KSEB Vampire King", target: 20, halfFlybySec: 0.39, waveAmp: 26, waveFreq: 5.0, pathStyle: "drunk", variants: ["normal"], powerCut: true, fanGust: true, decoyChance: 0.5, strikes: 5, boss: true, bossDef: BOSS_DEFS[30], bossName: BOSS_DEFS[30].name },
  ];

  function getThemeForLevel(lvl, overrideId = 0) {
    if (overrideId >= 1 && overrideId <= THEMES.length) {
      return THEMES[overrideId - 1];
    }
    const idx = Math.floor((Math.max(1, Number(lvl) || 1) - 1) / 5) % THEMES.length;
    return THEMES[idx];
  }

  function getUnlockedPowers(lvl, isAdmin = false) {
    if (isAdmin) return Object.keys(POWERS);
    return Object.values(POWERS)
      .filter((p) => Number(lvl) >= p.unlockLevel)
      .map((p) => p.id);
  }

  function getLevelBlueprint(lvl, adminLevelsOverride = null, defaultInc = 2) {
    const n = Math.max(1, Math.round(Number(lvl) || 1));
    let base;
    if (n <= LEVELS.length) {
      base = { ...LEVELS[n - 1] };
    } else {
      const extra = n - LEVELS.length;
      const isBoss = n % 5 === 0;
      const bDef = isBoss ? BOSS_DEFS[30] : null;
      base = {
        level: n,
        target: 20 + extra * Math.max(1, Number(defaultInc) || 2),
        halfFlybySec: 0.38,
        waveAmp: 26,
        waveFreq: 5.0,
        pathStyle: "drunk",
        variants: ["normal", "sprinter", "fat"],
        powerCut: n % 4 === 0,
        fanGust: true,
        decoyChance: 0.5,
        strikes: isBoss ? 5 : 3,
        boss: isBoss,
        bossDef: bDef,
        bossName: isBoss ? `Vampire Storm Lv.${n}` : null,
      };
    }

    if (Array.isArray(adminLevelsOverride) && n >= 1 && n <= adminLevelsOverride.length) {
      const ov = adminLevelsOverride[n - 1];
      const val = typeof ov === "object" && ov !== null ? Number(ov.target) : Number(ov);
      if (Number.isFinite(val) && val >= 1 && (adminLevelsOverride.length > 5 || n <= 5)) {
        base.target = Math.round(val);
      }
    }
    base.theme = getThemeForLevel(n);
    return base;
  }

  const exported = {
    THEMES,
    POWERS,
    LEVELS,
    BOSS_DEFS,
    BOSS_NAMES,
    RANK_FLAIR,
    getThemeForLevel,
    getUnlockedPowers,
    getLevelBlueprint,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.GoonLevels = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
