"""Speaking live through the speakers of the home (`control_room/talk/...`).

The browser sends what its microphone hears, in small pieces, over the websocket it is logged in on. Each piece goes
straight on to the speakers, which play an endless WAV from `/api/control_room/talk/<token>.wav`. Nothing is written
down or kept: a speaker that joins late hears from that moment on. The address needs no login, since a speaker has
none; its token can't be guessed and works only while the talk lasts.
"""

from __future__ import annotations

from array import array
import asyncio
from collections.abc import Callable
import contextlib
from dataclasses import dataclass, field
import logging
import secrets
import struct
from typing import Any

from aiohttp import web
from homeassistant.auth.permissions.const import POLICY_CONTROL
from homeassistant.components import websocket_api
from homeassistant.core import Context, HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.http import KEY_HASS, HomeAssistantView
from homeassistant.helpers.network import NoURLAvailableError, get_url
from homeassistant.util.hass_dict import HassKey
import voluptuous as vol

_LOGGER = logging.getLogger(__name__)

TALK_URL = "/api/control_room/talk/{token}.wav"
LONGEST = 300  # seconds
BEHIND = 25  # pieces a speaker may be behind before the oldest are left out, so it stays live
# A player starts once it has a certain amount of data, and stays that much behind for good. So the sound is sent larger than
# a voice needs, and begins with a second of silence: in Chrome that is 0.2 s to start and 1.1 s behind, instead of 4.5 and 2.5.
OUT_RATE = 48000
CHANNELS = 2
LEAD = 1.0
AGAIN = 2.5  # seconds after the last word before what was playing goes on
TALKS_KEY: HassKey[dict[str, Talk]] = HassKey("control_room_talks")


@dataclass
class Talk:
    """One person speaking."""

    token: str
    name: str
    speakers: list[str]
    tell: Callable[[dict[str, Any]], None]
    listeners: set[asyncio.Queue[bytes | None]] = field(default_factory=set)
    over: bool = False
    last: int = 0

    @callback
    def hear(self, piece: bytes) -> None:
        piece, self.last = widen(piece, self.last)
        for queue in self.listeners:
            while queue.qsize() >= BEHIND:
                queue.get_nowait()
            queue.put_nowait(piece)

    @callback
    def end(self) -> None:
        self.over = True
        for queue in self.listeners:
            queue.put_nowait(None)


def wav_head(rate: int) -> bytes:
    """The start of a WAV without an end: 16 bit."""
    return struct.pack(
        "<4sI4s4sIHHIIHH4sI", b"RIFF", 0xFFFFFFFF, b"WAVE", b"fmt ", 16, 1, CHANNELS, rate, rate * 2 * CHANNELS, 2 * CHANNELS, 16, b"data", 0xFFFFFFFF - 44
    )


def widen(piece: bytes, last: int) -> tuple[bytes, int]:
    """24000 a second in one channel to 48000 in two: halfway values in between, each twice."""
    heard = array("h", piece)
    out = array("h", bytes(len(piece) * 4))
    for i, now in enumerate(heard):
        half = (last + now) >> 1
        out[i * 4 : i * 4 + 4] = array("h", (half, half, now, now))
        last = now
    return out.tobytes(), last


class TalkView(HomeAssistantView):
    """What a speaker plays."""

    url = TALK_URL
    name = "api:control_room:talk"
    requires_auth = False
    cors_allowed = True

    async def get(self, request: web.Request, token: str) -> web.StreamResponse:
        talk = request.app[KEY_HASS].data.get(TALKS_KEY, {}).get(token)
        if talk is None or talk.over:
            return web.Response(status=404)
        response = web.StreamResponse(headers={"Content-Type": "audio/wav", "Cache-Control": "no-store", "Accept-Ranges": "none"})
        response.enable_chunked_encoding()
        await response.prepare(request)
        if request.method == "HEAD":
            return response
        queue: asyncio.Queue[bytes | None] = asyncio.Queue()
        talk.listeners.add(queue)
        talk.tell({"listening": len(talk.listeners)})
        try:
            await response.write(wav_head(OUT_RATE) + bytes(int(OUT_RATE * LEAD) * 2 * CHANNELS))
            while (piece := await queue.get()) is not None:
                await response.write(piece)
            await response.write_eof()
        except (ConnectionError, asyncio.CancelledError):
            pass  # the speaker went on to something else
        finally:
            talk.listeners.discard(queue)
            if not talk.over:
                talk.tell({"listening": len(talk.listeners)})
        return response


@callback
def async_register(hass: HomeAssistant) -> None:
    """Register the commands and the address (once, from async_setup)."""
    hass.data[TALKS_KEY] = {}
    websocket_api.async_register_command(hass, ws_talk)
    hass.http.register_view(TalkView())


