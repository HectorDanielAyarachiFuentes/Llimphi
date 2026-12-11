"use strict";

const EDITOR_STYLESHEETS = [
  "editor/css/llimphi.css",
  "editor/css/llimphi-enhancements.css",
];

const EDITOR_SCRIPTS = [
  "editor/js/host-env-guard.js",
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
  "editor/dist/drag-engine.js",
  "editor/js/llimphi.js",
  "editor/dist/classic-enhancements.js",
];

const AUTO_APPLIER_SCRIPT = "editor/dist/userstyle-applier.js";
const AUTO_APPLY_SCRIPT_ID = "llimphi-auto-applier";

const DEFAULT_UNSPLASH_CLIENT_ID =
  "5746b12f75e91c251bddf6f83bd2ad0d658122676e9bd2444e110951f9a04af8";

const STOCK_CACHE_TTL_MS = 5 * 60 * 1000;
const stockSearchCache = new Map();
const stockImageDataCache = new Map();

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

function buildOpenverseUrl({ query, page }) {
  const cleanQuery =
    typeof query === "string" && query.trim()
      ? query.trim()
      : "landscape architecture nature";
  const pageNum = Number(page) > 0 ? Math.floor(Number(page)) : 1;
  const url = new URL("https://api.openverse.org/v1/images/");
  url.searchParams.set("q", cleanQuery);
  url.searchParams.set("page", String(pageNum));
  url.searchParams.set("page_size", "20");
  url.searchParams.set("extension", "jpg,jpeg,png,webp");
  return url.toString();
}

function buildWikimediaUrl({ query, page }) {
  const cleanQuery =
    typeof query === "string" && query.trim()
      ? query.trim()
      : "incategory:Quality_images landscape";
  const pageNum = Number(page) > 0 ? Math.floor(Number(page)) : 1;
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.searchParams.set("action", "query");
  url.searchParams.set("generator", "search");
  url.searchParams.set("gsrsearch", `filetype:bitmap ${cleanQuery}`);
  url.searchParams.set("gsrnamespace", "6");
  url.searchParams.set("gsrlimit", "20");
  url.searchParams.set("gsroffset", String((pageNum - 1) * 20));
  url.searchParams.set("prop", "imageinfo");
  url.searchParams.set("iiprop", "url|size|mime");
  url.searchParams.set("iiurlwidth", "500");
  url.searchParams.set("format", "json");
  url.searchParams.set("origin", "*");
  return url.toString();
}

function buildPicsumUrl({ page }) {
  const pageNum = Number(page) > 0 ? Math.floor(Number(page)) : 1;
  const url = new URL("https://picsum.photos/v2/list");
  url.searchParams.set("page", String(pageNum));
  url.searchParams.set("limit", "20");
  return url.toString();
}

