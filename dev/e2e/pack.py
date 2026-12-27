"""The dashboard pack on a real Home Assistant: every card drawn, then worked like a person would, and what happened checked
in Home Assistant itself. After prepare.sh, on a fresh test Home Assistant:

    python3 pack.py                      everything
    python3 pack.py rooms day --reload   some of it, with the files as they are now
"""

from __future__ import annotations

import asyncio
import json
import sys
import time

import gallery
from harness import BASE, CHECKS, WORK, check, home, http, ws

CARDS = [
    "situation", "recap", "alarms", "systems", "heading", "controls", "on-now", "room", "entry", "climate", "weather", "readings",
    "trend", "runtime", "table", "flow", "machine", "settings", "next", "upkeep", "batteries", "health", "updates", "chain",
    "functions", "log", "note",
]


class Pack:
    """The gallery page with a signed-in person in front of it."""

    def __init__(self, page, token: str) -> None:
        self.page = page
        self.token = token

    async def open(self, group: str, wait: int = 3500) -> None:
        await self.page.goto(f"{BASE}/gallery-page/{group}")
        await self.page.locator("hui-sections-view").first.wait_for(timeout=40000)
        await self.page.wait_for_timeout(wait)

    def card(self, kind: str, text: str | None = None):
        found = self.page.locator(f"cr-{kind}")
        return (found.filter(has_text=text) if text else found).first

    async def state(self, entity: str) -> dict:
        return http("GET", f"/api/states/{entity}", token=self.token)

    async def until(self, entity: str, wanted, seconds: float = 12) -> bool:
        """Wait for an entity's state (or a test on it) in Home Assistant."""
        test = wanted if callable(wanted) else (lambda s: s["state"] == wanted)
        for _ in range(int(seconds * 5)):
            if test(await self.state(entity)):
                return True
            await asyncio.sleep(0.2)
        return False

    async def sees(self, where, text: str, seconds: float = 12) -> bool:
        """Wait until the text shows on a card."""
        try:
            await where.get_by_text(text).first.wait_for(timeout=seconds * 1000)
            return True
        except Exception:  # noqa: BLE001 - the check says it
            return False

    async def hold(self, target, ms: int = 700) -> None:
        await target.scroll_into_view_if_needed()
        await target.hover()
        await self.page.mouse.down()
        await self.page.wait_for_timeout(ms)
        await self.page.mouse.up()
        await self.page.wait_for_timeout(250)

    async def confirm(self, target) -> None:
        await self.hold(target, 1150)

    async def says(self, card) -> str:
        """A card's words, on one line."""
        return " ".join((await card.locator("ha-card, .head").first.inner_text()).split())

    async def memory(self) -> dict:
        """What the cards share: quieted alarms, the log, timed actions."""
        return await self.page.evaluate(
            """async () => { const el = document.querySelector('home-assistant'); let got;
              const stop = await el.hass.connection.subscribeMessage((m) => (got = m), { type: 'control_room/home/subscribe' });
              for (let i = 0; i < 50 && !got; i++) await new Promise((r) => setTimeout(r, 50));
              stop(); return got; }"""
        )

    async def close_dialog(self) -> None:
        await self.page.keyboard.press("Escape")
        await self.page.wait_for_timeout(600)


def button(card, text: str):
    return card.locator("button.btn", has_text=text).first


def line(card, text: str):
    return card.locator("button.hit", has_text=text).first


async def prepare(page) -> None:
    await page.goto(BASE + "/profile/general")
    await page.wait_for_timeout(1000)
    await ws(page, {"type": "lovelace/dashboards/create", "url_path": "gallery-page", "title": "Gallery", "mode": "storage", "require_admin": False, "show_in_sidebar": False})
    saved = await ws(page, {"type": "lovelace/config/save", "url_path": "gallery-page", "config": gallery.dashboard()})
    check(saved["ok"], "a page with every card is saved")


