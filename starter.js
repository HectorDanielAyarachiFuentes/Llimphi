"use strict";

(function () {
  // Cerrar editor si ya está activo en la pestaña actual
  if (document.body && document.body.classList.contains("yp-llimphi")) {
    var iframeEl = document.getElementById("iframe");
    var targetHref = window.location.href;
    try {
      if (
        iframeEl &&
        iframeEl.contentWindow &&
        iframeEl.contentWindow.location.href &&
        iframeEl.contentWindow.location.href !== "about:blank"
      ) {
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

        Promise.all([
          chrome.storage.local.get("llimphi_sites"),
        ])
          .then(function (resArr) {
            var sites = (resArr[0] && resArr[0].llimphi_sites) || {};
            var siteObj = sites[hostname] || {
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
            var activeId = siteObj.activeProfileId || "default";
            if (!siteObj.profiles[activeId]) {
              siteObj.profiles[activeId] = {
                id: activeId,
                name: activeId,
                css: "",
                annotated: "",
                comments: {},
                updatedAt: Date.now(),
              };
            }

            if (!annotated.trim() && !css.trim()) {
              siteObj.profiles[activeId].css = "";
              siteObj.profiles[activeId].annotated = "";
              siteObj.profiles[activeId].comments = {};
              siteObj.profiles[activeId].updatedAt = Date.now();
              sites[hostname] = siteObj;
              return chrome.storage.local
                .remove(siteStorageKey)
                .then(function () {
                  return chrome.storage.local.set({ llimphi_sites: sites });
                })
                .then(function () {
                  chrome.runtime
                    .sendMessage({ type: "LLIMPHI_SYNC_AUTO_APPLY" })
                    .catch(function () {});
                  reply(true, null);
                });
            }

            siteObj.profiles[activeId].annotated = annotated;
            siteObj.profiles[activeId].css = css;
            siteObj.profiles[activeId].comments = comments;
            siteObj.profiles[activeId].updatedAt = Date.now();
            sites[hostname] = siteObj;

            var entry = { llimphi_sites: sites };
            entry[siteStorageKey] = {
              annotated: annotated,
              css: css,
              comments: comments,
              updatedAt: Date.now(),
            };

            return chrome.storage.local.set(entry).then(function () {
              chrome.runtime
                .sendMessage({ type: "LLIMPHI_SYNC_AUTO_APPLY" })
                .catch(function () {});
              reply(true, true);
            });
          })
          .catch(function (err) {
            reply(false, null, err && err.message ? err.message : String(err));
          });
        return;
      }

      if (action === "CLEAR_SITE_STYLES") {
        chrome.storage.local
          .get("llimphi_sites")
          .then(function (res) {
            var sites = (res && res.llimphi_sites) || {};
            if (sites[hostname] && sites[hostname].profiles) {
              var activeId = sites[hostname].activeProfileId || "default";
              if (sites[hostname].profiles[activeId]) {
                sites[hostname].profiles[activeId].css = "";
                sites[hostname].profiles[activeId].annotated = "";
                sites[hostname].profiles[activeId].comments = {};
                sites[hostname].profiles[activeId].updatedAt = Date.now();
              }
            }
            return chrome.storage.local
              .remove(siteStorageKey)
              .then(function () {
                return chrome.storage.local.set({ llimphi_sites: sites });
              });
          })
          .then(function () {
            chrome.runtime
              .sendMessage({ type: "LLIMPHI_SYNC_AUTO_APPLY" })
              .catch(function () {});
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
        return;
      }

      if (action === "SWITCH_PROFILE" || action === "CREATE_PROFILE" || action === "SET_AUTO_APPLY") {
        chrome.storage.local
          .get(["llimphi_sites", siteStorageKey])
          .then(function (res) {
            var sites = (res && res.llimphi_sites) || {};
            var siteObj = sites[hostname] || {
              autoApply: false,
              activeProfileId: "default",
              profiles: {
                default: {
                  id: "default",
                  name: "Predeterminado",
                  css: (res[siteStorageKey] && res[siteStorageKey].css) || "",
                  annotated: (res[siteStorageKey] && res[siteStorageKey].annotated) || "",
                  comments: (res[siteStorageKey] && res[siteStorageKey].comments) || {},
                  updatedAt: Date.now(),
                },
              },
            };

            if (action === "SWITCH_PROFILE" && payload.profileId && siteObj.profiles[payload.profileId]) {
              siteObj.activeProfileId = payload.profileId;
            } else if (action === "CREATE_PROFILE") {
              var name = String(payload.name || "").trim() || "Nuevo perfil";
              var slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "perfil";
              var id = siteObj.profiles[slug] ? slug + "-" + Date.now().toString(36) : slug;
              siteObj.profiles[id] = {
                id: id,
                name: name,
                css: "",
                annotated: "",
                comments: {},
                updatedAt: Date.now(),
              };
              siteObj.activeProfileId = id;
            } else if (action === "SET_AUTO_APPLY") {
              var originPattern = window.location.protocol + "//" + hostname + "/*";
              if (payload.enabled) {
                return chrome.runtime
                  .sendMessage({
                    type: "LLIMPHI_REQUEST_AUTO_APPLY",
                    payload: { originPattern: originPattern, hostname: hostname },
                  })
                  .then(function (permRes) {
                    if (permRes && permRes.pendingPermissionWindow) {
                      if (chrome.storage && chrome.storage.onChanged) {
                        var onSitesChanged = function (changes, areaName) {
                          if (areaName !== "local" || !changes.llimphi_sites) return;
                          var nextSites = changes.llimphi_sites.newValue || {};
                          if (nextSites[hostname] && nextSites[hostname].autoApply) {
                            chrome.storage.onChanged.removeListener(onSitesChanged);
                            window.postMessage(
                              {
                                channel: BRIDGE_CHANNEL,
                                direction: "to-page",
                                token: bridgeToken,
                                event: "SITE_ENTRY_UPDATED",
                                data: nextSites[hostname],
                              },
                              "*"
                            );
                          }
                        };
                        chrome.storage.onChanged.addListener(onSitesChanged);
                        setTimeout(function () {
                          chrome.storage.onChanged.removeListener(onSitesChanged);
                        }, 120000);
                      }
                      reply(true, { pending: true, siteEntry: siteObj });
                      return;
                    }
                    if (!permRes || !permRes.ok) {
                      throw new Error(
                        (permRes && permRes.error) ||
                          "No se pudo conceder el permiso en este dominio."
                      );
                    }
                    siteObj.autoApply = true;
                    sites[hostname] = siteObj;
                    return chrome.storage.local.set({ llimphi_sites: sites }).then(function () {
                      chrome.runtime.sendMessage({ type: "LLIMPHI_SYNC_AUTO_APPLY" }).catch(function () {});
                      reply(true, { pending: false, siteEntry: siteObj });
                    });
                  });
              }
              siteObj.autoApply = false;
            }

            sites[hostname] = siteObj;
            return chrome.storage.local.set({ llimphi_sites: sites }).then(function () {
              chrome.runtime.sendMessage({ type: "LLIMPHI_SYNC_AUTO_APPLY" }).catch(function () {});
              reply(true, action === "SET_AUTO_APPLY" ? { pending: false, siteEntry: siteObj } : siteObj);
            });
          })
          .catch(function (err) {
            reply(false, null, err && err.message ? err.message : String(err));
          });
        return;
      }

      if (action === "SAVE_PRESET") {
        chrome.storage.local
          .get("llimphi_presets")
          .then(function (res) {
            var list = Array.isArray(res && res.llimphi_presets) ? res.llimphi_presets : [];
            if (payload && payload.preset) {
              list.unshift(payload.preset);
            }
            return chrome.storage.local.set({ llimphi_presets: list }).then(function () {
              reply(true, list);
            });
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

  function capturePageSnapshot() {
    var baseHref = document.baseURI || window.location.href;
    var cssChunks = [];
    var externalLinks = [];
    var seenLinks = {};

    try {
      var sheets = Array.from(document.styleSheets || []);
      for (var i = 0; i < sheets.length; i++) {
        var sheet = sheets[i];
        try {
          if (sheet.cssRules && sheet.cssRules.length) {
            var rulesText = [];
            for (var j = 0; j < sheet.cssRules.length; j++) {
              rulesText.push(sheet.cssRules[j].cssText);
            }
            cssChunks.push(rulesText.join("\n"));
            continue;
          }
        } catch (_corsErr) {
          // Hoja externa CORS: conservar como <link rel="stylesheet">
        }
        if (sheet.href && !seenLinks[sheet.href]) {
          seenLinks[sheet.href] = true;
          externalLinks.push(sheet.href);
        }
      }
    } catch (_e) {
      // Continuar con copia de nodo básica
    }

    var bodyClone = document.body ? document.body.cloneNode(true) : null;
    if (bodyClone) {
      var scripts = bodyClone.querySelectorAll("script, [data-llimphi-ui]");
      for (var k = 0; k < scripts.length; k++) {
        scripts[k].remove();
      }
    }

    return {
      url: window.location.href,
      baseHref: baseHref,
      title: document.title || hostname,
      htmlClass: document.documentElement ? document.documentElement.className : "",
      htmlStyle: document.documentElement ? document.documentElement.getAttribute("style") || "" : "",
      htmlLang: document.documentElement ? document.documentElement.getAttribute("lang") || "" : "",
      bodyClass: document.body ? document.body.className : "",
      bodyStyle: document.body ? document.body.getAttribute("style") || "" : "",
      bodyNodes: bodyClone ? Array.from(bodyClone.childNodes) : [],
      cssText: cssChunks.join("\n\n"),
      externalLinks: externalLinks,
    };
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
      "llimphi_sites",
      siteStorageKey,
      "llimphi_presets",
      "llimphi_unsplash_key",
    ]),
  ])
    .then(function (results) {
      var editorHtml = results[0];
      var googleFonts = results[1];
      var gradients = results[2];
      var frameCssText = results[3];
      var storageData = results[4] || {};

      var pageSnapshot = capturePageSnapshot();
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

      var unifiedSite =
        storageData.llimphi_sites && storageData.llimphi_sites[hostname];
      var resolvedSiteStyles = null;
      if (unifiedSite && unifiedSite.profiles) {
        var profId = unifiedSite.activeProfileId || "default";
        var profObj = unifiedSite.profiles[profId] || Object.values(unifiedSite.profiles)[0];
        if (profObj && (profObj.css || profObj.annotated)) {
          resolvedSiteStyles = profObj;
        }
      }
      if (!resolvedSiteStyles) {
        resolvedSiteStyles = storageData[siteStorageKey] || null;
      }

      var bootstrapScript = document.createElement("script");
      bootstrapScript.type = "application/json";
      bootstrapScript.id = "llimphi-bootstrap-data";
      bootstrapScript.textContent = JSON.stringify({
        token: bridgeToken,
        editorUrl: editorUrl,
        hostname: hostname,
        prefs: storageData.llimphi_prefs || {},
        siteStyles: resolvedSiteStyles,
        siteEntry: unifiedSite || null,
        presets: Array.isArray(storageData.llimphi_presets) ? storageData.llimphi_presets : [],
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
      var isUsingSnapshot = false;
      var initializedUrl = "";
      var interactiveTimer = null;
      var readyPollTimer = null;
      var maxWaitTimer = null;

      function clearLoadWatchers() {
        clearTimeout(interactiveTimer);
        clearInterval(readyPollTimer);
        clearTimeout(maxWaitTimer);
      }

      function normalizeUrlForCompare(urlStr) {
        return String(urlStr || "").split("#")[0];
      }

      function hydrateIframeFromSnapshot() {
        if (iframeInitialized) return;
        clearLoadWatchers();
        isUsingSnapshot = true;

        var fresh = document.createElement("iframe");
        fresh.id = "iframe";
        fresh.className = "yellow_pencil_iframe";
        fresh.tabIndex = -1;
        iframeNode.replaceWith(fresh);
        iframeNode = fresh;

        var doc = iframeNode.contentDocument || (iframeNode.contentWindow && iframeNode.contentWindow.document);
        if (!doc) return;

        doc.open();
        doc.write("<!DOCTYPE html><html><head><meta charset=\"utf-8\"></head><body></body></html>");
        doc.close();

        if (pageSnapshot.htmlClass) doc.documentElement.className = pageSnapshot.htmlClass;
        if (pageSnapshot.htmlStyle) doc.documentElement.setAttribute("style", pageSnapshot.htmlStyle);
        if (pageSnapshot.htmlLang) doc.documentElement.setAttribute("lang", pageSnapshot.htmlLang);
        if (pageSnapshot.title) doc.title = pageSnapshot.title;

        var baseEl = doc.createElement("base");
        baseEl.href = pageSnapshot.baseHref;
        doc.head.appendChild(baseEl);

        for (var i = 0; i < pageSnapshot.externalLinks.length; i++) {
          var extLink = doc.createElement("link");
          extLink.rel = "stylesheet";
          extLink.href = pageSnapshot.externalLinks[i];
          doc.head.appendChild(extLink);
        }

        if (pageSnapshot.cssText) {
          var snapStyle = doc.createElement("style");
          snapStyle.setAttribute("data-llimphi-snapshot", "true");
          snapStyle.textContent = pageSnapshot.cssText;
          doc.head.appendChild(snapStyle);
        }

        if (pageSnapshot.bodyClass) doc.body.className = pageSnapshot.bodyClass;
        if (pageSnapshot.bodyStyle) doc.body.setAttribute("style", pageSnapshot.bodyStyle);

        for (var k = 0; k < pageSnapshot.bodyNodes.length; k++) {
          doc.body.appendChild(doc.importNode(pageSnapshot.bodyNodes[k], true));
        }

        initializeEditorInIframe(doc, "about:blank");
      }

      function initializeEditorInIframe(iframeDoc, currentUrl) {
        if (iframeInitialized) return;
        iframeInitialized = true;
        initializedUrl = normalizeUrlForCompare(currentUrl);
        clearLoadWatchers();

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
          }, 120);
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
      }

      function checkIframeReady(fromLoadEvent) {
        if (iframeInitialized) {
          if (fromLoadEvent && !isUsingSnapshot) {
            try {
              var nextHref = normalizeUrlForCompare(iframeNode.contentWindow.location.href);
              if (nextHref && nextHref !== "about:blank" && nextHref !== initializedUrl) {
                alert(
                  "La página fue redirigida. Abre la página de destino directamente para continuar editando."
                );
                window.location.href = iframeNode.contentWindow.location.href;
              }
            } catch (_e) {
              // Ignorar navegación bloqueada posterior
            }
          }
          return;
        }

        var iframeURL = "";
        var iframeDoc = null;
        try {
          iframeURL = iframeNode.contentWindow.location.href;
          iframeDoc = iframeNode.contentWindow.document || iframeNode.contentDocument;
        } catch (_err) {
          // Sitio bloqueado por X-Frame-Options / CSP frame-ancestors -> snapshot instantáneo
          hydrateIframeFromSnapshot();
          return;
        }

        if (!iframeURL || iframeURL === "about:blank") return;
        if (
          iframeURL.indexOf("chrome-error://") === 0 ||
          iframeURL.indexOf("about:neterror") === 0
        ) {
          hydrateIframeFromSnapshot();
          return;
        }

        if (!iframeDoc || !iframeDoc.head || !iframeDoc.body) return;

        if (iframeDoc.readyState === "complete" || fromLoadEvent) {
          initializeEditorInIframe(iframeDoc, iframeURL);
          return;
        }

        if (
          iframeDoc.readyState === "interactive" &&
          iframeDoc.body.childNodes.length > 0 &&
          !interactiveTimer
        ) {
          // No bloquear 20s esperando trackers/anuncios: dar ~250ms tras interactive para estilos
          interactiveTimer = setTimeout(function () {
            if (!iframeInitialized) {
              initializeEditorInIframe(iframeDoc, iframeURL);
            }
          }, 250);
        }
      }

      iframeNode.addEventListener("load", function () {
        checkIframeReady(true);
      });

      wyp_load_note("Cargando página", 35);
      iframeNode.src = pageSnapshot.url;

      readyPollTimer = setInterval(function () {
        checkIframeReady(false);
      }, 45);

      // Máximo 2.5s esperando carga en red antes de usar snapshot instantáneo
      maxWaitTimer = setTimeout(function () {
        if (!iframeInitialized) {
          hydrateIframeFromSnapshot();
        }
      }, 2500);
    })
    .catch(function (error) {
      console.error("[Llimphi] Error cargando editor.html:", error);
      alert("Error al cargar la interfaz del editor.");
    });
})();
