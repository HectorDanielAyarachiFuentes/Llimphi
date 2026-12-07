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
];

const DEFAULT_UNSPLASH_CLIENT_ID =
  "5746b12f75e91c251bddf6f83bd2ad0d658122676e9bd2444e110951f9a04af8";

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

chrome.action.onClicked.addListener(function (tab) {
  if (!tab || typeof tab.id !== "number") return;
  if (
    typeof tab.url === "string" &&
    !/^https?:\/\//i.test(tab.url) &&
    !/^file:\/\//i.test(tab.url)
  ) {
    return;
  }

  chrome.scripting
    .executeScript({
      target: { tabId: tab.id },
      files: ["starter.js"],
    })
    .catch(function (err) {
      console.warn("[Llimphi] No se pudo iniciar el editor:", err);
    });
});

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
