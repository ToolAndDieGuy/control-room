// Music: the player along the bottom while something plays, and the Music tab of the drawer with every speaker in the home.
// What is there to play comes from Music Assistant, through its own actions in Home Assistant.
import { css, html, nothing } from "/control_room/sdk.js";
import { REPEATS, clock, foundMusic, playing, reached } from "../view/music.js";
import { icon } from "./home-3d-card.js";

const media = (service, data, expect = null) => ({ action: `media_player.${service}`, data, expect });
const now = (card) => playing(card._players, card._player, card._now);
const art = (p) => html`<span class="art">${icon("media")}${p?.picture ? html`<img src=${p.picture} alt="" loading="lazy" @error=${(e) => (e.target.hidden = true)} />` : nothing}</span>`;
const words = (p) => [p.artist, p.album].filter(Boolean).join(", ");
const said = (card, p) => card._works.get(p.entity)?.text;

function keys(card, p, all) {
  const key = (name, sign, command, on) => html`<button type="button" class="tool" title=${name} aria-label=${name} aria-pressed=${on ?? nothing} .press=${{ tap: () => card._send(p.entity, command) }}>${icon(sign)}</button>`;
  return html`<div class="player-keys">
    ${all && p.can.shuffle ? key("Shuffle", "shuffle", media("shuffle_set", { shuffle: !p.shuffle }), p.shuffle) : nothing}
    ${p.can.previous ? key("Previous", "prev", media("media_previous_track")) : nothing}
    ${p.on ? key("Pause", "pause", "pause") : key("Play", "play", "play")}
    ${p.can.next ? key("Next", "next", media("media_next_track")) : nothing}
    ${all && p.can.repeat ? key(`Repeat: ${p.repeat}`, p.repeat === "one" ? "repeatOne" : "repeat", media("repeat_set", { repeat: REPEATS[p.repeat] ?? "all" }), p.repeat !== "off") : nothing}
  </div>`;
}

const slide = (e) => e.target.style.setProperty("--at", `${((e.target.value - e.target.min) / (e.target.max - e.target.min || 1)) * 100}%`);

function volume(card, p) {
  if (p.volume === null) return nothing;
  return html`<div class="loud"><button type="button" class="tool" title=${p.muted ? "Unmute" : "Mute"} aria-label=${p.muted ? `Unmute ${p.name}` : `Mute ${p.name}`} .press=${{ tap: () => card._send(p.entity, media("volume_mute", { is_volume_muted: !p.muted })) }}>${icon(p.muted ? "mute" : "volume")}</button>
    <input type="range" min="0" max="100" .value=${String(p.volume)} style="--at:${p.volume}%" aria-label="Volume of ${p.name}" @input=${slide} @change=${(e) => card._send(p.entity, "set", e.target.value / 100)} /></div>`;
}

/** Along the bottom of the card. */
export function renderPlayer(card) {
  const p = card._music?.bar && !card._draft && now(card);
  if (!p) return nothing;
  const others = card._players.filter((x) => x.on).length - (p.on ? 1 : 0);
  return html`<div class="player" role="region" aria-label="Playing">
    ${p.long ? html`<i class="gone" style="width:${(reached(p, card._now) / p.long) * 100}%"></i>` : nothing}
    <button type="button" class="what" title="Open Music" .press=${{ tap: () => card._openMusic(p.entity) }}>${art(p)}<span><b>${p.title || "Playing"}</b><small>${said(card, p) ?? (words(p) ? `${words(p)}. ${p.name}` : p.name)}${others > 0 ? ` and ${others} more` : ""}</small></span></button>
    ${keys(card, p, false)}${volume(card, p)}
  </div>`;
}

/** The Music tab. */
export function renderMusic(card) {
  const players = card._players;
  const p = players.find((x) => x.entity === card._player) ?? now(card) ?? players[0];
  if (!p) return html`<p class="calm">No speakers from Music Assistant.</p>`;
  const at = reached(p, card._now);
  const friends = p.can.group ? players.filter((x) => x.entity !== p.entity && x.can.group && !x.group && !x.missing) : [];
  const live = p.on || p.paused;
  return html`
    <section class="playing">
      <div class="playing-head">${art(live ? p : null)}<div><h2>${live ? p.title || "Playing" : p.name}</h2><small>${said(card, p) ?? (live ? words(p) || p.name : "Nothing playing")}</small>${live ? html`<small>${p.name}</small>` : nothing}</div></div>
      ${live && p.long ? html`<div class="seek"><input type="range" min="0" max=${p.long} step="1" ?disabled=${!p.can.seek} .value=${String(Math.round(at))} style="--at:${(at / p.long) * 100}%" aria-label="Place in the song" @input=${slide} @change=${(e) => card._send(p.entity, media("media_seek", { seek_position: Number(e.target.value) }))} /><small>${clock(at)}<span>${clock(p.long)}</span></small></div>` : nothing}
      ${keys(card, p, true)}${volume(card, p)}
      ${friends.length
        ? html`<h3>Play here too</h3><div class="choices">${friends.map((x) => {
            const inn = p.with.includes(x.entity);
            return html`<button type="button" class="act small" aria-pressed=${inn} .press=${{ tap: () => (inn ? card._send(x.entity, media("unjoin", {})) : card._send(p.entity, media("join", { group_members: [x.entity] }))) }}>${x.name}</button>`;
          })}</div>`
        : nothing}
    </section>
    <h3>Speakers</h3>
    <ul class="devices speakers">${players.map((x) => html`<li class=${x.entity === p.entity ? "spot" : ""}>
      <button type="button" class="what" .press=${{ tap: () => card._choosePlayer(x.entity) }}>${icon("media")}<span>${x.name}<small>${said(card, x) ?? (x.missing ? "Not reporting" : x.on ? x.title || "Playing" : x.paused ? "Paused" : "Quiet")}</small></span></button>
      ${x.on ? html`<button type="button" class="tool" title="Pause" aria-label="Pause ${x.name}" .press=${{ tap: () => card._send(x.entity, "pause") }}>${icon("pause")}</button>` : live && p.entity !== x.entity ? html`<button type="button" class="act small" .press=${{ tap: () => card._moveMusic(p, x) }}>Move here</button>` : nothing}
      ${x.entity !== p.entity ? volume(card, x) : nothing}</li>`)}</ul>
    <h3>Play something on ${p.name}</h3>
    <form class="find" @submit=${(e) => (e.preventDefault(), card._findMusic(e.target.querySelector("input").value.trim()))}><input type="search" placeholder="Song, artist, album or playlist" aria-label="Find music" /><button class="act">Find</button></form>
    ${card._finding ? html`<p class="calm">Looking…</p>` : nothing}
    ${card._found ? (card._found.length ? html`<ul class="devices finds">${card._found.map((x) => html`<li><button type="button" class="what" .press=${{ tap: () => card._playMusic(p, x) }}>${art({ picture: x.image })}<span>${x.name}<small>${x.by}</small></span>${icon("play")}</button></li>`)}</ul>` : html`<p class="calm">Nothing found.</p>`) : nothing}`;
}

