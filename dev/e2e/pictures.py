"""The pictures in the docs: every card of the pack in the made-up house, at phone width, some with their options open.

    python3 pictures.py [folder]      after prepare.sh, on a fresh test Home Assistant (default: docs/images)
"""

from __future__ import annotations

import asyncio
import io
from pathlib import Path
import sys
import time

from harness import BASE, home, ws
from pack import Pack, button, line, prepare
from PIL import Image, ImageDraw, ImageFont

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parents[2] / "docs/images"
SCALE = 2
WIDTH = 390
GROUND = (17, 17, 17)
FONT = next((f for f in ("/usr/share/fonts/opentype/inter/Inter-Medium.otf", "/usr/share/fonts/truetype/roboto/unhinted/RobotoTTF/Roboto-Medium.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf") if Path(f).exists()), None)


async def shots(p: Pack) -> dict[str, list[tuple[str, Image.Image]]]:
    """Every card as it's used: {sheet: [(its name, its picture), ...]}."""
    page = p.page
    out: dict[str, list[tuple[str, Image.Image]]] = {}

    async def take(sheet: str, name: str, card) -> None:
        await page.mouse.move(1, 1)
        await page.wait_for_timeout(450)
        out.setdefault(sheet, []).append((name, Image.open(io.BytesIO(await card.screenshot())).convert("RGB")))

    await ws(page, {"type": "frontend/set_user_data", "key": "control_room", "value": {"visit": {"last": int((time.time() - 20 * 3600) * 1000), "from": 0}}})
    await p.open("day", 4500)
    await take("top", "Situation", p.card("situation"))
    await take("top", "Since you last looked", p.card("recap"))
    await take("more", "Weather", p.card("weather"))
    log = p.card("log", "Perimeter")
    await log.get_by_label("Write a note").fill("Ice on the back steps, salted")
    await page.keyboard.press("Enter")
    await log.get_by_label("Write a note").blur()
    await take("more", "Log", log)
    await take("more", "Note", p.card("note", "How recirculation"))
    await take("more", "Section heading", p.card("heading", "Homestead"))

    await p.open("overview")
    alarms = p.card("alarms", "Litter robot")
    await p.hold(line(alarms, "Starlink backup"))
    await alarms.get_by_text("came and went").click()
    await take("top", "Alarms (one held, and what came and went)", alarms)
    await take("top", "Systems", p.card("systems"))
    await take("top", "Dependency chain", p.card("chain", "Start with Power"))

    await p.open("rooms")
    quick = p.card("controls", "Quick actions")
    await p.hold(line(quick, "Bookshelf"))
    await take("do", "Controls (one held)", quick)
    entry = p.card("entry")
    await p.confirm(button(entry, "Hold to lock up"))
    await p.sees(entry, "Not secured: Back door", 45)
    await take("do", "Doors and locks (after “lock up”)", entry)
    await take("do", "Room", p.card("room", "Living Room"))
    await take("do", "On right now", p.card("on-now"))

    await p.open("readings")
    await take("numbers", "Readings", p.card("readings"))
    await p.open("charts")
    trend = p.card("trend", "Living room air")
    box = await trend.locator(".panel").first.bounding_box()
    await page.mouse.move(box["x"] + box["width"] * 0.62, box["y"] + 90)
    await page.wait_for_timeout(300)
    out.setdefault("numbers", []).append(("Trend", Image.open(io.BytesIO(await trend.screenshot())).convert("RGB")))
    await take("numbers", "Trend, as a bar for each day", p.card("trend", "House energy"))
    await take("numbers", "Table", p.card("table", "Where it goes"))
    await take("machines", "When it ran", p.card("runtime"))

    await p.open("machines")
    await take("machines", "Machines", p.card("machine"))
    await take("machines", "Climate", p.card("climate"))
    await take("machines", "Flow", p.card("flow", "Supply"))
    await take("machines", "Settings", p.card("settings", "Recirculation"))

    await p.open("upkeep")
    upkeep = p.card("upkeep")
    await line(upkeep, "Furnace filter").click()
    await take("care", "Upkeep (one open)", upkeep)
    await take("care", "Batteries", p.card("batteries"))
    await take("care", "Not reporting", p.card("health"))
    functions = p.card("functions", "Chicken coop")
    await line(functions, "Hot water").click()
    await take("care", "Functions (one open)", functions)
    await take("care", "Updates", p.card("updates"))
    await take("more", "Coming up", p.card("next"))
    return out


def sheet(cards: list[tuple[str, Image.Image]], columns: int = 1) -> Image.Image:
    """Cards under their names, on the dashboard's own ground; the next one goes in the shortest column."""
    gap, label = 14 * SCALE, 26 * SCALE
    font = ImageFont.truetype(FONT, 12 * SCALE) if FONT else ImageFont.load_default()
    width = max(im.width for _, im in cards)
    heights = [gap] * columns
    places = []
    for _, im in cards:
        at = heights.index(min(heights))
        places.append((gap + at * (width + gap), heights[at]))
        heights[at] += label + im.height + gap // 2
    out = Image.new("RGB", (gap + columns * (width + gap), max(heights) + gap // 2), GROUND)
    draw = ImageDraw.Draw(out)
    for (name, im), (x, y) in zip(cards, places, strict=True):
        draw.text((x + 6 * SCALE, y + 6 * SCALE), name, font=font, fill=(158, 158, 158))
        out.paste(im, (x, y + label))
    return out


async def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    async with home(WIDTH, 3600, scale=SCALE) as (page, _errors, token):
        await prepare(page)
        sheets = await shots(Pack(page, token))
    for name, cards in sheets.items():
        picture = sheet(cards)
        picture.save(OUT / f"cards-{name}.png")
        print(name, picture.size, len(cards))
    pick = {"Situation", "Alarms (one held, and what came and went)", "Readings", "Trend", "Machines", "Doors and locks (after “lock up”)", "Upkeep (one open)", "Trend, as a bar for each day", "Batteries"}
    front = [card for cards in sheets.values() for card in cards if card[0] in pick]
    whole = sheet(front, 3)
    whole.resize((whole.width * 3 // 4, whole.height * 3 // 4), Image.LANCZOS).save(OUT / "cards.png")
    print("cards", whole.size)


if __name__ == "__main__":
    asyncio.run(main())