# drawing -------------------------------------------------------------------------------------------------------------
AUDIT = """() => {
  const out = [];
  const cards = [];
  (function find(root) { for (const el of root.querySelectorAll('*')) { if (/^cr-/.test(el.localName) && el.shadowRoot && el.localName !== 'cr-live-card') cards.push(el); else if (el.shadowRoot) find(el.shadowRoot); } })(document);
  for (const card of cards) {
    const root = card.shadowRoot;
    if (card.hidden) continue;
    if (!root.children.length || !root.querySelector('ha-card, .head')) { out.push(`${card.localName}: draws nothing`); continue; }
    const box = card.getBoundingClientRect();
    for (const el of root.querySelectorAll('button, input, select')) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const name = el.getAttribute('aria-label') || el.innerText?.trim() || el.title || el.placeholder;
      if (!name) out.push(`${card.localName}: a ${el.localName}.${el.className} without a name`);
      if (r.height < 24) { if (!el.closest('.body')) out.push(`${card.localName}: "${name}" is only ${Math.round(r.height)} px high`); }
      if ((r.right > box.right + 1 || r.left < box.left - 1) && !el.closest('.scroll')) out.push(`${card.localName}: "${name}" sticks out`);
    }
    const inner = root.querySelector('ha-card');
    if (inner && inner.scrollWidth > inner.clientWidth + 1) out.push(`${card.localName}: wider than its card (${inner.scrollWidth} > ${inner.clientWidth})`);
    if (/undefined|\\bNaN\\b|\\[object|\\bnull\\b/.test(root.textContent.replace(/@\\S+|\\{[^}]*\\}/g, ''))) out.push(`${card.localName}: odd words: ${(root.querySelector('ha-card')?.innerText.match(/.{0,30}(undefined|NaN|\\[object|null).{0,20}/) ?? [''])[0]}`);
  }
  const wide = document.documentElement.scrollWidth - window.innerWidth;
  if (wide > 1) out.push(`the page scrolls sideways by ${wide} px`);
  return { out, seen: [...new Set(cards.map((c) => c.localName))] };
}"""


async def drawing(p: Pack, where: str = "") -> None:
    seen: set[str] = set()
    for group in gallery.GROUPS:
        await p.open(group)
        found = await p.page.evaluate(AUDIT)
        seen |= set(found["seen"])
        errors = await p.page.locator("hui-error-card, hui-card >> text=Configuration error").count()
        check(not found["out"] and not errors, f"{where}{group}: drawn, everything named, nothing cut off" + (f" {found['out'][:6]} {errors} errors" if found["out"] or errors else ""))
    missing = {f"cr-{kind}" for kind in CARDS} - seen
    check(not missing, f"{where}all {len(CARDS)} cards are drawn" + (f", but not {missing}" if missing else ""))


# working -------------------------------------------------------------------------------------------------------------
async def overview(p: Pack) -> None:
    await p.open("overview")
    card = p.card("alarms", "Litter robot")
    rows = card.locator(".row")
    check(await rows.count() == 6 and "Robot reports an error" in await rows.first.inner_text(), "alarms: all there, the worst first")
    await button(card, "Got it").click()
    check(await p.until("input_boolean.mail_waiting", "off"), "alarms: the fix on the line works")
    await p.hold(line(card, "Starlink backup"))
    check("/gallery-page/overview" in p.page.url, "alarms: holding a line doesn't leave the page")
    await button(card, "Quiet until it clears").click()
    check(await p.sees(card, "1 quieted · show"), "alarms: a line is quieted")
    check(len((await p.memory())["quiet"]) == 1, "alarms: on every screen, not just this one")
    await card.get_by_text("1 quieted · show").click()
    await p.hold(line(card, "Starlink backup"))
    await button(card, "Show it again").click()
    await p.page.wait_for_timeout(600)
    check(await card.get_by_text("quieted").count() == 0 and not (await p.memory())["quiet"], "alarms: and shown again")
    await card.get_by_text("came and went").click()
    text = await p.says(card)
    check("Safety-eye obstruction" in text and "18 times" in text, "alarms: what came and went is there, with how often")
    check(await p.sees(p.card("chain", "Start with Power"), "probably down because of it"), "chain: says where to start")
    await line(card, "Robot reports an error").click()
    await p.page.wait_for_timeout(800)
    check(p.page.url.endswith("/gallery-page/homestead"), "alarms: a tap opens its page")


