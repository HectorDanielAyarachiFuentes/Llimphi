export const NON_MOVABLE_TAGS = new Set([
  "HTML",
  "BODY",
  "HEAD",
  "SCRIPT",
  "STYLE",
  "LINK",
  "META",
  "TITLE",
  "NOSCRIPT",
]);

export const SVG_INNER_TAGS = new Set([
  "PATH",
  "CIRCLE",
  "RECT",
  "LINE",
  "POLYGON",
  "POLYLINE",
  "ELLIPSE",
  "G",
  "TSPAN",
  "USE",
  "DEFS",
  "CLIPPATH",
  "MASK",
  "LINEARGRADIENT",
  "RADIALGRADIENT",
  "STOP",
]);

const OVERLAY_IDS = new Set([
  "llimphi-canvas",
  "llimphi-focus-canvas",
  "llimphi-other-canvas",
  "llimphi-extra-canvas",
]);

const OVERLAY_CLASS_RE =
  /^(wyp-selected-boxed-|wyp-selected-tooltip|wyp-slct-tooltip|wyp-tooltip-small|wyp-slct-menu|wyp-iframe-ph|hv-in-bx|wyp-el-viewer|wyp-helper-tooltip|wyp-x-distance-border|wyp-y-distance-border|wyp-size-handle|wyp-selected-others-box|wyp-resize-corner|wyp-move-handle|wyp-guide-badge)/;

export function isNonMovableTag(tagName) {
  if (!tagName) return true;
  return NON_MOVABLE_TAGS.has(String(tagName).toUpperCase());
}

export function isEditorOverlayNode(node) {
  let cur = node;
  while (cur && cur.nodeType === 1) {
    if (cur.id && OVERLAY_IDS.has(cur.id)) return true;
    if (cur.classList) {
      for (const cls of cur.classList) {
        if (OVERLAY_CLASS_RE.test(cls)) return true;
      }
    }
    cur = cur.parentElement;
  }
  return false;
}

export function normalizeSelectableElement(node) {
  let cur = node;
  while (cur && cur.nodeType !== 1) {
    cur = cur.parentElement;
  }
  if (!cur) return null;
  if (SVG_INNER_TAGS.has(String(cur.tagName || "").toUpperCase())) {
    let svgCur = cur.parentElement;
    while (svgCur && svgCur.nodeType === 1) {
      if (String(svgCur.tagName || "").toUpperCase() === "SVG") {
        cur = svgCur;
        break;
      }
      svgCur = svgCur.parentElement;
    }
  }
  return cur;
}

export function resolveInteractionTarget(rawTarget, selectedEl) {
  if (!rawTarget || rawTarget.nodeType !== 1) {
    return { kind: "none", element: null };
  }

  let moveHandleNode = rawTarget;
  while (moveHandleNode && moveHandleNode.nodeType === 1) {
    if (moveHandleNode.classList && moveHandleNode.classList.contains("wyp-move-handle")) {
      const target =
        selectedEl && selectedEl.nodeType === 1 && !isNonMovableTag(selectedEl.tagName)
          ? selectedEl
          : null;
      return { kind: "move-handle", element: target };
    }
    moveHandleNode = moveHandleNode.parentElement;
  }

  if (rawTarget.classList) {
    for (const dir of ["nw", "ne", "sw", "se"]) {
      if (rawTarget.classList.contains(`wyp-resize-corner-${dir}`)) {
        return { kind: "resize-handle", element: selectedEl || null, direction: dir };
      }
    }
  }

  if (isEditorOverlayNode(rawTarget)) {
    return { kind: "overlay", element: null };
  }

  const normalized = normalizeSelectableElement(rawTarget);
  if (!normalized || isNonMovableTag(normalized.tagName)) {
    return { kind: "non-movable", element: normalized };
  }

  return { kind: "element", element: normalized };
}

