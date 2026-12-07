function cleanClassAttr(cls) {
  return String(cls || "")
    .split(/\s+/)
    .filter((c) => c && !c.startsWith("llimphi-") && !c.startsWith("yp-") && !c.startsWith("wyp-"))
    .join(" ");
}

export function captureCleanHtmlSnapshot(el, maxDepth = 2, maxChildren = 6) {
  if (!el || el.nodeType !== 1) return "";

  function serialize(node, depth) {
    if (node.nodeType === 3) {
      const txt = node.textContent.replace(/\s+/g, " ").trim();
      return txt.length > 60 ? txt.slice(0, 57) + "..." : txt;
    }
    if (node.nodeType !== 1) return "";
    const tag = node.tagName.toLowerCase();
    if (tag.startsWith("llimphi-") || node.hasAttribute?.("data-llimphi-ui")) return "";

    const attrs = [];
    if (node.id && !node.id.startsWith("llimphi-")) attrs.push(`id="${node.id}"`);
    const cleanCls = cleanClassAttr(node.getAttribute?.("class"));
    if (cleanCls) attrs.push(`class="${cleanCls}"`);
    const href = node.getAttribute?.("href");
    if (href) attrs.push(`href="${href}"`);

    const openTag = attrs.length ? `<${tag} ${attrs.join(" ")}>` : `<${tag}>`;
    const voidTags = new Set(["img", "input", "br", "hr", "meta", "link"]);
    if (voidTags.has(tag)) return openTag;

    if (depth >= maxDepth) {
      const textOnly = (node.textContent || "").replace(/\s+/g, " ").trim();
      const shortText = textOnly.length > 48 ? textOnly.slice(0, 45) + "..." : textOnly;
      return `${openTag}${shortText}</${tag}>`;
    }

    const innerParts = [];
    const children = Array.from(node.childNodes || []).slice(0, maxChildren);
    for (const child of children) {
      const rendered = serialize(child, depth + 1);
      if (rendered) innerParts.push(rendered);
    }
    if ((node.childNodes?.length || 0) > maxChildren) {
      innerParts.push("<!-- ... -->");
    }
    return `${openTag}${innerParts.join("")}</${tag}>`;
  }

  return serialize(el, 0);
}

export function computeStyleDiff(beforeSnapshot = {}, afterRules = {}) {
  const diffLines = [];
  for (const [selector, decls] of Object.entries(afterRules || {})) {
    const prevMap = beforeSnapshot[selector] || {};
    const changed = [];
    for (const [prop, nextVal] of Object.entries(decls || {})) {
      const prevVal = prevMap[prop];
      if (prevVal && prevVal !== nextVal) {
        changed.push(`-  ${prop}: ${prevVal};`);
      }
      changed.push(`+  ${prop}: ${nextVal};`);
    }
    if (changed.length) {
      diffLines.push(`/* ${selector} */`, `${selector} {`, ...changed, "}", "");
    }
  }
  return diffLines.join("\n").trim();
}

export function generateAiContextPrompt({
  url = "",
  selector = "",
  htmlSnapshot = "",
  cssText = "",
  diffText = "",
  tailwindText = "",
} = {}) {
  const sections = [
    "# Contexto de Estilo Visual (Llimphi)",
    url ? `- **Página:** ${url}` : null,
    selector ? `- **Selector objetivo:** \`${selector}\`` : null,
    "",
    "## CSS Generado",
    "```css",
    (cssText || "/* Sin cambios CSS aún */").trim(),
    "```",
  ].filter((x) => x !== null);

  if (diffText) {
    sections.push("", "## Diff de Propiedades (Antes vs Después)", "```diff", diffText.trim(), "```");
  }

  if (tailwindText && !tailwindText.startsWith("// No hay")) {
    sections.push("", "## Clases Tailwind CSS Equivalentes", "```html", tailwindText.trim(), "```");
  }

  if (htmlSnapshot) {
    sections.push("", "## Snapshot HTML del Elemento", "```html", htmlSnapshot.trim(), "```");
  }

  sections.push(
    "",
    "## Instrucción sugerida para IA",
    "Aplica estos ajustes visuales manteniendo las convenciones de componentes, tokens y diseño responsivo del proyecto."
  );

  return sections.join("\n");
}
