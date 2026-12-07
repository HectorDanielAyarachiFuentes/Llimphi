"use strict";

const EDITOR_STYLESHEETS = [
  "editor/css/llimphi.css",
  "editor/css/llimphi-enhancements.css",
];

const EDITOR_SCRIPTS = [
  "editor/js/ace/editor.js",
  "editor/js/interface.js",
  "editor/js/ace/ace.js",
  "editor/js/ace/ext-language_tools.js",
  "editor/js/ace/mode-css.js",
  "editor/js/ace/theme-twilight.js",
  "editor/js/ace/ext-searchbox.js",
  "editor/js/addons.js",
  "editor/js/modules/bridge.js",
  "editor/js/modules/export-modal.js",
  "editor/js/llimphi.js",
  "editor/dist/classic-enhancements.js",
];

const AUTO_APPLIER_SCRIPT = "editor/dist/userstyle-applier.js";
const READABILITY_SCRIPT = "editor/dist/readability-toggle.js";
const AUTO_APPLY_SCRIPT_ID = "llimphi-auto-applier";

const DEFAULT_UNSPLASH_CLIENT_ID =
  "5746b12f75e91c251bddf6f83bd2ad0d658122676e9bd2444e110951f9a04af8";

function isEditableTabUrl(url) {
  if (typeof url !== "string") return true;
  return /^https?:\/\//i.test(url) || /^file:\/\//i.test(url);
}

function buildUnsplashUrl({ query, page, clientId }) {
  const cleanQuery = typeof query === "string" ? query.trim() : "";
  const url = new URL(
    cleanQuery
      ? "https://api.unsplash.com/search/photos"
      : "https://api.unsplash.com/photos"
  );
  url.searchParams.set("client_id", clientId || DEFAULT_UNSPLASH_CLIENT_ID);
  if (cleanQuery) {
    url.searchParams.set("query", cleanQuery);
  }
  const pageNum = Number(page);
  if (Number.isInteger(pageNum) && pageNum > 0) {
    url.searchParams.set("page", String(pageNum));
  }
  return url.toString();
}

async function handleInjectAssets(tabId) {
  await chrome.scripting.insertCSS({
    target: { tabId },
    files: EDITOR_STYLESHEETS,
  });
  await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    files: EDITOR_SCRIPTS,
  });
}

async function handleUnsplashFetch(payload) {
  const stored = await chrome.storage.local.get("llimphi_unsplash_key");
  const storedKey =
    typeof stored.llimphi_unsplash_key === "string"
      ? stored.llimphi_unsplash_key.trim()
      : "";
  const clientId = storedKey || DEFAULT_UNSPLASH_CLIENT_ID;

  const url = buildUnsplashUrl({
    query: payload?.query,
    page: payload?.page,
    clientId,
  });

  const response = await fetch(url, {
    headers: { "Accept-Version": "v1" },
  });

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: `Unsplash HTTP ${response.status}`,
    };
  }

  const data = await response.json();
  return { ok: true, data };
}

async function syncAutoApplyContentScripts() {
  if (!chrome.scripting?.registerContentScripts) return { ok: false, count: 0 };

  const stored = await chrome.storage.local.get("llimphi_sites");
  const sites = (stored && stored.llimphi_sites) || {};
  const candidates = [];

  for (const [host, entry] of Object.entries(sites)) {
    if (!entry || !entry.autoApply || !host || host === "local") continue;
    const profiles = entry.profiles || {};
    const active = profiles[entry.activeProfileId] || Object.values(profiles)[0];
    if (!active || !String(active.css || "").trim()) continue;
    candidates.push(`https://${host}/*`, `http://${host}/*`);
  }

  const permittedMatches = [];
  if (chrome.permissions?.contains) {
    for (const pattern of candidates) {
      try {
        const has = await chrome.permissions.contains({ origins: [pattern] });
        if (has) permittedMatches.push(pattern);
      } catch {
        // Ignorar patrón inválido
      }
    }
  }

  try {
    await chrome.scripting.unregisterContentScripts({ ids: [AUTO_APPLY_SCRIPT_ID] });
  } catch {
    // No existía registro previo
  }

  if (permittedMatches.length > 0) {
    await chrome.scripting.registerContentScripts([
      {
        id: AUTO_APPLY_SCRIPT_ID,
        matches: permittedMatches,
        js: [AUTO_APPLIER_SCRIPT],
        runAt: "document_start",
        persistAcrossSessions: true,
      },
    ]);
  }

  return { ok: true, count: permittedMatches.length };
}

