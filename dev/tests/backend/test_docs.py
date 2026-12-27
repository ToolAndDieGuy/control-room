"""The examples in the docs are real YAML, each for a card that exists."""

from __future__ import annotations

import json
from pathlib import Path
import re

import pytest
import yaml

ROOT = Path(__file__).parents[3]
PACK = ROOT / "custom_components/control_room/frontend/libraries/dashboard/library.json"
EXAMPLES = re.findall(r"```yaml\n(.*?)```", (ROOT / "docs/DASHBOARD-CARDS.md").read_text(encoding="utf-8"), re.S)
CARDS = {f"custom:{card['type']}" for card in json.loads(PACK.read_text(encoding="utf-8"))["cards"]}


@pytest.mark.parametrize("example", EXAMPLES, ids=lambda text: text.split("\n")[0].replace("type: custom:", ""))
def test_example_is_yaml(example: str) -> None:
    """It parses, names a card, and no remark ended up inside a value."""
    config = yaml.safe_load(example)
    assert isinstance(config, dict)
    if "type" in config:
        assert config["type"] in CARDS
    assert "  " not in json.dumps(config, ensure_ascii=False).replace("\\n  ", ""), "a remark without its #"


def test_every_card_has_an_example() -> None:
    """Nothing is left out."""
    assert {yaml.safe_load(text).get("type") for text in EXAMPLES} >= CARDS
