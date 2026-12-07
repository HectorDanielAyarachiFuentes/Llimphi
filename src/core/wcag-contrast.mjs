const NAMED_COLORS = {
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  white: { r: 255, g: 255, b: 255, a: 1 },
  red: { r: 255, g: 0, b: 0, a: 1 },
  green: { r: 0, g: 128, b: 0, a: 1 },
  blue: { r: 0, g: 0, b: 255, a: 1 },
  yellow: { r: 255, g: 255, b: 0, a: 1 },
  cyan: { r: 0, g: 255, b: 255, a: 1 },
  magenta: { r: 255, g: 0, b: 255, a: 1 },
  gray: { r: 128, g: 128, b: 128, a: 1 },
  grey: { r: 128, g: 128, b: 128, a: 1 },
  orange: { r: 255, g: 165, b: 0, a: 1 },
  pink: { r: 255, g: 192, b: 203, a: 1 },
  purple: { r: 128, g: 0, b: 128, a: 1 },
  rebeccapurple: { r: 102, g: 51, b: 153, a: 1 },
  silver: { r: 192, g: 192, b: 192, a: 1 },
  navy: { r: 0, g: 0, b: 128, a: 1 },
  teal: { r: 0, g: 128, b: 128, a: 1 },
  indigo: { r: 75, g: 0, b: 130, a: 1 },
  gold: { r: 255, g: 215, b: 0, a: 1 },
};

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hh < 1) [r1, g1, b1] = [c, x, 0];
  else if (hh < 2) [r1, g1, b1] = [x, c, 0];
  else if (hh < 3) [r1, g1, b1] = [0, c, x];
  else if (hh < 4) [r1, g1, b1] = [0, x, c];
  else if (hh < 5) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const m = l - c / 2;
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

