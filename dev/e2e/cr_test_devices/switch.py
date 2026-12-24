"""The test switches."""

from homeassistant.components.switch import SwitchEntity
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect

DOMAIN = "cr_test_devices"


class TestSwitch(SwitchEntity):
    """A switch that counts how often it's used."""

    _attr_should_poll = False

    def __init__(self, name: str, on: bool = False, device: DeviceInfo | None = None, available: bool = True) -> None:
        self._attr_name = name
        self._attr_unique_id = name.lower().replace(" ", "_")
        self._attr_is_on = on
        self._attr_device_info = device
        self._attr_available = available

    async def async_turn_on(self, **kwargs) -> None:
        """Count it."""
        await self._set(True)

    async def async_turn_off(self, **kwargs) -> None:
        """Count it."""
        await self._set(False)

    async def _set(self, on: bool) -> None:
        self.hass.data[DOMAIN]["switched"] += 1
        self._attr_is_on = on
        self.async_write_ha_state()


async def async_setup_entry(hass, entry, async_add_entities):
    """The switches; and the new devices once asked for."""
    async_add_entities(
        [TestSwitch(f"Test plug {i}", on=i % 3 == 1) for i in range(1, 21)]
        + [TestSwitch("Christmas lights", available=False), TestSwitch("Porch lights", available=False)]
    )

    def arrive() -> None:
        def device(name: str, model: str) -> DeviceInfo:
            return DeviceInfo(identifiers={(DOMAIN, name)}, name=name, manufacturer="Third Reality", model=model)

        async_add_entities(
            [
                TestSwitch("Christmas tree", device=device("Christmas tree", "Smart plug")),
                TestSwitch("Hallway candles", device=device("Hallway candles", "Smart plug")),
                TestSwitch("Garage heater", device=device("Garage heater", "Smart plug with power")),
            ]
        )
        registry = dr.async_get(hass)
        for i in range(23):
            registry.async_get_or_create(
                config_entry_id=entry.entry_id,
                identifiers={(DOMAIN, f"function-{i}")},
                name=f"Function {i}",
                entry_type=DeviceEntryType.SERVICE,
            )

    entry.async_on_unload(async_dispatcher_connect(hass, f"{DOMAIN}_arrive", lambda: hass.loop.call_soon_threadsafe(arrive)))