async function executeScriptInTab(tabId, files) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files,
  });
}

async function resolveTargetTabId(message, sender) {
  if (typeof message?.tabId === "number") return message.tabId;
  if (sender?.tab && typeof sender.tab.id === "number") return sender.tab.id;
  if (chrome.tabs?.query) {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0] && typeof tabs[0].id === "number") return tabs[0].id;
  }
  return null;
}

chrome.action.onClicked.addListener(function (tab) {
  if (!tab || typeof tab.id !== "number") return;
  if (!isEditableTabUrl(tab.url)) return;

  chrome.scripting
    .executeScript({
      target: { tabId: tab.id },
      files: ["starter.js"],
    })
    .catch(function (err) {
      console.warn("[Llimphi] No se pudo iniciar el editor:", err);
    });
});

if (chrome.commands?.onCommand) {
  chrome.commands.onCommand.addListener(async function (command) {
    if (command !== "toggle-editor") return;
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab || typeof tab.id !== "number" || !isEditableTabUrl(tab.url)) return;
      await executeScriptInTab(tab.id, ["starter.js"]);
    } catch (err) {
      console.warn("[Llimphi] Error ejecutando comando rápido:", err);
    }
  });
}

if (chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    syncAutoApplyContentScripts().catch(() => { });
  });
}

if (chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => {
    syncAutoApplyContentScripts().catch(() => { });
  });
}

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message || typeof message.type !== "string") return false;

  if (message.type === "LLIMPHI_INJECT_ASSETS") {
    const tabId = sender && sender.tab && sender.tab.id;
    if (typeof tabId !== "number") {
      sendResponse({ ok: false, error: "Tab inválida" });
      return false;
    }

    handleInjectAssets(tabId)
      .then(function () {
        sendResponse({ ok: true });
      })
      .catch(function (err) {
        sendResponse({
          ok: false,
          error: err && err.message ? err.message : String(err),
        });
      });
    return true;
  }

  if (message.type === "LLIMPHI_OPEN_IFRAME_MODE") {
    resolveTargetTabId(message, sender)
      .then((tabId) => {
        if (typeof tabId !== "number") throw new Error("Pestaña no disponible");
        return executeScriptInTab(tabId, ["starter.js"]);
      })
      .then(() => sendResponse({ ok: true }))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || String(err) })
      );
    return true;
  }

  if (message.type === "LLIMPHI_TOGGLE_READABILITY") {
    resolveTargetTabId(message, sender)
      .then((tabId) => {
        if (typeof tabId !== "number") throw new Error("Pestaña no disponible");
        return executeScriptInTab(tabId, [READABILITY_SCRIPT]);
      })
      .then(() => sendResponse({ ok: true }))
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || String(err) })
      );
    return true;
  }

  if (message.type === "LLIMPHI_SYNC_AUTO_APPLY") {
    syncAutoApplyContentScripts()
      .then(sendResponse)
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || String(err) })
      );
    return true;
  }

  if (message.type === "LLIMPHI_REQUEST_AUTO_APPLY") {
    const originPattern = message.payload?.originPattern;
    if (!originPattern || !/^https?:\/\//i.test(originPattern)) {
      sendResponse({ ok: false, error: "Origen no soportado" });
      return false;
    }
    (async () => {
      const has = await chrome.permissions.contains({ origins: [originPattern] });
      if (has) {
        await syncAutoApplyContentScripts();
        return { ok: true };
      }
      if (chrome.permissions?.request) {
        try {
          const granted = await chrome.permissions.request({ origins: [originPattern] });
          if (granted) await syncAutoApplyContentScripts();
          return {
            ok: Boolean(granted),
            error: granted ? null : "Permiso no concedido",
          };
        } catch (err) {
          return {
            ok: false,
            error:
              "Abre el popup de Llimphi para conceder el permiso de auto-aplicación.",
          };
        }
      }
      return { ok: false, error: "API de permisos no disponible" };
    })()
      .then(sendResponse)
      .catch((err) =>
        sendResponse({ ok: false, error: err?.message || String(err) })
      );
    return true;
  }

  if (message.type === "LLIMPHI_UNSPLASH_FETCH") {
    handleUnsplashFetch(message.payload || {})
      .then(sendResponse)
      .catch(function (err) {
        sendResponse({
          ok: false,
          error: err && err.message ? err.message : String(err),
        });
      });
    return true;
  }

  return false;
});
