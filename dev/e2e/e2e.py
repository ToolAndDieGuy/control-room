#!/usr/bin/env python3
"""End to end: Control Room on a real Home Assistant, driven in Chrome. Run after prepare.sh.

    python3 dev/e2e/e2e.py

Does every job a person does on the Board, on a dashboard the size of a real one (fixture.py), counting the clicks it
takes; checks after each that the saved dashboard is exactly what it should be, and that undo puts it back; that
nothing on the canvas can switch a device; that no page overflows, hides its controls or shows a config path at phone,
desktop and ultrawide widths; and that the library cards still work on the dashboard itself. What the dashboard pack's cards do is in pack.py.
"""

from __future__ import annotations

import asyncio
import json
import sys

from fixture import GONE
from harness import BASE, CHECKS, WORK, board, check, confirm, dashboard, home, http, text, ws

PAGE = "cr-page-board"
SIDE = f"{PAGE} .side"


class Clicks:
    """Clicks things and counts."""

    def __init__(self, page) -> None:
        self.page = page
        self.count = 0

    async def on(self, selector: str, has: str | None = None, nth: int = 0) -> None:
        self.count += 1
        target = self.page.locator(selector, has_text=has) if has else self.page.locator(selector)
        await target.nth(nth).click(timeout=15000)
        await self.page.wait_for_timeout(500)


async def settled(page) -> None:
    """Wait until the Board isn't saving."""
    await page.wait_for_function(
        "() => { const f = (r) => { for (const e of r.querySelectorAll('*')) { if (e.localName === 'cr-page-board') return e; const x = e.shadowRoot && f(e.shadowRoot); if (x) return x; } }; const b = f(document); return b && !b.working && b.config; }",
        timeout=30000,
    )
    await page.wait_for_timeout(700)


async def undo_toast(page) -> None:
    await page.locator("ha-toast, notification-manager").locator("button, ha-button", has_text="Undo").first.click(timeout=8000)
    await settled(page)


def section(cfg: dict, view: str, i: int) -> list[dict]:
    return next(v for v in cfg["views"] if v["path"] == view)["sections"][i]["cards"]


async def switched(access: str) -> str:
    """The state of every test switch: changes if anything on the canvas ever operates one."""
    states = http("GET", "/api/states", None, access)
    return json.dumps({s["entity_id"]: [s["state"], s["last_changed"]] for s in states if s["entity_id"].startswith("switch.test_plug")})


async def looking(page, access) -> None:
    print("== looking at the board", flush=True)
    before = await switched(access)
    await board(page, "?view=homestead")
    cfg = await dashboard(page)
    want = sum(len(s["cards"]) for s in next(v for v in cfg["views"] if v["path"] == "homestead")["sections"])
    drawn = await page.locator("cr-board-canvas .slot.card").count()
    check(drawn == want, f"every card of the view is on the canvas ({drawn}/{want})")
    check(await page.locator("cr-board-canvas hui-tile-card").count() >= 10, "they're Home Assistant's real cards")
    check(await page.locator("cr-board-canvas .fix").count() == 3, "the three cards with a gone entity carry a Fix badge")
    ghost = page.locator("cr-board-canvas .slot.ghost")
    check(
        await ghost.count() == 1 and "Hidden right now" in await ghost.first.inner_text(),
        "a card hidden by its rule is drawn faint, with the reason",
    )
    door = page.locator("cr-board-canvas .slot", has=page.locator("hui-tile-card", has_text="Coop door"))
    await door.locator(".cover").click()
    await page.wait_for_timeout(500)
    box = await door.bounding_box()
    await page.mouse.click(box["x"] + 26, box["y"] + 28)  # where the tile's own on/off icon is
    await page.keyboard.press("Enter")
    await page.wait_for_timeout(800)
    check(await switched(access) == before, "clicking a tile, its icon and pressing Enter on it switch nothing")
    await page.keyboard.press("Escape")


