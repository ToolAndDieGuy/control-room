"""Test covers."""

from __future__ import annotations

from homeassistant.components.cover import CoverEntity, CoverEntityFeature

from .base import TestEntity, setup


class TestCover(TestEntity, CoverEntity):
    """Opens and closes in two seconds."""

    _attr_supported_features = CoverEntityFeature.OPEN | CoverEntityFeature.CLOSE | CoverEntityFeature.STOP

    def __init__(self, item) -> None:
        super().__init__(item)
        self._attr_is_closed = item.get("state") != "open"

    async def _go(self, closed: bool) -> None:
        if self.deaf:
            return
        setattr(self, "_attr_is_closing" if closed else "_attr_is_opening", True)
        self.async_write_ha_state()

        def change() -> None:
            self._attr_is_closing = self._attr_is_opening = False
            self._attr_is_closed = closed

        await self.settle(change, 2)

    async def async_open_cover(self, **kwargs) -> None:
        await self._go(False)

    async def async_close_cover(self, **kwargs) -> None:
        await self._go(True)

    async def async_stop_cover(self, **kwargs) -> None:
        self._attr_is_closing = self._attr_is_opening = False
        self.async_write_ha_state()


async_setup_entry = setup("cover", TestCover)
