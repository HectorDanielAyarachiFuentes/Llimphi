import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import {
  parseCssColor,
  evaluateContrast,
  suggestAccessibleColor,
  buildContrastMatrix,
} from "../src/core/wcag-contrast.mjs";
import { tokensToCssRoot, tokensToDtcgJson } from "../src/core/design-tokens.mjs";
import {
  cssDeclarationToTailwind,
  cssTextToTailwind,
} from "../src/core/tailwind-converter.mjs";
import { CssRuleEngine } from "../src/core/css-rule-engine.mjs";
import { computeStyleDiff, generateAiContextPrompt } from "../src/core/ai-export.mjs";
import {
  normalizeSiteEntry,
  createProfile,
  getActiveProfile,
} from "../src/core/styles-store.mjs";
import {
  isNonMovableTag,
  isEditorOverlayNode,
  resolveInteractionTarget,
  parseTransformParts,
  formatTransformWithTranslate,
  collectGuideCandidates,
  computeSnapAndGuides,
  computeCornerResize,
} from "../src/core/drag-engine.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), "utf8");
}

function createFakeDom() {
  const createdElements = [];

  class FakeElement {
    constructor(tagName) {
      this.tagName = String(tagName || "div").toUpperCase();
      this.id = "";
      this.className = "";
      this.type = "";
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
      this.style = {};
      this._textContent = "";
      this.href = "";
      this.download = "";
      this.classList = {
        _set: new Set(),
        add: (...names) => names.forEach((n) => this.classList._set.add(n)),
        remove: (...names) => names.forEach((n) => this.classList._set.delete(n)),
        contains: (n) => this.classList._set.has(n),
        toggle: (n, force) => {
          const shouldAdd = force !== undefined ? Boolean(force) : !this.classList._set.has(n);
          if (shouldAdd) this.classList._set.add(n);
          else this.classList._set.delete(n);
          return shouldAdd;
        },
      };
      createdElements.push(this);
    }

    get textContent() {
      return this._textContent;
    }

    set textContent(val) {
      this._textContent = String(val);
    }

    setAttribute(name, value) {
      this.attrs.set(name, String(value));
    }

    getAttribute(name) {
      return this.attrs.get(name) ?? null;
    }

    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }

    remove() {
      if (this.parentNode) {
        this.parentNode.removeChild(this);
      }
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }

    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }

    dispatchEvent(evt) {
      const list = this.listeners.get(evt.type) || [];
      for (const fn of [...list]) fn(evt);
    }

    click() {
      this.dispatchEvent({
        type: "click",
        target: this,
        preventDefault() {},
      });
    }

    select() {}
  }

  const body = new FakeElement("body");
  const docListeners = new Map();
  const byId = new Map();

  function walk(node, visitor) {
    visitor(node);
    for (const c of node.children || []) walk(c, visitor);
  }

  const document = {
    body,
    createElement(tag) {
      return new FakeElement(tag);
    },
    getElementById(id) {
      if (byId.has(id)) return byId.get(id);
      let found = null;
      walk(body, (n) => {
        if (!found && n.id === id) found = n;
      });
      return found;
    },
    registerElement(el) {
      if (el.id) byId.set(el.id, el);
    },
    querySelectorAll(selector) {
      const cls = selector.startsWith(".") ? selector.slice(1) : null;
      const matches = [];
      walk(body, (n) => {
        if (cls && n.className.split(/\s+/).includes(cls)) {
          matches.push(n);
        }
      });
      return matches;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const list = docListeners.get(evt.type) || [];
      for (const fn of [...list]) fn(evt);
    },
  };

  return { FakeElement, document, byId, createdElements };
}

test("manifest.json cumple permisos mínimos MV3 y compatibilidad Firefox", () => {
  const manifest = JSON.parse(readRepoFile("manifest.json"));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes("activeTab"));
  assert.ok(manifest.permissions.includes("scripting"));
  assert.ok(manifest.permissions.includes("storage"));
  assert.ok(!manifest.permissions.includes("cookies"));
  assert.ok(!manifest.permissions.includes("<all_urls>"));

  assert.ok(!manifest.host_permissions.includes("<all_urls>"));
  assert.deepEqual(manifest.host_permissions, [
    "https://api.openverse.org/*",
    "https://commons.wikimedia.org/*",
    "https://upload.wikimedia.org/*",
    "https://thumb.wikimedia.org/*",
    "https://live.staticflickr.com/*",
    "https://picsum.photos/*",
    "https://fastly.picsum.photos/*",
    "https://api.unsplash.com/*",
    "https://images.unsplash.com/*",
  ]);
  assert.equal(manifest.author, "Hector Daniel Ayarachi Fuentes");
  assert.deepEqual(manifest.background, {
    service_worker: "background.js",
    scripts: ["background.js"],
  });
  assert.ok(manifest.browser_specific_settings?.gecko?.id);
  assert.ok(manifest.action?.default_title);
  assert.equal(manifest.action?.default_popup, undefined);
  assert.deepEqual(manifest.optional_host_permissions, ["http://*/*", "https://*/*"]);
  assert.ok(manifest.commands?.["toggle-editor"]);
  for (const size of ["16", "32", "48", "128"]) {
    assert.ok(manifest.icons?.[size], `Falta icons["${size}"] en manifest.json`);
    assert.ok(manifest.action?.default_icon?.[size], `Falta action.default_icon["${size}"] en manifest.json`);
  }
});

