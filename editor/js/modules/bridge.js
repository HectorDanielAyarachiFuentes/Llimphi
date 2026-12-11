(function (global) {
  "use strict";

  var BRIDGE_CHANNEL = "llimphi-bridge";
  var pending = new Map();
  var eventListeners = [];
  var reqCounter = 0;
  var bridgeToken = null;
  var config = {
    editorUrl: "",
    hostname: (global.location && global.location.hostname) || "local",
    prefs: {},
    siteStyles: null,
    googleFonts: null,
    gradients: null,
    hasCustomUnsplashKey: false,
  };

  function readBootstrap() {
    if (typeof document === "undefined") return;
    var el = document.getElementById("llimphi-bootstrap-data");
    if (!el) return;
    try {
      var parsed = JSON.parse(el.textContent || "{}");
      bridgeToken = parsed.token || null;
      config = {
        editorUrl: parsed.editorUrl || "",
        hostname: parsed.hostname || config.hostname,
        prefs: parsed.prefs && typeof parsed.prefs === "object" ? parsed.prefs : {},
        siteStyles: parsed.siteStyles || null,
        siteEntry: parsed.siteEntry || null,
        presets: Array.isArray(parsed.presets) ? parsed.presets : [],
        googleFonts: parsed.googleFonts || null,
        gradients: parsed.gradients || null,
        hasCustomUnsplashKey: Boolean(parsed.hasCustomUnsplashKey),
      };
    } catch (err) {
      console.warn("[Llimphi] Error leyendo configuración inicial:", err);
    } finally {
      if (el.parentNode) {
        el.parentNode.removeChild(el);
      }
    }
  }

  function handleMessage(event) {
    if (typeof window === "undefined" || event.source !== window) return;
    var msg = event.data;
    if (
      !msg ||
      msg.channel !== BRIDGE_CHANNEL ||
      msg.direction !== "to-page" ||
      !bridgeToken ||
      msg.token !== bridgeToken
    ) {
      return;
    }

    if (msg.event === "SITE_ENTRY_UPDATED") {
      if (msg.data) config.siteEntry = msg.data;
      for (var i = 0; i < eventListeners.length; i++) {
        try {
          eventListeners[i](msg.event, msg.data);
        } catch (_e) {
          // Ignorar errores de listeners
        }
      }
      return;
    }

    var entry = pending.get(msg.requestId);
    if (!entry) return;
    pending.delete(msg.requestId);
    clearTimeout(entry.timer);

    if (msg.ok) {
      entry.resolve(msg.data);
    } else {
      entry.reject(new Error(msg.error || "Error de comunicación en Llimphi"));
    }
  }

  function sendRequest(action, payload) {
    if (!bridgeToken || typeof window === "undefined") {
      return Promise.resolve(null);
    }

    reqCounter += 1;
    var requestId = "req-" + reqCounter + "-" + Date.now();

    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        pending.delete(requestId);
        reject(new Error("Tiempo de espera agotado para " + action));
      }, 15000);

      pending.set(requestId, {
        resolve: resolve,
        reject: reject,
        timer: timer,
      });

      window.postMessage(
        {
          channel: BRIDGE_CHANNEL,
          direction: "to-content",
          token: bridgeToken,
          requestId: requestId,
          action: action,
          payload: payload || {},
        },
        "*"
      );
    });
  }

  readBootstrap();
  if (typeof window !== "undefined") {
    window.addEventListener("message", handleMessage);
  }

  global.__llimphiBridge = {
    getConfig: function () {
      return config;
    },
    getPref: function (key, fallback) {
      if (Object.prototype.hasOwnProperty.call(config.prefs, key)) {
        return config.prefs[key];
      }
      return fallback;
    },
    savePref: function (key, value) {
      config.prefs[key] = value;
      return sendRequest("SAVE_PREF", { key: key, value: value }).catch(function () {
        return null;
      });
    },
    saveSiteStyles: function (data) {
      config.siteStyles = data;
      return sendRequest("SAVE_SITE_STYLES", data).catch(function () {
        return null;
      });
    },
    clearSiteStyles: function () {
      config.siteStyles = null;
      return sendRequest("CLEAR_SITE_STYLES", {}).catch(function () {
        return null;
      });
    },
    setUnsplashKey: function (key) {
      config.hasCustomUnsplashKey = Boolean(key && String(key).trim());
      return sendRequest("SET_UNSPLASH_KEY", { key: key || "" });
    },
    fetchUnsplash: function (query, page, provider) {
      var reqPayload = {
        query: query || "",
        page: page || 1,
      };
      if (provider) reqPayload.provider = provider;
      return sendRequest("UNSPLASH_FETCH", reqPayload);
    },
    fetchImageData: function (url) {
      return sendRequest("FETCH_IMAGE_DATA", { url: url || "" });
    },
    switchProfile: function (profileId) {
      return sendRequest("SWITCH_PROFILE", { profileId: profileId }).then(function (siteEntry) {
        if (siteEntry) config.siteEntry = siteEntry;
        return siteEntry;
      });
    },
    createProfile: function (name) {
      return sendRequest("CREATE_PROFILE", { name: name }).then(function (siteEntry) {
        if (siteEntry) config.siteEntry = siteEntry;
        return siteEntry;
      });
    },
    savePreset: function (preset) {
      return sendRequest("SAVE_PRESET", { preset: preset }).then(function (presets) {
        if (Array.isArray(presets)) config.presets = presets;
        return presets;
      });
    },
    setAutoApply: function (enabled) {
      return sendRequest("SET_AUTO_APPLY", { enabled: Boolean(enabled) }).then(function (res) {
        var entry = res && res.siteEntry ? res.siteEntry : res;
        if (entry && entry.profiles) config.siteEntry = entry;
        return res;
      });
    },
    onEvent: function (fn) {
      if (typeof fn === "function") eventListeners.push(fn);
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
