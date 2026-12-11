import {
  NON_MOVABLE_TAGS,
  SVG_INNER_TAGS,
  isNonMovableTag,
  isEditorOverlayNode,
  normalizeSelectableElement,
  resolveInteractionTarget,
  parseTransformParts,
  formatTransformWithTranslate,
  collectGuideCandidates,
  computeSnapAndGuides,
  computeCornerResize,
} from "../core/drag-engine.mjs";

window.__llimphiDragEngine = {
  NON_MOVABLE_TAGS,
  SVG_INNER_TAGS,
  isNonMovableTag,
  isEditorOverlayNode,
  normalizeSelectableElement,
  resolveInteractionTarget,
  parseTransformParts,
  formatTransformWithTranslate,
  collectGuideCandidates,
  computeSnapAndGuides,
  computeCornerResize,
};
