"""Test switches."""

from __future__ import annotations

from homeassistant.components.switch import SwitchEntity

from .base import TestEntity, setup


class TestSwitch(TestEntity, SwitchEntity):
    """A plug, a relay, a function's Pause."""

    def __init__(self, item) -> None:
        super().__init__(item)
        self._attr_is_on = item.get("state") == "on"

    async def async_turn_on(self, **kwargs) -> None:
        await self.settle(lambda: setattr(self, "_attr_is_on", True))

    async def async_turn_off(self, **kwargs) -> None:
        await self.settle(lambda: setattr(self, "_attr_is_on", False))


async_setup_entry = setup("switch", TestSwitch)