async def fixing(page) -> None:
    print("== fixing what's broken", flush=True)
    start = await dashboard(page)
    await board(page)
    c = Clicks(page)
    item = f"{PAGE} [data-item='gone:{GONE[0]}']"
    await c.on(f"{item} button", "Replace in 2 places")
    likely = await text(page, "cr-board-replace")
    check("Brooder climate air temperature" in likely, "the likeliest replacement is offered first")
    await c.on("cr-board-replace .choice")
    await c.on("cr-board-replace .foot button", "Replace in 2 places")
    await settled(page)
    cfg = await dashboard(page)
    check(GONE[0] not in json.dumps(cfg), f"a gone entity is replaced everywhere, in {c.count} clicks")
    check(json.dumps(cfg).count("sensor.brooder_climate_air_temperature") == 2, "in both places")
    check(c.count <= 4, "that's 4 clicks or fewer")
    await undo_toast(page)
    check(await dashboard(page) == start, "Undo puts the dashboard back exactly")

    c = Clicks(page)
    await c.on(f"{PAGE} [data-item='gone:{GONE[1]}'] button", "Remove from the dashboard")
    listed = await text(page, "cr-confirm-dialog")
    check("Homestead › Brooder" in listed and "Upkeep" in listed and "views." not in listed, "removing says in words what goes")
    await confirm(page)
    await settled(page)
    cfg = await dashboard(page)
    check(GONE[1] not in json.dumps(cfg), "a gone entity is removed: its tile and its row")
    check(len(section(cfg, "upkeep", 1)) == len(section(start, "upkeep", 1)), "the list it was a row of stays")

    await page.locator(f"{PAGE} [data-item^='renamed:'] button", has_text="Update 1 place").click()
    await settled(page)
    cfg = await dashboard(page)
    check("sensor.new_name" in json.dumps(cfg) and "sensor.old_name" not in json.dumps(cfg), "a renamed entity is updated")
    await page.locator(f"{PAGE} [data-item='park:hide'] button", has_text="Hide 1 tile").click()
    await settled(page)
    lights = section(await dashboard(page), "homestead", 1)[-1]
    check(lights.get("visibility", [{}])[0].get("state_not") == ["unavailable", "unknown"], "the put-away tile hides while it's offline")

    await page.locator(f"{PAGE} [data-item^='gone:'] button", has_text="Replace").first.wait_for(timeout=10000)
    await page.locator(f"{PAGE} [data-item='background'] button", has_text="Dismiss all 23").click()
    await settled(page)
    r = (await ws(page, {"type": "control_room/maintenance/report"}))["result"]
    check(r["counts"]["new_devices"] == 3, "23 background entries dismissed at once, the three real devices stay")


async def adding(page) -> None:
    print("== putting a new device on the dashboard", flush=True)
    await board(page, "?view=power")
    c = Clicks(page)
    item = page.locator(f"{PAGE} .item", has_text="Christmas tree")
    c.count += 1
    await item.locator("button", has_text="Put on the dashboard").click()
    await page.wait_for_timeout(700)
    await c.on("cr-board-canvas .plus.picking", nth=1)
    check(await page.locator("cr-board-canvas .slot.draft hui-tile-card").count() == 1, "the new card shows on the board before it's added")
    await page.screenshot(path=f"{WORK}/adding.png")
    await c.on("cr-board-composer .foot button", "Add to the dashboard")
    await settled(page)
    cfg = await dashboard(page)
    check(
        section(cfg, "power", 1)[-1] == {"type": "tile", "entity": "switch.christmas_tree", "grid_options": {"columns": 6}},
        f"added where it was put, in house style, in {c.count} clicks",
    )
    check(c.count <= 6, "that's 6 clicks or fewer")
    await page.wait_for_timeout(1000)
    check(await page.locator(f"{PAGE} .item", has_text="Christmas tree").count() == 0, "and it's off the to-do list")


