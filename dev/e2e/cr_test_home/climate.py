"""Test thermostats."""

from __future__ import annotations

from homeassistant.components.climate import ClimateEntity, ClimateEntityFeature, HVACAction, HVACMode
from homeassistant.const import UnitOfTemperature

from .base import TestEntity, setup


class TestClimate(TestEntity, ClimateEntity):
    """A target, a mode and a fan."""

    _attr_temperature_unit = UnitOfTemperature.FAHRENHEIT
    _attr_supported_features = (
        ClimateEntityFeature.TARGET_TEMPERATURE | ClimateEntityFeature.FAN_MODE | ClimateEntityFeature.TURN_ON | ClimateEntityFeature.TURN_OFF
    )
    _attr_target_temperature_step = 1
    _attr_min_temp = 55
    _attr_max_temp = 90

    def __init__(self, item) -> None:
        super().__init__(item)
        attrs = item.get("attrs", {})
        self._attr_hvac_modes = [HVACMode(m) for m in attrs.get("modes", ["off", "heat", "cool", "heat_cool"])]
        self._attr_hvac_mode = HVACMode(item.get("state", "heat"))
        self._attr_hvac_action = HVACAction(attrs["action"]) if attrs.get("action") else None
        self._attr_current_temperature = attrs.get("current", 68)
        self._attr_target_temperature = attrs.get("target", 68)
        self._attr_current_humidity = attrs.get("humidity")
        self._attr_fan_modes = ["auto", "low", "high"]
        self._attr_fan_mode = "auto"

    async def async_set_temperature(self, **kwargs) -> None:
        await self.settle(lambda: setattr(self, "_attr_target_temperature", kwargs["temperature"]), 0.4)

    async def async_set_hvac_mode(self, hvac_mode) -> None:
        await self.settle(lambda: setattr(self, "_attr_hvac_mode", hvac_mode))

    async def async_set_fan_mode(self, fan_mode) -> None:
        await self.settle(lambda: setattr(self, "_attr_fan_mode", fan_mode))

    async def async_turn_off(self) -> None:
        await self.async_set_hvac_mode(HVACMode.OFF)


async_setup_entry = setup("climate", TestClimate)