test("todos los recursos referenciados y JSONs existen y son válidos", () => {
  const manifest = JSON.parse(readRepoFile("manifest.json"));
  const backgroundSrc = readRepoFile("background.js");
  const starterSrc = readRepoFile("starter.js");

  for (const jsonPath of [
    "manifest.json",
    "editor/json/google-fonts.json",
    "editor/json/gradients.json",
    "editor/json/transition-properties.json",
  ]) {
    assert.doesNotThrow(() => JSON.parse(readRepoFile(jsonPath)), `${jsonPath} inválido`);
  }

  for (const cssRel of [
    "editor/css/llimphi.css",
    "editor/css/llimphi-enhancements.css",
    "editor/css/frame.css",
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT_DIR, cssRel)), `Falta ${cssRel}`);
    assert.ok(
      backgroundSrc.includes(cssRel) || starterSrc.includes(cssRel),
      `${cssRel} no está referenciado`
    );
  }

  const scriptArrayMatch = backgroundSrc.match(
    /const EDITOR_SCRIPTS = \[([\s\S]*?)\];/
  );
  assert.ok(scriptArrayMatch, "No se encontró EDITOR_SCRIPTS en background.js");

  const scripts = [...scriptArrayMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(scripts.length >= 10);
  for (const scriptRel of scripts) {
    assert.ok(fs.existsSync(path.join(ROOT_DIR, scriptRel)), `Falta ${scriptRel}`);
  }

  for (const assetRel of ["editor.html", "editor/json/google-fonts.json", "editor/json/gradients.json", "editor/css/frame.css"]) {
    assert.ok(starterSrc.includes(assetRel), `starter.js debe cargar ${assetRel}`);
    assert.ok(fs.existsSync(path.join(ROOT_DIR, assetRel)), `Falta ${assetRel}`);
  }

  assert.ok(
    manifest.web_accessible_resources?.[0]?.resources?.includes("editor/*"),
    "web_accessible_resources debe incluir editor/*"
  );

  // Validar encabezados y dimensiones reales de iconos PNG y SVG
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const [sizeKey, relIcon] of Object.entries(manifest.icons || {})) {
    const absIcon = path.join(ROOT_DIR, relIcon);
    assert.ok(fs.existsSync(absIcon), `Falta icono ${relIcon}`);
    const buf = fs.readFileSync(absIcon);
    assert.ok(buf.subarray(0, 8).equals(pngSig), `${relIcon} debe ser un PNG real`);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.equal(width, Number(sizeKey), `Ancho incorrecto en ${relIcon}`);
    assert.equal(height, Number(sizeKey), `Alto incorrecto en ${relIcon}`);
  }
  const rootPng = fs.readFileSync(path.join(ROOT_DIR, "icon.png"));
  assert.ok(rootPng.subarray(0, 8).equals(pngSig), "icon.png debe ser un PNG real");
  for (const svgRel of ["icon.svg", "editor/icons/icon.svg"]) {
    const svgBody = readRepoFile(svgRel);
    assert.match(svgBody, /<svg\b[^>]*viewBox="0 0 128 128"/);
  }
});

test("todos los archivos JS modificados compilan sin errores de sintaxis", () => {
  const jsFiles = [
    "background.js",
    "starter.js",
    "permissions.js",
    "editor/js/modules/bridge.js",
    "editor/js/modules/export-modal.js",
    "editor/js/llimphi.js",
    "editor/dist/classic-enhancements.js",
    "editor/dist/userstyle-applier.js",
  ];

  for (const relPath of jsFiles) {
    const code = readRepoFile(relPath);
    assert.doesNotThrow(
      () => new vm.Script(code, { filename: relPath }),
      `Error de sintaxis en ${relPath}`
    );
  }
});

