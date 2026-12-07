import { READABILITY_CSS } from "../core/readability.mjs";

const READABILITY_ID = "llimphi-readability-style";

(function toggleReadability() {
  const existing = document.getElementById(READABILITY_ID);
  if (existing) {
    existing.remove();
    return;
  }
  const style = document.createElement("style");
  style.id = READABILITY_ID;
  style.setAttribute("data-llimphi-ui", "true");
  style.textContent = READABILITY_CSS;
  (document.head || document.documentElement).appendChild(style);
})();
