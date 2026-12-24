"""Stand-in devices for the end-to-end run: twenty switches that remember every time they're switched, and (added
later by the `arrive` action) three new pieces of hardware and 23 service-type entries."""

import asyncio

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

    async def churn(call):
        """Ten readings that change ten times a second, for a while."""

        async def run():
            for n in range(int(call.data.get("seconds", 60)) * 10):
                for i in range(10):
                    hass.states.async_set(f"sensor.churn_{i}", str(n))
                await asyncio.sleep(0.1)

        entry.async_create_background_task(hass, run(), "churn")

    hass.services.async_register(DOMAIN, "churn", churn)
    return True