function normalizeStockResults(provider, data) {
  if (provider === "openverse") {
    const raw = Array.isArray(data?.results) ? data.results : [];
    const results = raw
      .filter((item) => item && (item.thumbnail || item.url))
      .map((item) => {
        const thumb = item.thumbnail || item.url;
        const fullUrl = item.url || thumb;
        return {
          id: String(item.id || ""),
          title: item.title || "Foto Openverse",
          creator: item.creator || "",
          color: "#e9edf2",
          provider: "openverse",
          urls: {
            thumb,
            small: fullUrl,
            regular: fullUrl,
            full: fullUrl,
          },
        };
      });
    return {
      provider: "openverse",
      total: Number(data?.result_count) || results.length,
      results,
    };
  }

  if (provider === "wikimedia") {
    const pagesObj = data?.query?.pages || {};
    const results = Object.values(pagesObj)
      .sort((a, b) => (a.index || 0) - (b.index || 0))
      .map((pageObj) => {
        const ii = Array.isArray(pageObj?.imageinfo) ? pageObj.imageinfo[0] : null;
        if (!ii || (!ii.thumburl && !ii.url)) return null;
        const mime = String(ii.mime || "").toLowerCase();
        if (mime && (!mime.startsWith("image/") || mime.includes("svg") || mime.includes("tiff"))) {
          return null;
        }
        const thumb = ii.thumburl || ii.url;
        const canScale960 =
          Number(ii.width) >= 960 &&
          typeof ii.thumburl === "string" &&
          ii.thumburl.includes("/500px-");
        const regular = canScale960
          ? ii.thumburl.replace("/500px-", "/960px-")
          : ii.size && ii.size <= 650000 && ii.url
          ? ii.url
          : thumb;
        const title = String(pageObj.title || "").replace(/^File:/i, "").replace(/\.[^.]+$/, "");
        return {
          id: String(pageObj.pageid || title),
          title: title || "Foto Wikimedia Commons",
          creator: "Wikimedia Commons",
          color: "#e9edf2",
          provider: "wikimedia",
          urls: {
            thumb,
            small: thumb,
            regular,
            full: ii.url || regular,
          },
        };
      })
      .filter(Boolean);
    return {
      provider: "wikimedia",
      total: results.length,
      results,
    };
  }

  if (provider === "picsum") {
    const raw = Array.isArray(data) ? data : [];
    const results = raw
      .filter((item) => item && item.id !== undefined)
      .map((item) => {
        const id = encodeURIComponent(String(item.id));
        return {
          id: String(item.id),
          title: item.author ? `Foto de ${item.author}` : "Lorem Picsum",
          creator: item.author || "",
          color: "#e9edf2",
          provider: "picsum",
          urls: {
            thumb: `https://picsum.photos/id/${id}/320/220`,
            small: `https://picsum.photos/id/${id}/640/440`,
            regular: `https://picsum.photos/id/${id}/1200/800`,
            full: `https://picsum.photos/id/${id}/1200/800`,
          },
        };
      });
    return {
      provider: "picsum",
      total: results.length ? 200 : 0,
      results,
    };
  }

  const rawUnsplash = Array.isArray(data)
    ? data
    : Array.isArray(data?.results)
    ? data.results
    : [];
  const results = rawUnsplash.map((item) => ({
    ...item,
    provider: "unsplash",
    urls: {
      thumb: item?.urls?.thumb || item?.urls?.small || "",
      small: item?.urls?.small || item?.urls?.thumb || "",
      regular: item?.urls?.regular || item?.urls?.small || "",
      full: item?.urls?.full || item?.urls?.regular || "",
    },
  }));
  return Array.isArray(data) ? results : { ...data, provider: "unsplash", results };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  if (typeof AbortController === "undefined") {
    return fetch(url, options);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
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

async function fetchSingleProvider(provider, query, page, storedKey) {
  let url = "";
  const headers = {};
  if (provider === "unsplash") {
    url = buildUnsplashUrl({
      query,
      page,
      clientId: storedKey || DEFAULT_UNSPLASH_CLIENT_ID,
    });
    headers["Accept-Version"] = "v1";
  } else if (provider === "wikimedia") {
    url = buildWikimediaUrl({ query, page });
  } else if (provider === "picsum") {
    url = buildPicsumUrl({ page });
  } else {
    provider = "openverse";
    url = buildOpenverseUrl({ query, page });
  }

  const response = await fetchWithTimeout(url, { headers }, 8000);
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: `${provider} HTTP ${response.status}`,
    };
  }
  const data = await response.json();
  return { ok: true, provider, raw: data };
}

