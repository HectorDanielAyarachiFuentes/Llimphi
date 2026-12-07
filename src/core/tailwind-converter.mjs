import { parseCssColor, toHex } from "./wcag-contrast.mjs";

const PX_SCALE = {
  0: "0",
  1: "px",
  2: "0.5",
  4: "1",
  6: "1.5",
  8: "2",
  10: "2.5",
  12: "3",
  14: "3.5",
  16: "4",
  20: "5",
  24: "6",
  28: "7",
  32: "8",
  36: "9",
  40: "10",
  44: "11",
  48: "12",
  56: "14",
  64: "16",
  80: "20",
  96: "24",
};

const DISPLAY_MAP = {
  block: "block",
  "inline-block": "inline-block",
  inline: "inline",
  flex: "flex",
  "inline-flex": "inline-flex",
  grid: "grid",
  "inline-grid": "inline-grid",
  none: "hidden",
};

const FONT_WEIGHT_MAP = {
  "100": "font-thin",
  "200": "font-extralight",
  "300": "font-light",
  "400": "font-normal",
  normal: "font-normal",
  "500": "font-medium",
  "600": "font-semibold",
  "700": "font-bold",
  bold: "font-bold",
  "800": "font-extrabold",
  "900": "font-black",
};

const RADIUS_MAP = {
  "0": "rounded-none",
  "0px": "rounded-none",
  "2px": "rounded-sm",
  "4px": "rounded",
  "6px": "rounded-md",
  "8px": "rounded-lg",
  "12px": "rounded-xl",
  "16px": "rounded-2xl",
  "24px": "rounded-3xl",
  "9999px": "rounded-full",
  "50%": "rounded-full",
};

function cleanVal(val) {
  return String(val || "")
    .replace(/!important/gi, "")
    .trim();
}

function toArbitrary(val) {
  return val.replace(/\s+/g, "_");
}

function mapSizeToken(val) {
  const v = cleanVal(val);
  if (v === "auto") return "auto";
  if (v === "100%") return "full";
  if (v === "100vw") return "screen";
  if (v === "100vh") return "screen";
  const pxMatch = v.match(/^(-?\d+(?:\.\d+)?)px$/);
  if (pxMatch) {
    const num = Math.abs(parseFloat(pxMatch[1]));
    if (Object.prototype.hasOwnProperty.call(PX_SCALE, num)) {
      return (parseFloat(pxMatch[1]) < 0 ? "-" : "") + PX_SCALE[num];
    }
  }
  return `[${toArbitrary(v)}]`;
}

function mapColorToken(val) {
  const v = cleanVal(val);
  if (v === "transparent") return "transparent";
  if (v === "currentcolor") return "current";
  const parsed = parseCssColor(v);
  if (parsed) {
    const hex = toHex(parsed);
    if (hex === "#ffffff" && parsed.a === 1) return "white";
    if (hex === "#000000" && parsed.a === 1) return "black";
    if (parsed.a < 1) {
      const pct = Math.round(parsed.a * 100);
      return `[${hex}]/${pct}`;
    }
    return `[${hex}]`;
  }
  return `[${toArbitrary(v)}]`;
}

function mapPrefixedSpacing(prefix, val) {
  const v = cleanVal(val);
  const parts = v.split(/\s+/);
  if (parts.length === 1) {
    const tok = mapSizeToken(parts[0]);
    return tok.startsWith("-") ? `-${prefix}-${tok.slice(1)}` : `${prefix}-${tok}`;
  }
  if (parts.length === 2) {
    return `${mapPrefixedSpacing(prefix + "y", parts[0])} ${mapPrefixedSpacing(prefix + "x", parts[1])}`;
  }
  if (parts.length === 4) {
    return [
      mapPrefixedSpacing(prefix + "t", parts[0]),
      mapPrefixedSpacing(prefix + "r", parts[1]),
      mapPrefixedSpacing(prefix + "b", parts[2]),
      mapPrefixedSpacing(prefix + "l", parts[3]),
    ].join(" ");
  }
  return `${prefix}-[${toArbitrary(v)}]`;
}

