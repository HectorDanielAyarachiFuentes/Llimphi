import http.server
import json
import pathlib
import shutil
import tempfile
import threading
import time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent

TEST_PAGE_HTML = """<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Página de prueba Llimphi</title>
  <style>
    :root {
      --brand-primary: #8b3dff;
      --surface-bg: #ffffff;
    }
    body {
      margin: 0;
      padding: 40px;
      background: var(--surface-bg);
      font-family: Inter, system-ui, sans-serif;
    }
    .hero-title {
      color: #94a3b8;
      font-size: 20px;
      margin-bottom: 12px;
    }
    .cta-btn {
      background: var(--brand-primary);
      color: #ffffff;
      padding: 10px 18px;
      border-radius: 8px;
      border: none;
    }
    .cta-btn:hover {
      background: #6d28d9;
      color: #ffffff;
    }
  </style>
</head>
<body>
  <h1 class="hero-title" id="hero">Título con bajo contraste</h1>
  <p id="subcopy">Texto secundario para probar edición directa.</p>
  <button type="button" class="cta-btn" id="cta">Acción</button>
</body>
</html>
"""


class SimpleTestHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(TEST_PAGE_HTML.encode("utf-8"))

    def log_message(self, format, *args):
        pass


def stage_test_extension(dst_dir: pathlib.Path):
    def ignore_dirs(_src, names):
        return [n for n in names if n in {".git", "node_modules", "scratch", "playwright-profile"}]

    shutil.copytree(ROOT, dst_dir, ignore=ignore_dirs, dirs_exist_ok=True)
    manifest_path = dst_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["host_permissions"] = list(
        dict.fromkeys([*manifest.get("host_permissions", []), "http://127.0.0.1/*"])
    )
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), SimpleTestHandler)
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()

    try:
        with tempfile.TemporaryDirectory() as tmp_root:
            tmp_path = pathlib.Path(tmp_root)
            ext_dir = tmp_path / "ext"
            user_data_dir = tmp_path / "profile"
            stage_test_extension(ext_dir)

            with sync_playwright() as p:
                context = p.chromium.launch_persistent_context(
                    str(user_data_dir),
                    channel="chromium",
                    headless=True,
                    args=[
                        f"--disable-extensions-except={ext_dir}",
                        f"--load-extension={ext_dir}",
                        "--no-first-run",
                        "--disable-gpu",
                    ],
                )
                try:
                    sw = (
                        context.service_workers[0]
                        if context.service_workers
                        else context.wait_for_event("serviceworker", timeout=15000)
                    )
                    assert sw, "No se detectó el Service Worker MV3"

                    page = context.new_page()
                    page_errors = []
                    page.on("pageerror", lambda err: page_errors.append(str(err)))
                    test_url = f"http://127.0.0.1:{port}/index.html"
                    page.goto(test_url, wait_until="domcontentloaded")

                    # Lanzamiento directo de la interfaz original (starter.js)
                    res_open = sw.evaluate(
                        """async (targetUrl) => {
                            const tabs = await chrome.tabs.query({ url: targetUrl });
                            const tabId = tabs[0].id;
                            await chrome.scripting.executeScript({
                                target: { tabId },
                                files: ['starter.js'],
                            });
                            return { ok: true, tabId };
                        }""",
                        test_url,
                    )
                    assert res_open["ok"] is True

                    page.locator(".wyp-iframe-loader").wait_for(state="hidden", timeout=15000)
                    page.locator(".ed-pnl").wait_for(state="visible", timeout=15000)
                    page.locator(".editor-leftbar").wait_for(state="visible", timeout=10000)
                    assert page.locator(".css-editor-btn").is_visible()
                    assert page.locator(".llimphi-text-edit-btn").count() == 0

                    # Seleccionar #hero y editar en interfaz original
                    frame = page.frame_locator("#iframe")
                    frame.locator("#hero").click()
                    time.sleep(0.35)

                    # Abrir Información de Diseño (D) -> Tokens / A11y y corregir AA
                    page.locator(".info-btn").click()
                    page.locator(".tokens-a11y-btn").click()
                    time.sleep(0.25)
                    vars_txt = page.locator("#llimphi-info-root-vars").text_content()
                    assert "--brand-primary" in vars_txt, f"Falta variable :root: {vars_txt}"
                    page.locator("#llimphi-wcag-fix-btn").click()
                    time.sleep(0.35)
                    hero_color_after = frame.locator("#hero").evaluate("el => getComputedStyle(el).color")
                    assert hero_color_after != "rgb(148, 163, 184)", f"El color del elemento no cambió: {hero_color_after}"

                    # Abrir Editor CSS en vivo (desbloqueado) y Modal Exportar (Tailwind / Para IA)
                    page.locator(".info-btn").click()
                    page.locator(".css-editor-btn").click()
                    page.locator("#leftAreaEditor").wait_for(state="visible", timeout=5000)
                    page.locator(".wyp-css-close-btn").click()

                    page.locator(".wyp-save-btn").click()
                    page.locator(".yellow-alert-bmode").wait_for(state="visible", timeout=5000)
                    page.locator(".llimphi-export-tab", has_text="Tailwind").click()
                    page.locator(".llimphi-export-tab", has_text="Para IA").click()
                    assert page.locator(".yellow-alert-bmode").is_visible()
                    assert not page_errors, f"Errores JS detectados en interfaz original: {page_errors}"

                    print("E2E_PLAYWRIGHT_PASS: Interfaz original completa verificada en Chromium sin errores JS.")
                finally:
                    context.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