test("background.js construye URLs de Unsplash, registra auto-applier y protege pestañas restringidas", async () => {
  const backgroundCode = readRepoFile("background.js");
  const calls = {
    insertCSS: [],
    executeScript: [],
    registerContentScripts: [],
    unregisterContentScripts: [],
    windowsCreate: [],
    fetch: [],
  };
  const storageData = {
    llimphi_unsplash_key: "custom-user-key-123",
    llimphi_sites: {
      "permitido.test": {
        autoApply: true,
        activeProfileId: "default",
        profiles: { default: { id: "default", css: "body { color: #111; }" } },
      },
      "bloqueado.test": {
        autoApply: true,
        activeProfileId: "default",
        profiles: { default: { id: "default", css: "body { color: #222; }" } },
      },
    },
  };

  let clickHandler = null;
  let messageHandler = null;
  let commandHandler = null;

  const sandbox = {
    URL,
    btoa,
    console,
    fetch: async (url, init) => {
      calls.fetch.push({ url, init });
      if (url.includes("api.openverse.org")) {
        if (url.includes("q=fallbacktest")) {
          return { ok: false, status: 503, json: async () => ({}) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            result_count: 1,
            results: [
              {
                id: "ov-1",
                title: "Mountain Lake",
                creator: "Openverse Author",
                thumbnail: "https://api.openverse.org/v1/images/ov-1/thumb/",
                url: "https://live.staticflickr.com/1/ov-1_b.jpg",
              },
            ],
          }),
        };
      }
      if (url.includes("commons.wikimedia.org")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            query: {
              pages: {
                101: {
                  pageid: 101,
                  index: 0,
                  title: "File:Sunset.jpg",
                  imageinfo: [
                    {
                      thumburl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Sunset.jpg/500px-Sunset.jpg",
                      url: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Sunset.jpg",
                      mime: "image/jpeg",
                      width: 1600,
                      size: 400000,
                    },
                  ],
                },
              },
            },
          }),
        };
      }
      if (url.includes("picsum.photos/v2/list")) {
        return {
          ok: true,
          status: 200,
          json: async () => [{ id: "10", author: "Paul Jarvis" }],
        };
      }
      if (url.includes("live.staticflickr.com/1/ov-1_b.jpg")) {
        return {
          ok: true,
          status: 200,
          headers: { get: (name) => (name.toLowerCase() === "content-type" ? "image/jpeg" : null) },
          arrayBuffer: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer,
        };
      }
      if (url.includes("query=fail")) {
        return { ok: false, status: 403, json: async () => ({}) };
      }
      return { ok: true, status: 200, json: async () => ({ results: [{ id: "1" }] }) };
    },
    chrome: {
      storage: {
        local: {
          get: async (key) => ({ [key]: storageData[key] }),
        },
      },
      permissions: {
        contains: async ({ origins }) => origins[0] === "https://permitido.test/*",
        request: async () => true,
      },
      tabs: {
        query: async () => [{ id: 99, url: "https://permitido.test/page" }],
      },
      windows: {
        create: async (opts) => {
          calls.windowsCreate.push(opts);
        },
      },
      commands: {
        onCommand: {
          addListener: (fn) => {
            commandHandler = fn;
          },
        },
      },
      scripting: {
        insertCSS: async (opts) => {
          calls.insertCSS.push(opts);
        },
        executeScript: async (opts) => {
          calls.executeScript.push(opts);
        },
        registerContentScripts: async (specs) => {
          calls.registerContentScripts.push(specs);
        },
        unregisterContentScripts: async (opts) => {
          calls.unregisterContentScripts.push(opts);
        },
      },
      action: {
        onClicked: {
          addListener: (fn) => {
            clickHandler = fn;
          },
        },
      },
      runtime: {
        getURL: (p) => "chrome-extension://test-id/" + p,
        onStartup: { addListener: () => {} },
        onInstalled: { addListener: () => {} },
        onMessage: {
          addListener: (fn) => {
            messageHandler = fn;
          },
        },
      },
    },
  };

  vm.runInNewContext(backgroundCode, sandbox, { filename: "background.js" });

  assert.equal(typeof clickHandler, "function");
  assert.equal(typeof messageHandler, "function");
  assert.equal(typeof commandHandler, "function");

  const defaultUrl = sandbox.buildUnsplashUrl({ query: "", page: 2 });
  assert.match(defaultUrl, /^https:\/\/api\.unsplash\.com\/photos\?/);
  assert.match(defaultUrl, /page=2/);

  const searchUrl = sandbox.buildUnsplashUrl({
    query: "mountain sunset",
    page: 3,
    clientId: "abc",
  });
  assert.match(searchUrl, /^https:\/\/api\.unsplash\.com\/search\/photos\?/);
  assert.match(searchUrl, /client_id=abc/);
  assert.match(searchUrl, /query=mountain\+sunset/);

  // Guard contra URLs restringidas
  clickHandler({ id: 10, url: "chrome://settings" });
  clickHandler({ id: 11, url: "about:config" });
  assert.equal(calls.executeScript.length, 0);

  // Inicia starter.js en pestaña HTTPS
  clickHandler({ id: 12, url: "https://example.com/" });
  assert.equal(calls.executeScript.length, 1);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(calls.executeScript[0])), {
    target: { tabId: 12 },
    files: ["starter.js"],
  });

  // Atajo Alt+Shift+L abre la interfaz original (starter.js)
  await commandHandler("toggle-editor");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(calls.executeScript.at(-1))), {
    target: { tabId: 99 },
    files: ["starter.js"],
  });

  // Sincronización de auto-applier con permisos
  await new Promise((resolve) => {
    messageHandler({ type: "LLIMPHI_SYNC_AUTO_APPLY" }, {}, (res) => {
      assert.equal(res.ok, true);
      assert.equal(res.count, 1);
      resolve();
    });
  });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(calls.registerContentScripts[0][0])), {
    id: "llimphi-auto-applier",
    matches: ["https://permitido.test/*"],
    js: ["editor/dist/userstyle-applier.js"],
    runAt: "document_start",
    persistAcrossSessions: true,
  });

  // Solicitud de permiso para auto-aplicación abre permissions.html si no está concedido
  await new Promise((resolve) => {
    messageHandler(
      {
        type: "LLIMPHI_REQUEST_AUTO_APPLY",
        payload: { originPattern: "https://nuevo.test/*", hostname: "nuevo.test" },
      },
      {},
      (res) => {
        assert.equal(res.ok, false);
        assert.equal(res.pendingPermissionWindow, true);
        resolve();
      }
    );
  });
  assert.match(calls.windowsCreate[0].url, /permissions\.html\?origin=https/);

  // Si ya está concedido, devuelve ok: true directo
  await new Promise((resolve) => {
    messageHandler(
      {
        type: "LLIMPHI_REQUEST_AUTO_APPLY",
        payload: { originPattern: "https://permitido.test/*", hostname: "permitido.test" },
      },
      {},
      (res) => {
        assert.equal(res.ok, true);
        resolve();
      }
    );
  });

  // Inyección MAIN world de CSS y scripts
  await new Promise((resolve) => {
    const keepOpen = messageHandler(
      { type: "LLIMPHI_INJECT_ASSETS" },
      { tab: { id: 12 } },
      (res) => {
        assert.deepStrictEqual(JSON.parse(JSON.stringify(res)), { ok: true });
        resolve();
      }
    );
    assert.equal(keepOpen, true);
  });

  assert.equal(calls.insertCSS.length, 1);
  assert.deepStrictEqual(
    JSON.parse(JSON.stringify(calls.insertCSS[0].files)),
    [
      "editor/css/llimphi.css",
      "editor/css/llimphi-enhancements.css",
    ]
  );
  assert.equal(calls.executeScript.at(-1).world, "MAIN");
  assert.equal(calls.executeScript.at(-1).files.at(-2), "editor/js/llimphi.js");
  assert.equal(calls.executeScript.at(-1).files.at(-1), "editor/dist/classic-enhancements.js");

  // Fetch Unsplash con clave personalizada y manejo de HTTP error
  await new Promise((resolve) => {
    messageHandler(
      { type: "LLIMPHI_UNSPLASH_FETCH", payload: { query: "nature", page: 1 } },
      {},
      (res) => {
        assert.equal(res.ok, true);
        assert.deepStrictEqual(
          JSON.parse(JSON.stringify(res.data)),
          { results: [{ id: "1" }] }
        );
        assert.match(calls.fetch[0].url, /client_id=custom-user-key-123/);
        resolve();
      }
    );
  });

  await new Promise((resolve) => {
    messageHandler(
      { type: "LLIMPHI_UNSPLASH_FETCH", payload: { query: "fail", page: 1 } },
      {},
      (res) => {
        assert.equal(res.ok, false);
        assert.equal(res.status, 403);
        resolve();
      }
    );
  });

  // Proveedores alternativos sin clave API (Openverse, Wikimedia Commons, Lorem Picsum) + fallback
  assert.match(sandbox.buildOpenverseUrl({ query: "café", page: 1 }), /api\.openverse\.org/);
  assert.match(sandbox.buildWikimediaUrl({ query: "bosque", page: 2 }), /commons\.wikimedia\.org/);
  assert.match(sandbox.buildPicsumUrl({ page: 1 }), /picsum\.photos\/v2\/list/);

  await new Promise((resolve) => {
    messageHandler(
      { type: "LLIMPHI_UNSPLASH_FETCH", payload: { query: "nature", page: 1, provider: "openverse" } },
      {},
      (res) => {
        assert.equal(res.ok, true);
        assert.equal(res.data.provider, "openverse");
        assert.equal(res.data.results[0].urls.regular, "https://live.staticflickr.com/1/ov-1_b.jpg");
        resolve();
      }
    );
  });

  await new Promise((resolve) => {
    messageHandler(
      { type: "LLIMPHI_UNSPLASH_FETCH", payload: { query: "fallbacktest", page: 1, provider: "openverse" } },
      {},
      (res) => {
        assert.equal(res.ok, true);
        assert.equal(res.data.provider, "wikimedia");
        assert.match(res.data.results[0].urls.regular, /960px-Sunset\.jpg/);
        resolve();
      }
    );
  });

  await new Promise((resolve) => {
    messageHandler(
      { type: "LLIMPHI_UNSPLASH_FETCH", payload: { query: "", page: 1, provider: "picsum" } },
      {},
      (res) => {
        assert.equal(res.ok, true);
        assert.equal(res.data.provider, "picsum");
        assert.equal(res.data.results[0].urls.thumb, "https://picsum.photos/id/10/320/220");
        resolve();
      }
    );
  });

  await new Promise((resolve) => {
    messageHandler(
      { type: "LLIMPHI_FETCH_IMAGE_DATA", payload: { url: "https://live.staticflickr.com/1/ov-1_b.jpg" } },
      {},
      (res) => {
        assert.equal(res.ok, true);
        assert.match(res.dataUrl, /^data:image\/jpeg;base64,/);
        resolve();
      }
    );
  });
});

