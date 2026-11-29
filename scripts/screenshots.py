"""Screenshots of the built site at phone, tablet and laptop width (for the responsive check).

Usage:   python3 scripts/screenshots.py [output_dir]      (default /tmp/shots)
Needs:   python3 + playwright + a Chromium/Chrome (pip install playwright; playwright install chromium)
It builds the site into a temp folder, serves it locally and saves one PNG per page and width.
It also prints any horizontal overflow (a page wider than the screen) and any JavaScript error.
"""
import http.server, os, shutil, subprocess, sys, tempfile, threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/shots")
WIDTHS = {"phone": (360, 740), "tablet": (768, 1024), "laptop": (1280, 800)}
PAGES = ["index.html", "prices.html", "work.html", "visit.html", "privacy.html", "404.html"]

site = Path(tempfile.mkdtemp(prefix="shots-site-"))
subprocess.run(["node", "build.mjs"], cwd=ROOT, env={**os.environ, "OUT_DIR": str(site)}, check=True)
for folder in ("js", "assets"):
    shutil.copytree(ROOT / folder, site / folder)
shutil.copy(ROOT / "css" / "main.css", site / "css" / "main.css")   # css/theme.css is already there
OUT.mkdir(parents=True, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=str(site), **k)
    def log_message(self, *a): pass

server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{server.server_address[1]}/"

from playwright.sync_api import sync_playwright
problems = 0
with sync_playwright() as p:
    browser = p.chromium.launch()
    for label, (w, h) in WIDTHS.items():
        page = browser.new_page(viewport={"width": w, "height": h})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for name in PAGES:
            page.goto(base + name, wait_until="load")
            page.wait_for_timeout(300)
            overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            if overflow > 0:
                problems += 1
                print(f"OVERFLOW {label} {name}: page is {overflow}px wider than the screen")
            page.screenshot(path=str(OUT / f"{label}-{name.replace('.html', '')}.png"), full_page=True)
        for e in errors:
            problems += 1
            print(f"JS ERROR {label}: {e}")
        page.close()
    browser.close()
server.shutdown()
print(f"Screenshots in {OUT} ({len(WIDTHS) * len(PAGES)} files). Problems: {problems}")
sys.exit(1 if problems else 0)
