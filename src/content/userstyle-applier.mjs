import { normalizeSiteEntry, getActiveProfile } from "../core/styles-store.mjs";

const AUTO_STYLE_ID = "llimphi-auto-userstyle";

async function applyStoredUserstyle() {
  const hostname = window.location.hostname || "local";
  const legacyKey = `llimphi_site_${hostname}`;
  try {
    const res = await chrome.storage.local.get(["llimphi_sites", legacyKey]);
    const sites = (res && res.llimphi_sites) || {};
    const entry = normalizeSiteEntry(sites[hostname], res ? res[legacyKey] : null);
    if (!entry.autoApply) return;

    const prof = getActiveProfile(entry);
    const cssText = prof?.css || "";
    if (!cssText.trim()) return;

    let styleEl = document.getElementById(AUTO_STYLE_ID);
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = AUTO_STYLE_ID;
      styleEl.setAttribute("data-llimphi-ui", "true");
      (document.head || document.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = cssText;
  } catch {
    // Silencioso en páginas restringidas
  }
}

applyStoredUserstyle();
