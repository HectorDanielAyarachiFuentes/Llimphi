export const KEYFRAME_PRESETS = {
  "llimphi-fade-in": {
    label: "Entrada suave (Fade In)",
    keyframes: "@keyframes llimphi-fade-in {\n  from { opacity: 0; transform: translateY(10px); }\n  to { opacity: 1; transform: translateY(0); }\n}",
    animation: "llimphi-fade-in 0.55s cubic-bezier(0.16, 1, 0.3, 1) both",
  },
  "llimphi-pulse": {
    label: "Pulso sutil",
    keyframes: "@keyframes llimphi-pulse {\n  0%, 100% { transform: scale(1); }\n  50% { transform: scale(1.03); }\n}",
    animation: "llimphi-pulse 2s ease-in-out infinite",
  },
  "llimphi-float": {
    label: "Flotación",
    keyframes: "@keyframes llimphi-float {\n  0%, 100% { transform: translateY(0px); }\n  50% { transform: translateY(-6px); }\n}",
    animation: "llimphi-float 3s ease-in-out infinite",
  },
  "llimphi-pop": {
    label: "Pop elástico",
    keyframes: "@keyframes llimphi-pop {\n  0% { transform: scale(0.92); opacity: 0; }\n  70% { transform: scale(1.03); opacity: 1; }\n  100% { transform: scale(1); }\n}",
    animation: "llimphi-pop 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) both",
  },
};

export class CssRuleEngine {
  constructor() {
    this.rules = {}; // { [mediaKey]: { [selector]: { [prop]: val } } }  mediaKey = "base" | "@media (...)" | "@container (...)"
    this.customRawBlocks = []; // extra @keyframes / @import / raw blocks preserved when editing CSS code
    this.keyframes = new Set();
    this.history = [];
    this.future = [];
  }

  snapshot() {
    return JSON.stringify({
      rules: this.rules,
      customRawBlocks: this.customRawBlocks,
      keyframes: Array.from(this.keyframes),
    });
  }

  restoreSnapshot(raw) {
    const parsed = JSON.parse(raw);
    this.rules = parsed.rules || {};
    this.customRawBlocks = parsed.customRawBlocks || [];
    this.keyframes = new Set(parsed.keyframes || []);
  }

  pushHistory() {
    const snap = this.snapshot();
    if (this.history[this.history.length - 1] !== snap) {
      this.history.push(snap);
      if (this.history.length > 60) this.history.shift();
      this.future = [];
    }
  }

  canUndo() {
    return this.history.length > 0;
  }

  canRedo() {
    return this.future.length > 0;
  }

  undo() {
    if (!this.history.length) return false;
    this.future.push(this.snapshot());
    const prev = this.history.pop();
    this.restoreSnapshot(prev);
    return true;
  }

  redo() {
    if (!this.future.length) return false;
    this.history.push(this.snapshot());
    const next = this.future.pop();
    this.restoreSnapshot(next);
    return true;
  }

  setProperty(selector, prop, value, mediaKey = "base") {
    if (!selector || !prop) return;
    this.pushHistory();
    const cleanVal = String(value ?? "").trim();
    if (!cleanVal) {
      this.removePropertyInternal(selector, prop, mediaKey);
      return;
    }
    if (!this.rules[mediaKey]) this.rules[mediaKey] = {};
    if (!this.rules[mediaKey][selector]) this.rules[mediaKey][selector] = {};
    this.rules[mediaKey][selector][prop] = cleanVal;
  }

  setPropertiesBatch(selector, decls, mediaKey = "base") {
    if (!selector || !decls) return;
    this.pushHistory();
    if (!this.rules[mediaKey]) this.rules[mediaKey] = {};
    if (!this.rules[mediaKey][selector]) this.rules[mediaKey][selector] = {};
    for (const [prop, val] of Object.entries(decls)) {
      const cleanVal = String(val ?? "").trim();
      if (!cleanVal) {
        delete this.rules[mediaKey][selector][prop];
      } else {
        this.rules[mediaKey][selector][prop] = cleanVal;
      }
    }
    if (Object.keys(this.rules[mediaKey][selector]).length === 0) {
      delete this.rules[mediaKey][selector];
    }
  }

  removePropertyInternal(selector, prop, mediaKey = "base") {
    if (!this.rules[mediaKey]?.[selector]) return;
    delete this.rules[mediaKey][selector][prop];
    if (Object.keys(this.rules[mediaKey][selector]).length === 0) {
      delete this.rules[mediaKey][selector];
    }
    if (Object.keys(this.rules[mediaKey]).length === 0 && mediaKey !== "base") {
      delete this.rules[mediaKey];
    }
  }

