/**
 * Shared default content schema for Goon Shooter public pages.
 * Used by both Vercel (`api/app.js`) and the `/content-editor` reset buttons.
 */
"use strict";

const DEFAULT_SITE_CONTENT = {
  home: {
    heroBadge: "🦟 100% Free Browser Game • Mobile & Desktop",
    heroTitle: "The Late-Night Mosquito Hunt You Never Knew You Needed.",
    heroLead:
      "Turn up your volume, listen for the buzz in a cozy Gen-Z Kerala room, lead your shot, and wipe out 30 chaotic levels of mosquitoes, power cuts, and wild boss fights. No app download needed!",
    heroCtaPrimary: "▶ Play Goon Shooter Free",
    heroCtaSecondary: "🏆 Top 50 Board",
    heroCardTitle: "Ready in 2 Seconds",
    heroCardDesc:
      "Pick any nickname (no email needed!) or sign in to save your level progress & fight for the #1 Crown.",
    topHeading: "👑 Live Top 3 Legends",
    featuresHeading: "Why Friends Can't Stop Playing",
    features: [
      {
        icon: "🏠",
        title: "6 Kerala Gen-Z Themes",
        body: "Hostel Nights, Monsoon Power Cuts, Chaya Kada Rooftop blackouts, and wild boss encounters across 30 levels.",
      },
      {
        icon: "⚡",
        title: "Streak Superpowers",
        body: "Chain hits to earn Zap, Flash, Coil slow-mo, and homing Aim! Carry up to 5 of each into boss fights.",
      },
      {
        icon: "🎭",
        title: "Custom Faces & Regional Audio",
        body: "Upload your own face cutout sticker, unlock realistic Top-3 crowns & capes, and hear funny state-matched sound effects.",
      },
    ],
    stepsHeading: "How to Play in 3 Easy Steps",
    steps: [
      {
        icon: "1️⃣",
        title: "Listen & Lead Your Shot",
        body: "Aim slightly ahead of the buzzing mosquito so your shot intercepts it mid-air. You get 2 bullets per wave.",
      },
      {
        icon: "2️⃣",
        title: "Build Hit Streaks",
        body: "3 consecutive hits on Levels 1–10 (or 2 on Levels 11+) drop a bonus superpower & extra heart.",
      },
      {
        icon: "3️⃣",
        title: "Claim the #1 Crown",
        body: "Climb the shared leaderboard to equip the King Sniper crown & cape right inside the game!",
      },
    ],
    faqHeading: "Frequently Asked Questions",
    faqs: [
      {
        q: "What is Goon Shooter?",
        a: "Goon Shooter is a free, hand-drawn nighttime mosquito shooter game made in Kerala. Fight 30 levels of fast mosquitoes, power cuts, and boss battles right in your browser.",
      },
      {
        q: "Can I play on iPhone, Android, and laptop?",
        a: "Yes! It works smoothly on mobile touch and desktop trackpad/mouse, and supports Add to Home Screen as a lightweight web app.",
      },
      {
        q: "How do I create an account or save progress?",
        a: "Just enter any nickname when you tap Play (or visit Login). Returning with the same nickname and password resumes your exact level and leaderboard rank on any device.",
      },
    ],
    instagramUrl: "https://www.instagram.com/goon_shooter.in/?utm_source=ig_web_button_share_sheet",
    instagramHandle: "@goon_shooter.in",
  },
  howToPlay: {
    title: "How to Play Goon Shooter",
    lead: "Master the timing, streak powers, and Kerala room themes to snatch the #1 King Sniper crown.",
    ctaText: "▶ Jump Into Level 1",
    sections: [
      {
        title: "1. The Golden Rule: Lead Your Shot!",
        body: "Do not shoot straight on top of a moving mosquito — by the time your shot flies up, it will already be past! Instead, aim slightly ahead of the buzzing sound & flight path. You get 2 bullets per mosquito (or swarm wave).",
      },
      {
        title: "2. Streak Superpowers (Unlock Order & Hierarchy)",
        body: "- #4 ⚡ Zap (Level 1 Starter): Fast expanding electric shockwave around your bullet — forgiving aim without making it automatic.\n- #3 💡 Flash (Unlocks Level 6): Lights up pitch-black Power Cut & rooftop blackout rounds!\n- #2 🌀 Coil (Unlocks Level 11): Good Knight slow-mo that dramatically slows fast higher-level mosquitoes until they cross the screen.\n- #1 🧲 Aim (Unlocks Level 16): Top-tier homing aim — your shot locks on and curves straight into the target!\nChain 3 consecutive hits on Levels 1–10 (or 2 hits on Levels 11+) to earn +1 power and a bonus heart! You can carry up to 5 of each power across levels.",
      },
      {
        title: "3. The 30-Level Kerala Campaign",
        body: "Themes shift every 5 levels with distinct environmental twists and boss battles — from cozy Hostel Nights and Monsoon Power Cuts to Chaya Kada Rooftop blackouts and the final Boss showdown. Defeated bosses stay knocked out until the next level as a trophy motivation!",
      },
      {
        title: "4. Top-3 Crowns & Accessories",
        body: "The live global Top 3 automatically wear in-game gear: #1 King Sniper (3D Golden Crown & Velvet Cape), #2 Silver Swatter (Metallic Headband & Medal), and #3 Bronze Clapper (Backward Cap & Shield). Get overtaken and the crown transfers instantly with a live announcement!",
      },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    updatedLabel: "December 2026",
    sections: [
      {
        title: "What We Store",
        body: "To save your game progress and show you on the shared leaderboard, Goon Shooter stores:\n- Your chosen nickname and salted PBKDF2 password hash (or Google account identifier if you choose Sign in with Google).\n- Gameplay stats: level progress, best score, stars, accuracy, play counts, and attempt history.\n- Optional profile photo and custom character face cutout uploaded by you.\n- Approximate city/state/country derived from your IP address (used only to serve regional sound effects and visible only to the game admin — never shown on the public leaderboard).\n- Feedback or bug reports you voluntarily submit.",
      },
      {
        title: "Cookies",
        body: "We use secure HttpOnly session cookies solely to keep you logged in and protect admin actions. We do not sell your data or run third-party ad tracking cookies.",
      },
      {
        title: "Account Removal & Contact",
        body: "Want your account or uploaded images deleted? Submit a request through the in-game Feedback button, email goonshootersupport@gmail.com, or message us on Instagram (@goon_shooter.in).",
      },
    ],
  },
  terms: {
    title: "Terms of Use",
    updatedLabel: "December 2026",
    sections: [
      {
        title: "Fun Personal Game",
        body: "Goon Shooter is a free, lighthearted browser game created for entertainment. Play fairly and enjoy competing with friends on the shared leaderboard.",
      },
      {
        title: "Fair Play, Photos & 18+ Notice",
        body: "- Goon Shooter is an 18+ cartoon parody featuring mature humor and strong language in multiple languages (no nudity).\n- Do not upload someone else's real photo without consent, explicit nudity, hate speech, or illegal content in avatars, custom faces, or feedback.\n- Do not spam API endpoints or exploit bugs to fake leaderboard scores.\n- Admins may remove avatars, accounts, scores, or feedback that violate these rules. Contact: goonshootersupport@gmail.com",
      },
      {
        title: "Availability",
        body: 'The game is provided "as is" on free cloud infrastructure and may occasionally pause or undergo maintenance updates.',
      },
    ],
  },
  leaderboard: {
    title: "🏆 Top 50 Leaderboard",
    subtitle: "Live rankings across all players.",
    ctaText: "Beat These Scores →",
  },
  login: {
    title: "Player Login",
    subtitle: "New nickname? You'll be signed up automatically! Returning? Jump right back into your saved level.",
    nickLabel: "Nickname *",
    nickPlaceholder: "Any fun nickname...",
    passLabel: "Password (optional)",
    passHint: "No password? We'll use 1234 as your password.",
    submitText: "Play Goon Shooter",
  },
  notFound: {
    emoji: "🦟",
    title: "Missed That Page! (404)",
    message: "That mosquito flew off somewhere else.",
    homeBtnText: "Home",
    playBtnText: "▶ Play Game",
  },
  maintenance: {
    enabled: false,
    emoji: "🛠️",
    title: "Be Right Back!",
    message: "We're updating Goon Shooter with fresh fixes and upgrades. Hang tight — we'll be back shortly!",
    eta: "Back in a few minutes",
    instagramUrl: "https://www.instagram.com/goon_shooter.in/?utm_source=ig_web_button_share_sheet",
    instagramHandle: "@goon_shooter.in",
  },
  ageGate: {
    enabled: true,
    badge: "18+ MATURE PARODY",
    title: "Heads Up — 18+ Humor & Audio!",
    message: "Goon Shooter is a lighthearted cartoon parody made for adults. It contains no nudity, but includes mature humor and strong language in its audio clips.",
    audioHint: "🎧 Headphones recommended (or tap Mute inside the game).",
    confirmText: "I'm 18+ — Enter",
    leaveText: "Leave",
  },
  branding: {
    bgBlurDesktop: 1,
    bgBlurMobile: 0.8,
    bgBrightness: 0.86,
  },
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = { DEFAULT_SITE_CONTENT };
}
if (typeof window !== "undefined") {
  window.DEFAULT_SITE_CONTENT = DEFAULT_SITE_CONTENT;
}
