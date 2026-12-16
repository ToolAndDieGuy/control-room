"""Setup: one entry, choosing the dashboard to manage (changeable later on the Center's Settings page)."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers.selector import SelectOptionDict, SelectSelector, SelectSelectorConfig, SelectSelectorMode
import voluptuous as vol

from . import lovelace_source
from .const import CONF_DASHBOARD, DEFAULT_DASHBOARD, DOMAIN, NAME


class ControlRoomConfigFlow(ConfigFlow, domain=DOMAIN):
    """Add Control Room."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Pick the dashboard to manage."""
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        if user_input is not None:
            return self.async_create_entry(title=NAME, data={CONF_DASHBOARD: user_input[CONF_DASHBOARD]})
        dashboards = lovelace_source.list_dashboards(self.hass)
        options = [SelectOptionDict(value=d["url_path"], label=f"{d['title']} (/{d['url_path']}, {d['mode']})") for d in dashboards]
        paths = [d["url_path"] for d in dashboards]
        default = DEFAULT_DASHBOARD if DEFAULT_DASHBOARD in paths else (paths[0] if paths else DEFAULT_DASHBOARD)
        schema = vol.Schema(
            {
                vol.Required(CONF_DASHBOARD, default=default): SelectSelector(
                    SelectSelectorConfig(options=options, mode=SelectSelectorMode.DROPDOWN, custom_value=True)
                )
            }
        )
        return self.async_show_form(step_id="user", data_schema=schema)
