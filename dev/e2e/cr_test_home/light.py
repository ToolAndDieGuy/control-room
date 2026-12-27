"""Test lights."""

from __future__ import annotations

from homeassistant.components.light import ATTR_BRIGHTNESS, ColorMode, LightEntity

from .base import TestEntity, setup


class TestLight(TestEntity, LightEntity):
    """On, off and (unless `onoff`) dimmable."""

    def __init__(self, item) -> None:
        super().__init__(item)
        mode = ColorMode.ONOFF if item.get("onoff") else ColorMode.BRIGHTNESS
        self._attr_supported_color_modes = {mode}
        self._attr_color_mode = mode
        self._attr_is_on = item.get("state") == "on"
        self._attr_brightness = round(item.get("level", 100) * 2.55)

    async def async_turn_on(self, **kwargs) -> None:
        def change() -> None:
            self._attr_is_on = True
            self._attr_brightness = kwargs.get(ATTR_BRIGHTNESS, self._attr_brightness)

        await self.settle(change)

    async def async_turn_off(self, **kwargs) -> None:
        await self.settle(lambda: setattr(self, "_attr_is_on", False))


async_setup_entry = setup("light", TestLight)
