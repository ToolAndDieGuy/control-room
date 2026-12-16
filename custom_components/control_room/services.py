"""Home Assistant actions: `control_room.scan` and `control_room.backup_dashboard` (for automations and scripts)."""

from __future__ import annotations

from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
import voluptuous as vol

from . import lovelace_source
from .const import DOMAIN
from .data import DATA_KEY, ControlRoomData

SCAN_SCHEMA = vol.Schema({vol.Optional("templates", default=False): cv.boolean})
BACKUP_SCHEMA = vol.Schema({vol.Optional("reason", default="scheduled"): vol.All(cv.string, vol.Length(min=1, max=200))})


def _loaded(hass: HomeAssistant) -> ControlRoomData:
    data = hass.data.get(DATA_KEY)
    if data is None:
        raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")
    return data


@callback
def async_register(hass: HomeAssistant) -> None:
    """Register the actions (once, from async_setup)."""

    async def scan(call: ServiceCall) -> ServiceResponse:
        data = _loaded(hass)
        report = await data.engine.async_scan(templates=call.data["templates"])
        return {"status": report.get("status"), "counts": report.get("counts")}

    async def backup_dashboard(call: ServiceCall) -> ServiceResponse:
        data = _loaded(hass)
        url_path = data.store.settings.get("dashboard")
        config = await lovelace_source.async_get_config(hass, url_path)
        if config is None:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="dashboard_not_found", translation_placeholders={"dashboard": str(url_path)}
            )
        meta = await data.backups.async_create(url_path, config, call.data["reason"])
        return {"backup": meta}

    hass.services.async_register(DOMAIN, "scan", scan, schema=SCAN_SCHEMA, supports_response=SupportsResponse.OPTIONAL)
    hass.services.async_register(
        DOMAIN, "backup_dashboard", backup_dashboard, schema=BACKUP_SCHEMA, supports_response=SupportsResponse.OPTIONAL
    )
