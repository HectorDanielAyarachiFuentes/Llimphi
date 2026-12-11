import {
  evaluateContrast,
  findEffectiveBackgroundColor,
  getInteractiveStateRules,
  buildContrastMatrix,
  suggestAccessibleColor,
  toHex,
} from "../core/wcag-contrast.mjs";
import { extractDesignTokens } from "../core/design-tokens.mjs";
import { READABILITY_CSS } from "../core/readability.mjs";

(function () {
  "use strict";

  var $ = window.jQuery;
  var iframe = document.getElementById("iframe");
  if (!iframe || !$) return;

  function getIframeContext() {
    try {
      var win = iframe.contentWindow;
      var doc = win && (win.document || iframe.contentDocument);
      return win && doc ? { win: win, doc: doc } : null;
    } catch (_e) {
      return null;
    }
  }

  var lastClickedEl = null;
  var textEditEl = null;
  var altHeld = false;

  function findSelectedElement() {
    var ctx = getIframeContext();
    if (!ctx) return null;
    if (lastClickedEl && ctx.doc.contains(lastClickedEl)) return lastClickedEl;
    return ctx.doc.querySelector("h1, h2, p, a, button") || ctx.doc.body;
  }

  // ===== TOKENS / A11Y TAB EN .advanced-info-box (D) =====
  function renderAdvancedTokensTab() {
    var ctx = getIframeContext();
    if (!ctx) return;
    var tokens = extractDesignTokens(ctx.doc, ctx.win);
    var target = findSelectedElement();

    var stateBox = document.getElementById("llimphi-info-state-a11y");
    if (stateBox) {
      stateBox.textContent = "";
      if (target) {
        var cs = ctx.win.getComputedStyle(target);
        var effBg = findEffectiveBackgroundColor(target, ctx.win);
        var ev = evaluateContrast(cs.color, effBg, {
          fontSizePx: parseFloat(cs.fontSize),
          fontWeight: parseInt(cs.fontWeight, 10) || 400,
        });

        var summary = document.createElement("p");
        summary.className = "llimphi-a11y-summary";
        summary.textContent =
          toHex(cs.color) + " sobre " + effBg + " -> " + ev.ratioRounded + ":1 (" + ev.grade + ")";
        stateBox.appendChild(summary);

        if (!ev.passAA) {
          var fixBtn = document.createElement("button");
          fixBtn.type = "button";
          fixBtn.id = "llimphi-wcag-fix-btn";
          fixBtn.className = "llimphi-mini-btn";
          fixBtn.textContent = "Corregir contraste AA";
          fixBtn.addEventListener("click", function () {
            var fixed = suggestAccessibleColor(cs.color, effBg, ev.aaThreshold);
            $("#wyp-color").val(fixed).trigger("keyup").trigger("change");
            setTimeout(renderAdvancedTokensTab, 90);
          });
          stateBox.appendChild(fixBtn);
        }

        var states = getInteractiveStateRules(target, ctx.doc);
        states.slice(0, 6).forEach(function (st) {
          var stEv = evaluateContrast(st.color || cs.color, st.backgroundColor || effBg);
          var row = document.createElement("div");
          row.className = "llimphi-a11y-state-row";
          row.textContent =
            st.state + " (" + st.selector + ") -> " + stEv.ratioRounded + ":1 (" + stEv.grade + ")";
          stateBox.appendChild(row);
        });
      }
    }

    var varsBox = document.getElementById("llimphi-info-root-vars");
    if (varsBox) {
      varsBox.textContent = "";
      if (!tokens.customProperties.length) {
        varsBox.textContent = "Sin custom properties en :root.";
      } else {
        tokens.customProperties.slice(0, 20).forEach(function (cp) {
          var row = document.createElement("div");
          row.className = "llimphi-root-var-row";
          if (cp.isColor) {
            var dot = document.createElement("span");
            dot.className = "llimphi-var-dot";
            dot.style.backgroundColor = cp.value;
            row.appendChild(dot);
          }
          var txt = document.createElement("span");
          txt.textContent = cp.name + ": " + cp.value;
          row.appendChild(txt);
          varsBox.appendChild(row);
        });
      }
    }

    var matBox = document.getElementById("llimphi-info-contrast-matrix");
    if (matBox) {
      matBox.textContent = "";
      var matrix = buildContrastMatrix(tokens.palette, 5);
      if (matrix.length >= 2) {
        matBox.style.gridTemplateColumns = "repeat(" + matrix.length + ", 1fr)";
        matrix.forEach(function (r) {
          r.cells.forEach(function (c) {
            var cell = document.createElement("div");
            cell.className = "llimphi-matrix-cell";
            cell.style.backgroundColor = c.background;
            cell.style.color = c.foreground;
            cell.title = c.foreground + " / " + c.background + ": " + c.ratioRounded + ":1";
            cell.textContent = c.passAA ? c.ratioRounded.toFixed(1) : "×";
            matBox.appendChild(cell);
          });
        });
      }
    }
  }

  $(".tokens-a11y-btn").on("click", function () {
    $(".advanced-info-box-menu .advance-info-btns").removeClass("active");
    $(this).addClass("active");
    $(".typography-content, .element-content").hide();
    $("#llimphi-tokens-a11y-content").show();
    renderAdvancedTokensTab();
  });

  $(".advanced-info-box-menu .element-btn, .advanced-info-box-menu .design-btn").on("click", function () {
    $(".tokens-a11y-btn").removeClass("active");
    $("#llimphi-tokens-a11y-content").hide();
  });

  // ===== EDICIÓN DIRECTA DE TEXTO (T) Y GUÍAS DE DISTANCIA ALT+HOVER =====
  function toggleDirectTextEdit() {
    var ctx = getIframeContext();
    if (!ctx) return;
    if (textEditEl) {
      textEditEl.removeAttribute("contenteditable");
      textEditEl = null;
      return;
    }
    var target = findSelectedElement();
    if (!target) return;
    textEditEl = target;
    target.setAttribute("contenteditable", "plaintext-only");
    target.focus();
    if (window.__llimphiNotify) {
      window.__llimphiNotify("Edición de texto", "Edita el texto directamente y pulsa T nuevamente para salir.", "textEdit");
    }
  }

  function clearDistanceOverlay(doc) {
    var old = doc.getElementById("llimphi-distance-overlay");
    if (old) old.remove();
  }

  function renderDistanceOverlay(doc, rectA, rectB) {
    clearDistanceOverlay(doc);
    var host = doc.createElement("div");
    host.id = "llimphi-distance-overlay";
    host.style.cssText =
      "position:fixed;inset:0;pointer-events:none;z-index:2147483640;";

    function draw(x1, y1, x2, y2, text) {
      var line = doc.createElement("div");
      var horiz = Math.abs(y2 - y1) < 1;
      line.style.cssText = horiz
        ? "position:fixed;height:1.5px;background:#ff2e93;left:" +
          Math.min(x1, x2) + "px;top:" + y1 + "px;width:" + Math.max(1, Math.abs(x2 - x1)) + "px;"
        : "position:fixed;width:1.5px;background:#ff2e93;left:" +
          x1 + "px;top:" + Math.min(y1, y2) + "px;height:" + Math.max(1, Math.abs(y2 - y1)) + "px;";
      var lbl = doc.createElement("div");
      lbl.textContent = text;
      lbl.style.cssText =
        "position:fixed;background:#ff2e93;color:#fff;font:700 10px/1.2 monospace;padding:1px 4px;border-radius:3px;left:" +
        Math.round((x1 + x2) / 2 + 4) + "px;top:" + Math.round((y1 + y2) / 2 - 9) + "px;";
      host.appendChild(line);
      host.appendChild(lbl);
    }

    var midAY = rectA.top + rectA.height / 2;
    var midAX = rectA.left + rectA.width / 2;
    if (rectB.left > rectA.right) draw(rectA.right, midAY, rectB.left, midAY, Math.round(rectB.left - rectA.right) + "px");
    else if (rectA.left > rectB.right) draw(rectB.right, midAY, rectA.left, midAY, Math.round(rectA.left - rectB.right) + "px");
    if (rectB.top > rectA.bottom) draw(midAX, rectA.bottom, midAX, rectB.top, Math.round(rectB.top - rectA.bottom) + "px");
    else if (rectA.top > rectB.bottom) draw(midAX, rectB.bottom, midAX, rectA.top, Math.round(rectA.top - rectB.bottom) + "px");

    if (host.children.length) doc.body.appendChild(host);
  }

  function bindIframeHooks() {
    var ctx = getIframeContext();
    if (!ctx || ctx.doc.__llimphiEnhancedBound) return;
    ctx.doc.__llimphiEnhancedBound = true;

    ctx.doc.addEventListener(
      "mousedown",
      function (ev) {
        var t = ev.target;
        if (!t || (t.id && t.id.startsWith("llimphi-"))) return;
        lastClickedEl = t;
      },
      true
    );

    ctx.doc.addEventListener("mousemove", function (ev) {
      if (!altHeld) return;
      var selEl = findSelectedElement();
      var hov = ev.target;
      if (!selEl || !hov || selEl === hov || (hov.id && hov.id.startsWith("llimphi-"))) {
        clearDistanceOverlay(ctx.doc);
        return;
      }
      renderDistanceOverlay(ctx.doc, selEl.getBoundingClientRect(), hov.getBoundingClientRect());
    });

    ctx.doc.addEventListener("keydown", function (ev) {
      if (ev.key === "Alt") altHeld = true;
      if (
        !ev.ctrlKey &&
        !ev.metaKey &&
        ev.key.toLowerCase() === "t" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes((ev.target.tagName || "").toUpperCase()) &&
        !ev.target.isContentEditable
      ) {
        ev.preventDefault();
        toggleDirectTextEdit();
      }
    });

    ctx.doc.addEventListener("keyup", function (ev) {
      if (ev.key === "Alt") {
        altHeld = false;
        clearDistanceOverlay(ctx.doc);
      }
    });
  }

  // ===== PERFILES, AUTO-APLICAR Y MODO LECTURA EN .interface-settings =====
  function setupClassicSettingsControls() {
    var cfg = window.__llimphiBridge ? window.__llimphiBridge.getConfig() : {};
    var profileSelect = document.getElementById("llimphi-classic-profile-select");
    var newToggle = document.getElementById("llimphi-classic-new-profile-toggle");
    var newRow = document.getElementById("llimphi-classic-new-profile-row");
    var newInput = document.getElementById("llimphi-classic-new-profile-input");
    var newSave = document.getElementById("llimphi-classic-new-profile-save");
    var autoCheckbox = document.getElementById("llimphi-classic-auto-apply");
    var readBtn = document.getElementById("llimphi-classic-readability");

    function renderSiteProfiles(siteEntry) {
      if (!profileSelect) return;
      var profiles = (siteEntry && siteEntry.profiles) || {
        default: { id: "default", name: "Predeterminado", css: "" },
      };
      var activeId = (siteEntry && siteEntry.activeProfileId) || "default";
      profileSelect.textContent = "";
      Object.values(profiles).forEach(function (prof) {
        var opt = document.createElement("option");
        opt.value = prof.id;
        opt.textContent = prof.name;
        if (prof.id === activeId) opt.selected = true;
        profileSelect.appendChild(opt);
      });
      if (autoCheckbox) {
        autoCheckbox.checked = Boolean(siteEntry && siteEntry.autoApply);
      }
    }

    renderSiteProfiles(cfg.siteEntry);

    if (profileSelect && window.__llimphiBridge) {
      profileSelect.addEventListener("change", function () {
        window.__llimphiBridge.switchProfile(profileSelect.value).then(function (entry) {
          if (!entry) return;
          renderSiteProfiles(entry);
          var prof = entry.profiles[entry.activeProfileId];
          if (window.__llimphiSetLiveCss) {
            window.__llimphiSetLiveCss((prof && prof.css) || "", true);
          }
        });
      });
    }

    if (newToggle && newRow) {
      newToggle.addEventListener("click", function () {
        newRow.hidden = !newRow.hidden;
        if (!newRow.hidden && newInput) newInput.focus();
      });
    }

    if (newSave && newInput && window.__llimphiBridge) {
      newSave.addEventListener("click", function () {
        var name = newInput.value.trim();
        if (!name) return;
        window.__llimphiBridge.createProfile(name).then(function (entry) {
          newInput.value = "";
          if (newRow) newRow.hidden = true;
          renderSiteProfiles(entry);
          if (window.__llimphiSetLiveCss) {
            window.__llimphiSetLiveCss("", true);
          }
        });
      });
    }

    if (window.__llimphiBridge && window.__llimphiBridge.onEvent) {
      window.__llimphiBridge.onEvent(function (evName, data) {
        if (evName === "SITE_ENTRY_UPDATED" && data) {
          renderSiteProfiles(data);
          if (window.__llimphiNotify) {
            window.__llimphiNotify(
              "Auto-aplicación activa",
              "Los estilos de este dominio se aplicarán automáticamente al visitarlo.",
              "autoApplyReady"
            );
          }
        }
      });
    }

    if (autoCheckbox && window.__llimphiBridge) {
      autoCheckbox.addEventListener("change", function () {
        window.__llimphiBridge
          .setAutoApply(autoCheckbox.checked)
          .then(function (res) {
            if (res && res.pending) {
              autoCheckbox.checked = false;
              if (window.__llimphiNotify) {
                window.__llimphiNotify(
                  "Autorización requerida",
                  "Acepta la ventana de permiso para activar la auto-aplicación en este dominio.",
                  "autoApplyPending"
                );
              }
              return;
            }
            var entry = res && res.siteEntry ? res.siteEntry : res;
            renderSiteProfiles(entry);
            if (window.__llimphiNotify) {
              window.__llimphiNotify(
                "Auto-aplicación",
                autoCheckbox.checked
                  ? "Activada para este dominio."
                  : "Desactivada para este dominio.",
                "autoApply"
              );
            }
          })
          .catch(function (err) {
            autoCheckbox.checked = false;
            if (window.__llimphiNotify) {
              window.__llimphiNotify("Permiso requerido", err.message, "autoApplyErr");
            }
          });
      });
    }

    if (readBtn) {
      readBtn.addEventListener("click", function () {
        var ctx = getIframeContext();
        if (!ctx) return;
        var existing = ctx.doc.getElementById("llimphi-readability-style");
        if (existing) {
          existing.remove();
          return;
        }
        var style = ctx.doc.createElement("style");
        style.id = "llimphi-readability-style";
        style.textContent = READABILITY_CSS;
        (ctx.doc.head || ctx.doc.documentElement).appendChild(style);
      });
    }
  }

  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Alt") altHeld = true;
    if (
      !ev.ctrlKey &&
      !ev.metaKey &&
      ev.key.toLowerCase() === "t" &&
      !["INPUT", "TEXTAREA", "SELECT"].includes((ev.target.tagName || "").toUpperCase())
    ) {
      toggleDirectTextEdit();
    }
  });
  document.addEventListener("keyup", function (ev) {
    if (ev.key === "Alt") {
      altHeld = false;
      var ctx = getIframeContext();
      if (ctx) clearDistanceOverlay(ctx.doc);
    }
  });

  setupClassicSettingsControls();
  setTimeout(bindIframeHooks, 400);
})();
