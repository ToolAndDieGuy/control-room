"""Fixtures for the Python tests (Home Assistant's own pytest-homeassistant). Run: sh dev/test.sh backend"""

from __future__ import annotations

import pytest

# import this repo's custom_components first, before the plugin's own testing config shadows it
import custom_components  # noqa: F401


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Load the integration from this repo's custom_components/."""
    return