async def building(page) -> None:
    print("== building", flush=True)
    await board(page, "?view=power")
    slot = "cr-board-canvas [data-path='views.2.sections.1.cards.{}']"
    start = await dashboard(page)
    first = section(start, "power", 1)[1]
    await page.locator(slot.format(1) + " .cover").click()
    await page.locator("cr-board-canvas .acts button", has_text="Duplicate").click()
    await settled(page)
    cards = section(await dashboard(page), "power", 1)
    check(cards[1] == first and cards[2] == first, "duplicate puts a copy right after")
    await page.locator("cr-board-canvas .acts button", has_text="More").click()
    await page.locator("cr-board-canvas .menu button", has_text="Move to").click()
    await page.locator("cr-board-move select").select_option(label="Air")
    await page.locator("cr-board-move .choice", has_text="Air 2").click()
    await settled(page)
    cfg = await dashboard(page)
    check(
        section(cfg, "air", 1)[-1] == first and len(section(cfg, "power", 1)) == len(section(start, "power", 1)),
        "Move to… takes it to a section on another view",
    )
    check("Air" in await page.locator(f"{PAGE} .views [aria-current]").inner_text(), "and the board follows it there")
    await page.locator("cr-board-inspector .widths button", has_text="Full width").click()
    await settled(page)
    check(section(await dashboard(page), "air", 1)[-1]["grid_options"]["columns"] == "full", "its width changes")
    await page.locator("cr-board-inspector button", has_text="Delete this card").click()
    await settled(page)
    check(await dashboard(page) == start, "deleting it leaves the dashboard as it was")

    await board(page, "?view=power")
    a, b = page.locator(slot.format(2)), page.locator(slot.format(5))
    await a.locator(".cover").drag_to(b.locator(".cover"), target_position={"x": 150, "y": 30})
    await settled(page)
    moved = section(await dashboard(page), "power", 1)
    old = section(start, "power", 1)
    check(moved[5] == old[2] and moved[2] == old[3], "dragging a card drops it where it was let go")
    await page.locator(".side button", has_text="Back").count()
    await undo_toast(page)
    check(await dashboard(page) == start, "Undo puts it back")

    await page.locator(slot.format(1) + " .cover").click()
    await page.locator("cr-board-canvas .acts button", has_text="Edit").click()
    await page.locator("cr-board-editor .form > *, cr-board-editor ha-form").first.wait_for(timeout=20000)
    check(await page.locator("cr-board-editor hui-tile-card-editor").count() == 1, "Edit opens the card's own settings form")
    await page.wait_for_timeout(1500)
    form = await text(page, "cr-board-editor .form")
    check("Content" in form and "Interactions" in form, "with its labels")
    await page.screenshot(path=f"{WORK}/editing.png")
    await page.locator("cr-board-editor .tabs button", has_text="Code").click()
    await page.locator("cr-board-editor ha-yaml-editor .cm-content, cr-board-editor textarea").first.wait_for(timeout=20000)
    code = page.locator("cr-board-editor ha-yaml-editor .cm-content")
    check(await code.count() == 1, "its code is YAML, as everywhere in Home Assistant")
    await code.click()
    await page.keyboard.press("Control+End")
    await page.keyboard.type("\nname: Renamed here")
    await page.wait_for_timeout(1800)
    check("Renamed here" in await text(page, slot.format(1)), "the board shows the edit before it's saved")
    check(section(await dashboard(page), "power", 1)[1] == old[1], "and nothing is saved yet")
    await page.locator("cr-board-editor .foot button", has_text="Save").click()
    await settled(page)
    check(section(await dashboard(page), "power", 1)[1].get("name") == "Renamed here", "Save saves it")

    await page.locator(f"{PAGE} .over button", has_text="Find and replace").click()
    await page.locator("cr-board-find input[type=search]").fill("Renamed here")
    await page.locator("cr-board-find input[type=text]").fill("Named by replace")
    await page.locator("cr-board-find .foot button", has_text="Replace in 1 place").click()
    await settled(page)
    check(section(await dashboard(page), "power", 1)[1].get("name") == "Named by replace", "find and replace changes it")

    await board(page, "?view=power")
    await page.locator("cr-board-canvas .plus.tall").click()
    await page.locator("cr-board-section input").fill("Batteries")
    await page.locator("cr-board-section button", has_text="Add the section").click()
    await settled(page)
    cfg = await dashboard(page)
    check(section(cfg, "power", -1)[0]["heading"] == "Batteries", "a section is added, with its heading")
    await page.locator("cr-board-canvas section[aria-label='Batteries'] .stool").click()
    await page.locator("cr-board-section button", has_text="Delete this section").click()
    await confirm(page)
    await settled(page)

    await page.locator("cr-board-canvas section .plus").first.click()
    await page.locator("cr-board-composer button", has_text="Text").click()
    await page.locator("cr-board-editor .foot button", has_text="Add to the dashboard").click(timeout=20000)
    await settled(page)
    check(section(await dashboard(page), "power", 0)[-1]["type"] == "markdown", "a text card is added from a +")