function parseLengthPx(token) {
  if (!token) return 0;
  const trimmed = String(token).trim();
  const num = parseFloat(trimmed);
  return Number.isFinite(num) ? num : 0;
}

export function parseTransformParts(authoredTransform, computedTransform) {
  let x = 0;
  let y = 0;
  const kept = [];

  const authored = typeof authoredTransform === "string" ? authoredTransform.trim() : "";
  if (authored && authored !== "none" && authored !== "initial") {
    const fnRe = /([a-zA-Z0-9_-]+)\(([^)]*)\)/g;
    let match;
    let hasTranslateToken = false;
    while ((match = fnRe.exec(authored)) !== null) {
      const fn = match[1].toLowerCase();
      const args = match[2].split(",").map((part) => part.trim());
      if (fn === "translatex") {
        x = parseLengthPx(args[0]);
        hasTranslateToken = true;
      } else if (fn === "translatey") {
        y = parseLengthPx(args[0]);
        hasTranslateToken = true;
      } else if (fn === "translate") {
        x = parseLengthPx(args[0]);
        y = args[1] !== undefined ? parseLengthPx(args[1]) : 0;
        hasTranslateToken = true;
      } else if (fn === "translate3d") {
        x = parseLengthPx(args[0]);
        y = args[1] !== undefined ? parseLengthPx(args[1]) : 0;
        hasTranslateToken = true;
      } else if (fn === "matrix" || fn === "matrix3d") {
        // Defer to computed matrix parsing when authored rule uses matrix directly
      } else {
        kept.push(`${match[1]}(${match[2].trim()})`);
      }
    }
    if (hasTranslateToken) {
      return { x, y, prefix: kept.join(" ") };
    }
  }

  const computed = typeof computedTransform === "string" ? computedTransform.trim() : "";
  if (computed && computed !== "none") {
    const m2d = computed.match(/^matrix\(([^)]+)\)$/i);
    if (m2d) {
      const nums = m2d[1].split(",").map((v) => parseFloat(v.trim()));
      if (nums.length >= 6 && Number.isFinite(nums[4]) && Number.isFinite(nums[5])) {
        x = nums[4];
        y = nums[5];
      }
    } else {
      const m3d = computed.match(/^matrix3d\(([^)]+)\)$/i);
      if (m3d) {
        const nums = m3d[1].split(",").map((v) => parseFloat(v.trim()));
        if (nums.length >= 16 && Number.isFinite(nums[12]) && Number.isFinite(nums[13])) {
          x = nums[12];
          y = nums[13];
        }
      }
    }
  }

  return { x, y, prefix: kept.join(" ") };
}

export function formatTransformWithTranslate(prefix, x, y) {
  const rx = Math.round(Number(x) || 0);
  const ry = Math.round(Number(y) || 0);
  const cleanPrefix = typeof prefix === "string" ? prefix.trim() : "";
  const translateStr = `translatex(${rx}px) translatey(${ry}px)`;
  return cleanPrefix ? `${cleanPrefix} ${translateStr}` : translateStr;
}

