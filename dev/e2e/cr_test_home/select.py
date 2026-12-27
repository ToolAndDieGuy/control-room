"""Test selects."""

from __future__ import annotations

from homeassistant.components.select import SelectEntity

from .base import TestEntity, setup


class TestSelect(TestEntity, SelectEntity):
    """One of a few options."""

    def __init__(self, item) -> None:
        super().__init__(item)
        self._attr_options = item.get("options", [])
        self._attr_current_option = item.get("state") if item.get("state") in self._attr_options else None

    async def async_select_option(self, option: str) -> None:
        await self.settle(lambda: setattr(self, "_attr_current_option", option))


async_setup_entry = setup("select", TestSelect)