async def freezing(page, access) -> None:
    print("== a card that could freeze Home Assistant", flush=True)
    http("POST", "/api/services/cr_test_devices/churn", {"seconds": 45}, access)
    await page.wait_for_timeout(500)
    before = await dashboard(page)
    after = json.loads(json.dumps(before))
    view = next(i for i, v in enumerate(after["views"]) if v["path"] == "power")
    names = ",".join(f"'sensor.churn_{i}'" for i in range(10))
    busy = (
        "Busy {% for j in range(8) %}{% for i in range(90000) %}{% endfor %}{% endfor %}{% for s in ["
        + names
        + "] %}{{ states(s) }}{% endfor %}"
    )
    cards = after["views"][view]["sections"][0]["cards"]
    cards.append({"type": "markdown", "title": "Busy card", "content": busy})
    path = f"views.{view}.sections.0.cards.{len(cards) - 1}"
    await page.goto(BASE + "/profile/general")
    await ws(page, {"type": "lovelace/config/save", "url_path": "control-room", "config": after})
    heavy = []
    for _ in range(45):
        report = (await ws(page, {"type": "control_room/maintenance/report"}))["result"]
        heavy = [h["card"] for h in report["templates"]["heavy"]]
        if heavy:
            break
        await page.wait_for_timeout(1000)
    check(heavy == [path], f"it's found within a minute of being saved ({heavy})")
    await board(page, "?view=power")
    slot = page.locator(f"cr-board-canvas [data-path='{path}']")
    check("Not drawn" in await text(page, f"cr-board-canvas [data-path='{path}'] cr-live-card"), "the board shows a stand-in for it")
    check(await slot.locator("hui-card").count() == 0, "and doesn't ask Home Assistant for the real one")
    check("can freeze Home Assistant" in await text(page, "cr-board-todo"), "it's in the to-do list")
    await page.screenshot(path=f"{WORK}/shots/heavy.png")
    await ws(page, {"type": "lovelace/config/save", "url_path": "control-room", "config": before})
    await page.wait_for_timeout(1500)


async def away_and_undo(page) -> None:
    print("== putting away, and undo", flush=True)
    start = await dashboard(page)
    await board(page, "?view=homestead")
    c = Clicks(page)
    await c.on("cr-board-canvas .slot:has(hui-tile-card) .cover", nth=3)  # Coop light: a reading, not a switch
    await c.on("cr-board-inspector input.toggle")
    await settled(page)
    await page.wait_for_timeout(1500)
    cfg = await dashboard(page)
    check(any(card.get("visibility") for card in section(cfg, "homestead", 0)), f"put away in {c.count} clicks")
    check(c.count <= 2, "that's 2 clicks or fewer")
    await board(page)
    c = Clicks(page)
    await c.on("cr-board-todo .change button", "Undo")
    c.count += 1
    await confirm(page)
    await settled(page)
    check(await dashboard(page) == start and c.count <= 2, f"the last change is undone from the list, in {c.count} clicks")
    names = await text(page, "cr-board-todo")
    check(
        ("Undid:" in names and "Added Text to Power" in names.replace("Your text", "Text")) or "Added" in names,
        "Recent changes says what each did, in words",
    )


