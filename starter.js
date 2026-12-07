"use strict";

(function () {
  // Cerrar editor si ya está activo en la pestaña actual
  if (document.body && document.body.classList.contains("yp-llimphi")) {
    var iframeEl = document.getElementById("iframe");
    var targetHref = window.location.href;
    try {
      if (iframeEl && iframeEl.contentWindow && iframeEl.contentWindow.location.href) {
        targetHref = iframeEl.contentWindow.location.href;
      }
    } catch (_e) {
      // Fallback a window.location.href si el iframe es inaccesible
    }
    var cleanUrl = new URL(targetHref);
    cleanUrl.searchParams.delete("wyp");
    window.location.replace(cleanUrl.toString());
    return;
  }

  var BRIDGE_CHANNEL = "llimphi-bridge";
  var hostname = window.location.hostname || "local";
  var siteStorageKey = "llimphi_site_" + hostname;

  function generateBridgeToken() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return (
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2) +
      "-" +
      Math.random().toString(36).slice(2)
    );
  }

  function fetchExtensionText(relativePath) {
    return fetch(chrome.runtime.getURL(relativePath)).then(function (res) {
      if (!res.ok) {
        throw new Error("Error cargando " + relativePath + " (" + res.status + ")");
      }
      return res.text();
    });
  }

  function fetchExtensionJson(relativePath) {
    return fetch(chrome.runtime.getURL(relativePath))
      .then(function (res) {
        if (!res.ok) return null;
        return res.json();
      })
      .catch(function () {
        return null;
      });
  }

  function setupBridgeListener(bridgeToken) {
    window.addEventListener("message", function (event) {
      if (event.source !== window) return;
      var msg = event.data;
      if (
        !msg ||
        msg.channel !== BRIDGE_CHANNEL ||
        msg.direction !== "to-content" ||
        msg.token !== bridgeToken
      ) {
        return;
      }

      var requestId = msg.requestId;
      var action = msg.action;
      var payload = msg.payload || {};

      function reply(ok, data, error) {
        window.postMessage(
          {
            channel: BRIDGE_CHANNEL,
            direction: "to-page",
            token: bridgeToken,
            requestId: requestId,
            ok: ok,
            data: data,
            error: error || null,
          },
          "*"
        );
      }

      if (action === "SAVE_PREF") {
        var key = typeof payload.key === "string" ? payload.key : "";
        if (!key) {
          reply(false, null, "Clave inválida");
          return;
        }
        chrome.storage.local
          .get("llimphi_prefs")
          .then(function (res) {
            var prefs = (res && res.llimphi_prefs) || {};
            prefs[key] = payload.value;
            return chrome.storage.local.set({ llimphi_prefs: prefs });
          })
          .then(function () {
            reply(true, true);
          })
          .catch(function (err) {
            reply(false, null, err && err.message ? err.message : String(err));
          });
        return;
      }

      if (action === "SAVE_SITE_STYLES") {
        var annotated = typeof payload.annotated === "string" ? payload.annotated : "";
        var css = typeof payload.css === "string" ? payload.css : "";
        var comments =
          payload.comments && typeof payload.comments === "object"
            ? payload.comments
            : {};

        if (!annotated.trim() && !css.trim()) {
          chrome.storage.local
            .remove(siteStorageKey)
            .then(function () {
              reply(true, null);
            })
            .catch(function (err) {
              reply(false, null, err && err.message ? err.message : String(err));
            });
          return;
        }

        var entry = {};
        entry[siteStorageKey] = {
          annotated: annotated,
          css: css,
          comments: comments,
          updatedAt: Date.now(),
        };

        chrome.storage.local
          .set(entry)
          .then(function () {
            reply(true, true);
          })
          .catch(function (err) {
            reply(false, null, err && err.message ? err.message : String(err));
          });
        return;
      }

      if (action === "CLEAR_SITE_STYLES") {
        chrome.storage.local
          .remove(siteStorageKey)
          .then(function () {
            reply(true, true);
          })
          .catch(function (err) {
            reply(false, null, err && err.message ? err.message : String(err));
          });
        return;
      }

      if (action === "SET_UNSPLASH_KEY") {
        var apiKey = typeof payload.key === "string" ? payload.key.trim() : "";
        var op = apiKey
          ? chrome.storage.local.set({ llimphi_unsplash_key: apiKey })
          : chrome.storage.local.remove("llimphi_unsplash_key");
        op.then(function () {
          reply(true, Boolean(apiKey));
        }).catch(function (err) {
          reply(false, null, err && err.message ? err.message : String(err));
        });
        return;
      }

      if (action === "UNSPLASH_FETCH") {
        chrome.runtime
          .sendMessage({
            type: "LLIMPHI_UNSPLASH_FETCH",
            payload: {
              query: payload.query || "",
              page: payload.page || 1,
            },
          })
          .then(function (res) {
            if (res && res.ok) {
              reply(true, res.data);
            } else {
              reply(false, null, (res && res.error) || "Error de Unsplash API");
            }
          })
          .catch(function (err) {
            reply(false, null, err && err.message ? err.message : String(err));
          });
      }
    });
  }

  function applyFrameCssWithFallback(iframeDoc, frameCssText) {
    var linkNode = iframeDoc.createElement("link");
    linkNode.rel = "stylesheet";
    linkNode.id = "llimphi-frame";
    linkNode.href = chrome.runtime.getURL("editor/css/frame.css");
    linkNode.type = "text/css";
    linkNode.media = "all";

    linkNode.onerror = function () {
      try {
        if (frameCssText && iframeDoc.adoptedStyleSheets && iframeDoc.defaultView) {
          var sheet = new iframeDoc.defaultView.CSSStyleSheet();
          sheet.replaceSync(frameCssText);
          iframeDoc.adoptedStyleSheets = iframeDoc.adoptedStyleSheets.concat([sheet]);
        }
      } catch (_e) {
        // Ignorar si el navegador/documento no admite adoptedStyleSheets
      }
    };

    if (iframeDoc.head) {
      iframeDoc.head.appendChild(linkNode);
    }
  }

  Promise.all([
    fetchExtensionText("editor.html"),
    fetchExtensionJson("editor/json/google-fonts.json"),
    fetchExtensionJson("editor/json/gradients.json"),
    fetchExtensionText("editor/css/frame.css").catch(function () {
      return "";
    }),
    chrome.storage.local.get([
      "llimphi_prefs",
      siteStorageKey,
      "llimphi_unsplash_key",
    ]),
  ])
    .then(function (results) {
      var editorHtml = results[0];
      var googleFonts = results[1];
      var gradients = results[2];
      var frameCssText = results[3];
      var storageData = results[4] || {};

      var editorUrl = chrome.runtime.getURL("editor/");
      editorHtml = editorHtml.replace(/%%EDITOR_URL%%/g, editorUrl);

      var parser = new DOMParser();
      var newDoc = parser.parseFromString(editorHtml, "text/html");
      if (document.head && newDoc.head) {
        document.head.replaceWith(document.importNode(newDoc.head, true));
      }
      if (document.body && newDoc.body) {
        document.body.replaceWith(document.importNode(newDoc.body, true));
      }

      var bridgeToken = generateBridgeToken();
      setupBridgeListener(bridgeToken);

      var bootstrapScript = document.createElement("script");
      bootstrapScript.type = "application/json";
      bootstrapScript.id = "llimphi-bootstrap-data";
      bootstrapScript.textContent = JSON.stringify({
        token: bridgeToken,
        editorUrl: editorUrl,
        hostname: hostname,
        prefs: storageData.llimphi_prefs || {},
        siteStyles: storageData[siteStorageKey] || null,
        googleFonts: googleFonts,
        gradients: gradients,
        hasCustomUnsplashKey: Boolean(storageData.llimphi_unsplash_key),
      });
      document.body.appendChild(bootstrapScript);

      var oldP = 0;
      var loadStatus = false;

      function wyp_load_note(text, p) {
        var numericP = Number(p);
        if (!loadStatus && oldP < numericP) {
          if (text) {
            var labelEl = document.querySelector(".loading-files");
            if (labelEl) labelEl.textContent = text;
          }
          var barEl = document.querySelector("#loader i");
          if (barEl) barEl.style.width = numericP + "%";
          oldP = numericP;
        }
      }

      wyp_load_note("Cargando el editor", 20);
      setTimeout(function () {
        wyp_load_note(null, 24);
      }, 250);
      setTimeout(function () {
        wyp_load_note(null, 28);
      }, 500);

      var iframeNode = document.getElementById("iframe");
      var iframeInitialized = false;

      iframeNode.contentWindow.location.replace(window.location.href);
      wyp_load_note("Cargando página", 35);

      iframeNode.addEventListener("load", function () {
        var iframeURL = "";
        try {
          iframeURL = iframeNode.contentWindow.location.href;
        } catch (_err) {
          alert(
            "Esta página no permite abrir el editor visual (bloqueo X-Frame-Options o CSP frame-ancestors)."
          );
          window.location.reload();
          return;
        }

        if (iframeInitialized) {
          alert(
            "La página fue redirigida. Abre la página de destino directamente para continuar editando."
          );
          window.location.href = iframeURL;
          return;
        }
        iframeInitialized = true;

        var iframeDoc =
          iframeNode.contentWindow.document || iframeNode.contentDocument;
        var iframeHead = iframeDoc.head;
        var iframeBody = iframeDoc.body;

        var editorData = document.querySelector("#llimphi-iframe-data");
        if (editorData !== null) {
          var parsedStr = editorData.innerHTML.replace(/(^<!--|-->$)/g, "");
          var dataParser = new DOMParser();
          var parsedDoc = dataParser.parseFromString(parsedStr, "text/html");

          Array.from(parsedDoc.head.childNodes).forEach(function (node) {
            iframeHead.appendChild(iframeDoc.importNode(node, true));
          });
          Array.from(parsedDoc.body.childNodes).forEach(function (node) {
            iframeHead.appendChild(iframeDoc.importNode(node, true));
          });

          document.body.removeChild(editorData);

          var animData = iframeHead.querySelector("#wyp-animate-data");
          if (animData) {
            var newAnimDiv = iframeDoc.createElement("div");
            newAnimDiv.id = "wyp-animate-data";
            while (animData.firstChild) {
              newAnimDiv.appendChild(animData.firstChild);
            }
            iframeBody.appendChild(newAnimDiv);
            animData.parentNode.removeChild(animData);
          }
        }

        applyFrameCssWithFallback(iframeDoc, frameCssText);

        var fontLink = document.createElement("link");
        fontLink.rel = "stylesheet";
        fontLink.href =
          "https://fonts.googleapis.com/css2?family=Roboto+Mono&family=Roboto:wght@400;500&display=swap";
        document.head.appendChild(fontLink);

        wyp_load_note("Cargando estilos y scripts", 55);

        function wyp_start_editor() {
          wyp_load_note("¡Listo!", 100);
          loadStatus = true;

          var headingEl = document.querySelector("#customizing-mode .type-heading");
          if (headingEl) {
            headingEl.textContent = hostname;
          }

          setTimeout(function () {
            var addClasses = ["yp-llimphi", "llimphi-ready", "wyp-b-mode"];
            for (var i = 0; i < addClasses.length; i++) {
              document.body.classList.add(addClasses[i]);
              iframeBody.classList.add(addClasses[i]);
            }

            var loaderOverlay = document.querySelector(".wyp-iframe-loader");
            if (loaderOverlay) loaderOverlay.style.display = "none";

            iframeNode.focus();
          }, 250);
        }

        chrome.runtime
          .sendMessage({ type: "LLIMPHI_INJECT_ASSETS" })
          .then(function (res) {
            if (!res || !res.ok) {
              throw new Error((res && res.error) || "Fallo al inyectar recursos");
            }
            wyp_load_note("Inicializando editor", 90);
            setTimeout(wyp_start_editor, 0);
          })
          .catch(function (err) {
            console.error("[Llimphi] Error inyectando editor:", err);
            alert(
              "No se pudieron cargar los scripts del editor en esta página."
            );
            window.location.reload();
          });
      });
    })
    .catch(function (error) {
      console.error("[Llimphi] Error cargando editor.html:", error);
      alert("Error al cargar la interfaz del editor.");
    });
})();
