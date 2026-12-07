export function cssEscapeIdent(ident) {
  if (typeof globalThis.CSS !== "undefined" && typeof globalThis.CSS.escape === "function") {
    return globalThis.CSS.escape(String(ident));
  }
  return String(ident).replace(/([^a-zA-Z0-9_-])/g, "\\$1");
}

function getCleanClasses(el) {
  if (!el || !el.classList) return [];
  return Array.from(el.classList).filter((cls) => {
    if (!cls || cls.length > 48) return false;
    if (/^(llimphi-|yp-|wyp-)/.test(cls)) return false;
    // Filtrar hashes muy volátiles de CSS-in-JS tipo css-1a2b3c4
    if (/^(css|sc|emotion)-[a-z0-9]{5,}$/i.test(cls)) return false;
    return true;
  });
}

function getNthOfTypeSegment(el) {
  const tag = el.tagName.toLowerCase();
  const parent = el.parentElement;
  if (!parent) return tag;
  const sameTagSiblings = Array.from(parent.children).filter(
    (c) => c.tagName === el.tagName
  );
  if (sameTagSiblings.length <= 1) return tag;
  const idx = sameTagSiblings.indexOf(el) + 1;
  return `${tag}:nth-of-type(${idx})`;
}

export function buildSmartSelector(el, options = {}) {
  if (!el || el.nodeType !== 1) return "";
  const doc = el.ownerDocument;
  const mode = options.mode || "smart"; // smart | class | exact

  const isUnique = (selector) => {
    if (!doc || !selector) return false;
    try {
      return doc.querySelectorAll(selector).length === 1;
    } catch {
      return false;
    }
  };

  if (mode === "class") {
    const classes = getCleanClasses(el);
    if (classes.length) {
      return `.${cssEscapeIdent(classes[0])}`;
    }
  }

  if (mode === "smart" && el.id && !/^(llimphi-|ember|react-aria|radix-)/.test(el.id)) {
    const idSel = `#${cssEscapeIdent(el.id)}`;
    if (isUnique(idSel)) return idSel;
  }

  if (mode === "smart") {
    const classes = getCleanClasses(el);
    if (classes.length) {
      const single = `.${cssEscapeIdent(classes[0])}`;
      if (isUnique(single)) return single;
      if (classes.length > 1) {
        const combo = classes.slice(0, 2).map((c) => `.${cssEscapeIdent(c)}`).join("");
        if (isUnique(combo)) return combo;
      }
    }
  }

  // Camino estructural corto
  const parts = [];
  let curr = el;
  let depth = 0;
  while (curr && curr.nodeType === 1 && depth < 5) {
    const tag = curr.tagName.toLowerCase();
    if (tag === "html" || tag === "body") {
      parts.unshift(tag);
      break;
    }

    if (mode === "smart" && curr !== el && curr.id && !curr.id.startsWith("llimphi-")) {
      const anchor = `#${cssEscapeIdent(curr.id)}`;
      if (isUnique(anchor)) {
        parts.unshift(anchor);
        break;
      }
    }

    let segment = getNthOfTypeSegment(curr);
    const classes = getCleanClasses(curr);
    if (mode !== "exact" && classes.length && segment === tag) {
      segment = `${tag}.${cssEscapeIdent(classes[0])}`;
    }
    parts.unshift(segment);

    const candidate = parts.join(" > ");
    if (isUnique(candidate)) return candidate;

    curr = curr.parentElement;
    depth++;
  }

  return parts.join(" > ") || el.tagName.toLowerCase();
}