LAYOUT = """async (phone) => {
  const all = (root, out = []) => { for (const e of root.querySelectorAll('*')) { out.push(e); if (e.shadowRoot && !/^(hui-|ha-|mushroom|state-)/.test(e.localName)) all(e.shadowRoot, out); } return out; };
  const panel = all(document).find((e) => e.localName === 'control-room-panel') ?? (() => { const f = (r) => { for (const e of r.querySelectorAll('*')) { if (e.localName === 'control-room-panel') return e; const x = e.shadowRoot && f(e.shadowRoot); if (x) return x; } }; return f(document); })();
  const mine = all(panel.shadowRoot);
  const box = panel.getBoundingClientRect();
  const problems = [];
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const scrolls = (e) => { for (let n = e; n; n = n.parentElement ?? n.getRootNode()?.host) { if (n === panel) return false; if (['auto', 'scroll'].includes(getComputedStyle(n).overflowX) && n.scrollWidth > n.clientWidth + 1 && n.matches('.views, .wide, .trace')) return true; } return false; };
  for (const e of mine) {
    if (!e.matches('button, input, select, textarea, a') || !visible(e) || scrolls(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.right > box.right + 1 || r.left < box.left - 1) problems.push(`cut off: ${e.textContent.trim().slice(0, 40) || e.ariaLabel}`);
    if (!(e.textContent.trim() || e.ariaLabel || e.getAttribute('aria-label') || e.closest('label') || e.labels?.length)) problems.push(`no name: ${e.outerHTML.slice(0, 80)}`);
    if (phone && e.localName === 'button' && !e.matches('.cover, .fix') && (r.height < 40 || r.width < 40)) problems.push(`small (${Math.round(r.width)}x${Math.round(r.height)}): ${e.textContent.trim().slice(0, 30) || e.ariaLabel}`);
  }
  const main = panel.shadowRoot.querySelector('main');
  for (const e of [main, ...mine.filter((x) => x.matches('.canvas, .side, .todo'))]) if (e.scrollWidth > e.clientWidth + 1) problems.push(`scrolls sideways: ${e.className || e.localName} ${e.scrollWidth}/${e.clientWidth}`);
  for (const e of [main, ...mine.filter((x) => x.matches('.canvas, .side, .todo'))]) e.scrollTop = 1e6;
  await new Promise((r) => setTimeout(r, 300));
  const header = panel.shadowRoot.querySelector('header').getBoundingClientRect();
  if (header.top < 0 || header.bottom > innerHeight || document.documentElement.scrollHeight > innerHeight + 1) problems.push('the header scrolled away');
  const words = mine.map((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('')).join(' ');
  if (/views\\.\\d+\\./.test(words)) problems.push(`a config path is shown: ${words.match(/.{0,30}views\\.\\d+\\.[^ ]*/)[0]}`);
  for (const e of mine) if (e.localName === 'button' && /^(Known|Sync|Organize|Preview|Scan)$/.test(e.textContent.trim())) problems.push(`retired word: ${e.textContent.trim()}`);
  for (const e of [main, ...mine.filter((x) => x.matches('.canvas, .side, .todo'))]) e.scrollTop = 0;
  return [...new Set(problems)].slice(0, 12);
}"""


OVERLAPS = """() => { const f = (r) => { for (const e of r.querySelectorAll('*')) { if (e.localName === 'cr-board-canvas') return e; const x = e.shadowRoot && f(e.shadowRoot); if (x) return x; } };
  const boxes = [...f(document).shadowRoot.querySelectorAll('.row')].slice(0, 150).map((e) => e.getBoundingClientRect());
  return boxes.some((a, i) => boxes.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)); }"""


