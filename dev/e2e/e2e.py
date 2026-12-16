#!/usr/bin/env python3
"""End-to-end: Control Room on a real Home Assistant, driven in Chrome. Run after prepare.sh.

    python3 dev/e2e/e2e.py <output dir for screenshots>

Onboards the throwaway Home Assistant, seeds a Control Room-style dashboard (parked tile, renamed entity, missing
entity, templates, a fake card pack and Mushroom), adds the integration, then checks every page of the Center, the
maintenance fixes (parked sync, renames, backups), the organizer's edits, card previews with the panel opened first,
and the library cards on the dashboard itself. Exits 1 if any check fails or the page logs a Control Room error.
"""

from __future__ import annotations

import asyncio
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from playwright.async_api import Page, async_playwright

BASE = "http://127.0.0.1:8123"
CID = BASE + "/"
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/cr-e2e")
OUT.mkdir(parents=True, exist_ok=True)
CHECKS: list[tuple[bool, str]] = []

DASHBOARD = {
    "title": "Control Room",
    "views": [
        {
            "title": "Overview",
            "path": "overview",
            "type": "sections",
            "max_columns": 3,
            "sections": [
                {
                    "type": "grid",
                    "cards": [
                        {"type": "heading", "heading": "Status"},
                        {"type": "custom:cr-maintenance-card"},
                        {"type": "tile", "entity": "sensor.power_main", "grid_options": {"columns": 6}},
                        {"type": "tile", "entity": "input_boolean.christmas_tree", "grid_options": {"columns": 6}},
                        {"type": "tile", "entity": "sensor.temp_old", "grid_options": {"columns": 6}},
                        {
                            "type": "custom:cr-level-frame",
                            "level_template": "{{ 1 if states('sensor.power_main') | int(0) > 100 else 0 }}",
                            "card": {
                                "type": "custom:mushroom-template-card",
                                "primary": "Power",
                                "secondary": "{{ states('sensor.power_main') }} W",
                                "icon": "mdi:flash",
                            },
                            "grid_options": {"columns": 6},
                        },
                    ],
                },
                {
                    "type": "grid",
                    "cards": [
                        {"type": "heading", "heading": "Libraries and packs"},
                        {
                            "type": "custom:my-hello-card",
                            "entity": "sensor.power_main",
                            "template": "{{ states('sensor.guest_status') }}",
                            "grid_options": {"columns": 6},
                        },
                        {"type": "custom:fake-pack-card", "grid_options": {"columns": 6}},
                        {
                            "type": "markdown",
                            "content": "Guest {{ states('sensor.' ~ 'guest' ~ '_status') }}; gone {{ states('sensor.removed_thing') }}; {{ (states('sensor.temp_old') | float) }} F",
                        },
                    ],
                },
            ],
        },
        {
            "title": "Power",
            "path": "power",
            "type": "sections",
            "sections": [
                {
                    "type": "grid",
                    "cards": [
                        {
                            "type": "tile",
                            "entity": "input_boolean.winix_fan",
                            "visibility": [
                                {"condition": "state", "entity": "input_boolean.winix_fan", "state_not": ["unavailable", "unknown"]}
                            ],
                        },
                        {"type": "tile", "entity": "sensor.power_main"},
                    ],
                }
            ],
        },
        {
            "title": "Generator",
            "path": "generator",
            "subview": True,
            "back_path": "/control-room/power",
            "type": "sections",
            "sections": [
                {
                    "type": "grid",
                    "cards": [
                        {
                            "type": "markdown",
                            "content": "{{ states | selectattr('state', 'eq', 'unavailable') | list | count }} unavailable",
                        }
                    ],
                }
            ],
        },
    ],
}


def check(ok: bool, what: str) -> bool:
    CHECKS.append((bool(ok), what))
    print(("  ok    " if ok else "  FAIL  ") + what, flush=True)
    return bool(ok)


