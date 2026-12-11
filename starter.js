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
        iframeEl.contentWindow.location.href !== "about:blank" &&
        iframeEl.contentWindow.location.href !== "about:srcdoc"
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
              provider: payload.provider || "",
            },
          })
          .then(function (res) {
            if (res && res.ok) {
              reply(true, res.data);
            } else {
              reply(false, null, (res && res.error) || "Error obteniendo imágenes");
            }
          })
          .catch(function (err) {
            reply(false, null, err && err.message ? err.message : String(err));
          });
        return;
      }

      if (action === "FETCH_IMAGE_DATA") {
        chrome.runtime
          .sendMessage({
            type: "LLIMPHI_FETCH_IMAGE_DATA",
            payload: {
              url: payload.url || "",
            },
          })
          .then(function (res) {
            if (res && res.ok && res.dataUrl) {
              reply(true, res.dataUrl);
            } else {
              reply(false, null, (res && res.error) || "No se pudo descargar la imagen");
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

  function adoptCssText(doc, cssText) {
    if (!doc || !cssText || !doc.adoptedStyleSheets || !doc.defaultView || !doc.defaultView.CSSStyleSheet) {
      return false;
    }
    try {
      var sheet = new doc.defaultView.CSSStyleSheet();
      sheet.replaceSync(cssText);
      doc.adoptedStyleSheets = doc.adoptedStyleSheets.concat([sheet]);
      return true;
    } catch (_adoptCssErr) {
      return false;
    }
  }

  function adoptBlockedInlineStyles(doc) {
    if (!doc || !doc.head) return false;
    try {
      var styles = doc.head.querySelectorAll("style");
      var blocked = [];
      for (var i = 0; i < styles.length; i++) {
        var st = styles[i];
        var txt = st && st.textContent ? st.textContent.trim() : "";
        if (txt && !st.sheet) {
          blocked.push(txt);
        }
      }
      if (!blocked.length) return false;
      return adoptCssText(doc, blocked.join("\n"));
    } catch (_blockedErr) {
      return false;
    }
  }

  function applyFrameCssWithFallback(iframeDoc, frameCssText) {
    if (!iframeDoc) return;
    adoptBlockedInlineStyles(iframeDoc);
    var combinedFrameCss =
      (frameCssText || "") +
      "\nhtml.yp-llimphi, html.yp-llimphi body, body.yp-llimphi { pointer-events: auto !important; }";
    var appliedInlineOrAdopted = false;

    if (combinedFrameCss) {
      appliedInlineOrAdopted = adoptCssText(iframeDoc, combinedFrameCss);
      if (!appliedInlineOrAdopted && iframeDoc.head && !iframeDoc.getElementById("llimphi-frame-inline")) {
        try {
          var inlineFrameStyle = iframeDoc.createElement("style");
          inlineFrameStyle.id = "llimphi-frame-inline";
          inlineFrameStyle.setAttribute("data-llimphi-ui", "true");
          inlineFrameStyle.textContent = combinedFrameCss;
          iframeDoc.head.appendChild(inlineFrameStyle);
          appliedInlineOrAdopted = true;
        } catch (_inlineErr) {}
      }
    }

    if (!appliedInlineOrAdopted && iframeDoc.head && !iframeDoc.getElementById("llimphi-frame")) {
      var linkNode = iframeDoc.createElement("link");
      linkNode.rel = "stylesheet";
      linkNode.id = "llimphi-frame";
      linkNode.href = chrome.runtime.getURL("editor/css/frame.css");
      linkNode.type = "text/css";
      linkNode.media = "all";
      linkNode.onerror = function () {
        if (combinedFrameCss && iframeDoc.head && !iframeDoc.getElementById("llimphi-frame-inline")) {
          var fallbackStyle = iframeDoc.createElement("style");
          fallbackStyle.id = "llimphi-frame-inline";
          fallbackStyle.setAttribute("data-llimphi-ui", "true");
          fallbackStyle.textContent = combinedFrameCss;
          iframeDoc.head.appendChild(fallbackStyle);
        }
      };
      iframeDoc.head.appendChild(linkNode);
    }
  }

  function extractLiveCssRules(sheet) {
    if (!sheet || sheet.disabled) return "";
    try {
      if (!sheet.cssRules || !sheet.cssRules.length) return "";
      var out = [];
      for (var i = 0; i < sheet.cssRules.length; i++) {
        out.push(sheet.cssRules[i].cssText);
      }
      var joined = out.join("\n");
      var mediaText = sheet.media && sheet.media.mediaText ? String(sheet.media.mediaText).trim() : "";
      if (mediaText && mediaText !== "all" && mediaText !== "screen") {
        return "@media " + mediaText + " {\n" + joined + "\n}";
      }
      return joined;
    } catch (_err) {
      return "";
    }
  }

  function collectElementAttrs(el, filterClasses) {
    if (!el || !el.attributes) return [];
    var attrs = [];
    for (var i = 0; i < el.attributes.length; i++) {
      var attr = el.attributes[i];
      if (!attr || !attr.name || attr.name.indexOf("data-llimphi-") === 0) continue;
      var val = attr.value;
      if (filterClasses && attr.name === "class") {
        val = String(val || "")
          .split(/\s+/)
          .filter(function (c) {
            return c && !/^(yp-llimphi|llimphi-|wyp-)/.test(c);
          })
          .join(" ");
      }
      attrs.push([attr.name, val]);
    }
    return attrs;
  }

  function syncStyleElementCssom(origStyle, clonedStyle) {
    if (!origStyle || !clonedStyle) return;
    try {
      if (!origStyle.sheet) return;
      if (origStyle.sheet.disabled) {
        clonedStyle.disabled = true;
        return;
      }
      var rawText = origStyle.textContent || "";
      var isDynamicCssInJs =
        !rawText.trim() ||
        origStyle.hasAttribute("data-emotion") ||
        origStyle.hasAttribute("data-styled") ||
        origStyle.hasAttribute("data-styled-components") ||
        origStyle.hasAttribute("data-jss");
      if (isDynamicCssInJs) {
        var serialized = "";
        if (origStyle.sheet.cssRules && origStyle.sheet.cssRules.length) {
          var rules = [];
          for (var i = 0; i < origStyle.sheet.cssRules.length; i++) {
            rules.push(origStyle.sheet.cssRules[i].cssText);
          }
          serialized = rules.join("\n");
        }
        if (serialized) {
          clonedStyle.textContent = serialized;
        }
      }
    } catch (_e) {}
  }

  function escapeHtmlAttr(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function serializeElementAttrs(attrs) {
    if (!Array.isArray(attrs) || !attrs.length) return "";
    var parts = [];
    for (var i = 0; i < attrs.length; i++) {
      var pair = attrs[i];
      if (!pair || !pair[0]) continue;
      var attrName = String(pair[0]).trim();
      if (!/^[a-zA-Z_:][a-zA-Z0-9_:\-.]*$/.test(attrName)) continue;
      parts.push(attrName + '="' + escapeHtmlAttr(pair[1]) + '"');
    }
    return parts.length ? " " + parts.join(" ") : "";
  }

  function buildSnapshotHtml(snapshot) {
    var baseAttr = escapeHtmlAttr(snapshot.baseHref || snapshot.url || "");
    var safeTitle = escapeHtmlAttr(snapshot.title || hostname || "");
    var headParts = [
      '<meta charset="utf-8">',
      baseAttr ? '<base href="' + baseAttr + '">' : "",
      safeTitle ? "<title>" + safeTitle + "</title>" : "",
    ];
    var descriptors = snapshot.headStyleDescriptors || [];
    for (var i = 0; i < descriptors.length; i++) {
      var desc = descriptors[i];
      if (!desc) continue;
      if (desc.kind === "link" && desc.href) {
        var attrs = ['rel="stylesheet"', 'href="' + escapeHtmlAttr(desc.href) + '"'];
        if (desc.media) attrs.push('media="' + escapeHtmlAttr(desc.media) + '"');
        if (desc.crossOrigin) attrs.push('crossorigin="' + escapeHtmlAttr(desc.crossOrigin) + '"');
        if (desc.referrerPolicy) attrs.push('referrerpolicy="' + escapeHtmlAttr(desc.referrerPolicy) + '"');
        headParts.push("<link " + attrs.join(" ") + ">");
      } else if (desc.kind === "style" && desc.cssText) {
        var sAttrs = ['data-llimphi-snapshot="true"'];
        if (desc.id) sAttrs.push('id="' + escapeHtmlAttr(desc.id) + '"');
        if (desc.media) sAttrs.push('media="' + escapeHtmlAttr(desc.media) + '"');
        if (desc.nonce) sAttrs.push('nonce="' + escapeHtmlAttr(desc.nonce) + '"');
        var safeCss = String(desc.cssText).replace(/<\/(style)/gi, "<\\/$1");
        headParts.push("<style " + sAttrs.join(" ") + ">" + safeCss + "</style>");
      }
    }
    return (
      "<!DOCTYPE html><html" +
      serializeElementAttrs(snapshot.htmlAttrs) +
      "><head>" +
      headParts.join("") +
      "</head><body" +
      serializeElementAttrs(snapshot.bodyAttrs) +
      ">" +
      (snapshot.bodyHtml || "") +
      "</body></html>"
    );
  }

  function capturePageSnapshot() {
    var baseHref = window.location.href;
    try {
      if (document.baseURI) baseHref = document.baseURI;
    } catch (_baseErr) {}
    var scrollX = 0;
    var scrollY = 0;
    try {
      scrollX = window.scrollX || (document.documentElement && document.documentElement.scrollLeft) || 0;
      scrollY = window.scrollY || (document.documentElement && document.documentElement.scrollTop) || 0;
    } catch (_scrollErr) {}

    var headStyleDescriptors = [];
    try {
      if (document.head) {
        var headStyleNodes = document.head.querySelectorAll("link[rel~='stylesheet'], style");
        for (var i = 0; i < headStyleNodes.length; i++) {
          try {
            var sNode = headStyleNodes[i];
            if (sNode.hasAttribute("data-llimphi-ui")) continue;
            if (sNode.tagName === "LINK") {
              if (sNode.disabled || (sNode.sheet && sNode.sheet.disabled)) continue;
              var href = sNode.href || sNode.getAttribute("href") || "";
              if (!href) continue;
              if (href.indexOf("blob:") === 0) {
                var blobCss = extractLiveCssRules(sNode.sheet);
                if (blobCss) {
                  headStyleDescriptors.push({
                    kind: "style",
                    cssText: blobCss,
                    media: sNode.getAttribute("media") || "",
                  });
                }
                continue;
              }
              headStyleDescriptors.push({
                kind: "link",
                href: href,
                media: sNode.getAttribute("media") || "",
                crossOrigin: sNode.getAttribute("crossorigin") || "",
                referrerPolicy: sNode.getAttribute("referrerpolicy") || "",
              });
            } else if (sNode.tagName === "STYLE") {
              if (sNode.sheet && sNode.sheet.disabled) continue;
              var styleClone = sNode.cloneNode(true);
              syncStyleElementCssom(sNode, styleClone);
              var txt = styleClone.textContent || "";
              if (txt.trim()) {
                headStyleDescriptors.push({
                  kind: "style",
                  id: sNode.id || "",
                  cssText: txt,
                  media: sNode.getAttribute("media") || "",
                  nonce: sNode.nonce || sNode.getAttribute("nonce") || "",
                });
              }
            }
          } catch (_styleNodeErr) {}
        }
      }
    } catch (_headStylesErr) {}

    try {
      if (document.adoptedStyleSheets && document.adoptedStyleSheets.length) {
        for (var a = 0; a < document.adoptedStyleSheets.length; a++) {
          var aSheet = document.adoptedStyleSheets[a];
          var aCss = extractLiveCssRules(aSheet);
          if (aCss) {
            headStyleDescriptors.push({
              kind: "style",
              cssText: aCss,
              media: "",
              adopted: true,
            });
          }
        }
      }
    } catch (_adoptedErr) {}

    var bodyClone = null;
    try {
      if (document.body) {
        bodyClone = document.body.cloneNode(true);
      }
    } catch (_cloneErr) {
      bodyClone = null;
    }

    function isAdIframe(origEl, clonedEl) {
      var sig = [
        clonedEl.id || "",
        clonedEl.getAttribute("name") || "",
        clonedEl.getAttribute("class") || "",
        clonedEl.getAttribute("title") || "",
        clonedEl.getAttribute("src") || "",
      ].join(" ");
      if (
        /google_ads|doubleclick|googlesyndication|adserver|taboola|outbrain|marfeel|safeframe|prebid|criteo|amazon-adsystem|pubads|gpt_unit/i.test(
          sig
        )
      ) {
        return true;
      }
      if (origEl) {
        try {
          var r = origEl.getBoundingClientRect();
          if (r.width <= 4 && r.height <= 4) return true;
        } catch (_rErr) {}
      }
      return false;
    }

    function unlockScrollAttrList(attrs, unlockScroll) {
      if (!Array.isArray(attrs)) return attrs;
      return attrs.map(function (pair) {
        if (!pair || pair[0] !== "style") return pair;
        var cleanStyle = String(pair[1] || "").replace(
          /pointer-events\s*:\s*none\s*;?/gi,
          ""
        );
        if (unlockScroll) {
          cleanStyle = cleanStyle.replace(/overflow(-y)?\s*:\s*hidden\s*;?/gi, "");
        }
        return [pair[0], cleanStyle];
      });
    }

    var removedOverlay = false;

    if (bodyClone && document.body) {
      // Sincronizar imágenes visibles o ya cargadas sin saturar la red con cientos de imágenes fuera de pantalla
      try {
        var viewH = window.innerHeight || 800;
        var origImgs = document.body.querySelectorAll("img");
        var clonedImgs = bodyClone.querySelectorAll("img");
        for (var m = 0; m < origImgs.length && m < clonedImgs.length; m++) {
          try {
            var oImg = origImgs[m];
            var cImg = clonedImgs[m];
            var imgRect = oImg.getBoundingClientRect();
            var isNearViewport =
              imgRect.width > 0 &&
              imgRect.bottom >= -200 &&
              imgRect.top <= viewH * 1.5;
            var alreadyLoaded = oImg.complete && oImg.naturalWidth > 0;
            if (isNearViewport || alreadyLoaded) {
              cImg.setAttribute("loading", "eager");
              cImg.setAttribute("decoding", "sync");
            } else {
              cImg.setAttribute("loading", "lazy");
              cImg.setAttribute("decoding", "async");
            }
            var attrSrc = cImg.getAttribute("src") || "";
            var dataSrc =
              cImg.getAttribute("data-src") ||
              cImg.getAttribute("data-lazy-src") ||
              cImg.getAttribute("data-original") ||
              "";
            var isPlaceholder =
              !attrSrc ||
              attrSrc.indexOf("data:image/svg") === 0 ||
              attrSrc.indexOf("data:image/gif") === 0;
            if (isPlaceholder && dataSrc) {
              cImg.setAttribute("src", dataSrc);
            } else if (alreadyLoaded && oImg.currentSrc && isPlaceholder) {
              cImg.setAttribute("src", oImg.currentSrc);
            }
            var dataSrcset = cImg.getAttribute("data-srcset") || "";
            if (!cImg.getAttribute("srcset") && dataSrcset) {
              cImg.setAttribute("srcset", dataSrcset);
            }
          } catch (_imgItemErr) {}
        }
      } catch (_imgsErr) {}

      // Sincronizar <style> dentro de body que usen CSSOM insertRule
      try {
        var origBodyStyles = document.body.querySelectorAll("style");
        var clonedBodyStyles = bodyClone.querySelectorAll("style");
        for (var bs = 0; bs < origBodyStyles.length && bs < clonedBodyStyles.length; bs++) {
          syncStyleElementCssom(origBodyStyles[bs], clonedBodyStyles[bs]);
        }
      } catch (_bodyStylesErr) {}

      // Preservar bitmaps de <canvas> no restringidos por CORS
      try {
        var origCanvases = document.body.querySelectorAll("canvas");
        var clonedCanvases = bodyClone.querySelectorAll("canvas");
        for (var cv = 0; cv < origCanvases.length && cv < clonedCanvases.length; cv++) {
          try {
            if (origCanvases[cv].width > 0 && origCanvases[cv].height > 0) {
              var dataUrl = origCanvases[cv].toDataURL();
              if (dataUrl) {
                clonedCanvases[cv].setAttribute("data-llimphi-canvas-data", dataUrl);
              }
            }
          } catch (_canvasErr) {}
        }
      } catch (_canvasesErr) {}

      // Preservar posiciones de scroll interno, ancla visible y purgar overlays bloqueadores (fixed/modal/splash)
      try {
        var origAll = document.body.querySelectorAll("*");
        var clonedAll = bodyClone.querySelectorAll("*");
        var anchorOrigTop = null;
        var vpW = window.innerWidth || 1280;
        var vpH = window.innerHeight || 720;
        var nodesToPurge = [];

        for (var elIdx = 0; elIdx < origAll.length && elIdx < clonedAll.length; elIdx++) {
          try {
            var oNode = origAll[elIdx];
            var st = oNode.scrollTop || 0;
            var sl = oNode.scrollLeft || 0;
            if (st > 0 || sl > 0) {
              clonedAll[elIdx].setAttribute("data-llimphi-scroll", st + "," + sl);
            }
            var ar = null;
            var acs = null;
            if (oNode.tagName && !/^(SCRIPT|STYLE|LINK|META|SVG|PATH)$/.test(oNode.tagName)) {
              acs = window.getComputedStyle(oNode);
              if (acs.position === "fixed") {
                ar = oNode.getBoundingClientRect();
                var zVal = parseInt(acs.zIndex, 10) || 0;
                var coversLargeArea = ar.width >= vpW * 0.6 && ar.height >= vpH * 0.45;
                var hasMainContent = Boolean(oNode.querySelector("h1, main, article, header, nav, form"));
                var shortText = String(oNode.textContent || "").trim().length < 350;
                if (
                  zVal >= 20 &&
                  acs.pointerEvents !== "none" &&
                  coversLargeArea &&
                  !hasMainContent &&
                  shortText &&
                  oNode.tagName !== "HEADER" &&
                  oNode.tagName !== "NAV" &&
                  oNode.tagName !== "MAIN" &&
                  oNode.tagName !== "FOOTER"
                ) {
                  nodesToPurge.push(clonedAll[elIdx]);
                  removedOverlay = true;
                }
              }
            }
            if (
              anchorOrigTop === null &&
              oNode.tagName &&
              /^(H1|H2|H3|MAIN|ARTICLE|SECTION|HEADER)$/.test(oNode.tagName)
            ) {
              if (!ar) ar = oNode.getBoundingClientRect();
              if (!acs) acs = window.getComputedStyle(oNode);
              if (
                ar.width > 40 &&
                ar.height > 16 &&
                ar.top >= 0 &&
                ar.top < vpH * 0.7 &&
                acs.position !== "fixed" &&
                acs.display !== "none" &&
                acs.visibility !== "hidden"
              ) {
                anchorOrigTop = ar.top;
                clonedAll[elIdx].setAttribute("data-llimphi-anchor", String(Math.round(ar.top)));
              }
            }
          } catch (_aErr) {}
        }

        for (var pi = nodesToPurge.length - 1; pi >= 0; pi--) {
          try {
            if (nodesToPurge[pi] && nodesToPurge[pi].parentNode) {
              nodesToPurge[pi].parentNode.removeChild(nodesToPurge[pi]);
            }
          } catch (_pNodeErr) {}
        }
      } catch (_scrollScanErr) {}

      // Eliminar capas publicitarias vacías, splash blockers y trackers conocidos sin tocar contenido real
      try {
        var adBlockSelectors =
          "#intro-placement, [id^='google_ads_'], [id*='gpt_unit'], ins.adsbygoogle, [data-google-query-id], [id^='onetrust'], .fc-consent-root, [id^='taboola-'], [class*='bannerTopHeader'], [data-ad-slot], .modal-backdrop, .drawer-backdrop, .offcanvas-backdrop, .v-overlay__scrim, [data-backdrop], .loading-overlay";
        var adCandidates = bodyClone.querySelectorAll(adBlockSelectors);
        for (var ai = adCandidates.length - 1; ai >= 0; ai--) {
          var adEl = adCandidates[ai];
          if (!adEl || !adEl.parentNode) continue;
          if (adEl.querySelector("h1, main, article, header, nav, form")) continue;
          adEl.parentNode.removeChild(adEl);
          removedOverlay = true;
        }
      } catch (_adPurgeErr) {}

      // Eliminar <iframe> publicitarios o invisibles; dejar stubs solo para iframes embebidos útiles (mapas/videos)
      try {
        var origIframes = document.body.querySelectorAll("iframe");
        var clonedIframes = bodyClone.querySelectorAll("iframe");
        for (var fi = clonedIframes.length - 1; fi >= 0; fi--) {
          var cFrame = clonedIframes[fi];
          var oFrame = origIframes[fi];
          if (isAdIframe(oFrame, cFrame)) {
            if (cFrame.parentNode) cFrame.parentNode.removeChild(cFrame);
            continue;
          }
          var stub = document.createElement("div");
          stub.setAttribute("data-llimphi-iframe-stub", "1");
          var fClass = cFrame.getAttribute("class");
          if (fClass) stub.setAttribute("class", fClass);
          var fId = cFrame.getAttribute("id");
          if (fId) stub.setAttribute("id", fId);
          var fStyle = cFrame.getAttribute("style") || "";
          try {
            if (oFrame) {
              var fRect = oFrame.getBoundingClientRect();
              if (fRect.width > 0 || fRect.height > 0) {
                fStyle =
                  "display:inline-block;width:" +
                  Math.round(fRect.width) +
                  "px;height:" +
                  Math.round(fRect.height) +
                  "px;" +
                  fStyle;
              }
            }
          } catch (_fRectErr) {}
          if (fStyle) stub.setAttribute("style", fStyle);
          if (cFrame.parentNode) {
            cFrame.parentNode.replaceChild(stub, cFrame);
          }
        }
      } catch (_iframeStubErr) {}

      try {
        var scripts = bodyClone.querySelectorAll("script, noscript, [data-llimphi-ui], meta[http-equiv]");
        for (var k = 0; k < scripts.length; k++) {
          scripts[k].remove();
        }
      } catch (_scriptRemoveErr) {}
    }

    var bodyHtml = "";
    if (bodyClone) {
      try {
        bodyHtml = bodyClone.innerHTML;
      } catch (_innerErr) {
        bodyHtml = "";
      }
    }

    var htmlAttrs = collectElementAttrs(document.documentElement, false);
    var bodyAttrs = collectElementAttrs(document.body, true);
    var hasScrollablePage =
      document.documentElement &&
      document.documentElement.scrollHeight > (window.innerHeight || 720) * 1.4;
    var shouldUnlockScroll = removedOverlay || hasScrollablePage;
    htmlAttrs = unlockScrollAttrList(htmlAttrs, shouldUnlockScroll);
    bodyAttrs = unlockScrollAttrList(bodyAttrs, shouldUnlockScroll);

    var snapshot = {
      url: window.location.href,
      baseHref: baseHref,
      title: document.title || hostname,
      scrollX: scrollX,
      scrollY: scrollY,
      htmlAttrs: htmlAttrs,
      bodyAttrs: bodyAttrs,
      headStyleDescriptors: headStyleDescriptors,
      bodyHtml: bodyHtml,
    };
    snapshot.snapshotHtml = buildSnapshotHtml(snapshot);
    return snapshot;
  }

  Promise.all([
    fetchExtensionText("editor.html"),
    fetchExtensionJson("editor/json/google-fonts.json"),
    fetchExtensionJson("editor/json/gradients.json"),
    fetchExtensionText("editor/css/frame.css").catch(function () {
      return "";
    }),
    chrome.storage.local
      .get([
        "llimphi_prefs",
        "llimphi_sites",
        siteStorageKey,
        "llimphi_presets",
        "llimphi_unsplash_key",
      ])
      .catch(function () {
        return {};
      }),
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
        adoptBlockedInlineStyles(document);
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
      var hydratingStarted = false;
      var isUsingSnapshot = false;
      var initializedUrl = "";

      function normalizeUrlForCompare(urlStr) {
        return String(urlStr || "").split("#")[0];
      }

      function restoreScrollPositions(doc) {
        if (!doc) return;
        try {
          if (doc.defaultView) {
            doc.defaultView.scrollTo(pageSnapshot.scrollX || 0, pageSnapshot.scrollY || 0);
          }
          // Solo ajustar por ancla cuando el usuario estaba desplazado; si estaba en y=0, no saltar hacia abajo
          if (pageSnapshot.scrollY > 8) {
            var anchorEl = doc.querySelector("[data-llimphi-anchor]");
            if (anchorEl && doc.defaultView) {
              var expectedTop = parseFloat(anchorEl.getAttribute("data-llimphi-anchor"));
              var currentTop = anchorEl.getBoundingClientRect().top;
              var diff = currentTop - expectedTop;
              var maxDelta = Math.max(120, doc.defaultView.innerHeight || 600);
              if (!isNaN(expectedTop) && Math.abs(diff) > 4 && Math.abs(diff) <= maxDelta) {
                doc.defaultView.scrollBy(0, diff);
              }
            }
          }
        } catch (_sErr) {}
        try {
          var scrollMarked = doc.querySelectorAll("[data-llimphi-scroll]");
          for (var i = 0; i < scrollMarked.length; i++) {
            var el = scrollMarked[i];
            var parts = String(el.getAttribute("data-llimphi-scroll") || "").split(",");
            if (parts.length === 2) {
              el.scrollTop = parseFloat(parts[0]) || 0;
              el.scrollLeft = parseFloat(parts[1]) || 0;
            }
          }
        } catch (_scErr) {}
      }

      function drawSnapshotCanvases(doc) {
        if (!doc || !doc.body) return;
        try {
          var canvasNodes = doc.body.querySelectorAll("canvas[data-llimphi-canvas-data]");
          for (var cIdx = 0; cIdx < canvasNodes.length; cIdx++) {
            (function (canvasEl) {
              var dataUrl = canvasEl.getAttribute("data-llimphi-canvas-data");
              canvasEl.removeAttribute("data-llimphi-canvas-data");
              if (!dataUrl) return;
              var img = new Image();
              img.onload = function () {
                try {
                  var ctx2d = canvasEl.getContext("2d");
                  if (ctx2d) ctx2d.drawImage(img, 0, 0);
                } catch (_e) {}
              };
              img.src = dataUrl;
            })(canvasNodes[cIdx]);
          }
        } catch (_cvErr) {}
      }

      function allHeadLinksSettled(doc) {
        if (!doc || !doc.head) return true;
        try {
          var links = doc.head.querySelectorAll("link[rel~='stylesheet']");
          for (var i = 0; i < links.length; i++) {
            if (!links[i].sheet) return false;
          }
          return true;
        } catch (_lErr) {
          return true;
        }
      }

      function populateDocDirectly(doc) {
        if (!doc) return Promise.reject(new Error("Iframe document unavailable"));
        var html = pageSnapshot.snapshotHtml || buildSnapshotHtml(pageSnapshot);
        doc.open();
        doc.write(html);
        doc.close();

        var pendingStyles = [];
        try {
          var links = doc.head ? doc.head.querySelectorAll("link[rel~='stylesheet']") : [];
          for (var i = 0; i < links.length; i++) {
            (function (extLink) {
              if (extLink.sheet) return;
              pendingStyles.push(
                new Promise(function (resolve) {
                  var done = false;
                  var finish = function () {
                    if (done) return;
                    done = true;
                    resolve();
                  };
                  extLink.addEventListener("load", finish, { once: true });
                  extLink.addEventListener("error", finish, { once: true });
                  setTimeout(finish, 750);
                })
              );
            })(links[i]);
          }
        } catch (_pErr) {}

        var waitCss = pendingStyles.length
          ? Promise.race([
              Promise.all(pendingStyles),
              new Promise(function (resolve) {
                setTimeout(resolve, 750);
              }),
            ])
          : Promise.resolve();

        return waitCss.then(function () {
          drawSnapshotCanvases(doc);
          restoreScrollPositions(doc);
          initializeEditorInIframe(doc, pageSnapshot.url);
        });
      }

      function hydrateIframeFromSnapshot() {
        if (iframeInitialized || hydratingStarted) return Promise.resolve();
        hydratingStarted = true;
        isUsingSnapshot = true;

        var fresh = document.createElement("iframe");
        fresh.id = "iframe";
        fresh.className = "yellow_pencil_iframe";
        fresh.tabIndex = -1;

        var snapshotHtml = pageSnapshot.snapshotHtml || buildSnapshotHtml(pageSnapshot);
        if (iframeNode && iframeNode.parentNode) {
          iframeNode.replaceWith(fresh);
        } else {
          document.body.appendChild(fresh);
        }
        iframeNode = fresh;

        if (!("srcdoc" in iframeNode)) {
          return populateDocDirectly(
            iframeNode.contentDocument ||
              (iframeNode.contentWindow && iframeNode.contentWindow.document)
          );
        }

        return new Promise(function (resolve, reject) {
          var settled = false;
          var pollTimer = null;
          var fallbackTimer = null;
          var loadedViaEvent = false;
          var startTime = Date.now();

          function cleanupTimers() {
            if (pollTimer) {
              clearInterval(pollTimer);
              pollTimer = null;
            }
            if (fallbackTimer) {
              clearTimeout(fallbackTimer);
              fallbackTimer = null;
            }
            iframeNode.removeEventListener("load", onIframeLoad);
          }

          function finalizeDoc(doc) {
            if (settled) return;
            settled = true;
            cleanupTimers();
            try {
              drawSnapshotCanvases(doc);
              restoreScrollPositions(doc);
              if (doc.defaultView && !loadedViaEvent) {
                doc.defaultView.addEventListener(
                  "load",
                  function () {
                    restoreScrollPositions(doc);
                  },
                  { once: true }
                );
              }
              initializeEditorInIframe(doc, pageSnapshot.url);
              resolve();
            } catch (initErr) {
              reject(initErr);
            }
          }

          function isSrcdocReady(doc, allowIncompleteLinks) {
            if (!doc || !doc.body || !doc.head) return false;
            var href = "";
            try {
              href = doc.location ? doc.location.href : "";
            } catch (_e) {}
            if (href !== "about:srcdoc") return false;
            if (doc.readyState === "loading") return false;
            if (doc.readyState === "complete") return true;
            return allowIncompleteLinks || allHeadLinksSettled(doc);
          }

          function onIframeLoad() {
            var doc = null;
            try {
              doc =
                iframeNode.contentDocument ||
                (iframeNode.contentWindow && iframeNode.contentWindow.document);
            } catch (_e) {}
            if (!doc || !doc.body || !doc.head) return;
            var href = "";
            try {
              href = doc.location ? doc.location.href : "";
            } catch (_hErr) {}
            // En Firefox, el about:blank inicial puede disparar load antes de que srcdoc haga commit
            if (href !== "about:srcdoc") return;
            loadedViaEvent = true;
            finalizeDoc(doc);
          }

          iframeNode.addEventListener("load", onIframeLoad);

          try {
            iframeNode.srcdoc = snapshotHtml;
          } catch (_srcdocAssignErr) {
            cleanupTimers();
            populateDocDirectly(
              iframeNode.contentDocument ||
                (iframeNode.contentWindow && iframeNode.contentWindow.document)
            ).then(resolve, reject);
            return;
          }

          pollTimer = setInterval(function () {
            if (settled) return;
            var elapsed = Date.now() - startTime;
            var doc = null;
            try {
              doc =
                iframeNode.contentDocument ||
                (iframeNode.contentWindow && iframeNode.contentWindow.document);
            } catch (_e) {}
            if (isSrcdocReady(doc, elapsed >= 900)) {
              finalizeDoc(doc);
            }
          }, 25);

          fallbackTimer = setTimeout(function () {
            if (settled) return;
            var doc = null;
            try {
              doc =
                iframeNode.contentDocument ||
                (iframeNode.contentWindow && iframeNode.contentWindow.document);
            } catch (_e) {}
            if (isSrcdocReady(doc, true)) {
              finalizeDoc(doc);
              return;
            }
            settled = true;
            cleanupTimers();
            populateDocDirectly(doc).then(resolve, reject);
          }, 1200);
        });
      }

      function initializeEditorInIframe(iframeDoc, currentUrl) {
        if (iframeInitialized) return;
        iframeInitialized = true;
        initializedUrl = normalizeUrlForCompare(currentUrl);

        var iframeHead = iframeDoc.head || iframeDoc.documentElement;
        var iframeBody = iframeDoc.body;
        if (!iframeHead || !iframeBody) {
          throw new Error("El documento del iframe no tiene head/body disponible.");
        }

        var editorData = document.querySelector("#llimphi-iframe-data");
        if (editorData !== null) {
          var parsedStr = editorData.innerHTML.replace(/(^<!--|-->$)/g, "");
          var dataParser = new DOMParser();
          var parsedDoc = dataParser.parseFromString(parsedStr, "text/html");

          if (parsedDoc.head) {
            Array.from(parsedDoc.head.childNodes).forEach(function (node) {
              try {
                iframeHead.appendChild(iframeDoc.importNode(node, true));
              } catch (_importHeadErr) {}
            });
          }
          if (parsedDoc.body) {
            Array.from(parsedDoc.body.childNodes).forEach(function (node) {
              try {
                iframeHead.appendChild(iframeDoc.importNode(node, true));
              } catch (_importBodyErr) {}
            });
          }

          if (editorData.parentNode) {
            editorData.parentNode.removeChild(editorData);
          }

          var animData = iframeHead.querySelector("#wyp-animate-data");
          if (animData) {
            var newAnimDiv = iframeDoc.createElement("div");
            newAnimDiv.id = "wyp-animate-data";
            while (animData.firstChild) {
              newAnimDiv.appendChild(animData.firstChild);
            }
            iframeBody.appendChild(newAnimDiv);
            if (animData.parentNode) {
              animData.parentNode.removeChild(animData);
            }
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
            try {
              var addClasses = ["yp-llimphi", "llimphi-ready", "wyp-b-mode"];
              for (var i = 0; i < addClasses.length; i++) {
                document.body.classList.add(addClasses[i]);
                iframeBody.classList.add(addClasses[i]);
              }

              var loaderOverlay = document.querySelector(".wyp-iframe-loader");
              if (loaderOverlay) loaderOverlay.style.display = "none";

              restoreScrollPositions(iframeDoc);
              var markedClean = iframeDoc.querySelectorAll("[data-llimphi-scroll], [data-llimphi-anchor]");
              for (var ms = 0; ms < markedClean.length; ms++) {
                markedClean[ms].removeAttribute("data-llimphi-scroll");
                markedClean[ms].removeAttribute("data-llimphi-anchor");
              }

              try {
                iframeNode.focus({ preventScroll: true });
              } catch (_focusErr) {
                iframeNode.focus();
              }
            } catch (startErr) {
              console.error("[Llimphi] Error iniciando vista del editor:", startErr);
              var errLoader = document.querySelector(".wyp-iframe-loader");
              if (errLoader) errLoader.style.display = "none";
            }
          }, 90);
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

      wyp_load_note("Preparando la página actual", 45);
      // Preservar fielmente la página exacta tal como la está viendo el usuario (scroll, anuncios cerrados, estilos y estado)
      return hydrateIframeFromSnapshot();
    })
    .catch(function (error) {
      console.error("[Llimphi] Error cargando editor.html:", error);
      alert("Error al cargar la interfaz del editor.");
      if (document.querySelector(".wyp-iframe-loader")) {
        window.location.reload();
      }
    });
})();