export function cssDeclarationToTailwind(prop, rawValue) {
  const p = String(prop || "").trim().toLowerCase();
  const v = cleanVal(rawValue);
  if (!p || !v) return null;

  switch (p) {
    case "display":
      return DISPLAY_MAP[v] || `[display:${toArbitrary(v)}]`;
    case "position":
      return ["static", "fixed", "absolute", "relative", "sticky"].includes(v) ? v : null;
    case "width":
      return `w-${mapSizeToken(v)}`;
    case "min-width":
      return `min-w-${mapSizeToken(v)}`;
    case "max-width":
      return `max-w-${mapSizeToken(v)}`;
    case "height":
      return `h-${mapSizeToken(v)}`;
    case "min-height":
      return `min-h-${mapSizeToken(v)}`;
    case "max-height":
      return `max-h-${mapSizeToken(v)}`;
    case "margin":
      return mapPrefixedSpacing("m", v);
    case "margin-top":
      return mapPrefixedSpacing("mt", v);
    case "margin-right":
      return mapPrefixedSpacing("mr", v);
    case "margin-bottom":
      return mapPrefixedSpacing("mb", v);
    case "margin-left":
      return mapPrefixedSpacing("ml", v);
    case "padding":
      return mapPrefixedSpacing("p", v);
    case "padding-top":
      return mapPrefixedSpacing("pt", v);
    case "padding-right":
      return mapPrefixedSpacing("pr", v);
    case "padding-bottom":
      return mapPrefixedSpacing("pb", v);
    case "padding-left":
      return mapPrefixedSpacing("pl", v);
    case "gap":
      return `gap-${mapSizeToken(v)}`;
    case "column-gap":
      return `gap-x-${mapSizeToken(v)}`;
    case "row-gap":
      return `gap-y-${mapSizeToken(v)}`;
    case "flex-direction":
      return (
        {
          row: "flex-row",
          "row-reverse": "flex-row-reverse",
          column: "flex-col",
          "column-reverse": "flex-col-reverse",
        }[v] || null
      );
    case "flex-wrap":
      return { wrap: "flex-wrap", nowrap: "flex-nowrap", "wrap-reverse": "flex-wrap-reverse" }[v] || null;
    case "justify-content":
      return (
        {
          "flex-start": "justify-start",
          start: "justify-start",
          "flex-end": "justify-end",
          end: "justify-end",
          center: "justify-center",
          "space-between": "justify-between",
          "space-around": "justify-around",
          "space-evenly": "justify-evenly",
        }[v] || null
      );
    case "align-items":
      return (
        {
          "flex-start": "items-start",
          start: "items-start",
          "flex-end": "items-end",
          end: "items-end",
          center: "items-center",
          baseline: "items-baseline",
          stretch: "items-stretch",
        }[v] || null
      );
    case "color":
      return `text-${mapColorToken(v)}`;
    case "background-color":
      return `bg-${mapColorToken(v)}`;
    case "background-image":
      return `bg-[${toArbitrary(v)}]`;
    case "border-color":
      return `border-${mapColorToken(v)}`;
    case "border-width":
      return v === "1px" ? "border" : `border-[${toArbitrary(v)}]`;
    case "border-style":
      return ["solid", "dashed", "dotted", "double", "none"].includes(v) ? `border-${v}` : null;
    case "border-radius":
      return RADIUS_MAP[v] || `rounded-[${toArbitrary(v)}]`;
    case "font-size":
      return `text-[${toArbitrary(v)}]`;
    case "font-weight":
      return FONT_WEIGHT_MAP[v] || `font-[${toArbitrary(v)}]`;
    case "font-style":
      return v === "italic" ? "italic" : v === "normal" ? "not-italic" : null;
    case "text-align":
      return ["left", "center", "right", "justify"].includes(v) ? `text-${v}` : null;
    case "text-decoration":
      return v.includes("underline")
        ? "underline"
        : v.includes("line-through")
          ? "line-through"
          : v === "none"
            ? "no-underline"
            : null;
    case "line-height":
      return `leading-[${toArbitrary(v)}]`;
    case "letter-spacing":
      return `tracking-[${toArbitrary(v)}]`;
    case "opacity": {
      const pct = Math.round(parseFloat(v) * 100);
      return Number.isNaN(pct) ? null : `opacity-${pct}`;
    }
    case "z-index":
      return `z-${v === "auto" ? "auto" : `[${v}]`}`;
    case "overflow":
      return ["auto", "hidden", "visible", "scroll", "clip"].includes(v) ? `overflow-${v}` : null;
    case "cursor":
      return `cursor-${v}`;
    case "aspect-ratio":
      return v === "auto"
        ? "aspect-auto"
        : v === "1 / 1" || v === "1/1"
          ? "aspect-square"
          : v === "16 / 9" || v === "16/9"
            ? "aspect-video"
            : `aspect-[${toArbitrary(v).replace(/_/g, "")}]`;
    case "object-fit":
      return ["contain", "cover", "fill", "none", "scale-down"].includes(v) ? `object-${v}` : null;
    case "box-shadow":
      return v === "none" ? "shadow-none" : `shadow-[${toArbitrary(v)}]`;
    case "backdrop-filter": {
      const blur = v.match(/blur\(([^)]+)\)/);
      return blur ? `backdrop-blur-[${toArbitrary(blur[1])}]` : `[backdrop-filter:${toArbitrary(v)}]`;
    }
    case "filter":
      return `[filter:${toArbitrary(v)}]`;
    case "transform":
      return `[transform:${toArbitrary(v)}]`;
    case "transition":
      return `[transition:${toArbitrary(v)}]`;
    case "animation":
      return `[animation:${toArbitrary(v)}]`;
    default:
      return `[${p}:${toArbitrary(v)}]`;
  }
}

