"""What the end-to-end scripts share: a throwaway Home Assistant, set up and seeded, and Chrome driving it."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import json
import os
from pathlib import Path
import time
import urllib.parse
import urllib.request

import fixture
from playwright.async_api import Page, async_playwright

WORK = Path(os.environ.get("CR_E2E_WORK", "/tmp/control-room-e2e"))
TOKENS = WORK / "tokens.json"
BASE = "http://127.0.0.1:8123"
CID = BASE + "/"
CHECKS: list[tuple[bool, str]] = []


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
    with urllib.request.urlopen(req, timeout=120) as resp:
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


async def seed(page: Page, access: str) -> None:
    """The dashboard, its card packs, the put-away label and the integration, as on a home that has used it a while."""

    async def must(msg: dict, what: str) -> dict:
        r = await ws(page, msg)
        check(r["ok"], what if r["ok"] else f"{what}: {r.get('error')}")
        return r.get("result")

    http("POST", "/api/config/config_entries/flow", {"handler": "cr_test_devices", "show_advanced_options": False}, access)
    http("POST", "/api/config/config_entries/flow", {"handler": "cr_test_home", "show_advanced_options": False}, access)
    http("POST", "/api/services/cr_test_home/seed", {}, access)
    dash = {"url_path": "control-room", "title": "Control Room", "icon": "mdi:monitor-dashboard", "mode": "storage"}
    await must({"type": "lovelace/dashboards/create", **dash, "require_admin": False, "show_in_sidebar": True}, "dashboard created")
    await must({"type": "lovelace/config/save", "url_path": "control-room", "config": fixture.dashboard()}, "dashboard saved")
    for url in ("/local/community/fake-pack/fake-pack.js", "/local/community/lovelace-mushroom/mushroom.js"):
        await must({"type": "lovelace/resources/create", "res_type": "module", "url": url}, f"resource {url}")
    labels = await must({"type": "config/label_registry/list"}, "labels")
    if not any(label["label_id"] == "parked" for label in labels):  # the test house may have made it
        await must({"type": "config/label_registry/create", "name": "Parked", "icon": "mdi:sleep"}, "label Parked")
    await must(
        {"type": "config/entity_registry/update", "entity_id": "switch.christmas_lights", "labels": ["parked"]}, "Christmas lights put away"
    )
    flow = http("POST", "/api/config/config_entries/flow", {"handler": "control_room", "show_advanced_options": False}, access)
    done = http("POST", f"/api/config/config_entries/flow/{flow['flow_id']}", {"dashboard": "control-room"}, access)
    check(done.get("type") == "create_entry", "Control Room added")
    for _ in range(60):  # the entry is set up after the flow answers
        with urllib.request.urlopen(BASE + "/api/control_room/loader.js", timeout=10) as resp:
            if b"runtime.boot" in resp.read():
                break
        await asyncio.sleep(0.5)
    await must({"type": "control_room/maintenance/baseline", "action": "accept"}, "everything so far reviewed")
    http("POST", "/api/services/cr_test_devices/arrive", {}, access)
    await must(
        {"type": "config/entity_registry/update", "entity_id": "sensor.old_name", "new_entity_id": "sensor.new_name"}, "an entity renamed"
    )
    await asyncio.sleep(1)
    report = await must({"type": "control_room/maintenance/report", "refresh": True, "templates": True}, "first check")
    counts = report["counts"]
    wanted = {"missing": 2, "renamed": 1, "new_devices": 26, "parked_to_hide": 1, "template_errors": 0}
    check(all(counts[k] == v for k, v in wanted.items()), f"the check finds what was planted ({ {k: counts[k] for k in wanted} })")


def login() -> dict:
    if TOKENS.exists():
        tokens = json.loads(TOKENS.read_text())
        fresh = http(
            "POST", "/auth/token", {"grant_type": "refresh_token", "refresh_token": tokens["refresh_token"], "client_id": CID}, form=True
        )
        return {**tokens, **fresh, "new": False}
    tokens = onboard()
    TOKENS.write_text(json.dumps(tokens))
    return {**tokens, "new": True}


@asynccontextmanager
async def home(width: int = 1440, height: int = 1000, scheme: str = "dark", scale: int = 1):
    """(page, errors, access token): a signed-in Chrome page on the test Home Assistant, seeded the first time."""
    tokens = login()
    stored = {
        "access_token": tokens["access_token"],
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
        context = await browser.new_context(viewport={"width": width, "height": height}, color_scheme=scheme, device_scale_factor=scale)
        await context.add_init_script(f"window.localStorage.setItem('hassTokens', JSON.stringify({json.dumps(stored)}));")
        page = await context.new_page()
        page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e.message} | {(e.stack or '')[:700]}"))
        if tokens["new"]:
            await page.goto(BASE + "/profile/general")
            await page.wait_for_function(
                "() => document.querySelector('home-assistant')?.hass?.config?.state === 'RUNNING'", timeout=120000
            )
            await seed(page, tokens["access_token"])
        yield page, errors, tokens["access_token"]
        await browser.close()


async def board(page: Page, query: str = "") -> None:
    """Open the Board and wait for its first real cards."""
    await page.goto(f"{BASE}/control-room-center/board{query}")
    await page.locator("cr-board-canvas, cr-board-todo").first.wait_for(timeout=40000)
    await page.wait_for_timeout(3500)