test("bridge.js lee bootstrap, elimina el nodo del DOM, valida tokens y enruta almacenamiento", async () => {
  const bridgeCode = readRepoFile("editor/js/modules/bridge.js");
  const { document, FakeElement, byId } = createFakeDom();

  const bootstrapNode = new FakeElement("script");
  bootstrapNode.id = "llimphi-bootstrap-data";
  bootstrapNode.textContent = JSON.stringify({
    token: "secret-token-1",
    editorUrl: "moz-extension://1234/editor/",
    hostname: "ejemplo.test",
    prefs: { fixed_right_panel: "1" },
    siteStyles: { css: "body{color:red;}", annotated: "body{color:red;}", comments: {} },
    hasCustomUnsplashKey: true,
  });
  document.body.appendChild(bootstrapNode);
  document.registerElement(bootstrapNode);

  const windowListeners = new Map();
  const postedMessages = [];

  const windowObj = {
    location: { hostname: "ejemplo.test" },
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    postMessage(msg) {
      postedMessages.push(msg);
      if (msg.direction === "to-content") {
        // Simula primero un mensaje falsificado con token incorrecto
        for (const fn of windowListeners.get("message") || []) {
          fn({
            source: windowObj,
            data: {
              channel: "llimphi-bridge",
              direction: "to-page",
              token: "wrong-token",
              requestId: msg.requestId,
              ok: true,
              data: "spoofed",
            },
          });
          // Mensaje legítimo
          fn({
            source: windowObj,
            data: {
              channel: "llimphi-bridge",
              direction: "to-page",
              token: "secret-token-1",
              requestId: msg.requestId,
              ok: true,
              data: { echoedAction: msg.action, payload: msg.payload },
            },
          });
        }
      }
    },
  };

  const sandbox = {
    window: windowObj,
    document,
    console,
    Map,
    Promise,
    Date,
    setTimeout,
    clearTimeout,
  };
  sandbox.globalThis = sandbox;

  vm.runInNewContext(bridgeCode, sandbox, { filename: "bridge.js" });

  // El script inicial debe haberse removido del DOM
  byId.delete("llimphi-bootstrap-data");
  assert.equal(bootstrapNode.parentNode, null);

  const bridge = windowObj.__llimphiBridge;
  assert.ok(bridge);
  assert.equal(bridge.getConfig().hostname, "ejemplo.test");
  assert.equal(bridge.getPref("fixed_right_panel", "0"), "1");
  assert.equal(bridge.getPref("missing_key", "fallback"), "fallback");

  await bridge.savePref("hide_panel", "1");
  assert.equal(bridge.getPref("hide_panel"), "1");
  assert.equal(postedMessages[0].action, "SAVE_PREF");
  assert.equal(postedMessages[0].token, "secret-token-1");

  const unsplashRes = await bridge.fetchUnsplash("montaña", 2);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(unsplashRes)), {
    echoedAction: "UNSPLASH_FETCH",
    payload: { query: "montaña", page: 2 },
  });

  const ovRes = await bridge.fetchUnsplash("bosque", 1, "openverse");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ovRes)), {
    echoedAction: "UNSPLASH_FETCH",
    payload: { query: "bosque", page: 1, provider: "openverse" },
  });

  const imgDataRes = await bridge.fetchImageData("https://thumb.wikimedia.org/a.jpg");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(imgDataRes)), {
    echoedAction: "FETCH_IMAGE_DATA",
    payload: { url: "https://thumb.wikimedia.org/a.jpg" },
  });

  await bridge.saveSiteStyles({ css: "h1{color:blue;}", annotated: "h1{color:blue;}", comments: {} });
  assert.equal(bridge.getConfig().siteStyles.css, "h1{color:blue;}");

  await bridge.clearSiteStyles();
  assert.equal(bridge.getConfig().siteStyles, null);

  await bridge.setUnsplashKey("new-key");
  assert.equal(bridge.getConfig().hasCustomUnsplashKey, true);
});