async def sleep_sounds(p: Pack, quick) -> None:
    """A speaker with a start of its own: what a tap does is written on it, and its menu can always start it."""
    speaker, tile = "media_player.bedroom_speaker", line(quick, "Sleep sounds")

    async def says(words: str) -> bool:
        return " ".join((await tile.inner_text()).split()) == f"Sleep sounds {words}"

    words = {name: " ".join((await line(quick, name).inner_text()).split()) for name in ("All lights off", "Good night", "Restart the litter robot")}
    check(words["All lights off"].endswith("Run") and words["Good night"].endswith("Use") and words["Restart the litter robot"].endswith("Run…"), f"controls: each says what a tap does {words}")
    check(await says("Playing Stop…"), "controls: and one that's guarded says there's a step in between")
    await tile.click()
    await p.page.wait_for_timeout(700)
    check((await p.state(speaker))["state"] == "playing" and await button(quick, "Hold: stop it").count() == 1, "controls: one that's only guarded while on isn't ended by a tap")
    check(await button(quick, "Start it again").count() == 1, "controls: its menu can start it afresh")
    await p.confirm(button(quick, "Hold: stop it"))
    check(await p.until(speaker, lambda s: s["state"] != "playing"), "controls: held, it ends")
    await p.page.wait_for_timeout(600)
    check(await says("Idle Start"), "controls: then a tap starts it, and it says so")
    await tile.click()
    await p.page.wait_for_timeout(500)
    check(await says("Starting…"), "controls: starting, until the speaker really plays")
    check(await p.until(speaker, "playing"), "controls: a tap starts it, right after it was stopped")
    check(await p.sees(quick, "Stop…"), "controls: and then it says it plays")
    http("POST", "/api/services/media_player/media_stop", {"entity_id": speaker}, p.token)
    await p.until(speaker, "idle")
    await p.page.wait_for_timeout(500)
    check((await p.state("script.sleep_sounds"))["state"] == "on", "controls: (its script is still busy with last time, and Home Assistant would ignore another start)")
    await p.hold(tile)
    await button(quick, "Start it").click()
    check(await p.until(speaker, "playing"), "controls: held, its menu starts it as well")
    await p.sees(quick, "Stop…")
    gone = {k: v for k, v in (await p.state(speaker))["attributes"].items() if k in ("friendly_name", "supported_features")}
    for how in ("click", "hold"):
        http("POST", f"/api/states/{speaker}", {"state": "unavailable", "attributes": gone}, p.token)
        await p.page.wait_for_timeout(500)
        await (tile.click() if how == "click" else p.hold(tile))
        check(await p.sees(quick, "Try to start it", 3), f"controls: one that isn't reporting opens its menu on a {how}, and can be tried")
        if how == "click":
            await tile.click()
    await button(quick, "Try to start it").click()
    check(await p.until(speaker, "playing"), "controls: and it may well wake up")


async def rooms(p: Pack) -> None:
    await p.open("rooms")
    card = p.card("controls", "Outside")
    await line(card, "Driveway").click()
    check(await p.until("light.driveway", "on"), "controls: a tap switches it")
    await p.hold(line(card, "Driveway"))
    await button(card, "15 min").click()
    await p.page.wait_for_timeout(600)
    later = (await p.memory())["later"]
    check([item["target"]["entity_id"] for item in later] == [["light.driveway"]] and 13 < (time.mktime(time.strptime(later[0]["at"][:19], "%Y-%m-%dT%H:%M:%S")) - time.mktime(time.gmtime())) / 60 < 16, "controls: off in 15 minutes is set in Home Assistant")
    check(await p.sees(card, "Off at"), "controls: and it says until when")
    await p.hold(line(card, "Driveway"))
    await button(card, "Cancel").click()
    await p.page.wait_for_timeout(500)
    check(not (await p.memory())["later"], "controls: and can be called off")
    slider = card.locator("input[type=range]").first
    await slider.evaluate("(el) => { el.value = '40'; el.dispatchEvent(new Event('change', { bubbles: true })); }")
    check(await p.until("light.driveway", lambda s: abs((s["attributes"].get("brightness") or 0) - 102) < 4), "controls: its brightness follows the slider")

    quick = p.card("controls", "Quick actions")
    await line(quick, "Bookshelf").click()
    check(await p.sees(quick, "Turning off…", 3), "controls: says what it's doing")
    check(await p.sees(quick, "Didn't respond · tap to retry", 14), "controls: and when a light doesn't listen")
    ran = (await p.state("script.restart_robot"))["attributes"].get("last_triggered")
    await line(quick, "Restart the litter robot").click()
    await p.page.wait_for_timeout(500)
    check((await p.state("script.restart_robot"))["attributes"].get("last_triggered") == ran, "controls: a guarded one does nothing on a tap")
    await p.confirm(button(quick, "Hold: run it"))
    check(await p.until("script.restart_robot", lambda s: s["attributes"].get("last_triggered") != ran), "controls: held, it runs")
    await line(quick, "Pause the ad blocking").click()
    check(await p.until("input_text.last_decision", "Ads allowed for 5 min"), "controls: a script is given what the card says")
    await sleep_sounds(p, quick)

    on = p.card("on-now")
    before = await on.locator(".row").count()
    await line(on, "Island").click()
    check(await p.until("light.kitchen_island", "off"), "on now: a tap turns it off")
    await p.page.wait_for_timeout(700)
    check(await on.locator(".row").count() == before - 1, "on now: and its line goes")
    await p.confirm(button(on, "All off"))
    check(await p.until("light.living_room_main", "off") and await p.until("fan.bedroom", "off"), "on now: held, everything goes off")
    check(await p.sees(on, "Didn't respond", 14), "on now: the one that didn't says so")

    room = p.card("room", "Living Room")
    await line(room, "Lamp").click()
    check(await p.until("light.living_room_lamp", "on"), "room: a tap switches it")
    await line(room, "House thermostat").click()
    await p.page.wait_for_timeout(700)
    check((await p.state("climate.house"))["state"] == "heat", "room: a tap never switches the heating off")
    await line(room, "House thermostat").click()
    http("POST", "/api/services/switch/turn_on", {"entity_id": "switch.living_room_tree"}, p.token)
    check(await p.until("switch.living_room_tree", "on") and await p.sees(room, "4 on"), "room: it counts what's on")
    await p.confirm(room.locator("button.btn", has_text=" on").first)
    check(await p.until("light.living_room_lamp", "off"), "room: held, the room goes off")
    check((await p.state("switch.living_room_tree"))["state"] == "on", "room: but not a plug it found by itself")

    entry = p.card("entry")
    await p.confirm(button(entry, "Hold to lock up"))
    check(await p.until("lock.front_door", "locked", 20) and await p.until("cover.garage_door", "closed", 30), "entry: lock up locks the door and closes the garage")
    check(await p.sees(entry, "Not secured: Back door", 45), "entry: and says which one it couldn't lock")
    unlock = button(entry.locator(".row", has_text="Front door"), "Unlock")
    await unlock.click()
    await p.page.wait_for_timeout(1000)
    check((await p.state("lock.front_door"))["state"] == "locked", "entry: a tap never unlocks")
    await p.confirm(unlock)
    check(await p.until("lock.front_door", "unlocked", 15), "entry: held, it does")


