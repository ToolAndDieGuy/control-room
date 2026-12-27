"""Pictures of the gallery, for looking at while building: python3 shoot.py [group ...] [--phone] [--light] [--open]

Needs the test Home Assistant from prepare.sh. Reloads Control Room first, so the pages run the files as they are now.
"""

from __future__ import annotations

import asyncio
import sys

import gallery
from harness import BASE, WORK, home, http, ws


async def main() -> None:
    groups = [a for a in sys.argv[1:] if not a.startswith("--")] or list(gallery.GROUPS)
    phone, light = "--phone" in sys.argv, "--light" in sys.argv
    async with home(390 if phone else 1240, 1000, "light" if light else "dark") as (page, errors, token):
        entry = next(e for e in http("GET", "/api/config/config_entries/entry", token=token) if e["domain"] == "control_room")
        http("POST", f"/api/config/config_entries/entry/{entry['entry_id']}/reload", {}, token)
        await page.goto(BASE + "/profile/general")
        await ws(page, {"type": "lovelace/dashboards/create", "url_path": "gallery-page", "title": "Gallery", "mode": "storage", "require_admin": False, "show_in_sidebar": False})
        done = await ws(page, {"type": "lovelace/config/save", "url_path": "gallery-page", "config": gallery.dashboard()})
        if not done["ok"]:
            print(done)
        for group in groups:
            await page.goto(f"{BASE}/gallery-page/{group}?kiosk")
            await page.wait_for_timeout(4500)
            height = await page.evaluate(
                """() => { const f = (r) => { for (const e of r.querySelectorAll('*')) { if (e.localName === 'hui-sections-view') return e; const x = e.shadowRoot && f(e.shadowRoot); if (x) return x; } };
                  return Math.ceil(f(document).getBoundingClientRect().height); }"""
            )
            await page.set_viewport_size({"width": 390 if phone else 1240, "height": min(max(700, height + 110), 6000)})
            await page.wait_for_timeout(2500)
            name = f"{WORK}/shots/gallery-{group}{'-phone' if phone else ''}{'-light' if light else ''}.png"
            await page.screenshot(path=name)
            print(name, height)
        for error in dict.fromkeys(errors):
            print("ERR", error[:400])


asyncio.run(main())
