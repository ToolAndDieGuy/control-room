"""`sensor.control_room_maintenance`: how many things the managed dashboard needs (the drift count)."""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorEntity, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .const import DOMAIN, NAME, SIGNAL_REPORT
from .data import DATA_KEY

ATTR_COUNTS = (
    "missing",
    "renamed",
    "new_devices",
    "parked_to_hide",
    "parked_to_show",
    "unavailable",
    "template_errors",
    "slow_templates",
    "heavy_templates",
    "refs",
)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    """The one sensor."""
    async_add_entities([MaintenanceSensor(hass, entry)])


class MaintenanceSensor(SensorEntity):
    """State: drift (missing + renamed + new devices + parked tiles to hide or show); counts in the attributes."""

    _attr_has_entity_name = True
    _attr_translation_key = "maintenance"
    _attr_native_unit_of_measurement = "items"
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_should_poll = False
    _unrecorded_attributes = frozenset({"last_scan", "dashboard_hash", "templates_checked"})

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self._attr_unique_id = f"{entry.entry_id}_maintenance"
        data = hass.data[DATA_KEY]
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name=NAME,
            entry_type=DeviceEntryType.SERVICE,
            manufacturer="ToolAndDieGuy",
            model="Dashboard control center",
            sw_version=data.version,
        )
        self._attr_extra_state_attributes = {}

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_REPORT, self._report))
        if (data := self.hass.data.get(DATA_KEY)) is not None and data.engine.report is not None:
            self._report(data.engine.report, write=False)

    @callback
    def _report(self, report: dict[str, Any], write: bool = True) -> None:
        counts = report.get("counts")
        dashboard = report.get("dashboard") or {}
        attrs: dict[str, Any] = {"status": report.get("status"), "dashboard": dashboard.get("url_path")}
        if counts is None:
            self._attr_native_value = None
        else:
            self._attr_native_value = counts["drift"]
            attrs.update({key: counts.get(key, 0) for key in ATTR_COUNTS})
            baseline = report.get("baseline")
            attrs["baseline"] = baseline.get("created_at") if baseline else None
            attrs["dashboard_hash"] = dashboard.get("hash")
            attrs["templates_checked"] = (report.get("templates") or {}).get("checked_at")
        attrs["last_scan"] = report.get("generated_at")
        self._attr_extra_state_attributes = attrs
        if write:
            self.async_write_ha_state()