async def machines(p: Pack) -> None:
    await p.open("machines")
    card = p.card("settings", "Recirculation")
    row = card.locator(".setting", has_text="Call for heat below")
    await row.get_by_label("Raise Call for heat below").click()
    await row.get_by_label("Raise Call for heat below").click()
    check(await p.until("input_number.call_below", lambda s: float(s["state"]) == 107), "settings: two taps on + are one change of two")
    await row.get_by_label("Put back to 100 °F").click()
    check(await p.until("input_number.call_below", lambda s: float(s["state"]) == 100), "settings: put back to the usual value")
    await p.page.wait_for_timeout(6500)  # Home Assistant writes its history every few seconds
    await line(card, "Call for heat below").click()
    check(await p.sees(card, "Was 107 °F"), "settings: says what it was before")
    await card.get_by_role("switch", name="Bath mode").click()
    check(await p.until("input_boolean.bath_mode", "on"), "settings: a switch")
    await card.get_by_label("Recirculation mode").select_option("Off")
    check(await p.until("input_select.recirc_mode", "Off"), "settings: a choice")
    await card.get_by_label("Litter robot restart").fill("14:30")
    await card.get_by_label("Litter robot restart").blur()
    check(await p.until("input_datetime.robot_restart", "14:30:00"), "settings: a time")
    rates = p.card("settings", "Rates")
    check(await rates.get_by_label("Raise Winter rate").is_disabled(), "settings: a locked card doesn't change by accident")
    await button(rates, "Change").click()
    await rates.get_by_label("Raise Winter rate").click()
    check(await p.until("input_number.winter_rate", lambda s: abs(float(s["state"]) - 0.211) < 1e-6), "settings: until it's unlocked")

    climate = p.card("climate")
    house = climate.locator(".cell", has_text="House")
    await house.get_by_label("House: Target up").click()
    check(await p.until("climate.house", lambda s: s["attributes"]["temperature"] == 69), "climate: the target goes up")
    machine = p.card("machine")
    freezer = machine.locator(".cell", has_text="Vertical freezer")
    check("alarm" in await freezer.get_attribute("class"), "machine: its alarm shows")
    await button(freezer, "Acknowledge").click()
    check(await p.until("input_boolean.vertical_freezer_alarm", "off"), "machine: and is acknowledged from there")
    await p.page.wait_for_timeout(500)
    check("alarm" not in await freezer.get_attribute("class"), "machine: then it's calm again")