export function parseCssColor(input) {
  if (!input) return null;
  if (typeof input === "object" && typeof input.r === "number") {
    return {
      r: clamp(Math.round(input.r), 0, 255),
      g: clamp(Math.round(input.g), 0, 255),
      b: clamp(Math.round(input.b), 0, 255),
      a: typeof input.a === "number" ? clamp(input.a, 0, 1) : 1,
    };
  }
  const str = String(input).trim().toLowerCase();
  if (!str) return null;
  if (Object.prototype.hasOwnProperty.call(NAMED_COLORS, str)) {
    return { ...NAMED_COLORS[str] };
  }

  if (str.startsWith("#")) {
    const hex = str.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      if ([r, g, b, a].some(Number.isNaN)) return null;
      return { r, g, b, a };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b, a].some(Number.isNaN)) return null;
      return { r, g, b, a };
    }
    return null;
  }

  const rgbMatch = str.match(/^rgba?\(([^)]+)\)$/);
  if (rgbMatch) {
    const body = rgbMatch[1].replace(/\//g, " ").trim();
    const parts = body.split(/[\s,]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const parseCh = (token) =>
      token.endsWith("%")
        ? Math.round((parseFloat(token) / 100) * 255)
        : Math.round(parseFloat(token));
    const r = parseCh(parts[0]);
    const g = parseCh(parts[1]);
    const b = parseCh(parts[2]);
    let a = 1;
    if (parts[3] !== undefined) {
      a = parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    }
    if ([r, g, b, a].some(Number.isNaN)) return null;
    return { r: clamp(r, 0, 255), g: clamp(g, 0, 255), b: clamp(b, 0, 255), a: clamp(a, 0, 1) };
  }

  const hslMatch = str.match(/^hsla?\(([^)]+)\)$/);
  if (hslMatch) {
    const body = hslMatch[1].replace(/\//g, " ").trim();
    const parts = body.split(/[\s,]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const h = parseFloat(parts[0]);
    const s = parseFloat(parts[1]) / 100;
    const l = parseFloat(parts[2]) / 100;
    let a = 1;
    if (parts[3] !== undefined) {
      a = parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    }
    if ([h, s, l, a].some(Number.isNaN)) return null;
    const rgb = hslToRgb(h, clamp(s, 0, 1), clamp(l, 0, 1));
    return { ...rgb, a: clamp(a, 0, 1) };
  }

  return null;
}

export function toHex(input) {
  const c = parseCssColor(input);
  if (!c) return "#000000";
  const hex2 = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
  return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
}

export function blendColors(fgInput, bgInput) {
  const fg = parseCssColor(fgInput) || { r: 0, g: 0, b: 0, a: 1 };
  const bg = parseCssColor(bgInput) || { r: 255, g: 255, b: 255, a: 1 };
  const a = fg.a;
  if (a >= 0.999) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
  return {
    r: Math.round(fg.r * a + bg.r * (1 - a)),
    g: Math.round(fg.g * a + bg.g * (1 - a)),
    b: Math.round(fg.b * a + bg.b * (1 - a)),
    a: 1,
  };
}

export function relativeLuminance(colorInput) {
  const c = parseCssColor(colorInput);
  if (!c) return 0;
  const lin = (channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

export function getContrastRatio(fgInput, bgInput) {
  const bg = parseCssColor(bgInput) || { r: 255, g: 255, b: 255, a: 1 };
  const opaqueBg = bg.a < 1 ? blendColors(bg, { r: 255, g: 255, b: 255, a: 1 }) : bg;
  const fg = blendColors(fgInput, opaqueBg);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(opaqueBg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function evaluateContrast(fgInput, bgInput, options = {}) {
  const fontSizePx = Number(options.fontSizePx) || 16;
  const fontWeight = Number(options.fontWeight) || 400;
  const isLargeText = fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
  const ratio = getContrastRatio(fgInput, bgInput);
  const ratioRounded = Math.round(ratio * 100) / 100;

  const aaThreshold = isLargeText ? 3 : 4.5;
  const aaaThreshold = isLargeText ? 4.5 : 7;

  const passAA = ratio >= aaThreshold;
  const passAAA = ratio >= aaaThreshold;

  let grade = "Fallo";
  if (passAAA) grade = "AAA";
  else if (passAA) grade = isLargeText ? "AA Grande" : "AA";

  return {
    ratio,
    ratioRounded,
    grade,
    passAA,
    passAAA,
    isLargeText,
    aaThreshold,
    aaaThreshold,
  };
}

export function suggestAccessibleColor(fgInput, bgInput, targetRatio = 4.5) {
  const fg = parseCssColor(fgInput) || { r: 100, g: 100, b: 100, a: 1 };
  const bg = parseCssColor(bgInput) || { r: 255, g: 255, b: 255, a: 1 };
  if (getContrastRatio(fg, bg) >= targetRatio) return toHex(fg);

  const bgLum = relativeLuminance(bg);
  const targetEndpoint = bgLum > 0.45 ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };

  let low = 0;
  let high = 1;
  let best = { ...targetEndpoint, a: 1 };
  for (let i = 0; i < 18; i++) {
    const mid = (low + high) / 2;
    const candidate = {
      r: Math.round(fg.r + (targetEndpoint.r - fg.r) * mid),
      g: Math.round(fg.g + (targetEndpoint.g - fg.g) * mid),
      b: Math.round(fg.b + (targetEndpoint.b - fg.b) * mid),
      a: 1,
    };
    if (getContrastRatio(candidate, bg) >= targetRatio) {
      best = candidate;
      high = mid;
    } else {
      low = mid;
    }
  }
  return toHex(best);
}

export function findEffectiveBackgroundColor(el, win) {
  const stack = [];
  let curr = el;
  while (curr && curr.nodeType === 1) {
    try {
      const style = win.getComputedStyle(curr);
      const parsed = parseCssColor(style.backgroundColor);
      if (parsed && parsed.a > 0) {
        stack.push(parsed);
        if (parsed.a >= 0.999) break;
      }
    } catch {
      break;
    }
    curr = curr.parentElement;
  }
  let acc = { r: 255, g: 255, b: 255, a: 1 };
  for (let i = stack.length - 1; i >= 0; i--) {
    acc = blendColors(stack[i], acc);
  }
  return toHex(acc);
}

export function buildContrastMatrix(colors, maxColors = 8) {
  const unique = [];
  const seen = new Set();
  for (const raw of colors || []) {
    const parsed = parseCssColor(raw);
    if (!parsed || parsed.a === 0) continue;
    const hex = toHex(parsed);
    if (!seen.has(hex)) {
      seen.add(hex);
      unique.push(hex);
      if (unique.length >= maxColors) break;
    }
  }

  return unique.map((bg) => ({
    background: bg,
    cells: unique.map((fg) => ({
      foreground: fg,
      background: bg,
      ...evaluateContrast(fg, bg),
    })),
  }));
}

export function getInteractiveStateRules(el, doc) {
  const states = [];
  if (!el || !doc || !doc.styleSheets) return states;

  const stateRegex = /:(hover|focus-visible|focus|active)\b/;
  const seen = new Set();

  for (const sheet of Array.from(doc.styleSheets)) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    if (!rules) continue;

    for (const rule of Array.from(rules)) {
      if (!rule || !rule.selectorText || !rule.style) continue;
      for (const part of rule.selectorText.split(",")) {
        const trimmed = part.trim();
        const match = trimmed.match(stateRegex);
        if (!match) continue;
        const stateName = `:${match[1]}`;
        const baseSelector = trimmed.replace(/:(hover|focus-visible|focus|active)\b/g, "").trim() || "*";
        let matchesBase = false;
        try {
          matchesBase = el.matches(baseSelector);
        } catch {
          matchesBase = false;
        }
        if (!matchesBase) continue;

        const color = rule.style.color || "";
        const backgroundColor = rule.style.backgroundColor || "";
        const outline = rule.style.outline || "";
        if (!color && !backgroundColor && !outline) continue;

        const key = `${stateName}|${color}|${backgroundColor}|${outline}`;
        if (seen.has(key)) continue;
        seen.add(key);

        states.push({
          state: stateName,
          selector: trimmed,
          color,
          backgroundColor,
          outline,
        });
      }
    }
  }

  return states;
}
