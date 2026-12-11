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
    .card-wrap {
      padding: 24px;
      border: 1px solid #e2e8f0;
      width: 520px;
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
  <section class="card-wrap" id="card-wrap">
    <h1 class="hero-title" id="hero">Título con bajo contraste</h1>
    <p id="subcopy">Texto secundario para probar edición directa.</p>
    <button type="button" class="cta-btn" id="cta">Acción</button>
  </section>
</body>
</html>
"""

SLOW_SUBRESOURCE_HTML = TEST_PAGE_HTML.replace(
    "</body>",
    '<img src="/slow-asset.png" alt="lento"></body>',
)


class SimpleTestHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/slow-asset.png":
            # Simula imagen/tracker que tarda 10s en responder para verificar que Llimphi NO se congela en 35%
            time.sleep(8)
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.end_headers()
            return

        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        if self.path.startswith("/blocked"):
            self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        body = SLOW_SUBRESOURCE_HTML if self.path.startswith("/slow") else TEST_PAGE_HTML
        self.wfile.write(body.encode("utf-8"))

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
                    ext_id = sw.url.split("/")[2]

                    # 0. Verificar página permissions.html carga limpia sin errores
                    perm_page = context.new_page()
                    perm_errors = []
                    perm_page.on("pageerror", lambda err: perm_errors.append(str(err)))
                    perm_page.goto(
                        f"chrome-extension://{ext_id}/permissions.html?origin=http://127.0.0.1/*&host=127.0.0.1",
                        wait_until="domcontentloaded",
                    )
                    assert perm_page.locator("#perm-grant").is_visible()
                    assert perm_page.locator("#perm-host").text_content() == "127.0.0.1"
                    assert not perm_errors, f"Errores en permissions.html: {perm_errors}"
                    perm_page.close()

                    # 1. Prueba principal sobre página normal
                    page = context.new_page()
                    page_errors = []
                    page.on("pageerror", lambda err: page_errors.append(str(err)))
                    test_url = f"http://127.0.0.1:{port}/index.html"
                    page.goto(test_url, wait_until="domcontentloaded")

                    sw.evaluate(
                        """async (targetUrl) => {
                            const tabs = await chrome.tabs.query({ url: targetUrl });
                            await chrome.scripting.executeScript({
                                target: { tabId: tabs[0].id },
                                files: ['starter.js'],
                            });
                        }""",
                        test_url,
                    )

                    page.locator(".wyp-iframe-loader").wait_for(state="hidden", timeout=8000)
                    page.locator(".ed-pnl").wait_for(state="visible", timeout=8000)
                    page.locator(".editor-leftbar").wait_for(state="visible", timeout=8000)
                    assert page.locator(".css-editor-btn").is_visible()
                    assert page.locator(".llimphi-text-edit-btn").count() == 0

                    frame = page.frame_locator("#iframe")
                    frame.locator("#hero").click()
                    time.sleep(0.35)

                    page.locator(".info-btn").click()
                    page.locator(".tokens-a11y-btn").click()
                    time.sleep(0.25)
                    vars_txt = page.locator("#llimphi-info-root-vars").text_content()
                    assert "--brand-primary" in vars_txt, f"Falta variable :root: {vars_txt}"
                    page.locator("#llimphi-wcag-fix-btn").click()
                    time.sleep(0.35)
                    hero_color_after = frame.locator("#hero").evaluate("el => getComputedStyle(el).color")
                    assert hero_color_after != "rgb(148, 163, 184)", f"El color del elemento no cambió: {hero_color_after}"

                    page.locator(".info-btn").click()
                    page.locator("#wyp-crnt-el").click()
                    page.locator(".wyp-contextmenu-type-css").wait_for(state="visible", timeout=5000)
                    page.locator(".wyp-contextmenu-type-css").click()
                    page.locator("#leftAreaEditor").wait_for(state="visible", timeout=5000)
                    page.locator(".wyp-css-close-btn").click()

                    page.locator(".wyp-button-manage").click()
                    page.locator("#vsl-css-vi .source-view").first.wait_for(state="visible", timeout=5000)
                    page.locator(".visual-manager-close").click()

                    page.locator(".wyp-save-btn").click()
                    page.locator(".yellow-alert-bmode").wait_for(state="visible", timeout=5000)
                    page.locator(".llimphi-export-tab", has_text="Tailwind").click()
                    page.locator(".llimphi-export-tab", has_text="Para IA").click()
                    assert page.locator(".yellow-alert-bmode").is_visible()
                    page.locator(".yellow-alert-bmode .cly").click()

                    # 1b. Prueba de arrastre de elementos individuales (sin mover html, body ni contenedor padre)
                    # Seleccionar primero el contenedor padre #card-wrap en su padding superior (fuera de .editor-leftbar)
                    wrap_box = frame.locator("#card-wrap").bounding_box()
                    page.mouse.click(wrap_box["x"] + 200, wrap_box["y"] + 8)
                    time.sleep(0.25)
                    selected_parent_id = page.evaluate("() => window.ypData.get_selected_element?.[0]?.id")
                    assert selected_parent_id == "card-wrap", f"Se esperaba #card-wrap seleccionado, obtuvo {selected_parent_id}"

                    # Ahora arrastrar el hijo #cta directamente (+70, +45) sin que mueva #card-wrap ni <html>
                    cta_box_before = frame.locator("#cta").bounding_box()
                    wrap_box_before = frame.locator("#card-wrap").bounding_box()
                    sx = cta_box_before["x"] + cta_box_before["width"] / 2
                    sy = cta_box_before["y"] + cta_box_before["height"] / 2
                    page.mouse.move(sx, sy)
                    page.mouse.down()
                    page.mouse.move(sx + 70, sy + 45, steps=10)
                    time.sleep(0.15)
                    page.mouse.up()
                    time.sleep(0.25)

                    cta_box_after = frame.locator("#cta").bounding_box()
                    wrap_box_after = frame.locator("#card-wrap").bounding_box()
                    drag_state = page.evaluate("""() => {
                        const doc = document.getElementById('iframe').contentDocument;
                        return {
                            htmlTf: getComputedStyle(doc.documentElement).transform,
                            bodyTf: getComputedStyle(doc.body).transform,
                            wrapTf: getComputedStyle(doc.getElementById('card-wrap')).transform,
                            ctaTf: getComputedStyle(doc.getElementById('cta')).transform,
                        };
                    }""")
                    assert drag_state["htmlTf"] == "none", f"html no debe moverse: {drag_state}"
                    assert drag_state["bodyTf"] == "none", f"body no debe moverse: {drag_state}"
                    assert drag_state["wrapTf"] == "none", f"El contenedor padre no debió moverse: {drag_state}"
                    assert abs(cta_box_after["x"] - (cta_box_before["x"] + 70)) <= 6, (
                        f"#cta no se desplazó en X como debía: before={cta_box_before}, after={cta_box_after}"
                    )
                    assert abs(cta_box_after["y"] - (cta_box_before["y"] + 45)) <= 6, (
                        f"#cta no se desplazó en Y como debía: before={cta_box_before}, after={cta_box_after}"
                    )
                    assert abs(wrap_box_after["x"] - wrap_box_before["x"]) <= 1

                    # Arrastrar #subcopy con Shift bloqueando eje horizontal y modo position top/left
                    page.evaluate("() => window.__llimphiSetDragMode('position')")
                    sub_before = frame.locator("#subcopy").bounding_box()
                    sx2 = sub_before["x"] + sub_before["width"] / 2
                    sy2 = sub_before["y"] + sub_before["height"] / 2
                    page.mouse.move(sx2, sy2)
                    page.mouse.down()
                    page.keyboard.down("Shift")
                    page.mouse.move(sx2 + 60, sy2 + 12, steps=8)
                    time.sleep(0.1)
                    page.mouse.up()
                    page.keyboard.up("Shift")
                    time.sleep(0.25)
                    sub_pos = frame.locator("#subcopy").evaluate(
                        "el => ({ pos: getComputedStyle(el).position, left: parseFloat(getComputedStyle(el).left), top: parseFloat(getComputedStyle(el).top) })"
                    )
                    assert sub_pos["pos"] == "relative", f"Modo posición no aplicó relative: {sub_pos}"
                    assert abs(sub_pos["left"] - 60) <= 6 and abs(sub_pos["top"]) <= 2, f"Shift axis-lock falló: {sub_pos}"
                    page.evaluate("() => window.__llimphiSetDragMode('translate')")

                    # Arrastrar usando el asa explícita .wyp-move-handle en el tooltip tras seleccionar #card-wrap
                    page.mouse.click(wrap_box_after["x"] + 200, wrap_box_after["y"] + 8)
                    time.sleep(0.2)
                    grip_box = frame.locator(".wyp-move-handle").bounding_box()
                    assert grip_box is not None, "Falta .wyp-move-handle en tooltip"
                    gx = grip_box["x"] + grip_box["width"] / 2
                    gy = grip_box["y"] + grip_box["height"] / 2
                    page.mouse.move(gx, gy)
                    page.mouse.down()
                    page.mouse.move(gx + 30, gy + 20, steps=6)
                    time.sleep(0.1)
                    page.mouse.up()
                    time.sleep(0.25)
                    wrap_moved_tf = frame.locator("#card-wrap").evaluate("el => getComputedStyle(el).transform")
                    assert wrap_moved_tf != "none", "El asa de arrastre no movió el contenedor elegido"

                    # Probar cancelación con Escape durante arrastre vivo (no debe alterar el elemento)
                    esc_before = frame.locator("#card-wrap").evaluate("el => getComputedStyle(el).transform")
                    grip_box2 = frame.locator(".wyp-move-handle").bounding_box()
                    if grip_box2:
                        gx2 = grip_box2["x"] + grip_box2["width"] / 2
                        gy2 = grip_box2["y"] + grip_box2["height"] / 2
                        page.mouse.move(gx2, gy2)
                        page.mouse.down()
                        page.mouse.move(gx2 + 50, gy2 + 50, steps=5)
                        time.sleep(0.1)
                        page.keyboard.press("Escape")
                        time.sleep(0.1)
                        page.mouse.up()
                        time.sleep(0.2)
                        esc_after = frame.locator("#card-wrap").evaluate("el => getComputedStyle(el).transform")
                        assert esc_after == esc_before, f"Escape no canceló el arrastre: {esc_before} -> {esc_after}"

                    # Redimensionado desde esquina (.wyp-resize-corner-se)
                    frame.locator("#cta").click()
                    time.sleep(0.2)
                    se_box = frame.locator(".wyp-resize-corner-se").bounding_box()
                    assert se_box is not None, "Falta esquina .wyp-resize-corner-se"
                    cta_sz_before = frame.locator("#cta").bounding_box()
                    rx = se_box["x"] + se_box["width"] / 2
                    ry = se_box["y"] + se_box["height"] / 2
                    page.mouse.move(rx, ry)
                    page.mouse.down()
                    page.mouse.move(rx + 40, ry + 20, steps=6)
                    time.sleep(0.1)
                    page.mouse.up()
                    time.sleep(0.25)
                    cta_sz_after = frame.locator("#cta").bounding_box()
                    assert cta_sz_after["width"] >= cta_sz_before["width"] + 30, f"Resize SE no agrandó ancho: {cta_sz_before} -> {cta_sz_after}"
                    assert cta_sz_after["height"] >= cta_sz_before["height"] + 12, f"Resize SE no agrandó alto: {cta_sz_before} -> {cta_sz_after}"

                    assert not page_errors, f"Errores JS detectados en interfaz original: {page_errors}"
                    page.close()

                    # 2. Prueba velocidad con subrecurso lento (8s) -> debe abrir en <3s sin quedarse en 35%
                    slow_page = context.new_page()
                    slow_url = f"http://127.0.0.1:{port}/slow.html"
                    slow_page.goto(slow_url, wait_until="domcontentloaded")
                    t0 = time.monotonic()
                    sw.evaluate(
                        """async (targetUrl) => {
                            const tabs = await chrome.tabs.query({ url: targetUrl });
                            await chrome.scripting.executeScript({
                                target: { tabId: tabs[0].id },
                                files: ['starter.js'],
                            });
                        }""",
                        slow_url,
                    )
                    slow_page.locator(".wyp-iframe-loader").wait_for(state="hidden", timeout=4000)
                    elapsed_slow = time.monotonic() - t0
                    assert elapsed_slow < 3.5, f"Tardó demasiado en cargar página lenta: {elapsed_slow:.2f}s"
                    slow_page.close()

                    # 3. Prueba fallback snapshot en sitio con X-Frame-Options: DENY -> interfaz original en <3.5s
                    blocked_page = context.new_page()
                    blocked_errors = []
                    blocked_page.on("pageerror", lambda err: blocked_errors.append(str(err)))
                    blocked_url = f"http://127.0.0.1:{port}/blocked.html"
                    blocked_page.goto(blocked_url, wait_until="domcontentloaded")
                    t1 = time.monotonic()
                    sw.evaluate(
                        """async (targetUrl) => {
                            const tabs = await chrome.tabs.query({ url: targetUrl });
                            await chrome.scripting.executeScript({
                                target: { tabId: tabs[0].id },
                                files: ['starter.js'],
                            });
                        }""",
                        blocked_url,
                    )
                    blocked_page.locator(".wyp-iframe-loader").wait_for(state="hidden", timeout=5000)
                    elapsed_blocked = time.monotonic() - t1
                    assert elapsed_blocked < 4.5, f"Fallback tardó demasiado: {elapsed_blocked:.2f}s"
                    blocked_frame = blocked_page.frame_locator("#iframe")
                    blocked_frame.locator("#hero").click()
                    time.sleep(0.25)
                    assert blocked_page.locator("#wyp-crnt-el").text_content().strip() != "Ningún elemento seleccionado"
                    assert not blocked_errors, f"Errores JS en fallback X-Frame-Options: {blocked_errors}"
                    blocked_page.close()

                    print(f"E2E_PLAYWRIGHT_PASS: Carga rápida ({elapsed_slow:.2f}s lenta / {elapsed_blocked:.2f}s DENY) + Interfaz original verificados en Chromium.")
                finally:
                    context.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
