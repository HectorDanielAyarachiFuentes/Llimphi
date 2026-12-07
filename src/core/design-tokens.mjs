import { parseCssColor, toHex } from "./wcag-contrast.mjs";

export function extractDesignTokens(doc, win) {
  const customPropsMap = new Map();
  const bgCounts = new Map();
  const textCounts = new Map();
  const borderCounts = new Map();
  const fontCounts = new Map();
  const fontSizeCounts = new Map();
  const radiusCounts = new Map();
  const shadowCounts = new Map();

  // 1. Extraer variables CSS (:root / html / stylesheets)
  if (doc?.styleSheets) {
    for (const sheet of Array.from(doc.styleSheets)) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        if (!rule || !rule.style || !rule.selectorText) continue;
        if (!/(:root|html|body)\b/.test(rule.selectorText)) continue;
        for (let i = 0; i < rule.style.length; i++) {
          const prop = rule.style[i];
          if (prop && prop.startsWith("--")) {
            const val = rule.style.getPropertyValue(prop).trim();
            if (val) customPropsMap.set(prop, val);
          }
        }
      }
    }
  }

  // Fallback / resolver valor computado de :root
  if (doc?.documentElement && win?.getComputedStyle) {
    try {
      const rootComputed = win.getComputedStyle(doc.documentElement);
      for (const [prop, rawVal] of Array.from(customPropsMap.entries())) {
        const resolved = rootComputed.getPropertyValue(prop).trim() || rawVal;
        customPropsMap.set(prop, resolved);
      }
    } catch {
      // Ignorar errores de acceso
    }
  }

  // 2. Escanear elementos visibles del sitio (acotado para rendimiento)
  const addCount = (map, val) => {
    if (!val) return;
    map.set(val, (map.get(val) || 0) + 1);
  };

  if (doc?.body && win?.getComputedStyle) {
    const nodes = Array.from(doc.body.querySelectorAll("*")).slice(0, 260);
    for (const el of nodes) {
      if (el.closest?.("llimphi-studio-host, [data-llimphi-ui]")) continue;
      let st;
      try {
        st = win.getComputedStyle(el);
      } catch {
        continue;
      }
      if (st.display === "none" || st.visibility === "hidden") continue;

      const bg = parseCssColor(st.backgroundColor);
      if (bg && bg.a > 0.05) addCount(bgCounts, toHex(bg));

      const fg = parseCssColor(st.color);
      if (fg && fg.a > 0.05) addCount(textCounts, toHex(fg));

      const bc = parseCssColor(st.borderTopColor);
      if (bc && bc.a > 0.05 && parseFloat(st.borderTopWidth) > 0) {
        addCount(borderCounts, toHex(bc));
      }

      if (st.fontFamily) {
        const primaryFont = st.fontFamily.split(",")[0].replace(/["']/g, "").trim();
        if (primaryFont) addCount(fontCounts, primaryFont);
      }

      if (st.fontSize && st.fontSize !== "0px") {
        addCount(fontSizeCounts, st.fontSize);
      }

      if (st.borderRadius && st.borderRadius !== "0px") {
        addCount(radiusCounts, st.borderRadius);
      }

      if (st.boxShadow && st.boxShadow !== "none") {
        addCount(shadowCounts, st.boxShadow);
      }
    }
  }

  const sortMap = (map, limit = 14) =>
    Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([value, count]) => ({ value, count }));

  const customProperties = Array.from(customPropsMap.entries()).map(([name, value]) => ({
    name,
    value,
    isColor: Boolean(parseCssColor(value)),
  }));

  const combinedPalette = Array.from(
    new Set([
      ...sortMap(bgCounts, 10).map((x) => x.value),
      ...sortMap(textCounts, 10).map((x) => x.value),
      ...sortMap(borderCounts, 6).map((x) => x.value),
    ])
  );

  return {
    customProperties,
    backgroundColors: sortMap(bgCounts, 12),
    textColors: sortMap(textCounts, 12),
    borderColors: sortMap(borderCounts, 8),
    palette: combinedPalette,
    fonts: sortMap(fontCounts, 8),
    fontSizes: sortMap(fontSizeCounts, 10),
    radii: sortMap(radiusCounts, 8),
    shadows: sortMap(shadowCounts, 6),
  };
}

export function tokensToCssRoot(tokens) {
  if (!tokens) return ":root {}\n";
  const lines = [":root {"];

  if (tokens.customProperties?.length) {
    lines.push("  /* Variables CSS existentes */");
    for (const item of tokens.customProperties.slice(0, 40)) {
      lines.push(`  ${item.name}: ${item.value};`);
    }
  }

  if (tokens.palette?.length) {
    lines.push("  /* Paleta detectada */");
    tokens.palette.slice(0, 12).forEach((hex, idx) => {
      lines.push(`  --llimphi-color-${idx + 1}: ${hex};`);
    });
  }

  if (tokens.fonts?.length) {
    lines.push("  /* Tipografías */");
    tokens.fonts.slice(0, 4).forEach((f, idx) => {
      lines.push(`  --llimphi-font-${idx + 1}: "${f.value}", sans-serif;`);
    });
  }

  if (tokens.radii?.length) {
    lines.push("  /* Radios */");
    tokens.radii.slice(0, 4).forEach((r, idx) => {
      lines.push(`  --llimphi-radius-${idx + 1}: ${r.value};`);
    });
  }

  lines.push("}");
  return lines.join("\n") + "\n";
}

export function tokensToDtcgJson(tokens) {
  const out = {
    $schema: "https://tr.designtokens.org/format/",
    color: {},
    typography: {
      fontFamily: {},
      fontSize: {},
    },
    radius: {},
  };

  (tokens?.palette || []).slice(0, 12).forEach((hex, i) => {
    out.color[`palette-${i + 1}`] = { $type: "color", $value: hex };
  });

  (tokens?.customProperties || []).forEach((item) => {
    const key = item.name.replace(/^--/, "");
    if (item.isColor) {
      out.color[key] = { $type: "color", $value: item.value };
    }
  });

  (tokens?.fonts || []).forEach((f, i) => {
    out.typography.fontFamily[`font-${i + 1}`] = {
      $type: "fontFamily",
      $value: f.value,
    };
  });

  (tokens?.fontSizes || []).forEach((s, i) => {
    out.typography.fontSize[`size-${i + 1}`] = {
      $type: "dimension",
      $value: s.value,
    };
  });

  (tokens?.radii || []).forEach((r, i) => {
    out.radius[`radius-${i + 1}`] = {
      $type: "dimension",
      $value: r.value,
    };
  });

  return JSON.stringify(out, null, 2);
}