async def layouts(page, prefix: str = "") -> None:
    print("== every page at three widths", flush=True)
    for name, width, height in (("phone", 390, 844), ("desktop", 1280, 900), ("wide", 2880, 1270)):
        await page.set_viewport_size({"width": width, "height": height})
        for where, query in (
            ("board", "?view=homestead"),
            ("board", "?view=infrastructure"),
            ("cards", ""),
            ("settings", ""),
            ("advanced", ""),
        ):
            await page.goto(f"{BASE}/control-room-center/{where}{query}")
            await page.wait_for_timeout(5000)
            label = f"{name}-{where}{query.split('=')[-1] and '-' + query.split('=')[-1] if query else ''}"
            await page.screenshot(path=f"{WORK}/shots/{prefix}{label}.png")
            problems = await page.evaluate(LAYOUT, name == "phone")
            check(not problems, f"{label}: nothing cut off, small, nameless or in config language" + (f" {problems}" if problems else ""))
            if where == "board" and name != "phone":
                await page.locator(f"{PAGE} .over button", has_text="Show as a list").click()
                await page.wait_for_timeout(800)
                await page.screenshot(path=f"{WORK}/shots/{prefix}{label}-list.png")
                problems = await page.evaluate(LAYOUT, False)
                over = await page.evaluate(OVERLAPS)
                check(not problems and not over, f"{label}, as a list: rows don't overlap" + (f" {problems}" if problems else ""))
            if where == "board" and name == "phone":
                await page.locator(f"{PAGE} .switch button", has_text="Board").click()
                await page.wait_for_timeout(2500)
                await page.locator("cr-board-canvas .cover").nth(1).click()
                await page.wait_for_timeout(1500)
                await page.screenshot(path=f"{WORK}/shots/{prefix}{label}-board.png")
                problems = await page.evaluate(LAYOUT, True)
                check(not problems, f"{label}, the board and a chosen card" + (f" {problems}" if problems else ""))


async def pages(page) -> None:
    print("== cards, settings, advanced, old addresses", flush=True)
    await page.goto(f"{BASE}/control-room-center/cards")
    await page.locator("cr-page-cards .used").first.wait_for(timeout=30000)
    await page.wait_for_timeout(2500)
    words = await text(page, "cr-page-cards")
    check("Mushroom tile" in words and "Used" in words, "Cards shows what's in use, by name")
    await page.locator("cr-page-cards input[type=search]").fill("gauge")
    await page.locator("cr-page-cards .tile", has_text="Gauge").first.click()
    await page.locator("cr-page-cards .modal cr-live-card hui-card").wait_for(timeout=20000)
    await page.locator("cr-page-cards .modal button", has_text="Add to the dashboard").click()
    await page.locator("cr-board-editor .foot").wait_for(timeout=30000)
    check("New" in await text(page, "cr-board-editor"), "adding one from there opens it on the board, ready to adjust")
    await page.goto(f"{BASE}/control-room-center/settings")
    await page.locator("cr-page-settings #slow").fill("150")
    await page.locator("cr-page-settings #slow").dispatch_event("change")
    await page.locator("cr-page-settings .savebar button", has_text="Save").click()
    await page.wait_for_timeout(1200)
    r = await ws(page, {"type": "control_room/settings/get"})
    check(r["result"]["slow_template_ms"] == 150, "settings are saved")
    await page.locator("cr-page-settings button", has_text="Advanced").click()
    await page.locator("cr-page-advanced .trace").wait_for(timeout=20000)
    await page.wait_for_timeout(1500)
    check("contracts met" in await text(page, "cr-page-advanced"), "every module's contract is met")
    for old, new in (
        ("maintenance", PAGE),
        ("overview", PAGE),
        ("organizer?path=views.8.sections.0.cards.1", "cr-board-inspector"),
        ("libraries", "cr-page-cards"),
        ("diagnostics", "cr-page-advanced"),
    ):
        await page.goto(f"{BASE}/control-room-center/{old}")
        try:
            await page.locator(new).first.wait_for(timeout=20000)
            check(True, f"the old address /{old.split('?')[0]} still leads somewhere")
        except Exception:
            check(False, f"the old address /{old} still leads somewhere")


