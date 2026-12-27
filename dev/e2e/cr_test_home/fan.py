"""Test fans."""

from __future__ import annotations

from homeassistant.components.fan import FanEntity, FanEntityFeature

from .base import TestEntity, setup


class TestFan(TestEntity, FanEntity):
    """Three speeds."""

    _attr_supported_features = FanEntityFeature.SET_SPEED | FanEntityFeature.TURN_ON | FanEntityFeature.TURN_OFF
    _attr_speed_count = 3

    def __init__(self, item) -> None:
        super().__init__(item)
        self._attr_percentage = item.get("level", 66) if item.get("state") == "on" else 0

    async def async_set_percentage(self, percentage: int) -> None:
        await self.settle(lambda: setattr(self, "_attr_percentage", percentage))

    async def async_turn_on(self, percentage=None, preset_mode=None, **kwargs) -> None:
        await self.async_set_percentage(percentage or 66)

    async def async_turn_off(self, **kwargs) -> None:
        await self.async_set_percentage(0)


async_setup_entry = setup("fan", TestFan)