export function collectGuideCandidates(rectsMeta = [], parentRect = null, viewportRect = null) {
  const vertical = [];
  const horizontal = [];

  for (const r of rectsMeta) {
    if (!r || !(r.width > 0) || !(r.height > 0)) continue;
    const left = Number(r.left);
    const right = left + Number(r.width);
    const center = left + Number(r.width) / 2;
    const top = Number(r.top);
    const bottom = top + Number(r.height);
    const middle = top + Number(r.height) / 2;

    vertical.push(
      { pos: left, spanStart: top, spanEnd: bottom, kind: "edge" },
      { pos: center, spanStart: top, spanEnd: bottom, kind: "center" },
      { pos: right, spanStart: top, spanEnd: bottom, kind: "edge" }
    );
    horizontal.push(
      { pos: top, spanStart: left, spanEnd: right, kind: "edge" },
      { pos: middle, spanStart: left, spanEnd: right, kind: "center" },
      { pos: bottom, spanStart: left, spanEnd: right, kind: "edge" }
    );
  }

  if (parentRect && parentRect.width > 0 && parentRect.height > 0) {
    const pLeft = Number(parentRect.left);
    const pTop = Number(parentRect.top);
    const pRight = pLeft + Number(parentRect.width);
    const pBottom = pTop + Number(parentRect.height);
    vertical.push(
      { pos: pLeft, spanStart: pTop, spanEnd: pBottom, kind: "parent-edge" },
      { pos: pLeft + parentRect.width / 2, spanStart: pTop, spanEnd: pBottom, kind: "parent-center" },
      { pos: pRight, spanStart: pTop, spanEnd: pBottom, kind: "parent-edge" }
    );
    horizontal.push(
      { pos: pTop, spanStart: pLeft, spanEnd: pRight, kind: "parent-edge" },
      { pos: pTop + parentRect.height / 2, spanStart: pLeft, spanEnd: pRight, kind: "parent-center" },
      { pos: pBottom, spanStart: pLeft, spanEnd: pRight, kind: "parent-edge" }
    );
  }

  if (viewportRect && viewportRect.width > 0) {
    vertical.push({
      pos: Number(viewportRect.left || 0) + Number(viewportRect.width) / 2,
      spanStart: Number(viewportRect.top || 0),
      spanEnd: Number(viewportRect.top || 0) + Number(viewportRect.height || 0),
      kind: "viewport-center",
    });
  }

  return { vertical, horizontal };
}

export function computeSnapAndGuides({
  rawX,
  rawY,
  startOffsetX = 0,
  startOffsetY = 0,
  startRect,
  candidates = { vertical: [], horizontal: [] },
  threshold = 5,
  shiftLock = false,
  disableSnap = false,
  parentRect = null,
}) {
  let x = Number(rawX) || 0;
  let y = Number(rawY) || 0;

  if (shiftLock) {
    const dx = Math.abs(x - startOffsetX);
    const dy = Math.abs(y - startOffsetY);
    if (dx >= dy) {
      y = startOffsetY;
    } else {
      x = startOffsetX;
    }
  }

  const deltaFromStartX = x - startOffsetX;
  const deltaFromStartY = y - startOffsetY;

  const baseLeft = Number(startRect?.left || 0);
  const baseTop = Number(startRect?.top || 0);
  const width = Number(startRect?.width || 0);
  const height = Number(startRect?.height || 0);

  const curLeft = baseLeft + deltaFromStartX;
  const curCenter = curLeft + width / 2;
  const curRight = curLeft + width;

  const curTop = baseTop + deltaFromStartY;
  const curMiddle = curTop + height / 2;
  const curBottom = curTop + height;

  let guideX = null;
  let guideY = null;
  let snappedX = false;
  let snappedY = false;

  if (!disableSnap && threshold > 0) {
    let bestV = null;
    const xAnchors = [
      { value: curLeft, name: "left" },
      { value: curCenter, name: "center" },
      { value: curRight, name: "right" },
    ];
    for (const anchor of xAnchors) {
      for (const cand of candidates.vertical || []) {
        const diff = cand.pos - anchor.value;
        const abs = Math.abs(diff);
        if (abs <= threshold && (!bestV || abs < bestV.abs)) {
          bestV = { diff, abs, cand };
        }
      }
    }
    if (bestV) {
      x += bestV.diff;
      snappedX = true;
      const topSpan = Math.min(curTop, bestV.cand.spanStart);
      const bottomSpan = Math.max(curBottom, bestV.cand.spanEnd);
      guideX = {
        x: Math.round(bestV.cand.pos),
        top: Math.round(topSpan),
        height: Math.max(12, Math.round(bottomSpan - topSpan)),
        kind: bestV.cand.kind,
      };
    }

    let bestH = null;
    const yAnchors = [
      { value: curTop, name: "top" },
      { value: curMiddle, name: "middle" },
      { value: curBottom, name: "bottom" },
    ];
    for (const anchor of yAnchors) {
      for (const cand of candidates.horizontal || []) {
        const diff = cand.pos - anchor.value;
        const abs = Math.abs(diff);
        if (abs <= threshold && (!bestH || abs < bestH.abs)) {
          bestH = { diff, abs, cand };
        }
      }
    }
    if (bestH) {
      y += bestH.diff;
      snappedY = true;
      const leftSpan = Math.min(curLeft, bestH.cand.spanStart);
      const rightSpan = Math.max(curRight, bestH.cand.spanEnd);
      guideY = {
        y: Math.round(bestH.cand.pos),
        left: Math.round(leftSpan),
        width: Math.max(12, Math.round(rightSpan - leftSpan)),
        kind: bestH.cand.kind,
      };
    }
  }

  x = Math.round(x);
  y = Math.round(y);
  if (Math.abs(x - startOffsetX) <= 2 && Math.abs(x) <= 2) x = 0;
  if (Math.abs(y - startOffsetY) <= 2 && Math.abs(y) <= 2) y = 0;

  let parentDistances = null;
  if (parentRect && parentRect.width > 0 && parentRect.height > 0) {
    const finalLeft = baseLeft + (x - startOffsetX);
    const finalTop = baseTop + (y - startOffsetY);
    parentDistances = {
      top: Math.round(finalTop - Number(parentRect.top)),
      left: Math.round(finalLeft - Number(parentRect.left)),
      right: Math.round(Number(parentRect.left) + Number(parentRect.width) - (finalLeft + width)),
      bottom: Math.round(Number(parentRect.top) + Number(parentRect.height) - (finalTop + height)),
    };
  }

  return {
    x,
    y,
    snappedX,
    snappedY,
    guideX,
    guideY,
    parentDistances,
  };
}