async def own_cards(page) -> None:
    """The pack's cards on the Board: offered where they fit, drawn before they're added, edited in their own form."""
    print("== Control Room's own cards on the Board", flush=True)
    await board(page, "?view=power")
    start = await dashboard(page)
    await page.locator("cr-board-canvas section .plus").first.click()
    composer = page.locator("cr-board-composer")
    pick = "(el, id) => el.dispatchEvent(new CustomEvent('value-changed', { detail: { value: id } }))"
    await composer.locator("ha-entity-picker").first.evaluate(pick, "light.kitchen_island")
    await composer.locator(".choice", has_text="Buttons").wait_for(timeout=15000)
    check(await composer.locator(".choice", has_text="Readings").count() == 0, "a light is offered as a button, not as a reading")
    await composer.locator("button[aria-label^='Leave out']").first.click()
    for entity in ("sensor.living_room_co2", "sensor.living_room_temperature"):
        await composer.locator("ha-entity-picker").first.evaluate(pick, entity)
        await page.wait_for_timeout(300)
    check(await composer.locator(".choice", has_text="Trend").count() == 1, "numbers are offered as readings or a trend")
    await composer.locator(".choice", has_text="Readings").click()
    draft = page.locator("cr-board-canvas .slot.draft cr-readings")
    await draft.wait_for(timeout=15000)
    check(await draft.count() == 1, "both on one card, on the board before it's added")
    await composer.locator(".foot button", has_text="Add to the dashboard").click()
    await settled(page)
    cards = section(await dashboard(page), "power", 0)
    check(cards[-1]["type"] == "custom:cr-readings" and len(cards[-1]["entities"]) == 2, "and it's added")
    await page.locator("cr-board-canvas .acts button", has_text="Edit").click()
    await page.locator("cr-board-editor ha-form").first.wait_for(timeout=20000)
    await page.wait_for_timeout(1500)
    form = await text(page, "cr-board-editor ha-form")
    check("Title" in form and "Also find by itself" in form, "its settings are a form in plain words")
    await page.locator("cr-board-editor .foot button", has_text="Cancel").click()
    await page.locator("cr-board-canvas .slot cr-readings").first.wait_for(timeout=10000)
    await ws(page, {"type": "lovelace/config/save", "url_path": "control-room", "config": start})


async def itself(page) -> None:
    print("== the dashboard itself", flush=True)
    await page.goto(BASE + "/control-room/overview")
    await page.locator("cr-maintenance-card ha-card").wait_for(timeout=30000)
    await page.wait_for_timeout(3000)
    check(await page.locator("hui-error-card").count() == 0, "no error cards")
    check(await page.locator("cr-level-frame mushroom-template-card").count() == 1, "the level frame holds the Mushroom card")
    check("Fake pack card" in await text(page, "fake-pack-card"), "the pack's card renders")
    rows = page.locator("cr-alarms .row")
    check(await rows.count() == 4, "the alarm list: one warning and three advisories, the other two folded")
    await page.locator("cr-alarms button.more").first.click()
    check(await rows.count() == 6, "and Show more shows them all")
    await page.locator("cr-maintenance-card button", has_text="Open to-do").click()
    await page.locator("cr-board-todo").wait_for(timeout=20000)
    check(True, "the dashboard's to-do card opens the Board")


async def main() -> int:
    async with home() as (page, errors, access):
        await looking(page, access)
        await fixing(page)
        await adding(page)
        await building(page)
        await own_cards(page)
        await away_and_undo(page)
        await pages(page)
        await itself(page)
        await freezing(page, access)
        await layouts(page)
        mine = [e for e in errors if any(k in e.lower() for k in ("control-room", "control_room", "cr-", "coordinator", "library"))]
        print("\n== console errors", flush=True)
        for e in dict.fromkeys(errors):
            print("  " + e[:400])
        check(not mine, f"no Control Room errors in the console ({len(mine)})")
    failed = [w for ok, w in CHECKS if not ok]
    print(f"\n{len(CHECKS) - len(failed)}/{len(CHECKS)} checks passed")
    for w in failed:
        print("  FAIL  " + w)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