async function handleUnsplashFetch(payload) {
  const stored = await chrome.storage.local.get("llimphi_unsplash_key");
  const storedKey =
    typeof stored.llimphi_unsplash_key === "string"
      ? stored.llimphi_unsplash_key.trim()
      : "";

  const query = typeof payload?.query === "string" ? payload.query.trim() : "";
  const page = Number(payload?.page) > 0 ? Math.floor(Number(payload.page)) : 1;
  const requestedProvider = typeof payload?.provider === "string" ? payload.provider.trim().toLowerCase() : "";

  // Conservar compatibilidad directa cuando hay clave Unsplash personalizada sin proveedor explícito
  if (!requestedProvider && storedKey) {
    const direct = await fetchSingleProvider("unsplash", query, page, storedKey);
    if (!direct.ok) return direct;
    return { ok: true, data: direct.raw };
  }

  let effectiveProvider = requestedProvider || "openverse";
  if (effectiveProvider === "picsum" && query) {
    // Lorem Picsum no admite búsqueda por palabra clave; redirigir búsquedas a Openverse
    effectiveProvider = "openverse";
  }

  const cacheKey = `${effectiveProvider}|${page}|${query.toLowerCase()}`;
  const cached = stockSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < STOCK_CACHE_TTL_MS) {
    return { ok: true, data: cached.data };
  }

  const chain = [effectiveProvider];
  if (effectiveProvider !== "wikimedia") chain.push("wikimedia");
  if (effectiveProvider !== "openverse") chain.push("openverse");
  if (!query && effectiveProvider !== "picsum") chain.push("picsum");

  let lastError = null;
  for (const prov of chain) {
    try {
      const attempt = await fetchSingleProvider(prov, query, page, storedKey);
      if (!attempt.ok) {
        lastError = attempt;
        if (effectiveProvider === "unsplash" && requestedProvider === "unsplash") {
          // Si falló Unsplash explícito sin resultados alternos, intentar Openverse solo si no tenía clave custom
          if (storedKey) return attempt;
        }
        continue;
      }
      const normalized =
        prov === "unsplash" && !requestedProvider
          ? attempt.raw
          : normalizeStockResults(prov, attempt.raw);
      const list = Array.isArray(normalized) ? normalized : normalized?.results || [];
      if (list.length > 0 || prov === chain[chain.length - 1]) {
        if (stockSearchCache.size > 40) {
          const firstKey = stockSearchCache.keys().next().value;
          if (firstKey) stockSearchCache.delete(firstKey);
        }
        stockSearchCache.set(cacheKey, { ts: Date.now(), data: normalized });
        return { ok: true, data: normalized };
      }
    } catch (err) {
      lastError = {
        ok: false,
        status: 0,
        error: err && err.message ? err.message : String(err),
      };
    }
  }

  return (
    lastError || {
      ok: false,
      status: 500,
      error: "No se pudieron obtener imágenes",
    }
  );
}

async function handleImageDataFetch(payload) {
  const imageUrl = typeof payload?.url === "string" ? payload.url.trim() : "";
  if (!/^https?:\/\//i.test(imageUrl)) {
    return { ok: false, error: "URL de imagen no válida" };
  }
  const cached = stockImageDataCache.get(imageUrl);
  if (cached && Date.now() - cached.ts < STOCK_CACHE_TTL_MS) {
    return { ok: true, dataUrl: cached.dataUrl, url: imageUrl };
  }

  const response = await fetchWithTimeout(imageUrl, {}, 8000);
  if (!response.ok) {
    return { ok: false, error: `Imagen HTTP ${response.status}` };
  }
  const contentType = String(response.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
  if (!contentType.startsWith("image/")) {
    return { ok: false, error: "El recurso no es una imagen" };
  }
  const buf = await response.arrayBuffer();
  if (buf.byteLength > 4 * 1024 * 1024) {
    return { ok: false, error: "Imagen demasiado pesada (>4MB)" };
  }

  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const dataUrl = `data:${contentType};base64,${btoa(binary)}`;

  if (stockImageDataCache.size > 30) {
    const firstKey = stockImageDataCache.keys().next().value;
    if (firstKey) stockImageDataCache.delete(firstKey);
  }
  stockImageDataCache.set(imageUrl, { ts: Date.now(), dataUrl });
  return { ok: true, dataUrl, url: imageUrl };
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
    const hostname = message.payload?.hostname || "";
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

      const permUrl = chrome.runtime.getURL(
        `permissions.html?origin=${encodeURIComponent(originPattern)}&host=${encodeURIComponent(hostname)}`
      );
      if (chrome.windows?.create) {
        await chrome.windows.create({
          url: permUrl,
          type: "popup",
          width: 430,
          height: 270,
        });
        return { ok: false, pendingPermissionWindow: true };
      }
      if (chrome.tabs?.create) {
        await chrome.tabs.create({ url: permUrl });
        return { ok: false, pendingPermissionWindow: true };
      }
      return { ok: false, error: "API de ventanas/permisos no disponible" };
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

  if (message.type === "LLIMPHI_FETCH_IMAGE_DATA") {
    handleImageDataFetch(message.payload || {})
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