  applyAnimationPreset(selector, presetKey, duration = "", mediaKey = "base") {
    const preset = KEYFRAME_PRESETS[presetKey];
    if (!preset || !selector) return;
    this.pushHistory();
    this.keyframes.add(presetKey);
    const animValue = duration
      ? preset.animation.replace(/\b\d+(?:\.\d+)?s\b/, `${parseFloat(duration) || 0.6}s`)
      : preset.animation;
    if (!this.rules[mediaKey]) this.rules[mediaKey] = {};
    if (!this.rules[mediaKey][selector]) this.rules[mediaKey][selector] = {};
    this.rules[mediaKey][selector].animation = animValue;
  }

  getDeclarations(selector, mediaKey = "base") {
    return { ...(this.rules[mediaKey]?.[selector] || {}) };
  }

  getAllSelectors() {
    const set = new Set();
    for (const block of Object.values(this.rules)) {
      for (const sel of Object.keys(block || {})) set.add(sel);
    }
    return Array.from(set);
  }

  clearAll() {
    this.pushHistory();
    this.rules = {};
    this.customRawBlocks = [];
    this.keyframes.clear();
  }

  loadFromCss(cssText, recordHistory = false) {
    if (recordHistory) this.pushHistory();
    this.rules = {};
    this.customRawBlocks = [];
    this.keyframes.clear();

    const clean = String(cssText || "").replace(/\/\*[\s\S]*?\*\//g, "");
    let i = 0;

    const parseDeclsInto = (mediaKey, selector, body) => {
      const sel = selector.trim();
      if (!sel) return;
      for (const raw of body.split(";")) {
        const colon = raw.indexOf(":");
        if (colon === -1) continue;
        const prop = raw.slice(0, colon).trim();
        const val = raw.slice(colon + 1).trim();
        if (!prop || !val) continue;
        if (!this.rules[mediaKey]) this.rules[mediaKey] = {};
        if (!this.rules[mediaKey][sel]) this.rules[mediaKey][sel] = {};
        this.rules[mediaKey][sel][prop] = val;
      }
    };

    while (i < clean.length) {
      const open = clean.indexOf("{", i);
      if (open === -1) {
        const tail = clean.slice(i).trim();
        if (tail.startsWith("@import")) this.customRawBlocks.push(tail);
        break;
      }

      const preceding = clean.slice(i, open).trim();
      let depth = 1;
      let cursor = open + 1;
      while (cursor < clean.length && depth > 0) {
        if (clean[cursor] === "{") depth++;
        else if (clean[cursor] === "}") depth--;
        cursor++;
      }
      const body = clean.slice(open + 1, cursor - 1);
      i = cursor;

      if (preceding.startsWith("@media") || preceding.startsWith("@container")) {
        const innerRe = /([^{}]+)\{([^{}]+)\}/g;
        let m;
        while ((m = innerRe.exec(body)) !== null) {
          parseDeclsInto(preceding, m[1], m[2]);
        }
      } else if (preceding.startsWith("@keyframes")) {
        const name = preceding.replace(/^@keyframes\s+/, "").trim();
        if (Object.prototype.hasOwnProperty.call(KEYFRAME_PRESETS, name)) {
          this.keyframes.add(name);
        } else {
          this.customRawBlocks.push(`${preceding} {${body}}`);
        }
      } else {
        parseDeclsInto("base", preceding, body);
      }
    }
  }

  serializeCss() {
    const out = [];

    for (const block of this.customRawBlocks) {
      out.push(block.trim());
    }

    for (const kfName of this.keyframes) {
      if (KEYFRAME_PRESETS[kfName]) {
        out.push(KEYFRAME_PRESETS[kfName].keyframes);
      }
    }

    const baseRules = this.rules.base || {};
    for (const [selector, decls] of Object.entries(baseRules)) {
      const entries = Object.entries(decls || {});
      if (!entries.length) continue;
      const body = entries.map(([p, v]) => `  ${p}: ${v};`).join("\n");
      out.push(`${selector} {\n${body}\n}`);
    }

    for (const [mediaKey, selectors] of Object.entries(this.rules)) {
      if (mediaKey === "base") continue;
      const inner = [];
      for (const [selector, decls] of Object.entries(selectors || {})) {
        const entries = Object.entries(decls || {});
        if (!entries.length) continue;
        const body = entries.map(([p, v]) => `    ${p}: ${v};`).join("\n");
        inner.push(`  ${selector} {\n${body}\n  }`);
      }
      if (inner.length) {
        out.push(`${mediaKey} {\n${inner.join("\n")}\n}`);
      }
    }

    return out.join("\n\n");
  }
}
