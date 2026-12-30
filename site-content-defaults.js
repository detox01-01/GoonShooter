/**
 * Shared default content schema for Goon Shooter public pages.
 * Used by both Vercel (`api/app.js`) and the `/content-editor` reset buttons.
 */
"use strict";

const DEFAULT_SITE_CONTENT = {
  home: {
    heroBadge: "🎧 Free Browser Arcade Game • Headphones Strongly Advised",
    heroTitle: "No Protection. No Mercy. Just Shoot Your Shots And Never Regret.",
    heroLead:
      "Some like it fast. Others take their time. Everyone wants a long streak. You planned an early night; three hours later, you're under the blanket, sweating, making noises, chasing your personal best. Mosquitoes drop. Tissues appear. Somebody's getting wiped out.",
    heroCtaPrimary: "▶ Start Your Session",
    heroCtaSecondary: "🏆 See Who Came First",
    heroCardTitle: "Finishes in 2 Seconds",
    heroCardDesc:
      "See how long you last, no email needed — pick a sneaky nickname (or use Google) and prove you have the best hand control on the Leaderboard.",
    topHeading: "👑 Top 3 Night Shooters",
    featuresHeading: "Why Nobody Leaves Their Room Anymore",
    features: [
      {
        icon: "🛌",
        title: "6 Steamy Late-Night Rooms",
        body: "From Hostel Beds to KSEB Power Cuts where nobody can see what your hand is doing — 30 levels plus 6 boss fights that won't go down easy.",
      },
      {
        icon: "💦",
        title: "Pure Aim. Zero Guns.",
        body: "Forget rifles. One well-timed upward shot is all it takes — plus Zap, Flash, Coil slow-mo, and Homing Aim when you need help finishing.",
      },
      {
        icon: "🎧",
        title: "Audio That Ruins Reputations",
        body: "Meme sounds on arrival, wildly questionable reactions on every hit, custom player faces, and Top-3 crowns for the fastest hands in Kerala.",
      },
    ],
    stepsHeading: "How to Make a Perfect Shot",
    steps: [
      {
        icon: "1️⃣",
        title: "Wait for the Right Moment",
        body: "Don't blow your shot early — aim slightly ahead of the buzz so your release lands right on target. You only get 2 shots per round, champ.",
      },
      {
        icon: "2️⃣",
        title: "Keep the Rhythm Going",
        body: "Hit back-to-back streaks (3 in a row on Levels 1–10, just 2 after Level 11) to unlock superpowers, bonus hearts, and extra tissues on the floor.",
      },
      {
        icon: "3️⃣",
        title: "Claim the #1 Crown",
        body: "Climb the Top 50 board, steal the King Sniper crown, and try explaining to your mom why your browser game sounds like that.",
      },
    ],
    faqHeading: "Frequently Asked (Slightly Awkward) Questions",
    faqs: [
      {
        q: "Wait… what actually IS Goon Shooter?",
        a: "Relax — it's a cheeky cartoon parody mosquito game made in Kerala. You're stuck in bed at 2 AM knocking out buzzing mosquitoes with suspicious timing, unhinged meme audio, and way too much confidence.",
      },
      {
        q: "Should I play this on full speaker next to my parents?",
        a: "Only if you want a very long, silent breakfast tomorrow morning. Wear headphones, or smash the Mute button the second you enter.",
      },
      {
        q: "Does it work smoothly with one hand on my phone?",
        a: "Yes — built specifically for one-handed mobile play AND laptop trackpads. It even supports Add to Home Screen, if you're brave enough to leave that icon where people can see it.",
      },
      {
        q: "Can my friends see my progress or steal my spot?",
        a: "Pick any nickname and password (or Link Google) to save your score, accuracy, stars, and Top-50 rank — and watch the group chat panic when your name overtakes theirs.",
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
        title: "Cookies & Local Storage",
        body: "We use secure HttpOnly session cookies solely to keep you logged in and protect admin actions, plus per-account browser localStorage to remember your 18+ confirmation, tutorial completion, notification read/clear status, and offline progress backup. We do not sell your data or run third-party ad tracking cookies.",
      },
      {
        title: "Account Removal & Contact",
        body: "You can permanently delete your account, saved progress, and uploaded images anytime inside the game under Profile → Delete Account (type DELETE to confirm). For help or privacy requests, use the in-game Feedback button, email goonshootersupport@gmail.com, or message us on Instagram (@goon_shooter.in).",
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
    leaveText: "NO I am not 18",
    leaveUrl: "https://youtu.be/e_04ZrNroTo?si=S_t_foPPhzHW9qNp",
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