@websocket_api.websocket_command(
    {
        vol.Required("type"): "control_room/talk/start",
        vol.Required("speakers"): vol.All(cv.ensure_list, [cv.entity_domain("media_player")], vol.Length(min=1, max=30)),
        vol.Required("rate"): 24000,
        vol.Optional("volume"): vol.All(vol.Coerce(float), vol.Range(min=0, max=1)),
        vol.Optional("resume", default=list): vol.All([cv.entity_domain("media_player")], vol.Length(max=30)),
    }
)
@callback
def ws_talk(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Open the line. It is closed by unsubscribing, as it is when the browser goes away."""
    talks = hass.data[TALKS_KEY]
    speakers: list[str] = list(dict.fromkeys(msg["speakers"]))
    for entity in {*speakers, *msg["resume"]}:
        if not connection.user.permissions.check_entity(entity, POLICY_CONTROL):
            connection.send_error(msg["id"], websocket_api.ERR_UNAUTHORIZED, f"Not allowed to use {entity}")
            return
    if busy := next((t for t in talks.values() if set(t.speakers) & set(speakers)), None):
        connection.send_error(msg["id"], "busy", f"{busy.name or 'Someone'} is speaking there")
        return
    try:
        address = get_url(hass, allow_cloud=False, allow_external=False, prefer_external=False)
    except NoURLAvailableError:
        connection.send_error(msg["id"], "no_address", "Home Assistant has no address at home that a speaker can use (Settings > System > Network)")
        return

    @callback
    def tell(event: dict[str, Any]) -> None:
        connection.send_event(msg["id"], event)

    talk = Talk(secrets.token_urlsafe(24), connection.user.name or "", speakers, tell)
    talks[talk.token] = talk
    context = connection.context(msg)
    before = {
        entity: state.attributes.get("volume_level") for entity in speakers if (state := hass.states.get(entity)) is not None
    }

    @callback
    def heard(_hass: HomeAssistant, _connection: websocket_api.ActiveConnection, piece: bytes) -> None:
        if not talk.over and len(piece) % 2 == 0 and len(piece) <= 65536:
            talk.hear(piece)

    handler, forget = connection.async_register_binary_handler(heard)
    line = hass.async_create_background_task(
        _call(hass, context, talk, address + TALK_URL.format(token=talk.token), msg.get("volume")), "control_room talk"
    )

    @callback
    def close() -> None:
        if talk.over:
            return
        talk.end()
        limit.cancel()
        forget()
        line.cancel()
        talks.pop(talk.token, None)
        hass.async_create_background_task(_hang_up(hass, context, before if "volume" in msg else {}, msg["resume"]), "control_room talk ends")

    @callback
    def too_long() -> None:
        tell({"over": "long"})
        close()

    limit = hass.loop.call_later(LONGEST, too_long)
    connection.subscriptions[msg["id"]] = close
    connection.send_result(msg["id"])
    tell({"handler": handler})


async def _service(hass: HomeAssistant, context: Context, service: str, data: dict[str, Any]) -> str | None:
    try:
        await hass.services.async_call("media_player", service, data, blocking=True, context=context)
    except Exception as err:
        _LOGGER.warning("%s: %s failed: %s", data["entity_id"], service, err)
        return str(err)
    return None


async def _call(hass: HomeAssistant, context: Context, talk: Talk, url: str, volume: float | None) -> None:
    """Have every speaker listen in."""

    async def one(entity: str) -> None:
        if volume is not None:
            await _service(hass, context, "volume_set", {"entity_id": entity, "volume_level": volume})
        trouble = await _service(
            hass,
            context,
            "play_media",
            {
                "entity_id": entity,
                "media_content_id": url,
                "media_content_type": "audio/wav",
                "extra": {"stream_type": "LIVE", "title": talk.name or "Live", "metadata": {"metadataType": 0, "title": "Speaking live"}},
            },
        )
        if trouble and not talk.over:
            talk.tell({"failed": entity, "text": trouble})

    await asyncio.gather(*(one(entity) for entity in talk.speakers))


async def _hang_up(hass: HomeAssistant, context: Context, volumes: dict[str, float | None], resume: list[str]) -> None:
    """Let the last words out, then put the volume back and go on with what was playing."""
    with contextlib.suppress(asyncio.CancelledError):
        await asyncio.sleep(AGAIN)
        for entity, level in volumes.items():
            if level is not None:
                await _service(hass, context, "volume_set", {"entity_id": entity, "volume_level": level})
        for entity in resume:
            await _service(hass, context, "media_play", {"entity_id": entity})