async def charts(p: Pack) -> None:
    await p.open("charts")
    card = p.card("trend", "Living room air")
    lines = "(el) => [...el.shadowRoot.querySelectorAll('path.line:not(.past)')].map((x) => x.getAttribute('d')).join()"
    day = await card.evaluate(lines)
    await card.locator("button.range", has_text="7 days").click()
    await p.page.wait_for_timeout(2500)
    week = await card.evaluate(lines)
    check(week and week != day, "trend: another range redraws it")
    plot = card.locator(".panel").first
    box = await plot.bounding_box()
    await p.page.mouse.move(box["x"] + box["width"] / 2, box["y"] + 60)
    check(await p.sees(card.locator(".tip"), "CO₂", 3), "trend: pointing at it says the value and when")
    await p.page.mouse.move(5, 5)
    await plot.focus()
    await p.page.keyboard.press("ArrowLeft")
    check(await card.locator(".tip").count() >= 1, "trend: so do the arrow keys")
    await p.page.keyboard.press("Escape")
    bars = p.card("trend", "House energy")
    check(await bars.locator(".bar").count() == 14 and "a day (dashed)" in await p.says(bars), "trend: a bar for each of 14 days, and their average")
    table = p.card("table", "Where it goes")
    first = table.locator("tbody tr").first
    check("Under-sink heater" in await first.inner_text(), "table: the biggest first")
    await table.locator("thead button", has_text="Today").click()
    check("Furnace" in await first.inner_text(), "table: a heading sorts by it")
    total = " ".join((await table.locator("tfoot").inner_text()).split())
    check("22.8 kWh" in total and "$4.79" in total, f"table: totals, and what it costs ({total})")
    await first.click()
    check(await p.page.locator("ha-more-info-dialog").count() == 1, "table: a row opens its details")
    await p.close_dialog()
    guests = p.card("table", "Guests")
    check(await guests.locator("tbody tr").count() == 5, "table: rows found by label and pattern")
    ran = p.card("runtime")
    check("34 times" in await p.says(ran), "runtime: counts every start")
    ran_last = p.card("table", "Automations")
    check("Never" in await p.says(ran_last), "table: how long ago an attribute's time was, or never")


async def upkeep(p: Pack) -> None:
    await p.open("upkeep")
    card = p.card("upkeep")
    due = card.locator(".row", has_text="Dehumidifier filter")
    await button(due, "Done").click()
    await p.page.wait_for_timeout(700)
    check((await p.state("counter.dehumidifier_filter"))["state"] == "0", "upkeep: a tap on Done only says to hold it")
    await p.confirm(button(due, "Done"))
    check(await p.until("counter.dehumidifier_filter", "60"), "upkeep: held, it runs the script and the count starts over")
    await p.page.wait_for_timeout(700)
    log = (await p.memory())["journal"]
    check(any(e["kind"] == "done" and e["about"] == "counter.dehumidifier_filter" for e in log), "upkeep: and it's in the log")
    await line(card, "Dehumidifier filter").click()
    check(await p.sees(card, "Last done"), "upkeep: which it reads back")
    await line(card, "Water the plants").click()
    await button(card, "Remind me in 3 days").click()
    check(await p.until("counter.water_plants", "3"), "upkeep: put off for three days")

    batteries = p.card("batteries")
    check("Mailbox lid" in await batteries.locator(".row").first.inner_text() and "left" in await batteries.locator(".row").first.inner_text(), "batteries: the lowest first, with how long it has")
    await line(batteries, "Mailbox lid").click()
    await button(batteries, "I changed it").click()
    await p.page.wait_for_timeout(700)
    check(any("Changed the battery" in e["text"] for e in (await p.memory())["journal"]), "batteries: a change is logged")

    functions = p.card("functions", "Chicken coop")
    await line(functions, "Hot water").click()
    await button(functions, "1 h").click()
    check(await p.until("switch.hot_water_pause", "on"), "functions: paused")
    check(await p.sees(functions, "Paused until"), "functions: and says until when")
    waiting = [i for i in (await p.memory())["later"] if i["action"] == "functions_board.resume"]
    check(len(waiting) == 1, "functions: Home Assistant itself will resume it")
    coming = p.card("next")
    check(await p.sees(coming, "Resume Hot water"), "next: which shows under what's coming up")
    await line(functions, "Hot water").click()
    await button(functions, "Resume").click()
    check(await p.until("switch.hot_water_pause", "off"), "functions: resumed by hand")
    await p.page.wait_for_timeout(600)
    check(not [i for i in (await p.memory())["later"] if i["action"] == "functions_board.resume"], "functions: and the timed one is called off")
    await line(functions, "Hot water").click()
    await functions.locator("select").select_option("Holidays")
    check(await p.until("select.hot_water_version", "Holidays"), "functions: another version is chosen")

    health = p.card("health")
    check("Basement plug" in await health.locator(".row.warning").first.inner_text(), "health: what's watched is first, in amber")
    check(await health.locator(".row", has_text="Mantel garland").count() == 0, "health: a season's lights in use aren't news")
    await health.get_by_text("others silent · show").click()
    await line(health, "Old remote").click()
    await button(health, "Put it away").click()
    await p.page.wait_for_timeout(2500)
    entry = (await ws(p.page, {"type": "config/entity_registry/get", "entity_id": "sensor.old_remote_battery"}))["result"]
    check("parked" in entry["labels"] and await line(health, "Old remote").count() == 0, "health: the whole device is put away and off the list")
    await button(health.locator(".row", has_text="Window candles"), "Use it again").click()
    await p.page.wait_for_timeout(2500)
    entry = (await ws(p.page, {"type": "config/entity_registry/get", "entity_id": "switch.window_candles"}))["result"]
    check("parked" not in entry["labels"], "health: what's back is taken into use again")

    updates = p.card("updates")
    await line(updates, "Router firmware").click()
    await p.confirm(button(updates, "Hold: "))
    check(await p.until("update.router_firmware", "off", 25), "updates: held, it installs")
    await line(updates, "Home Assistant Core").click()
    await button(updates, "Skip this version").click()
    check(await p.sees(updates, "1 skipped · show"), "updates: a skipped one stays findable")
    await updates.get_by_text("1 skipped · show").click()
    await button(updates, "Offer it again").click()
    check(await p.until("update.home_assistant_core", "on"), "updates: and can be offered again")


