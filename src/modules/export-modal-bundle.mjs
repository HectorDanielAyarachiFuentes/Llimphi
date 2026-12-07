import { cssTextToTailwind } from "../core/tailwind-converter.mjs";
import { extractDesignTokens, tokensToCssRoot, tokensToDtcgJson } from "../core/design-tokens.mjs";
import { generateAiContextPrompt } from "../core/ai-export.mjs";

(function (global) {
  "use strict";

  function copyTextToClipboard(text) {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      return navigator.clipboard.writeText(text).catch(function () {
        return fallbackCopy(text);
      });
    }
    return fallbackCopy(text);
  }

  function fallbackCopy(text) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error("No se pudo copiar al portapapeles"));
      } catch (err) {
        reject(err);
      }
    });
  }

  function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime || "text/css;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function buildExportFilename(hostname, ext) {
    var safeHost = (hostname || "estilos")
      .toLowerCase()
      .replace(/[^a-z0-9.-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return (safeHost || "estilos") + "-llimphi." + (ext || "css");
  }

  function getIframeTokens() {
    try {
      var iframe = document.getElementById("iframe");
      var doc = iframe && iframe.contentWindow && iframe.contentWindow.document;
      var win = iframe && iframe.contentWindow;
      if (doc && win) return extractDesignTokens(doc, win);
    } catch (_e) {
      // Ignorar si no hay iframe activo (ej. tests)
    }
    return extractDesignTokens(document, global);
  }

  function openExportModal(cssText, options) {
    var opts = options || {};
    var safeCss = typeof cssText === "string" ? cssText : "";
    var existing = document.querySelectorAll(".yellow-overlay");
    for (var i = 0; i < existing.length; i++) {
      existing[i].remove();
    }

    var tokens = getIframeTokens();
    var tailwindText = cssTextToTailwind(safeCss);
    var tokensCss = tokensToCssRoot(tokens);
    var tokensJson = tokensToDtcgJson(tokens);
    var aiPrompt = generateAiContextPrompt({
      url: (global.location && global.location.href) || "",
      cssText: safeCss,
      tailwindText: tailwindText,
    });

    var formats = [
      { id: "css", label: "CSS", ext: "css", mime: "text/css;charset=utf-8", content: safeCss },
      { id: "tailwind", label: "Tailwind", ext: "txt", mime: "text/plain;charset=utf-8", content: tailwindText },
      { id: "tokens-css", label: "Tokens :root", ext: "css", mime: "text/css;charset=utf-8", content: tokensCss },
      { id: "tokens-json", label: "DTCG JSON", ext: "tokens.json", mime: "application/json;charset=utf-8", content: tokensJson },
      { id: "ai", label: "Para IA", ext: "md", mime: "text/markdown;charset=utf-8", content: aiPrompt },
    ];
    var activeFormat = formats[0];

    var overlay = document.createElement("div");
    overlay.className = "yellow-overlay yellow-alert-bmode";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "llimphi-export-title");

    var modal = document.createElement("div");
    modal.className = "yellow-alert";

    var titleBar = document.createElement("div");
    titleBar.className = "export-title";

    var titleSpan = document.createElement("span");
    titleSpan.id = "llimphi-export-title";
    titleSpan.textContent = "Exportar código";

    var formatTabs = document.createElement("div");
    formatTabs.className = "llimphi-export-tabs";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "cly";
    closeBtn.setAttribute("aria-label", "Cerrar ventana de exportación");

    titleBar.appendChild(titleSpan);
    titleBar.appendChild(formatTabs);
    titleBar.appendChild(closeBtn);

    var codeHost = document.createElement("div");
    codeHost.id = "b-mode-css";
    codeHost.textContent = safeCss;

    var footer = document.createElement("div");
    footer.className = "llimphi-export-actions";

    var copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "llimphi-export-btn llimphi-export-primary";
    copyBtn.textContent = "Copiar CSS";

    var downloadBtn = document.createElement("button");
    downloadBtn.type = "button";
    downloadBtn.className = "llimphi-export-btn";
    downloadBtn.textContent = "Descargar .css";

    footer.appendChild(copyBtn);
    footer.appendChild(downloadBtn);

    if (typeof opts.onClear === "function") {
      var clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "llimphi-export-btn llimphi-export-danger";
      clearBtn.textContent = "Limpiar cambios";
      clearBtn.addEventListener("click", function () {
        opts.onClear(closeModal);
      });
      footer.appendChild(clearBtn);
    }

    modal.appendChild(titleBar);
    modal.appendChild(codeHost);
    modal.appendChild(footer);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    requestAnimationFrame(function () {
      overlay.style.opacity = "1";
    });

    var editorInstance = null;
    if (global.ace && typeof global.ace.edit === "function") {
      editorInstance = global.ace.edit("b-mode-css");
      editorInstance.setTheme("ace/theme/twilight");
      editorInstance.getSession().setUseWorker(false);
      editorInstance.getSession().setMode("ace/mode/css");
      editorInstance.setOptions({
        fontSize: "14px",
        enableBasicAutocompletion: false,
        enableSnippets: false,
        enableLiveAutocompletion: false,
      });
      editorInstance.focus();
    }

    var tabBtns = formats.map(function (fmt) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "llimphi-export-tab" + (fmt.id === "css" ? " is-active" : "");
      btn.textContent = fmt.label;
      btn.addEventListener("click", function () {
        if (activeFormat.id === "css" && editorInstance) {
          formats[0].content = editorInstance.getValue();
        }
        activeFormat = fmt;
        tabBtns.forEach(function (b, idx) {
          b.classList.toggle("is-active", formats[idx].id === fmt.id);
        });
        if (editorInstance) {
          editorInstance.setValue(fmt.content, -1);
        } else {
          codeHost.textContent = fmt.content;
        }
        copyBtn.textContent = "Copiar " + fmt.label;
        downloadBtn.textContent = "Descargar ." + fmt.ext;
      });
      formatTabs.appendChild(btn);
      return btn;
    });

    function getCurrentValue() {
      if (editorInstance) return editorInstance.getValue();
      return activeFormat.id === "css" ? codeHost.textContent : activeFormat.content;
    }

    function onKeyDown(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
      }
    }

    function closeModal() {
      document.removeEventListener("keydown", onKeyDown);
      if (editorInstance && typeof editorInstance.destroy === "function") {
        editorInstance.destroy();
      }
      if (overlay.parentNode) {
        overlay.parentNode.removeChild(overlay);
      }
    }

    closeBtn.addEventListener("click", closeModal);
    overlay.addEventListener("mousedown", function (e) {
      if (e.target === overlay) {
        closeModal();
      }
    });
    document.addEventListener("keydown", onKeyDown);

    copyBtn.addEventListener("click", function () {
      var defaultLabel = activeFormat.id === "css" ? "Copiar CSS" : "Copiar " + activeFormat.label;
      copyTextToClipboard(getCurrentValue())
        .then(function () {
          copyBtn.textContent = "¡Copiado!";
          copyBtn.classList.add("is-copied");
          setTimeout(function () {
            copyBtn.textContent = defaultLabel;
            copyBtn.classList.remove("is-copied");
          }, 1800);
        })
        .catch(function () {
          copyBtn.textContent = "Error al copiar";
          setTimeout(function () {
            copyBtn.textContent = defaultLabel;
          }, 1800);
        });
    });

    downloadBtn.addEventListener("click", function () {
      var filename = buildExportFilename(
        opts.hostname || (global.location && global.location.hostname),
        activeFormat.ext
      );
      downloadFile(filename, getCurrentValue(), activeFormat.mime);
    });

    return {
      close: closeModal,
      overlay: overlay,
      getValue: getCurrentValue,
      getActiveFormat: function () {
        return activeFormat.id;
      },
    };
  }

  global.__llimphiExportModal = {
    open: openExportModal,
    buildExportFilename: buildExportFilename,
  };
})(typeof window !== "undefined" ? window : globalThis);