test("export-modal.js sanitiza nombres, evita XSS via textContent y maneja acciones", async () => {
  const modalCode = readRepoFile("editor/js/modules/export-modal.js");
  const { document } = createFakeDom();

  const copiedTexts = [];
  const createdBlobs = [];
  let revokedUrls = [];
  let clearCalled = false;

  const sandbox = {
    document,
    console,
    setTimeout,
    requestAnimationFrame: (cb) => cb(),
    Blob: class FakeBlob {
      constructor(parts, opts) {
        this.parts = parts;
        this.opts = opts;
        createdBlobs.push(this);
      }
    },
    URL: {
      createObjectURL: () => "blob:llimphi-test",
      revokeObjectURL: (u) => revokedUrls.push(u),
    },
    navigator: {
      clipboard: {
        writeText: async (text) => {
          copiedTexts.push(text);
        },
      },
    },
  };

  sandbox.window = {
    location: { hostname: "Mi-Sitio.Local" },
    ...sandbox,
  };
  sandbox.globalThis = sandbox.window;

  vm.runInNewContext(modalCode, sandbox, { filename: "export-modal.js" });
  const api = sandbox.window.__llimphiExportModal;
  assert.ok(api);

  assert.equal(api.buildExportFilename("Example.COM:8080"), "example.com-8080-llimphi.css");
  assert.equal(api.buildExportFilename(""), "estilos-llimphi.css");

  const xssPayload = "</style><img src=x onerror=alert(1)> body { color: red; }";
  const modalHandle = api.open(xssPayload, {
    hostname: "demo.org",
    onClear(closeFn) {
      clearCalled = true;
      closeFn();
    },
  });

  assert.equal(modalHandle.overlay.getAttribute("role"), "dialog");
  assert.equal(modalHandle.overlay.getAttribute("aria-modal"), "true");

  const codeHost = document.getElementById("b-mode-css");
  assert.ok(codeHost);
  assert.equal(codeHost.textContent, xssPayload);
  assert.equal(codeHost.children.length, 0, "No debe parsear HTML/XSS dentro de #b-mode-css");

  const buttons = modalHandle.overlay.children[0].children[2].children;
  assert.equal(buttons[0].textContent, "Copiar CSS");
  assert.equal(buttons[1].textContent, "Descargar .css");
  assert.equal(buttons[2].textContent, "Limpiar cambios");

  // Cambiar a pestaña Tailwind en modal multipestaña
  const tabs = modalHandle.overlay.children[0].children[0].children[1].children;
  assert.equal(tabs.length, 5);
  tabs[1].click();
  assert.equal(modalHandle.getActiveFormat(), "tailwind");
  assert.match(codeHost.textContent, /text-\[#ff0000\]|text-red/);
  tabs[4].click();
  assert.equal(modalHandle.getActiveFormat(), "ai");
  assert.match(codeHost.textContent, /Contexto de Estilo Visual/);
  tabs[0].click();
  assert.equal(codeHost.textContent, xssPayload);

  buttons[0].click();
  await Promise.resolve();
  assert.equal(copiedTexts[0], xssPayload);

  buttons[1].click();
  assert.equal(createdBlobs.length, 1);
  assert.equal(createdBlobs[0].parts[0], xssPayload);

  // Esc cierra el modal
  document.dispatchEvent({ type: "keydown", key: "Escape", preventDefault() {} });
  assert.equal(modalHandle.overlay.parentNode, null);

  // Reabrir y probar onClear
  const modalHandle2 = api.open("a{margin:0}", {
    onClear(closeFn) {
      clearCalled = true;
      closeFn();
    },
  });
  modalHandle2.overlay.children[0].children[2].children[2].click();
  assert.equal(clearCalled, true);
  assert.equal(modalHandle2.overlay.parentNode, null);
});

test("wcag-contrast, design-tokens, tailwind-converter, css-rule-engine, ai-export y styles-store", () => {
  // 1. Contraste WCAG
  const blackOnWhite = evaluateContrast("#000000", "#ffffff");
  assert.equal(blackOnWhite.passAAA, true);
  assert.equal(blackOnWhite.ratioRounded, 21);

  const lowContrast = evaluateContrast("#94a3b8", "#ffffff");
  assert.equal(lowContrast.passAA, false);
  const fixed = suggestAccessibleColor("#94a3b8", "#ffffff", 4.5);
  assert.equal(evaluateContrast(fixed, "#ffffff").passAA, true);

  assert.deepEqual(parseCssColor("rgba(255, 0, 128, 0.5)"), { r: 255, g: 0, b: 128, a: 0.5 });
  const matrix = buildContrastMatrix(["#0f172a", "#ffffff", "#38bdf8"]);
  assert.equal(matrix.length, 3);

  // 2. Design Tokens
  const sampleTokens = {
    customProperties: [{ name: "--brand", value: "#8b3dff", isColor: true }],
    palette: ["#0f172a", "#ffffff"],
    fonts: [{ value: "Inter", count: 5 }],
    fontSizes: [{ value: "16px", count: 5 }],
    radii: [{ value: "12px", count: 3 }],
  };
  assert.match(tokensToCssRoot(sampleTokens), /--brand: #8b3dff;/);
  const dtcg = JSON.parse(tokensToDtcgJson(sampleTokens));
  assert.equal(dtcg.color.brand.$type, "color");
  assert.equal(dtcg.color.brand.$value, "#8b3dff");

  // 3. Tailwind Converter
  assert.equal(cssDeclarationToTailwind("display", "flex"), "flex");
  assert.equal(cssDeclarationToTailwind("column-gap", "16px"), "gap-x-4");
  assert.equal(cssDeclarationToTailwind("aspect-ratio", "16 / 9"), "aspect-video");
  assert.equal(cssDeclarationToTailwind("backdrop-filter", "blur(12px)"), "backdrop-blur-[12px]");
  const tw = cssTextToTailwind(`.card { padding: 16px; border-radius: 12px; }\n@media (min-width: 768px) { .card { display: grid; } }`);
  assert.match(tw, /p-4/);
  assert.match(tw, /rounded-xl/);
  assert.match(tw, /md:grid/);

  // 4. CssRuleEngine + @keyframes + Undo/Redo
  const eng = new CssRuleEngine();
  eng.setProperty(".btn", "padding", "12px 20px");
  eng.applyAnimationPreset(".btn", "llimphi-fade-in");
  const serialized = eng.serializeCss();
  assert.match(serialized, /@keyframes llimphi-fade-in/);
  assert.match(serialized, /padding: 12px 20px;/);
  assert.equal(eng.undo(), true);
  assert.equal(eng.undo(), true);
  assert.equal(eng.serializeCss(), "");
  assert.equal(eng.redo(), true);
  assert.match(eng.serializeCss(), /padding: 12px 20px;/);

  // 5. AI Diff + Prompt
  const diff = computeStyleDiff(
    { ".btn": { color: "#94a3b8" } },
    { ".btn": { color: "#111827" } }
  );
  assert.match(diff, /-\s+color: #94a3b8;/);
  assert.match(diff, /\+\s+color: #111827;/);
  const aiMd = generateAiContextPrompt({
    url: "https://example.com",
    selector: ".btn",
    cssText: ".btn { color: #111827; }",
    diffText: diff,
    tailwindText: tw,
    htmlSnapshot: '<button class="btn">Enviar</button>',
  });
  assert.match(aiMd, /## Diff de Propiedades/);
  assert.match(aiMd, /## Clases Tailwind CSS/);

  // 6. Unified Styles Store
  const migrated = normalizeSiteEntry(null, { css: "body{margin:0}", updatedAt: 100 });
  assert.equal(getActiveProfile(migrated).css, "body{margin:0}");
  const created = createProfile(migrated, "Tema Oscuro");
  assert.equal(created.siteEntry.activeProfileId, "tema-oscuro");
  assert.equal(getActiveProfile(created.siteEntry).name, "Tema Oscuro");
});

test("editor.html, CSS y llimphi.js eliminan deuda WordPress/CORS y habilitan nuevas funciones", () => {
  const html = readRepoFile("editor.html");
  const baseCss = readRepoFile("editor/css/llimphi.css");
  const enhCss = readRepoFile("editor/css/llimphi-enhancements.css");
  const llimphiJs = readRepoFile("editor/js/llimphi.js");
  const starterJs = readRepoFile("starter.js");

  // Idioma, atribución, sin inline onclick ni modos WP muertos
  assert.match(html, /<html lang="es"/);
  assert.ok(html.includes("Hector Daniel Ayarachi Fuentes"));
  assert.doesNotMatch(html, /\sonclick\s*=/i);
  assert.doesNotMatch(html, /hide_premium_options_checkbox/);
  assert.doesNotMatch(html, /wyp-upload-btn/);
  assert.doesNotMatch(html, /animation-manager-btn/);
  assert.doesNotMatch(html, /class='editor-tabs single-tab'/);

  // CSS moderno y controles accesibles
  assert.ok(html.includes('<link rel="icon" type="image/svg+xml" href="%%EDITOR_URL%%icons/icon.svg">'));
  assert.ok(html.includes('<link rel="icon" type="image/png" sizes="32x32" href="%%EDITOR_URL%%icons/icon-32.png">'));
  assert.ok(html.includes("class='gap-section'"));
  assert.ok(html.includes("id='aspect-ratio-group'"));
  assert.ok(html.includes("id='object-fit-group'"));
  assert.ok(html.includes("id=\"llimphi-reset-site-styles\""));
  assert.ok(html.includes("id=\"llimphi-unsplash-key-input\""));
  assert.ok(html.includes("id=\"llimphi-classic-profile-select\""));
  assert.ok(html.includes("id=\"llimphi-classic-auto-apply\""));
  assert.ok(html.includes("id=\"llimphi-classic-readability\""));
  assert.ok(html.includes("id=\"llimphi-tokens-a11y-content\""));
  assert.doesNotMatch(html, /llimphi-text-edit-btn/);
  assert.doesNotMatch(html, /llimphi-presets-group/);
  assert.ok(html.includes("role='button' tabindex='0'") || html.includes('role="button" tabindex="0"'));

  // Desbloqueo en llimphi.css y estilos nuevos
  assert.doesNotMatch(baseCss, /\.wyp-b-mode \.css-editor-btn,/);
  assert.doesNotMatch(baseCss, /\.wyp-b-mode \.wyp-clear-btn\.yicon\.icon-no-alt,/);
  assert.doesNotMatch(baseCss, /\.wyp-b-mode li\.show-css-menu/);
  assert.doesNotMatch(baseCss, /\.wyp-b-mode #include-webfont-label/);
  assert.doesNotMatch(baseCss, /\.wyp-b-mode \.selector-group \.source-view/);
  assert.doesNotMatch(baseCss, /\.wyp-b-mode \.wyp-contextmenu-type-css/);
  assert.doesNotMatch(baseCss, /\.wyp-b-mode \.wyp-unsplash-list>span\.active/);
  assert.ok(enhCss.includes(".gap-section"));
  assert.ok(enhCss.includes(".llimphi-export-actions"));

  // Regresiones JS críticas eliminadas
  assert.doesNotMatch(starterJs, /(["'(]|^)\/\/fonts\.googleapis\.com/);
  assert.doesNotMatch(starterJs, /Shadow DOM/);
  assert.doesNotMatch(llimphiJs, /(["'(]|^)\/\/fonts\.googleapis\.com/);
  assert.doesNotMatch(starterJs, /wyp_get_details/);
  assert.doesNotMatch(llimphiJs, /visualcsseditor\.com/);
  assert.doesNotMatch(llimphiJs, /Upgrade [Tt]o Pro/);
  assert.doesNotMatch(llimphiJs, /wyp-info-modal/);
  assert.doesNotMatch(llimphiJs, /image_uploader/);
  assert.doesNotMatch(llimphiJs, /document\.cookie/);
  assert.doesNotMatch(llimphiJs, /o\.post\(window\.location\.href/);
  assert.doesNotMatch(llimphiJs, /!1 == window\.ypData\.demo_mode \|\| !0 !== window\.bMode/);
  assert.doesNotMatch(llimphiJs, /yp_js_hook/);
  assert.doesNotMatch(llimphiJs, /wyp-button-live/);

  // Página permissions.html válida sin handlers inline
  const permHtml = readRepoFile("permissions.html");
  assert.match(permHtml, /<html lang="es">/);
  assert.doesNotMatch(permHtml, /\sonclick\s*=/i);
  assert.ok(permHtml.includes('id="perm-grant"'));

  // Características nuevas presentes
  assert.ok(llimphiJs.includes("window.__llimphiBridge"));
  assert.ok(llimphiJs.includes("window.__llimphiExportModal"));
  assert.ok(llimphiJs.includes("window.__llimphiSchedulePersist"));
  assert.ok(llimphiJs.includes("moz-extension"));
  assert.ok(llimphiJs.includes("aspect-ratio") || html.includes("aspect-ratio"));
  assert.ok(llimphiJs.includes("wyp-move-handle"));
  assert.ok(llimphiJs.includes("wyp-resize-corner-se"));
  assert.ok(llimphiJs.includes("[data-wyp-dragging='1']"));
  // starter.js conserva vista exacta (scroll, @media, eager imgs y sin añadir .logged-in al sitio)
  assert.ok(starterJs.includes("headStyleDescriptors"));
  assert.ok(starterJs.includes("data-llimphi-anchor"));
  assert.ok(starterJs.includes("adoptedStyleSheets"));
  assert.doesNotMatch(llimphiJs, /Ji\.addClass\("non-logged-in logged-in"\)/);
});

test("motor de arrastre (drag-engine) evita mover html/body, preserva transforms y calcula snap/redimensionado", () => {
  // 1. HTML y BODY nunca movibles
  assert.equal(isNonMovableTag("HTML"), true);
  assert.equal(isNonMovableTag("body"), true);
  assert.equal(isNonMovableTag("DIV"), false);

  // 2. Resolución de objetivo sin secuestrar hijos desde un padre seleccionado
  const makeNode = (tag, cls = "", parent = null) => {
    const classSet = new Set(cls.split(/\s+/).filter(Boolean));
    return {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      id: "",
      classList: {
        contains: (c) => classSet.has(c),
        [Symbol.iterator]: () => classSet.values(),
      },
      parentElement: parent,
    };
  };

  const htmlEl = makeNode("html");
  const bodyEl = makeNode("body", "", htmlEl);
  const parentCard = makeNode("section", "card wyp-selected", bodyEl);
  const childBtn = makeNode("button", "cta", parentCard);
  const svgWrap = makeNode("svg", "", childBtn);
  const svgPath = makeNode("path", "", svgWrap);
  const moveGrip = makeNode("span", "wyp-move-handle");
  const resizeSe = makeNode("div", "wyp-resize-corner wyp-resize-corner-se");

  assert.equal(resolveInteractionTarget(htmlEl, childBtn).kind, "non-movable");
  assert.equal(resolveInteractionTarget(bodyEl, childBtn).kind, "non-movable");

  const resolvedChild = resolveInteractionTarget(childBtn, parentCard);
  assert.equal(resolvedChild.kind, "element");
  assert.equal(resolvedChild.element, childBtn);

  const resolvedSvgChild = resolveInteractionTarget(svgPath, parentCard);
  assert.equal(resolvedSvgChild.kind, "element");
  assert.equal(resolvedSvgChild.element, svgWrap);

  const resolvedGrip = resolveInteractionTarget(moveGrip, parentCard);
  assert.equal(resolvedGrip.kind, "move-handle");
  assert.equal(resolvedGrip.element, parentCard);

  const resolvedGripOnBody = resolveInteractionTarget(moveGrip, bodyEl);
  assert.equal(resolvedGripOnBody.kind, "move-handle");
  assert.equal(resolvedGripOnBody.element, null);

  const resolvedResize = resolveInteractionTarget(resizeSe, childBtn);
  assert.equal(resolvedResize.kind, "resize-handle");
  assert.equal(resolvedResize.direction, "se");

  const overlayBox = makeNode("div", "wyp-selected-boxed-top");
  assert.equal(isEditorOverlayNode(overlayBox), true);
  assert.equal(resolveInteractionTarget(overlayBox, childBtn).kind, "overlay");

  // 3. Transform preservation + matrix fallback
  const p1 = parseTransformParts("rotateZ(15deg) scale(1.2) translatex(40px) translatey(-12px)", "none");
  assert.equal(p1.x, 40);
  assert.equal(p1.y, -12);
  assert.equal(p1.prefix, "rotateZ(15deg) scale(1.2)");
  assert.equal(
    formatTransformWithTranslate(p1.prefix, 85, 20),
    "rotateZ(15deg) scale(1.2) translatex(85px) translatey(20px)"
  );

  const p2 = parseTransformParts("", "matrix(1, 0, 0, 1, 75, 30)");
  assert.equal(p2.x, 75);
  assert.equal(p2.y, 30);

  // 4. Snap guidelines (centros y bordes sin saltos de 6px) + Shift lock
  const cands = collectGuideCandidates(
    [{ left: 200, top: 100, width: 100, height: 40 }],
    { left: 40, top: 40, width: 400, height: 300 },
    { left: 0, top: 0, width: 1280, height: 720 }
  );
  const snapped = computeSnapAndGuides({
    rawX: 103,
    rawY: 22,
    startOffsetX: 0,
    startOffsetY: 0,
    startRect: { left: 100, top: 80, width: 100, height: 40 },
    candidates: cands,
    threshold: 5,
    parentRect: { left: 40, top: 40, width: 400, height: 300 },
  });
  assert.equal(snapped.x, 100);
  assert.equal(snapped.y, 20);
  assert.equal(snapped.snappedX, true);
  assert.equal(snapped.snappedY, true);
  assert.equal(snapped.guideX.x, 200);

  const locked = computeSnapAndGuides({
    rawX: 64,
    rawY: 18,
    startOffsetX: 10,
    startOffsetY: 5,
    startRect: { left: 50, top: 50, width: 80, height: 30 },
    candidates: { vertical: [], horizontal: [] },
    shiftLock: true,
  });
  assert.equal(locked.x, 64);
  assert.equal(locked.y, 5);

  // 5. Corner resize (libre y proporcional)
  const freeR = computeCornerResize({
    startWidth: 120,
    startHeight: 40,
    deltaX: 30,
    deltaY: 20,
    direction: "se",
  });
  assert.equal(freeR.width, 150);
  assert.equal(freeR.height, 60);

  const keepR = computeCornerResize({
    startWidth: 100,
    startHeight: 50,
    deltaX: 50,
    deltaY: 5,
    direction: "se",
    keepAspect: true,
  });
  assert.equal(keepR.width, 150);
  assert.equal(keepR.height, 75);
});

test("starter.js y llimphi.js protegen snapshot srcdoc y cierre para Firefox", () => {
  const starterCode = readRepoFile("starter.js");
  const llimphiCode = readRepoFile("editor/js/llimphi.js");

  assert.match(starterCode, /function buildSnapshotHtml\(/);
  assert.match(starterCode, /iframeNode\.srcdoc\s*=\s*snapshotHtml/);
  assert.match(starterCode, /href\s*!==\s*"about:srcdoc"/);
  assert.match(starterCode, /data-llimphi-iframe-stub/);
  assert.match(starterCode, /return hydrateIframeFromSnapshot\(\)/);
  assert.match(starterCode, /adoptedStyleSheets[\s\S]*llimphi-frame-inline/);
  assert.match(starterCode, /"about:blank"\s*&&[\s\S]*?"about:srcdoc"/);
  assert.match(starterCode, /pageSnapshot\.scrollY\s*>\s*8/);
  assert.match(starterCode, /LLIMPHI_FETCH_IMAGE_DATA/);
  assert.match(starterCode, /function isAdIframe\(/);
  assert.match(starterCode, /#intro-placement/);
  assert.match(starterCode, /\.drawer-backdrop/);
  assert.match(starterCode, /pointer-events:\s*auto\s*!important/);
  assert.match(starterCode, /adoptBlockedInlineStyles/);
  assert.match(starterCode, /isNearViewport/);
  assert.match(starterCode, /unlockScrollAttrList/);
  assert.doesNotMatch(starterCode, /function applyAttrs\(/);

  const guardCode = readRepoFile("editor/js/host-env-guard.js");
  assert.match(guardCode, /requirejs/);
  assert.match(readRepoFile("background.js"), /editor\/js\/host-env-guard\.js/);

  assert.match(
    llimphiCode,
    /"about:blank"\s*===\s*h\s*\|\|\s*"about:srcdoc"\s*===\s*h/
  );
  assert.match(llimphiCode, /function syncCspDocStyles\(/);
  assert.match(llimphiCode, /__LLIMPHI_ESC_COLON__/);
  assert.match(llimphiCode, /wyp-stock-thumb/);
  assert.match(llimphiCode, /triggerFallbackOnce/);
  assert.match(llimphiCode, /function parseBoolPref\(/);
  assert.match(llimphiCode, /fixed_left_bar:\s*parseBoolPref\(savedPrefs\.fixed_left_bar,\s*!1\)/);
  assert.match(readRepoFile("editor.html"), /id="llimphi-stock-provider"/);
});