export function cssDeclarationsToTailwindClasses(decls, mediaPrefix = "") {
  const classes = [];
  for (const [prop, val] of Object.entries(decls || {})) {
    const cls = cssDeclarationToTailwind(prop, val);
    if (!cls) continue;
    for (const part of cls.split(/\s+/)) {
      classes.push(mediaPrefix ? `${mediaPrefix}${part}` : part);
    }
  }
  return Array.from(new Set(classes));
}

function mediaQueryToTailwindPrefix(media) {
  if (!media) return "";
  const minMatch = media.match(/min-width\s*:\s*(\d+)px/i);
  if (minMatch) {
    const px = Number(minMatch[1]);
    if (px === 640) return "sm:";
    if (px === 768) return "md:";
    if (px === 1024) return "lg:";
    if (px === 1280) return "xl:";
    if (px === 1536) return "2xl:";
    return `min-[${px}px]:`;
  }
  const maxMatch = media.match(/max-width\s*:\s*(\d+)px/i);
  if (maxMatch) {
    return `max-[${maxMatch[1]}px]:`;
  }
  return "";
}

export function cssTextToTailwind(cssText) {
  const clean = String(cssText || "").replace(/\/\*[\s\S]*?\*\//g, "");
  const selectorMap = new Map();

  function collectRule(selector, declText, mediaPrefix) {
    const cleanSel = selector.trim();
    if (!cleanSel || cleanSel.startsWith("@")) return;
    const decls = {};
    for (const rawDecl of declText.split(";")) {
      const idx = rawDecl.indexOf(":");
      if (idx === -1) continue;
      const prop = rawDecl.slice(0, idx).trim();
      const val = rawDecl.slice(idx + 1).trim();
      if (prop && val) decls[prop] = val;
    }
    const classes = cssDeclarationsToTailwindClasses(decls, mediaPrefix);
    if (!classes.length) return;
    if (!selectorMap.has(cleanSel)) selectorMap.set(cleanSel, new Set());
    const set = selectorMap.get(cleanSel);
    for (const c of classes) set.add(c);
  }

  let i = 0;
  while (i < clean.length) {
    const openBrace = clean.indexOf("{", i);
    if (openBrace === -1) break;
    const header = clean.slice(i, openBrace).trim();

    // Find matching closing brace
    let depth = 1;
    let cursor = openBrace + 1;
    while (cursor < clean.length && depth > 0) {
      if (clean[cursor] === "{") depth++;
      else if (clean[cursor] === "}") depth--;
      cursor++;
    }
    const body = clean.slice(openBrace + 1, cursor - 1);
    i = cursor;

    if (header.startsWith("@media")) {
      const prefix = mediaQueryToTailwindPrefix(header);
      const innerRe = /([^{}]+)\{([^{}]+)\}/g;
      let m;
      while ((m = innerRe.exec(body)) !== null) {
        collectRule(m[1], m[2], prefix);
      }
    } else if (!header.startsWith("@import") && !header.startsWith("@keyframes")) {
      collectRule(header, body, "");
    }
  }

  if (selectorMap.size === 0) {
    return "// No hay reglas CSS para convertir a Tailwind todavía.";
  }

  return Array.from(selectorMap.entries())
    .map(([sel, clsSet]) => `/* ${sel} */\nclass="${Array.from(clsSet).join(" ")}"`)
    .join("\n\n");
}
