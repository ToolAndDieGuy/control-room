"""A house to test cards in, described by <config>/test_home.json: devices in areas that behave like real ones (a lock
that takes a moment, a door that moves, a light that ignores you), and days of history written into the recorder.

test_home.json: {"entities": [{"id": "light.kitchen", "name": "Kitchen light", "area": "Kitchen", "state": "on",
  "attrs": {...}, "labels": [...], "device": "Kitchen dimmer", "quirk": "deaf" | "slow" | "jams", "history": {...}}]}
"""

from __future__ import annotations

import json
from pathlib import Path

from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, label_registry as lr

from .history import write_history

DOMAIN = "cr_test_home"
PLATFORMS = [
    Platform.BINARY_SENSOR,
    Platform.BUTTON,
    Platform.CLIMATE,
    Platform.COVER,
    Platform.EVENT,
    Platform.FAN,
    Platform.LIGHT,
    Platform.LOCK,
    Platform.MEDIA_PLAYER,
    Platform.SELECT,
    Platform.SENSOR,
    Platform.SWITCH,
    Platform.UPDATE,
    Platform.WEATHER,
]


async def async_setup_entry(hass: HomeAssistant, entry) -> bool:
    """Everything in the file, then its areas and labels; `seed` writes the history."""
    path = Path(hass.config.path("test_home.json"))
    home = json.loads(await hass.async_add_executor_job(path.read_text, "utf-8"))
    hass.data[DOMAIN] = {"entities": home["entities"], "calls": []}
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    await hass.async_block_till_done(wait_background_tasks=False)
    areas, labels = ar.async_get(hass), lr.async_get(hass)
    devices, entities = dr.async_get(hass), er.async_get(hass)
    for item in home["entities"]:
        found = entities.async_get(item["id"])
        if found is None:
            continue
        if item.get("area") and found.device_id:
            area = areas.async_get_area_by_name(item["area"]) or areas.async_create(item["area"])
            devices.async_update_device(found.device_id, area_id=area.id)
        wanted = {(labels.async_get_label_by_name(n) or labels.async_create(n)).label_id for n in item.get("labels", [])}
        if wanted:
            entities.async_update_entity(item["id"], labels=wanted)
    # labels on things the file doesn't make (counters, automations from configuration.yaml)
    for name, members in (home.get("labels") or {}).items():
        label = (labels.async_get_label_by_name(name) or labels.async_create(name)).label_id
        for entity_id in members:
            if (found := entities.async_get(entity_id)) is not None:
                entities.async_update_entity(entity_id, labels={*found.labels, label})

    async def seed(_call) -> None:
        for action, data in home.get("start") or []:
            await hass.services.async_call(*action.split("."), data, blocking=True)
        await write_history(hass, home["entities"] + (home.get("history") or []))
        for entity_id, where in (home.get("people") or {}).items():
            if (person := hass.states.get(entity_id)) is not None:
                hass.states.async_set(entity_id, where, person.attributes)

    async def pause(call) -> None:
        for entity_id in call.data.get("entity_id", []):
            await hass.services.async_call("switch", "turn_on" if call.service == "pause" else "turn_off", {"entity_id": entity_id})

    hass.services.async_register(DOMAIN, "seed", seed)
    if home.get("functions"):  # stand-ins for the Functions Board's own actions
        for name in ("pause", "resume"):
            hass.services.async_register("functions_board", name, pause)
        hass.services.async_register("functions_board", "save_version", lambda call: hass.data[DOMAIN]["calls"].append(dict(call.data)))
    return True