def http(method: str, path: str, body: dict | None = None, token: str | None = None, form: bool = False) -> dict:
    data = None
    headers = {}
    if body is not None:
        if form:
            data = urllib.parse.urlencode(body).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=30) as resp:
        text = resp.read().decode()
    return json.loads(text) if text else {}


def onboard() -> dict:
    user = http(
        "POST",
        "/api/onboarding/users",
        {"client_id": CID, "name": "Test Owner", "username": "owner", "password": "control-room-e2e", "language": "en"},
    )
    tokens = http("POST", "/auth/token", {"grant_type": "authorization_code", "code": user["auth_code"], "client_id": CID}, form=True)
    for step, body in (("core_config", {}), ("analytics", {}), ("integration", {"client_id": CID, "redirect_uri": CID})):
        http("POST", f"/api/onboarding/{step}", body, tokens["access_token"])
    return tokens


async def ws(page: Page, msg: dict) -> dict:
    return await page.evaluate(
        """async (msg) => {
          const el = document.querySelector('home-assistant');
          for (let i = 0; i < 150 && !el?.hass?.connection; i++) await new Promise((r) => setTimeout(r, 100));
          try { return { ok: true, result: await el.hass.callWS(msg) }; } catch (e) { return { ok: false, error: e }; }
        }""",
        msg,
    )


async def text(page: Page, selector: str) -> str:
    """Visible text of an element including its shadow roots (inner_text stops at a shadow host)."""
    return await page.locator(selector).first.evaluate(
        """(el) => { const walk = (n) => { let t = '';
             if (n.shadowRoot) t += walk(n.shadowRoot);
             for (const c of n.childNodes) t += c.nodeType === 3 ? c.textContent : (c.nodeType === 1 ? walk(c) : '');
             return t; };
           return walk(el).replace(/\\s+/g, ' '); }"""
    )


async def shot(page: Page, name: str) -> None:
    await page.screenshot(path=str(OUT / f"{name}.png"), full_page=False)


async def tab(page: Page, label: str, ready: str) -> None:
    await page.locator("control-room-panel nav button", has_text=label).click()
    await page.locator(ready).first.wait_for(timeout=20000)
    await page.wait_for_timeout(600)


async def confirm(page: Page, hold: bool = False) -> None:
    button = page.locator("cr-confirm-dialog button.confirm")
    await button.wait_for(timeout=15000)
    if hold:
        await button.hover()
        await page.mouse.down()
        await page.wait_for_timeout(1200)
        await page.mouse.up()
    else:
        await button.click()


async def dashboard(page: Page) -> dict:
    res = await ws(page, {"type": "lovelace/config", "url_path": "control-room"})
    return res["result"]