/** What the card needs to do for it. */
export const WithMusic = (Base) =>
  class extends Base {
    static properties = { ...Base.properties, _player: { state: true }, _found: { state: true }, _finding: { state: true }, _tab: { state: true } };

    constructor() {
      super();
      this._players = [];
      this._player = null; // picked by hand
      this._found = null; // null: nothing looked for yet
      this._finding = false;
      this._tab = "home";
    }

    _openMusic(entity) {
      this._choosePlayer(entity);
      this._tab = "music";
      this._menu = null;
      if (!this._found) this._favourites();
      this._bring?.();
    }

    _choosePlayer(entity) {
      this._player = entity;
      this.renderRoot.querySelector(".list")?.scrollTo({ top: 0 });
    }

    _askMusic = async (action, more) => foundMusic(await this.cr.request(action, { player: this._player ?? this._players[0]?.entity, ...more }, { timeout: 50000 }));

    async _look(ask) {
      const turn = (this._turn = (this._turn ?? 0) + 1);
      this._finding = true;
      try {
        const found = await ask();
        if (turn === this._turn) this._found = found;
      } catch (err) {
        if (turn === this._turn) this._say(`Music Assistant: ${err?.message ?? err}`);
      } finally {
        if (turn === this._turn) this._finding = false;
      }
    }

    _findMusic = (name) => (name ? this._look(() => this._askMusic("music.search", { name })) : this._favourites());
    _favourites = () => this._look(() => this._askMusic("music.library"));

    _playMusic = (p, x) => this._send(p.entity, { action: "music_assistant.play_media", data: { media_id: x.uri, ...(x.type && { media_type: x.type }) }, expect: { states: ["playing", "buffering"] } });
    async _moveMusic(from, to) {
      if (await this._send(to.entity, { action: "music_assistant.transfer_queue", data: { source_player: from.entity, auto_play: true } })) this._player = to.entity;
    }
  };

export const musicStyles = css`
  .player { position: relative; flex: none; display: flex; align-items: center; gap: 10px; min-height: 64px; padding: 6px 16px 6px 12px; border-top: 1px solid var(--h3-line); background: color-mix(in srgb, var(--h3-card) 94%, var(--h3-ink)); }
  .player .gone { position: absolute; top: -1px; left: 0; height: 2px; background: var(--h3-accent); }
  .player .what { flex: 1 1 0; }
  .player .loud { flex: 0 1 220px; }
  .player .what b { display: block; font-weight: 600; }
  .player .what b, .player .what small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .art { position: relative; flex: none; width: 48px; height: 48px; display: grid; place-items: center; border-radius: 8px; overflow: hidden; background: var(--h3-fill); color: var(--h3-soft); }
  .art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .player-keys { display: flex; align-items: center; flex: none; }
  .player-keys .tool[aria-pressed="true"] { color: var(--h3-accent); }
  .player-keys .tool[aria-pressed="false"] { color: var(--h3-soft); }
  .loud { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .loud input { flex: 1; width: 100%; margin: 0; }
  .playing .player-keys { justify-content: center; gap: 10px; }
  .playing-head { display: flex; align-items: center; gap: 14px; margin: 4px 0 10px; }
  .playing-head .art { width: 84px; height: 84px; border-radius: 12px; }
  .playing-head h2 { overflow-wrap: anywhere; font-size: 18px; }
  .seek input { width: 100%; margin: 0; }
  .seek small { display: flex; justify-content: space-between; font-variant-numeric: tabular-nums; }
  .speakers li { flex-wrap: wrap; }
  .speakers .loud { flex: 1 0 100%; padding-inline-start: 22px; margin-top: -8px; }
  .find { display: flex; gap: 8px; margin: 6px 0; }
  .find input { flex: 1; }
  .finds .art { width: 40px; height: 40px; }
  .finds .what > .icon { margin-inline-start: auto; }
  @container home (max-width: 760px) { .player .loud { display: none; } .player { padding: 4px 8px; min-height: 58px; } }
`;
