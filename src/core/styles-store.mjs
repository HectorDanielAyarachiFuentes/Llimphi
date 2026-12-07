export const BUILTIN_PRESETS = [
  {
    id: "glass-card",
    name: "Tarjeta Glassmorphism",
    builtin: true,
    decls: {
      "background-color": "rgba(255, 255, 255, 0.14)",
      "backdrop-filter": "blur(14px)",
      "border-width": "1px",
      "border-style": "solid",
      "border-color": "rgba(255, 255, 255, 0.25)",
      "border-radius": "16px",
      "box-shadow": "0 14px 36px rgba(15, 23, 42, 0.18)",
    },
  },
  {
    id: "elevated-card",
    name: "Tarjeta Elevada",
    builtin: true,
    decls: {
      "border-radius": "14px",
      "padding": "20px",
      "box-shadow": "0 18px 40px -12px rgba(0, 0, 0, 0.22)",
    },
  },
  {
    id: "neon-cta",
    name: "Botón Gradiente Llimphi",
    builtin: true,
    decls: {
      "background-image": "linear-gradient(135deg, #ff2e93 0%, #8b3dff 55%, #00d4ff 100%)",
      "color": "#ffffff",
      "border-radius": "9999px",
      "padding": "10px 22px",
      "font-weight": "600",
      "box-shadow": "0 8px 24px rgba(139, 61, 255, 0.35)",
      "cursor": "pointer",
    },
  },
  {
    id: "subtle-pill",
    name: "Pill Suave",
    builtin: true,
    decls: {
      "border-radius": "9999px",
      "padding": "4px 12px",
      "font-size": "13px",
      "font-weight": "500",
      "border-width": "1px",
      "border-style": "solid",
      "border-color": "rgba(148, 163, 184, 0.35)",
    },
  },
];

export function createEmptySiteEntry() {
  return {
    autoApply: false,
    activeProfileId: "default",
    profiles: {
      default: {
        id: "default",
        name: "Predeterminado",
        css: "",
        annotated: "",
        comments: {},
        updatedAt: Date.now(),
      },
    },
  };
}

export function normalizeSiteEntry(rawEntry, legacyEntry = null) {
  if (rawEntry && rawEntry.profiles && typeof rawEntry.profiles === "object") {
    const profiles = { ...rawEntry.profiles };
    if (!Object.keys(profiles).length) {
      return createEmptySiteEntry();
    }
    const activeId =
      rawEntry.activeProfileId && profiles[rawEntry.activeProfileId]
        ? rawEntry.activeProfileId
        : Object.keys(profiles)[0];
    return {
      autoApply: Boolean(rawEntry.autoApply),
      activeProfileId: activeId,
      profiles,
    };
  }

  const base = createEmptySiteEntry();
  if (legacyEntry && (legacyEntry.css || legacyEntry.annotated)) {
    base.profiles.default.css = legacyEntry.css || "";
    base.profiles.default.annotated = legacyEntry.annotated || "";
    base.profiles.default.comments = legacyEntry.comments || {};
    base.profiles.default.updatedAt = legacyEntry.updatedAt || Date.now();
  }
  return base;
}

export function getActiveProfile(siteEntry) {
  const norm = normalizeSiteEntry(siteEntry);
  return norm.profiles[norm.activeProfileId] || Object.values(norm.profiles)[0];
}

export function createProfile(siteEntry, name) {
  const norm = normalizeSiteEntry(siteEntry);
  const cleanName = String(name || "").trim() || `Perfil ${Object.keys(norm.profiles).length + 1}`;
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "perfil";
  const id = norm.profiles[slug] ? `${slug}-${Date.now().toString(36)}` : slug;

  norm.profiles[id] = {
    id,
    name: cleanName,
    css: "",
    annotated: "",
    comments: {},
    updatedAt: Date.now(),
  };
  norm.activeProfileId = id;
  return { siteEntry: norm, profile: norm.profiles[id] };
}