async def main() -> int:
    tokens = onboard()
    access = tokens["access_token"]
    stored = {
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": 1800,
        "hassUrl": BASE,
        "clientId": CID,
        "expires": int(time.time() * 1000) + 1800 * 1000,
        "refresh_token": tokens["refresh_token"],
    }
    errors: list[str] = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        context = await browser.new_context(viewport={"width": 1400, "height": 1000}, color_scheme="light")
        await context.add_init_script(f"window.localStorage.setItem('hassTokens', JSON.stringify({json.dumps(stored)}));")
        page = await context.new_page()
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e.message} | {(e.stack or '')[:700]}"))

        print("== seeding Home Assistant", flush=True)
        await page.goto(BASE + "/profile/general")
        await page.wait_for_function("() => document.querySelector('home-assistant')?.hass?.config?.state === 'RUNNING'", timeout=120000)
        for name in ("Christmas tree", "Winix fan"):
            r = await ws(page, {"type": "input_boolean/create", "name": name})
            check(r["ok"], f"helper {name} created")
        r = await ws(
            page,
            {
                "type": "lovelace/dashboards/create",
                "url_path": "control-room",
                "title": "Control Room",
                "icon": "mdi:monitor-dashboard",
                "mode": "storage",
                "require_admin": False,
                "show_in_sidebar": True,
            },
        )
        check(r["ok"], "storage dashboard /control-room created")
        r = await ws(page, {"type": "lovelace/config/save", "url_path": "control-room", "config": DASHBOARD})
        check(r["ok"], "dashboard config saved")
        for url in ("/local/community/fake-pack/fake-pack.js", "/local/community/lovelace-mushroom/mushroom.js"):
            r = await ws(page, {"type": "lovelace/resources/create", "res_type": "module", "url": url})
            check(r["ok"], f"resource {url}")
        r = await ws(page, {"type": "config/label_registry/create", "name": "Parked", "icon": "mdi:sleep"})
        check(r["ok"] and r["result"]["label_id"] == "parked", "label Parked created")
        r = await ws(page, {"type": "config/entity_registry/update", "entity_id": "input_boolean.christmas_tree", "labels": ["parked"]})
        check(r["ok"], "christmas tree parked")
        flow = http("POST", "/api/config/config_entries/flow", {"handler": "control_room", "show_advanced_options": False}, access)
        check(flow.get("type") == "form" and flow.get("step_id") == "user", "config flow asks for the dashboard")
        done = http("POST", f"/api/config/config_entries/flow/{flow['flow_id']}", {"dashboard": "control-room"}, access)
        check(done.get("type") == "create_entry", "Control Room added")
        for _ in range(60):  # the entry is set up after the flow answers
            with urllib.request.urlopen(BASE + "/control_room/loader.js", timeout=10) as resp:
                if b"runtime.boot" in resp.read():
                    break
            await asyncio.sleep(0.5)

        print("== the Center, opened first in a fresh page", flush=True)
        await page.goto(BASE + "/control-room-center")
        await page.locator("cr-page-overview .stat").first.wait_for(timeout=30000)
        try:
            await page.locator("cr-page-overview", has_text="3 views").wait_for(timeout=15000)
        except Exception:  # noqa: BLE001 - reported by the checks below
            pass
        await page.wait_for_timeout(1000)
        overview_text = await text(page, "cr-page-overview")
        check("Managing /control-room" in overview_text, "overview names the managed dashboard")
        check("3 views" in overview_text, "overview counts 3 views")
        loaded = await page.evaluate("() => window.__controlRoom?.inspect().modules.map((m) => `${m.id}:${m.state}`)")
        check(
            loaded and "library:core:running" in loaded and "library:my-cards:running" in loaded,
            f"runtime has both libraries running ({loaded})",
        )
        check(all(not m.endswith(":failed") for m in loaded or []), "no module failed")
        await shot(page, "01-overview")

        print("== maintenance", flush=True)
        await tab(page, "Maintenance", "cr-page-maintenance h1")
        r = await ws(page, {"type": "control_room/maintenance/report", "refresh": True, "templates": True})
        counts = r["result"]["counts"]
        check(
            counts["parked_to_hide"] == 1 and counts["parked_to_show"] == 1,
            f"parked: 1 to hide, 1 to show ({counts['parked_to_hide']}/{counts['parked_to_show']})",
        )
        check(counts["missing"] == 1 and r["result"]["missing"][0]["entity_id"] == "sensor.removed_thing", "missing: sensor.removed_thing")
        tpl = r["result"]["templates"]
        check(tpl["total"] == 5 and tpl["rendered"] == 5, f"5 templates rendered ({tpl['rendered']}/{tpl['total']})")
        check(any(b["path"].startswith("views.2.") for b in tpl["broad"]), "the scan-all-states template is flagged")
        check(r["result"]["counts"]["refs"] >= 6, f"references include the template-built id ({r['result']['counts']['refs']})")
        sensor = await page.evaluate("() => document.querySelector('home-assistant').hass.states['sensor.control_room_maintenance']")
        check(
            sensor and sensor["state"] == str(counts["drift"]),
            f"sensor.control_room_maintenance = drift ({sensor and sensor['state']} vs {counts['drift']})",
        )
        await page.wait_for_timeout(800)
        await shot(page, "02-maintenance")
        await page.locator("cr-page-maintenance #parked summary button", has_text="Sync").click()
        await confirm(page)
        await page.wait_for_timeout(2500)
        cfg = await dashboard(page)
        tree_card = cfg["views"][0]["sections"][0]["cards"][3]
        winix = cfg["views"][1]["sections"][0]["cards"][0]
        check(
            any(c.get("entity") == "input_boolean.christmas_tree" and c.get("state_not") for c in tree_card.get("visibility", [])),
            "sync added the parked condition to the christmas tree tile",
        )
        check("visibility" not in winix, "sync removed the condition from the unparked winix tile")
        backups = (await ws(page, {"type": "control_room/backups/list"}))["result"]
        check(len(backups) == 1 and "sync parked" in backups[0]["reason"], "one backup taken before the sync")

        r = await ws(page, {"type": "config/entity_registry/update", "entity_id": "sensor.temp_old", "new_entity_id": "sensor.temp_new"})
        check(r["ok"], "renamed sensor.temp_old -> sensor.temp_new in Home Assistant")
        await page.wait_for_timeout(800)
        await page.locator("cr-page-maintenance button", has_text="Scan now").click()
        await page.locator("cr-page-maintenance #renamed summary button", has_text="Apply all").wait_for(timeout=20000)
        await page.locator("cr-page-maintenance #renamed summary button", has_text="Apply all").click()
        await confirm(page)
        await page.wait_for_timeout(2500)
        cfg = await dashboard(page)
        cfg_text = json.dumps(cfg)
        check(
            "sensor.temp_old" not in cfg_text and cfg_text.count("sensor.temp_new") == 2,
            "renames rewritten in the tile and inside the template",
        )
        r = await ws(page, {"type": "control_room/maintenance/report"})
        check(r["result"]["counts"]["renamed"] == 0 and r["result"]["counts"]["parked_to_hide"] == 0, "report clean after the fixes")
        await page.locator("cr-page-maintenance button", has_text="Accept current state").click()
        await confirm(page)
        await page.wait_for_timeout(1500)
        r = await ws(page, {"type": "control_room/maintenance/report"})
        check(r["result"]["baseline"] is not None, "baseline accepted")
        await shot(page, "03-maintenance-after")

        print("== organizer", flush=True)
        await tab(page, "Organizer", "cr-page-organizer h1")
        await page.locator("cr-page-organizer input[type=search]").fill("power_main")
        await page.locator("cr-page-organizer .link-btn.mono").first.wait_for(timeout=10000)
        hits = await page.locator("cr-page-organizer .link-btn.mono").count()
        check(hits >= 4, f"search finds power_main in {hits} places")
        await shot(page, "04-organizer-search")
        await page.locator("cr-page-organizer button", has_text="Clear").click()
        first_power = cfg["views"][1]["sections"][0]["cards"][0]["entity"]
        rows = page.locator("cr-page-organizer tr[data-path^='views.1.sections.0.cards.']")
        await page.locator("cr-page-organizer .cols .link-btn", has_text="Power").click()
        await rows.first.wait_for(timeout=10000)
        await rows.first.locator("button[title='Move down']").click()
        await page.wait_for_timeout(2000)
        cfg = await dashboard(page)
        check(cfg["views"][1]["sections"][0]["cards"][1]["entity"] == first_power, "move down reordered the Power view's cards")
        await shot(page, "05-organizer")

        print("== cards & packs (panel loaded first: card helpers and packs come from the Center)", flush=True)
        await tab(page, "Cards & packs", "cr-page-libraries h1")
        await page.wait_for_timeout(1500)
        lib_text = await text(page, "cr-page-libraries")
        check("Control Room Core" in lib_text and "My cards" in lib_text, "both libraries listed")
        check("fake-pack" in lib_text and "Mushroom" in lib_text, "both card packs found from the resources")
        await page.locator("cr-page-libraries button", has_text="Load packs into this page").click()
        await page.wait_for_timeout(3000)
        fake_row = page.locator("cr-page-libraries tr", has_text="fake-pack").first
        fake_cards = (await fake_row.locator("td").nth(3).inner_text()).strip()
        check(fake_cards == "1", f"the fake pack claims its card by its folder name ({fake_cards} card)")
        for card_type, inside in (
            ("tile", "hui-tile-card"),
            ("custom:fake-pack-card", "fake-pack-card"),
            ("custom:mushroom-template-card", "mushroom-template-card"),
            ("custom:cr-maintenance-card", "cr-maintenance-card"),
        ):
            tile = page.locator("cr-page-libraries .tile", has=page.locator(f"text='{card_type}'"))
            if not await tile.count():
                check(False, f"gallery lists {card_type}")
                continue
            await tile.first.locator("button", has_text="Preview").click()
            stage = page.locator(f"cr-page-libraries .stage {inside}")
            try:
                await stage.first.wait_for(timeout=20000)
                check(True, f"preview renders {card_type}")
            except Exception as err:  # noqa: BLE001
                err_text = await text(page, "cr-page-libraries .modal")
                check(False, f"preview renders {card_type}: {err_text[:200]} {err}")
            if card_type.endswith("mushroom-template-card"):
                await shot(page, "06-preview-mushroom")
            await page.locator("cr-page-libraries .modal button", has_text="Close").click()
        await shot(page, "07-cards-and-packs")

        print("== settings and diagnostics", flush=True)
        await tab(page, "Settings", "cr-page-settings h1")
        slow = page.locator("cr-page-settings input[type=number]").first
        await slow.fill("150")
        await slow.dispatch_event("change")
        await page.locator("cr-page-settings button", has_text="Save").click()
        await page.wait_for_timeout(1200)
        r = await ws(page, {"type": "control_room/settings/get"})
        check(r["result"]["slow_template_ms"] == 150, "settings saved through the integration")
        await shot(page, "08-settings")
        await tab(page, "Diagnostics", "cr-page-diagnostics h1")
        await page.wait_for_timeout(2500)
        diag = await text(page, "cr-page-diagnostics")
        check("contracts met" in diag, "coordinator health: contracts met")
        check("library:my-cards" in diag and "page:maintenance" in diag, "modules table lists libraries and pages")
        check(
            "dashboard.save" in diag or "maintenance.syncParked" in diag or "backups.create" in diag,
            "traffic shows the coordinator routing",
        )
        await shot(page, "09-diagnostics")

        print("== the dashboard itself", flush=True)
        await page.goto(BASE + "/control-room/overview")
        await page.locator("cr-maintenance-card ha-card").wait_for(timeout=30000)
        await page.wait_for_timeout(3000)
        check(await page.locator("hui-error-card").count() == 0, "no error cards on the dashboard")
        frame = page.locator("cr-level-frame .frame")
        check(await frame.get_attribute("data-level") == "advisory", "cr-level-frame shows advisory from its template")
        check(await page.locator("cr-level-frame mushroom-template-card").count() == 1, "cr-level-frame holds the Mushroom card")
        hello = await text(page, "my-hello-card")
        check("running" in hello, f"my-hello-card follows its live template ({hello.strip()[:60]!r})")
        check("Fake pack card" in await text(page, "fake-pack-card"), "the pack's card renders")
        card_text = await text(page, "cr-maintenance-card")
        check("Dashboard self-check" in card_text, f"maintenance card renders ({card_text.strip()[:80]!r})")
        await shot(page, "10-dashboard")
        christmas = page.locator("hui-tile-card", has_text="Christmas tree")
        check(await christmas.count() == 1, "parked tile still shows while its entity is available")

        mine = [e for e in errors if any(k in e.lower() for k in ("control-room", "control_room", "cr-", "coordinator", "library"))]
        print("\n== console errors", flush=True)
        for e in errors:
            print("  " + e[:300])
        check(not mine, f"no Control Room errors in the console ({len(mine)})")
        await browser.close()
    failed = [w for ok, w in CHECKS if not ok]
    print(f"\n{len(CHECKS) - len(failed)}/{len(CHECKS)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