export function computeCornerResize({
  startWidth,
  startHeight,
  startLeftOffset = 0,
  startTopOffset = 0,
  deltaX = 0,
  deltaY = 0,
  direction = "se",
  keepAspect = false,
  minSize = 16,
}) {
  const dir = String(direction || "se").toLowerCase();
  const baseW = Math.max(minSize, Number(startWidth) || minSize);
  const baseH = Math.max(minSize, Number(startHeight) || minSize);
  const aspect = baseW / baseH;

  let nextW = baseW;
  let nextH = baseH;
  let nextLeft = Number(startLeftOffset) || 0;
  let nextTop = Number(startTopOffset) || 0;

  if (dir.includes("e")) {
    nextW = Math.max(minSize, baseW + deltaX);
  } else if (dir.includes("w")) {
    nextW = Math.max(minSize, baseW - deltaX);
  }

  if (dir.includes("s")) {
    nextH = Math.max(minSize, baseH + deltaY);
  } else if (dir.includes("n")) {
    nextH = Math.max(minSize, baseH - deltaY);
  }

  if (keepAspect && aspect > 0) {
    const wRatio = Math.abs(nextW - baseW) / baseW;
    const hRatio = Math.abs(nextH - baseH) / baseH;
    if (wRatio >= hRatio) {
      nextH = Math.max(minSize, Math.round(nextW / aspect));
    } else {
      nextW = Math.max(minSize, Math.round(nextH * aspect));
    }
  }

  nextW = Math.round(nextW);
  nextH = Math.round(nextH);

  if (dir.includes("w")) {
    nextLeft = Math.round((Number(startLeftOffset) || 0) + (baseW - nextW));
  }
  if (dir.includes("n")) {
    nextTop = Math.round((Number(startTopOffset) || 0) + (baseH - nextH));
  }

  return {
    width: nextW,
    height: nextH,
    left: nextLeft,
    top: nextTop,
    adjustsLeft: dir.includes("w"),
    adjustsTop: dir.includes("n"),
  };
}