async def day(p: Pack) -> None:
    away = {"type": "frontend/set_user_data", "key": "control_room", "value": {"visit": {"last": int((time.time() - 20 * 3600) * 1000), "from": 0}}}
    await ws(p.page, away)
    await p.open("day", 4500)
    recap = p.card("recap")
    check(await p.sees(recap, "Safety-eye obstruction"), "recap: what came and went since the last visit")
    check("Garage door" in await p.says(recap), "recap: and what opened")
    await button(recap, "Got it").click()
    await p.page.wait_for_timeout(700)
    check(not await recap.is_visible(), "recap: read, it's gone")
    await p.open("day")
    check(not await p.card("recap").is_visible(), "recap: also after a reload")

    situation = p.card("situation")
    text = await p.says(situation)
    check("1 warning" in text and "Alex" in text and "Dad away" in text and "Cloudy" in text, "situation: the house, the people and the weather in one look")
    check("Laundry 412 W" in text and "bassinet baseline" in text.lower() and "On generator" not in text, "situation: what's going on, with its value where you ask for one")
    weather = p.card("weather")
    check("Hard freeze: check the coop heater" in await p.says(weather), "weather: your own heads-up, in your words")

    log = p.card("log", "Perimeter")
    check(await log.get_by_text("went on and off").count() >= 1, "log: a flickering sensor is one line with a count")
    await log.get_by_label("Write a note").fill("Ice on the back steps, salted")
    await p.page.keyboard.press("Enter")
    check(await p.sees(log, "Ice on the back steps, salted"), "log: a note is written")
    check(await p.sees(p.card("log", "Notes"), "Ice on the back steps, salted"), "log: and shows on every card that has them")
    await log.locator("button.chip", has_text="Doors").click()
    text = await p.says(log)
    check("Garage door" in text and "Ice on the back" not in text and "Front door" not in text, "log: filtered by kind")
    await log.locator("button.chip", has_text="Notes").click()
    await line(log, "Ice on the back").click()
    await p.confirm(button(log, "Hold: take it off the log"))
    await p.page.wait_for_timeout(700)
    check(await log.get_by_text("Ice on the back").count() == 0, "log: and taken off again")

    note = p.card("note", "Folded")
    check(await note.get_by_text("Hidden until you open it.").count() == 0, "note: starts folded")
    await note.locator("button.head").click()
    await p.page.wait_for_timeout(1200)
    await p.open("day")
    check(await p.card("note", "Folded").get_by_text("Hidden until you open it.").count() == 1, "note: and stays as you left it")
    text = await p.says(p.card("note", "How recirculation"))
    check("the loop is under 1" in text and "[[" not in text, "note: live values in its text")


# what isn't there ------------------------------------------------------------------------------------------------------
NOT_THERE = {
    "sensor.": "sensor.gone_", "light.": "light.gone_", "switch.": "switch.gone_", "binary_sensor.": "binary_sensor.gone_", "lock.": "lock.gone_", "cover.": "cover.gone_",
    "climate.": "climate.gone_", "script.": "script.gone_", "scene.": "scene.gone_", "automation.": "automation.gone_", "media_player.": "media_player.gone_", "person.": "person.gone_",
    "counter.": "counter.gone_", "schedule.": "schedule.gone_", "input_number.": "input_number.gone_", "input_boolean.": "input_boolean.gone_", "input_select.": "input_select.gone_",
    "input_datetime.": "input_datetime.gone_", "weather.": "weather.gone_", "sun.": "sun.gone_",
}


