"""Speaking live: what the microphone hears reaches the speakers at once, and nothing else can listen in."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

from helpers import setup_control_room, unload
from homeassistant.core import HomeAssistant, ServiceCall
import pytest

CONFIG = {"views": [{"title": "Overview", "cards": []}]}


@pytest.fixture(autouse=True)
def _quick():
    with patch("custom_components.control_room.talk.AGAIN", 0):
        yield


async def _ready(hass: HomeAssistant, tmp_path: Path) -> tuple[object, list[ServiceCall]]:
    hass.config.config_dir = str(tmp_path)
    hass.config.internal_url = "http://192.168.1.2:8123"
    hass.states.async_set("media_player.kitchen", "idle", {"volume_level": 0.3})
    entry = await setup_control_room(hass, config=CONFIG)
    calls: list[ServiceCall] = []

    async def note(call: ServiceCall) -> None:
        calls.append(call)

    for service in ("play_media", "volume_set", "media_play"):
        hass.services.async_register("media_player", service, note)
    return entry, calls


async def test_live(hass: HomeAssistant, hass_ws_client, hass_client_no_auth, tmp_path: Path) -> None:
    entry, calls = await _ready(hass, tmp_path)
    ws = await hass_ws_client(hass)
    await ws.send_json_auto_id(
        {"type": "control_room/talk/start", "speakers": ["media_player.kitchen"], "rate": 24000, "volume": 0.5, "resume": ["media_player.kitchen"]}
    )
    msg = await ws.receive_json()
    assert msg["success"]
    talk_id, handler = msg["id"], (await ws.receive_json())["event"]["handler"]
    await hass.async_block_till_done()
    assert [c.service for c in calls] == ["volume_set", "play_media"]
    url = calls[1].data["media_content_id"]
    assert url.startswith("http://192.168.1.2:8123/api/control_room/talk/")
    path = url.removeprefix("http://192.168.1.2:8123")

    # someone else can't speak on the same speaker meanwhile
    other = await hass_ws_client(hass)
    await other.send_json_auto_id({"type": "control_room/talk/start", "speakers": ["media_player.kitchen"], "rate": 24000})
    assert (await other.receive_json())["error"]["code"] == "busy"

    client = await hass_client_no_auth()
    assert (await client.get("/api/control_room/talk/guess.wav")).status == 404
    await ws.send_bytes(bytes([handler]) + b"\x01\x01" * 100)  # before anyone listens: gone, not kept
    speaker = await client.get(path)
    assert speaker.status == 200 and speaker.headers["Content-Type"] == "audio/wav"
    assert (await ws.receive_json())["event"] == {"listening": 1}
    head = await speaker.content.readexactly(44)
    assert head[:4] == b"RIFF" and head[36:40] == b"data"
    lead = await speaker.content.readexactly(192000)
    assert not any(lead)
    await ws.send_bytes(bytes([handler]) + b"\x02\x03" * 160)
    heard = await speaker.content.readexactly(1280)
    assert heard[4:] == b"\x02\x03" * 638, "twice as many, in both channels"

    await ws.send_json_auto_id({"type": "unsubscribe_events", "subscription": talk_id})
    assert (await ws.receive_json())["success"]
    assert await speaker.content.read() == b""
    await hass.async_block_till_done(wait_background_tasks=True)
    assert [c.service for c in calls] == ["volume_set", "play_media", "volume_set", "media_play"]
    assert calls[2].data["volume_level"] == 0.3
    assert (await client.get(path)).status == 404, "the address is dead once the talk is over"
    await unload(hass, entry)


async def test_closing_the_page_ends_it(hass: HomeAssistant, hass_ws_client, hass_client_no_auth, tmp_path: Path) -> None:
    entry, calls = await _ready(hass, tmp_path)
    ws = await hass_ws_client(hass)
    await ws.send_json_auto_id({"type": "control_room/talk/start", "speakers": ["media_player.kitchen"], "rate": 24000})
    assert (await ws.receive_json())["success"]
    await hass.async_block_till_done()
    path = calls[0].data["media_content_id"].removeprefix("http://192.168.1.2:8123")
    await ws.close()
    await hass.async_block_till_done(wait_background_tasks=True)
    client = await hass_client_no_auth()
    assert (await client.get(path)).status == 404
    await unload(hass, entry)
