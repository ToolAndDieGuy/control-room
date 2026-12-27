"""Adds the test home (end-to-end run only)."""

from homeassistant.config_entries import ConfigFlow


class TestHomeFlow(ConfigFlow, domain="cr_test_home"):
    """One step, nothing to fill in."""

    async def async_step_user(self, user_input=None):
        """Add the entry."""
        return self.async_create_entry(title="Test home", data={})