async def gone(p: Pack) -> None:
    """The same page after everything it shows was removed from Home Assistant: every card says so and none breaks."""
    page = json.dumps(gallery.dashboard())
    for real, missing in NOT_THERE.items():
        page = page.replace(f'"{real}', f'"{missing}').replace(f"[[{real}", f"[[{missing}")
    await ws(p.page, {"type": "lovelace/dashboards/create", "url_path": "gone-page", "title": "Gone", "mode": "storage", "require_admin": False, "show_in_sidebar": False})
    await ws(p.page, {"type": "lovelace/config/save", "url_path": "gone-page", "config": json.loads(page)})
    problems = []
    for group in gallery.GROUPS:
        await p.page.goto(f"{BASE}/gone-page/{group}")
        await p.page.locator("hui-sections-view").first.wait_for(timeout=40000)
        await p.page.wait_for_timeout(2500)
        problems += [f"{group}: {what}" for what in (await p.page.evaluate(AUDIT))["out"]]
        broken = await p.page.locator("hui-error-card").count()
        if broken:
            problems.append(f"{group}: {broken} broken")
    check(not problems, f"a page whose entities are all gone still draws {problems[:6] or ''}")
    await p.page.goto(f"{BASE}/gone-page/rooms")
    quick = p.card("controls", "Quick actions")
    check(await p.sees(quick, "Doesn't exist"), "controls: says what doesn't exist")


# the settings forms --------------------------------------------------------------------------------------------------
FORMS = """async (types) => {
  const hass = document.querySelector('home-assistant').hass;
  const helpers = await window.loadCardHelpers();
  const tile = await helpers.createCardElement({ type: 'button' });
  await tile.constructor.getConfigElement(); // brings Home Assistant's form along
  await customElements.whenDefined('ha-form');
  const out = [];
  // inside Home Assistant's own page, where its form finds what it needs
  const place = document.querySelector('home-assistant').shadowRoot.querySelector('home-assistant-main').shadowRoot;
  for (const type of types) {
    const cls = customElements.get(type);
    try {
      const stub = { type: `custom:${type}`, ...(await cls.getStubConfig(hass, Object.keys(hass.states), [])) };
      const el = document.createElement(type);
      el.setConfig(stub);
      el.hass = hass;
      place.append(el);
      await el.updateComplete;
      if (!el.shadowRoot.children.length) out.push(`${type}: its example draws nothing`);
      el.remove();
      const { schema, computeLabel } = cls.getConfigForm();
      const form = document.createElement('ha-form');
      Object.assign(form, { hass, schema, data: stub, computeLabel });
      place.append(form);
      await form.updateComplete;
      await new Promise((r) => setTimeout(r, 60));
      const fields = form.shadowRoot.querySelectorAll('ha-selector').length;
      if (fields !== schema.length) out.push(`${type}: ${fields} of ${schema.length} fields drawn`);
      for (const f of schema) if (!f.label && !computeLabel(f)) out.push(`${type}: ${f.name} has no label`);
      form.remove();
    } catch (err) { out.push(`${type}: ${err.message}`); }
  }
  return out;
}"""


async def forms(p: Pack) -> None:
    await p.open("overview")
    problems = await p.page.evaluate(FORMS, [f"cr-{kind}" for kind in CARDS])
    check(not problems, f"every card has a settings form Home Assistant can draw, and an example that works {problems or ''}")
    picker = await p.page.evaluate("() => window.customCards.filter((c) => c.type.startsWith('cr-')).map((c) => [c.type, c.name, c.description])")
    named = {t: (n, d) for t, n, d in picker}
    check(all(named.get(f"cr-{kind}", ("", ""))[1] for kind in CARDS), "every card is in the card picker, with a description")


