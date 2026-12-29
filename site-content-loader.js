/**
 * Safely applies admin-edited content from `/api/content` onto public pages
 * (`home`, `howToPlay`, `privacy`, `terms`, `leaderboard`, `login`, `notFound`)
 * and enforces admin-controlled Maintenance Mode (pure DOM textContent — ZERO XSS!).
 */
(async () => {
  "use strict";
  const pageKey = document.body && document.body.dataset ? document.body.dataset.contentPage : "";

  function showMaintenanceOverlay(m, isAdminView = false) {
    if (isAdminView) {
      if (document.getElementById("gsMaintAdminBanner")) return;
      const bar = document.createElement("div");
      bar.id = "gsMaintAdminBanner";
      bar.style.cssText =
        "position:fixed;top:0;left:0;right:0;z-index:9998;background:#b22633;color:#fff;font:800 12px/1.3 Nunito,system-ui,sans-serif;text-align:center;padding:5px 10px;box-shadow:0 2px 8px rgba(0,0,0,0.35);";
      bar.textContent = "🛠️ Maintenance Mode is ON — only you (admin) can view & test this page.";
      const link = document.createElement("a");
      link.href = "/content-editor";
      link.style.cssText = "color:#ffe285;margin-left:8px;text-decoration:underline;";
      link.textContent = "Manage →";
      bar.appendChild(link);
      document.body.appendChild(bar);
      return;
    }

    if (document.getElementById("gsMaintScreen")) return;
    const wrap = document.createElement("div");
    wrap.id = "gsMaintScreen";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.style.cssText =
      "position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;background:radial-gradient(ellipse at 20% 10%,rgba(114,158,255,0.22),transparent 46%),linear-gradient(180deg,#1c2436,#2b384e);font-family:Nunito,system-ui,sans-serif;";

    const card = document.createElement("div");
    card.style.cssText =
      "position:relative;max-width:440px;width:100%;background:#fffdf6;color:#1e2329;border:2.5px solid #141925;border-radius:18px;box-shadow:6px 7px 0 rgba(0,0,0,0.45);padding:28px 24px;text-align:center;";

    const tape = document.createElement("div");
    tape.style.cssText =
      "position:absolute;top:-11px;left:50%;transform:translateX(-50%) rotate(-2deg);width:78px;height:20px;background:rgba(255,226,133,0.86);border:1.5px solid rgba(30,35,41,0.25);border-radius:3px;";
    card.appendChild(tape);

    const em = document.createElement("div");
    em.style.cssText = "font-size:3rem;line-height:1.1;margin-bottom:8px;";
    em.textContent = m.emoji || "🛠️";
    card.appendChild(em);

    if (m.eta) {
      const badge = document.createElement("span");
      badge.style.cssText =
        "display:inline-block;background:#fff1bf;color:#7a4f00;border:1.5px solid #e0a92d;border-radius:999px;padding:3px 12px;font-size:0.78rem;font-weight:800;margin-bottom:10px;";
      badge.textContent = m.eta;
      card.appendChild(badge);
    }

    const h1 = document.createElement("h1");
    h1.style.cssText = "font-family:Fredoka,Nunito,system-ui,sans-serif;font-size:1.55rem;line-height:1.15;margin:0 0 10px;color:#1e2329;";
    h1.textContent = m.title || "Be Right Back!";
    card.appendChild(h1);

    const p = document.createElement("p");
    p.style.cssText = "margin:0 0 16px;font-size:0.95rem;font-weight:700;color:#4e5660;line-height:1.5;white-space:pre-line;";
    p.textContent = m.message || "We're performing quick updates. Please check back shortly!";
    card.appendChild(p);

    if (m.instagramUrl && /^https?:\/\//i.test(m.instagramUrl)) {
      const ig = document.createElement("a");
      ig.href = m.instagramUrl;
      ig.target = "_blank";
      ig.rel = "noopener noreferrer";
      ig.style.cssText =
        "display:inline-flex;align-items:center;gap:6px;background:linear-gradient(180deg,#ffe999,#f4bd46);color:#1e2329;font-weight:900;font-size:0.9rem;text-decoration:none;padding:9px 18px;border:2px solid #141925;border-radius:12px;box-shadow:2px 3px 0 rgba(0,0,0,0.4);";
      ig.textContent = `Updates on ${m.instagramHandle || "Instagram"} →`;
      card.appendChild(ig);
    }

    if (m._previewMode) {
      const closePrev = document.createElement("button");
      closePrev.type = "button";
      closePrev.style.cssText =
        "display:block;margin:12px auto 0;font:800 0.8rem/1.2 Nunito,system-ui,sans-serif;padding:6px 14px;border-radius:999px;border:1.5px solid rgba(30,35,41,0.35);background:#f2eee2;color:#1e2329;cursor:pointer;";
      closePrev.textContent = "✕ Close Preview";
      closePrev.addEventListener("click", () => {
        wrap.remove();
        document.body.style.overflow = "";
      });
      card.appendChild(closePrev);
    }

    wrap.appendChild(card);
    document.body.style.overflow = "hidden";
    document.body.appendChild(wrap);
  }

  window.GoonShowMaintenance = showMaintenanceOverlay;

  const AGE_GATE_PREFIX = "gs_age_ok_v2_";
  const DEFAULT_UNDER18_URL = "https://youtu.be/e_04ZrNroTo?si=S_t_foPPhzHW9qNp";
  const DEFAULT_AGE_GATE = {
    enabled: true,
    badge: "18+ MATURE PARODY",
    title: "Heads Up — 18+ Humor & Audio!",
    message:
      "Goon Shooter is a lighthearted cartoon parody made for adults. It contains no nudity, but includes mature humor and strong language in its audio clips.",
    audioHint: "🎧 Headphones recommended (or tap Mute inside the game).",
    confirmText: "I'm 18+ — Enter",
    leaveText: "NO I am not 18",
    leaveUrl: DEFAULT_UNDER18_URL,
  };

  function getSafeRedirectUrl(rawUrl) {
    const s = String(rawUrl || "").trim();
    if (!s) return DEFAULT_UNDER18_URL;
    try {
      const parsed = new URL(s);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.href;
      }
    } catch (_) {}
    return "";
  }

  let cachedAgeGateCfg = { ...DEFAULT_AGE_GATE };

  function ageGateKeyFor(accountKey) {
    const clean = String(accountKey || "").trim().toLowerCase();
    return clean ? `${AGE_GATE_PREFIX}${clean}` : `${AGE_GATE_PREFIX}guest`;
  }

  function hasAcceptedAgeGate(accountKey) {
    try {
      return localStorage.getItem(ageGateKeyFor(accountKey)) === "1";
    } catch (_) {
      return false;
    }
  }

  function showAgeGate(opts = {}) {
    const g = { ...DEFAULT_AGE_GATE, ...(cachedAgeGateCfg || {}) };
    const storageKey = ageGateKeyFor(opts.accountKey);
    const isPreview = Boolean(opts.preview);
    if (!isPreview && !g.enabled) {
      opts.onConfirm?.();
      return;
    }
    if (!isPreview && hasAcceptedAgeGate(opts.accountKey)) {
      opts.onConfirm?.();
      return;
    }
    if (document.getElementById("gsAgeGate") || document.getElementById("gsMaintScreen")) return;

    const wrap = document.createElement("div");
    wrap.id = "gsAgeGate";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-label", "18+ Content Warning");
    wrap.style.cssText =
      "position:fixed;inset:0;z-index:99990;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(12,17,28,0.88);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);font-family:Nunito,system-ui,sans-serif;";

    const card = document.createElement("div");
    card.style.cssText =
      "position:relative;max-width:420px;width:100%;background:#fffdf6;color:#1e2329;border:2.5px solid #141925;border-radius:18px;box-shadow:6px 7px 0 rgba(0,0,0,0.5);padding:24px 20px 20px;text-align:center;";

    const tape = document.createElement("div");
    tape.style.cssText =
      "position:absolute;top:-11px;left:50%;transform:translateX(-50%) rotate(-2deg);width:76px;height:19px;background:rgba(255,226,133,0.88);border:1.5px solid rgba(30,35,41,0.25);border-radius:3px;";
    card.appendChild(tape);

    const badge = document.createElement("span");
    badge.style.cssText =
      "display:inline-block;background:#ffe3e6;color:#a61c29;border:1.8px solid #d93b48;border-radius:999px;padding:3px 12px;font-size:0.74rem;font-weight:900;letter-spacing:0.06em;margin-bottom:10px;";
    badge.textContent = g.badge || "18+ MATURE PARODY";
    card.appendChild(badge);

    const h1 = document.createElement("h2");
    h1.style.cssText =
      "font-family:Fredoka,Nunito,system-ui,sans-serif;font-size:1.38rem;line-height:1.18;margin:0 0 8px;color:#1e2329;";
    h1.textContent = g.title || "Heads Up — 18+ Humor & Audio!";
    card.appendChild(h1);

    const p = document.createElement("p");
    p.style.cssText =
      "margin:0 0 10px;font-size:0.9rem;font-weight:700;color:#4e5660;line-height:1.45;";
    p.textContent = g.message || DEFAULT_AGE_GATE.message;
    card.appendChild(p);

    if (g.audioHint) {
      const hint = document.createElement("div");
      hint.style.cssText =
        "background:#f4efe1;border:1.5px dashed rgba(30,35,41,0.28);border-radius:10px;padding:7px 10px;font-size:0.82rem;font-weight:800;color:#2b3138;margin:0 0 10px;";
      hint.textContent = g.audioHint;
      card.appendChild(hint);
    }

    // Direct Mute / Unmute toggle right inside the 18+ popup!
    if (typeof opts.onToggleMute === "function") {
      let curMuted = Boolean(opts.isMuted);
      const muteBtnEl = document.createElement("button");
      muteBtnEl.id = "gsAgeGateMuteBtn";
      muteBtnEl.type = "button";
      const paintMute = () => {
        muteBtnEl.setAttribute("aria-pressed", String(curMuted));
        muteBtnEl.textContent = curMuted ? "🔇 Audio Muted — Tap to Unmute" : "🔊 Mute Game Audio";
        muteBtnEl.style.background = curMuted ? "#e8f1ff" : "#fff";
        muteBtnEl.style.borderColor = curMuted ? "#2d62a3" : "#141925";
        muteBtnEl.style.color = curMuted ? "#1f4f8a" : "#1e2329";
      };
      muteBtnEl.style.cssText =
        "width:100%;min-height:42px;margin:0 0 12px;padding:8px 12px;border-radius:12px;border:2px solid #141925;font-family:inherit;font-weight:900;font-size:0.88rem;cursor:pointer;box-shadow:1.5px 2px 0 rgba(0,0,0,0.28);";
      paintMute();
      muteBtnEl.addEventListener("click", () => {
        curMuted = Boolean(opts.onToggleMute());
        paintMute();
      });
      card.appendChild(muteBtnEl);
    }

    const row = document.createElement("div");
    row.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:9px;";

    const leaveBtn = document.createElement("button");
    leaveBtn.type = "button";
    leaveBtn.style.cssText =
      "font-family:inherit;font-weight:900;font-size:0.86rem;line-height:1.2;min-height:46px;padding:8px 10px;border-radius:12px;border:2px solid #141925;background:#f2eee2;color:#1e2329;cursor:pointer;box-shadow:2px 2.5px 0 rgba(0,0,0,0.35);";
    leaveBtn.textContent = g.leaveText || "NO I am not 18";
    leaveBtn.addEventListener("click", () => {
      if (isPreview) {
        wrap.remove();
        document.body.style.overflow = prevOverflow;
        return;
      }
      const targetUrl = getSafeRedirectUrl(g.leaveUrl);
      if (!targetUrl) {
        location.href = "/";
        return;
      }
      let leftPage = false;
      const cancelFallback = () => {
        leftPage = true;
        clearTimeout(fallbackTimer);
      };
      const fallbackTimer = setTimeout(() => {
        if (!leftPage && document.visibilityState !== "hidden") {
          location.href = "/";
        }
      }, 2500);
      window.addEventListener("pagehide", cancelFallback, { once: true });
      window.addEventListener("beforeunload", cancelFallback, { once: true });
      document.addEventListener(
        "visibilitychange",
        () => {
          if (document.visibilityState === "hidden") cancelFallback();
        },
        { once: true }
      );
      try {
        location.assign(targetUrl);
      } catch (_) {
        cancelFallback();
        location.href = "/";
      }
    });

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.style.cssText =
      "font-family:inherit;font-weight:900;font-size:0.86rem;line-height:1.2;min-height:46px;padding:8px 10px;border-radius:12px;border:2px solid #141925;background:linear-gradient(180deg,#ffe999,#f4bd46);color:#1e2329;cursor:pointer;box-shadow:2px 2.5px 0 rgba(0,0,0,0.4);";
    okBtn.textContent = g.confirmText || "I'm 18+ — Enter";
    okBtn.addEventListener("click", () => {
      if (!isPreview) {
        try {
          localStorage.setItem(storageKey, "1");
        } catch (_) {}
      }
      wrap.remove();
      document.body.style.overflow = prevOverflow;
      opts.onConfirm?.();
    });

    row.append(leaveBtn, okBtn);
    card.appendChild(row);
    wrap.appendChild(card);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.appendChild(wrap);
  }

  window.GoonShowAgeGate = showAgeGate;
  window.GoonHasAcceptedAgeGate = hasAcceptedAgeGate;
  window.GoonContentReady = null;

  function renderRichBody(container, text) {
    container.innerHTML = "";
    const lines = String(text || "").split(/\r?\n/);
    let ul = null;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        ul = null;
        continue;
      }
      if (line.startsWith("- ") || line.startsWith("* ")) {
        if (!ul) {
          ul = document.createElement("ul");
          container.appendChild(ul);
        }
        const li = document.createElement("li");
        li.textContent = line.slice(2).trim();
        ul.appendChild(li);
      } else {
        ul = null;
        const p = document.createElement("p");
        p.textContent = line;
        container.appendChild(p);
      }
    }
  }

  function setText(id, val) {
    if (!val) return;
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  }

  // Wait for DOM content only inside async loader after try starts
  window.GoonContentReady = (async () => {
  try {
    const res = await fetch("/api/content");
    if (!res.ok) return;
    const payload = await res.json();
    const content = payload && payload.content ? payload.content : {};

    // Maintenance Mode check (keeps /privacy and /terms accessible for legal/OAuth compliance!)
    const previewMode = new URLSearchParams(location.search).get("preview") || "";
    const maint = content.maintenance;
    if (previewMode === "maintenance") {
      showMaintenanceOverlay({ ...(maint || {}), _previewMode: true }, false);
    } else if (maint && maint.enabled && !["privacy", "terms"].includes(pageKey)) {
      let isAdmin = false;
      try {
        const s = await (await fetch("/api/admin/session", { credentials: "same-origin", cache: "no-store" })).json();
        isAdmin = Boolean(s && s.authenticated);
      } catch (_) {}
      showMaintenanceOverlay(maint, isAdmin);
      if (!isAdmin) return;
    }

    // Cache 18+ Gate config for `/play` (ONLY shown after login/signup, never on landing/info pages!)
    if (content.ageGate && typeof content.ageGate === "object") {
      cachedAgeGateCfg = { ...DEFAULT_AGE_GATE, ...content.ageGate };
    }
    window.GoonAgeGateConfig = cachedAgeGateCfg;

    if (previewMode === "ageGate") {
      let demoMuted = false;
      showAgeGate({
        preview: true,
        isMuted: demoMuted,
        onToggleMute: () => {
          demoMuted = !demoMuted;
          return demoMuted;
        },
      });
    }

    // Apply custom branding images & background tuning (strictly relative `/api/media/...` URLs only!)
    const br = content.branding && typeof content.branding === "object" ? content.branding : null;
    if (br) {
      const safeMediaUrl = (v) => {
        const s = String(v || "").trim();
        return /^\/api\/media\/[a-zA-Z]+(\?v=\d+)?$/.test(s) ? s : "";
      };
      const logoUrl = safeMediaUrl(br.logo);
      if (logoUrl) {
        document.querySelectorAll(".pg-brand img, .brand-logo").forEach((img) => {
          img.src = logoUrl;
        });
        const fav = document.querySelector('link[rel="icon"]');
        if (fav) {
          fav.href = logoUrl;
          fav.removeAttribute("type");
        }
        const touch = document.querySelector('link[rel="apple-touch-icon"]');
        if (touch) touch.href = logoUrl;
      }
      const heroArtUrl = safeMediaUrl(br.heroArt);
      if (heroArtUrl) {
        const art = document.getElementById("homeHeroArtImg");
        if (art) art.src = heroArtUrl;
      }
      const bgDesk = safeMediaUrl(br.bgDesktop);
      const bgMob = safeMediaUrl(br.bgMobile);
      const hasBlur = br.bgBlurDesktop != null || br.bgBlurMobile != null || br.bgBrightness != null;
      if (pageKey && (bgDesk || bgMob || hasBlur)) {
        const clamp = (v, lo, hi, fb) => {
          const n = Number(v);
          return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fb;
        };
        const bd = clamp(br.bgBlurDesktop, 0, 12, 1);
        const bm = clamp(br.bgBlurMobile, 0, 12, 0.8);
        const bri = clamp(br.bgBrightness, 0.45, 1.1, 0.86);
        let st = document.getElementById("gsDynamicBranding");
        if (!st) {
          st = document.createElement("style");
          st.id = "gsDynamicBranding";
          document.head.appendChild(st);
        }
        st.textContent =
          `body::before {` +
          (bgDesk ? `background-image:url("${bgDesk}") !important;` : "") +
          `filter:blur(${bd}px) brightness(${bri}) saturate(1.06) !important;}` +
          `@media (max-width:1024px){body::before{` +
          (bgMob ? `background-image:url("${bgMob}") !important;` : "") +
          `filter:blur(${bm}px) brightness(${bri}) saturate(1.05) !important;}}`;
      }
    }

    if (!pageKey) return;
    const d = content[pageKey];
    if (!d || typeof d !== "object") return;

    if (pageKey === "home") {
      setText("homeHeroBadge", d.heroBadge);
      setText("homeHeroTitle", d.heroTitle);
      setText("homeHeroLead", d.heroLead);
      setText("homeCtaPrimary", d.heroCtaPrimary);
      setText("homeCtaSecondary", d.heroCtaSecondary);
      setText("homeHeroCardTitle", d.heroCardTitle);
      setText("homeHeroCardDesc", d.heroCardDesc);
      setText("liveTopHeading", d.topHeading);
      setText("homeFeaturesHeading", d.featuresHeading);
      setText("homeStepsHeading", d.stepsHeading);
      setText("homeFaqHeading", d.faqHeading);

      if (Array.isArray(d.features) && d.features.length) {
        const host = document.getElementById("homeFeaturesGrid");
        if (host) {
          host.innerHTML = "";
          for (const f of d.features) {
            const art = document.createElement("article");
            art.className = "pg-feat-card";
            const ic = document.createElement("span");
            ic.className = "pg-feat-icon";
            ic.setAttribute("aria-hidden", "true");
            ic.textContent = f.icon || "✨";
            const h3 = document.createElement("h3");
            h3.textContent = f.title || "";
            const p = document.createElement("p");
            p.textContent = f.body || "";
            art.append(ic, h3, p);
            host.appendChild(art);
          }
        }
      }

      if (Array.isArray(d.steps) && d.steps.length) {
        const host = document.getElementById("homeStepsGrid");
        if (host) {
          host.innerHTML = "";
          for (const s of d.steps) {
            const card = document.createElement("div");
            card.className = "pg-feat-card";
            const ic = document.createElement("span");
            ic.className = "pg-feat-icon";
            ic.setAttribute("aria-hidden", "true");
            ic.textContent = s.icon || "▶";
            const h3 = document.createElement("h3");
            h3.textContent = s.title || "";
            const p = document.createElement("p");
            p.textContent = s.body || "";
            card.append(ic, h3, p);
            host.appendChild(card);
          }
        }
      }

      if (Array.isArray(d.faqs) && d.faqs.length) {
        const host = document.getElementById("homeFaqList");
        if (host) {
          host.innerHTML = "";
          for (const q of d.faqs) {
            const det = document.createElement("details");
            const sum = document.createElement("summary");
            sum.textContent = q.q || "";
            const p = document.createElement("p");
            p.textContent = q.a || "";
            det.append(sum, p);
            host.appendChild(det);
          }
        }
      }

      if (d.instagramUrl || d.instagramHandle) {
        const link = document.getElementById("homeFooterIg");
        if (link) {
          if (d.instagramUrl && /^https?:\/\//i.test(d.instagramUrl)) link.href = d.instagramUrl;
          if (d.instagramHandle) link.textContent = d.instagramHandle;
        }
      }
    } else if (pageKey === "howToPlay") {
      setText("htpTitle", d.title);
      setText("htpLead", d.lead);
      setText("htpCta", d.ctaText);
      if (Array.isArray(d.sections) && d.sections.length) {
        const host = document.getElementById("htpSections");
        if (host) {
          host.innerHTML = "";
          for (const s of d.sections) {
            const h2 = document.createElement("h2");
            h2.textContent = s.title || "";
            const body = document.createElement("div");
            renderRichBody(body, s.body || "");
            host.append(h2, body);
          }
        }
      }
    } else if (pageKey === "leaderboard") {
      setText("lbTitle", d.title);
      setText("lbCtaBtn", d.ctaText);
      if (d.subtitle) {
        const sub = document.getElementById("lbSub");
        if (sub) sub.textContent = d.subtitle;
      }
    } else if (pageKey === "login") {
      setText("loginPageTitle", d.title);
      setText("loginPageSubtitle", d.subtitle);
      setText("loginNickLabel", d.nickLabel);
      setText("loginPassLabel", d.passLabel);
      setText("loginPassHint", d.passHint);
      setText("loginSubmitBtn", d.submitText);
      if (d.nickPlaceholder) {
        const ni = document.getElementById("pgNick");
        if (ni) ni.placeholder = String(d.nickPlaceholder);
      }
    } else if (pageKey === "notFound") {
      setText("nfEmoji", d.emoji);
      setText("nfTitle", d.title);
      setText("nfMsg", d.message);
      setText("nfHomeBtn", d.homeBtnText);
      setText("nfPlayBtn", d.playBtnText);
    } else if (pageKey === "privacy" || pageKey === "terms") {
      const pfx = pageKey === "privacy" ? "privacy" : "terms";
      setText(`${pfx}Title`, d.title);
      if (d.updatedLabel) {
        const upd = document.getElementById(`${pfx}Updated`);
        if (upd) upd.textContent = `Last updated: ${d.updatedLabel}`;
      }
      if (Array.isArray(d.sections) && d.sections.length) {
        const host = document.getElementById(`${pfx}Sections`);
        if (host) {
          host.innerHTML = "";
          for (const s of d.sections) {
            const h2 = document.createElement("h2");
            h2.textContent = s.title || "";
            const body = document.createElement("div");
            renderRichBody(body, s.body || "");
            host.append(h2, body);
          }
        }
      }
    }
  } catch (_) {}
  })();
})();
