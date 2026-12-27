"""What every test entity shares."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Any

from homeassistant.const import EntityCategory
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity import Entity

DOMAIN = "cr_test_home"


class TestEntity(Entity):
    """One entity from the file."""

    _attr_should_poll = False

    def __init__(self, item: dict[str, Any]) -> None:
        self.item = item
        self.entity_id = item["id"]
        self._attr_unique_id = item["id"]
        self._attr_name = item["name"]
        self._attr_available = item.get("state") != "unavailable"
        self._attr_icon = item.get("icon")
        self._attr_device_class = item.get("device_class")
        self._attr_entity_category = EntityCategory(item["category"]) if item.get("category") else None
        self.quirk = item.get("quirk")
        device = item.get("device") or item["name"]
        ids = {tuple(item["identifier"])} if item.get("identifier") else {(DOMAIN, device)}
        self._attr_device_info = DeviceInfo(
            identifiers=ids,
            name=device,
            manufacturer=item.get("maker", "Test home"),
            model=item.get("model", "Test device"),
            configuration_url=item.get("url"),
            entry_type=DeviceEntryType.SERVICE if item.get("service") else None,
        )

    @property
    def deaf(self) -> bool:
        return self.quirk == "deaf"

    async def settle(self, change: Callable[[], None], seconds: float = 0.15) -> None:
        """What was asked for happens a moment later, unless this one doesn't listen."""
        if self.deaf:
            return

        async def later() -> None:
            await asyncio.sleep(4 if self.quirk == "slow" else seconds)
            change()
            self.async_write_ha_state()

        self.hass.async_create_background_task(later(), f"settle {self.entity_id}")


def setup(domain: str, make: Callable[[dict[str, Any]], TestEntity]):
    """The platform's setup function."""

    async def async_setup_entry(hass, entry, async_add_entities) -> None:
        async_add_entities([make(item) for item in hass.data[DOMAIN]["entities"] if item["id"].startswith(f"{domain}.")])

    return async_setup_entry