EDITS = """async (configs) => {
  const hass = document.querySelector('home-assistant').hass;
  const place = document.querySelector('home-assistant').shadowRoot.querySelector('home-assistant-main').shadowRoot;
  const out = [];
  for (const config of configs) {
    const type = config.type.slice(7);
    try {
      const editor = await customElements.get(type).getConfigElement();
      let saved = null;
      editor.addEventListener('config-changed', (e) => (saved = e.detail.config));
      editor.hass = hass;
      editor.setConfig(config);
      place.append(editor);
      const form = editor.querySelector('ha-form');
      await form.updateComplete;
      await new Promise((r) => setTimeout(r, 60));
      if (saved) out.push(`${type}: looking at its settings changes them`);
      const drawn = form.shadowRoot.querySelectorAll('ha-selector').length;
      if (drawn !== form.schema.length) out.push(`${type}: ${drawn} of ${form.schema.length} settings drawn`);
      for (const f of form.schema) {
        const value = form.data[f.name];
        if (f.selector.object?.multiple && value !== undefined && !(Array.isArray(value) && value.every((row) => row && typeof row === 'object'))) out.push(`${type}: ${f.name} isn't rows: ${JSON.stringify(value).slice(0, 80)}`);
      }
      // one setting changed, as the form says it: only that one is different afterwards
      form.dispatchEvent(new CustomEvent('value-changed', { detail: { value: { ...form.data, title: 'New title' } }, bubbles: true, composed: true }));
      if (JSON.stringify(Object.fromEntries(Object.entries(saved ?? {}).filter(([k]) => k !== 'title'))) !== JSON.stringify(Object.fromEntries(Object.entries(config).filter(([k]) => k !== 'title')))) out.push(`${type}: more than the title changed: ${JSON.stringify(saved).slice(0, 200)}`);
      if (saved?.title !== 'New title') out.push(`${type}: the change isn't saved`);
      editor.remove();
    } catch (err) { out.push(`${type}: ${err.message}`); }
  }
  return out;
}"""


async def edits(p: Pack) -> None:
    """Home Assistant's own card dialog, on cards written the short way."""
    await p.open("overview")
    configs = [card for sections in gallery.GROUPS.values() for cards in sections for card in cards]
    problems = await p.page.evaluate(EDITS, configs)
    check(not problems, f"settings: every card of the gallery opens with its rows, and only what's changed changes {problems[:5] or ''}")
    await p.page.goto(f"{BASE}/gallery-page/rooms?edit=1")
    quick = p.card("controls", "Quick actions")
    await quick.wait_for(timeout=40000)
    await p.page.wait_for_timeout(2500)
    await quick.scroll_into_view_if_needed()
    await p.page.wait_for_timeout(500)
    box = await quick.bounding_box()
    await p.page.mouse.click(box["x"] + box["width"] / 2, box["y"] + 30)
    dialog = p.page.locator("hui-dialog-edit-card")
    await dialog.locator("cr-card-editor ha-form").first.wait_for(timeout=15000)
    await p.page.wait_for_timeout(1500)
    rows = await dialog.locator("ha-selector-object").first.evaluate("(el) => el.shadowRoot.textContent + [...el.shadowRoot.querySelectorAll('*')].map((e) => e.headline ?? '').join(' ')")
    check("All lights off" in rows and "[object" not in rows, "settings: in the card dialog, an entry that is only an entity is a row with its name")
    await p.page.screenshot(path=f"{WORK}/shots/edit-dialog.png")
    await p.close_dialog()


ALL = {"overview": overview, "rooms": rooms, "machines": machines, "charts": charts, "upkeep": upkeep, "day": day, "gone": gone, "forms": forms, "edits": edits}


async def sizes(token: str) -> None:
    """The same cards on a phone, and in the light theme."""
    for width, scheme, name in ((390, "dark", "phone"), (1240, "light", "light theme")):
        async with home(width, 1100, scheme) as (page, _errors, _token):
            await drawing(Pack(page, token), f"{name}, ")


async def main() -> int:
    names = [a for a in sys.argv[1:] if not a.startswith("--")]
    async with home(1240, 1100) as (page, errors, token):
        if "--reload" in sys.argv:
            entry = next(e for e in http("GET", "/api/config/config_entries/entry", token=token) if e["domain"] == "control_room")
            http("POST", f"/api/config/config_entries/entry/{entry['entry_id']}/reload", {}, token)
        await prepare(page)
        p = Pack(page, token)
        if not names or "drawing" in names:
            await drawing(p)
        for name, fn in ALL.items():
            if not names or name in names:
                try:
                    await fn(p)
                except Exception as err:  # noqa: BLE001 - one broken scene shouldn't hide the others
                    check(False, f"{name} stopped: {str(err)[:600]}")
                    await page.screenshot(path=f"{WORK}/shots/stopped-{name}.png")
        mine = [e for e in dict.fromkeys(errors) if any(k in e for k in ("control_room", "cr-", "libraries/dashboard"))]
        check(not mine, f"no errors of the pack's in the console {mine[:3] or ''}")
    if not names:
        await sizes(token)
    failed = [what for ok, what in CHECKS if not ok]
    print(f"\n{len(CHECKS) - len(failed)}/{len(CHECKS)} checks passed")
    for what in failed:
        print("  FAIL  " + what)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
