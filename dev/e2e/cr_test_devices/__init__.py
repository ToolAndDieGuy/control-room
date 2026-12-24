"""Stand-in devices for the end-to-end run: twenty switches that remember every time they're switched, and (added
later by the `arrive` action) three new pieces of hardware and 23 service-type entries."""

from homeassistant.const import Platform
from homeassistant.helpers.dispatcher import async_dispatcher_send

DOMAIN = "cr_test_devices"


async def async_setup_entry(hass, entry):
    """Set up the switches and the action that makes new devices arrive."""
    hass.data[DOMAIN] = {"switched": 0}
    await hass.config_entries.async_forward_entry_setups(entry, [Platform.SWITCH])

    async def arrive(_call):
        async_dispatcher_send(hass, f"{DOMAIN}_arrive")

    hass.services.async_register(DOMAIN, "arrive", arrive)
    return True
