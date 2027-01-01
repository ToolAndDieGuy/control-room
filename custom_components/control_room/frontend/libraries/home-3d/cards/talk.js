// "Speak to the home": choose where, press, and speak. It is live: nothing is recorded, and nothing is kept.
import { css, html, nothing } from "/control_room/sdk.js";
import { interrupted, places, reach } from "../view/talk.js";
import { icon } from "./home-3d-card.js";

const WHY = { long: "That was five minutes, the longest it goes on.", microphone: "The microphone was taken away." };

export const talkButton = (card) =>
  card._talk && places(card.hass, card._talk).length
    ? html`<button type="button" class="wide-act talk-open" .press=${{ tap: (el) => card._openMenu({ talk: true }, el) }}>${icon("mic")}<span>${card._line.on ? "You are live" : "Speak to the home"}<small>${card._line.on ? "Press to see it" : "Live, in one room or everywhere"}</small></span></button>`
    : nothing;

export function talkMenu(card) {
  const line = card._line;
  const all = places(card.hass, card._talk);
  const chosen = card._talkTo;
  const where = chosen.length ? all.filter((p) => chosen.includes(p.id)).map((p) => p.name).join(", ") : "Everywhere";
  const live = line.on && line.listening > 0;
  const words = !line.on ? "Press, wait for Live, and speak" : live ? `Live: ${where}` : "Calling the speakers…";
  const pick = (id) => (card._talkTo = !id ? [] : chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const button = (id, name, on) => html`<button type="button" class="act small" aria-pressed=${on} ?disabled=${line.on} .press=${{ tap: () => pick(id) }}>${name}</button>`;
  return {
    name: "Speak to the home",
    parts: html`<div class="menu-head">${icon("mic")}<div><strong>Speak to the home</strong><small role="status">${words}</small></div>
        <button type="button" class="tool" aria-label="Close" .press=${{ tap: card._closeMenu }}>${icon("close")}</button></div>
      <div class="choices">${button(null, "Everywhere", !chosen.length)}${all.map((p) => button(p.id, p.name, chosen.includes(p.id)))}</div>
      <button type="button" class="talk ${live ? "live" : line.on ? "calling" : ""}" aria-pressed=${Boolean(line.on)} style="--level:${live ? Math.min(1, (line.level ?? 0) * 2) : 0}" .press=${{ tap: () => card._speak() }}><i></i>${icon("mic")}<span>${line.on ? "Press to stop" : "Press to speak"}</span></button>
      ${line.failed?.length ? html`<p role="alert">No answer from ${line.failed.map((id) => card.hass.states[id]?.attributes.friendly_name ?? id).join(", ")}.</p>` : nothing}
      ${card._talkTrouble ? html`<p role="alert">${card._talkTrouble}</p>` : html`<p>What you say is heard as you say it, a moment behind. Nothing is recorded.</p>`}`,
  };
}

export const WithTalk = (Base) =>
  class extends Base {
    static properties = { ...Base.properties, _line: { state: true }, _talkTo: { state: true }, _talkTrouble: { state: true } };

    constructor() {
      super();
      this._line = { on: false };
      this._talkTo = []; // names of rooms; none is everywhere
      this._talkTrouble = null;
    }

    _heardLine = (line) => {
      this._line = line;
      if (line.why) this._talkTrouble = WHY[line.why] ?? null;
    };

    async _speak() {
      if (this._line.on) return void this.cr.request("talk.stop").catch(() => {});
      this._talkTrouble = null;
      const may = await this.cr.request("talk.can");
      if (!may.can) return void (this._talkTrouble = may.why === "not_secure" ? "A browser only hands over the microphone on a secure address. Open Home Assistant at its https address, such as the one of Home Assistant Cloud, and it works from there." : "This device has no microphone a page can use.");
      const speakers = reach(places(this.hass, this._talk), this._talkTo, this._talk, this.hass);
      const resume = interrupted(this._players, speakers, this._talk, this.hass);
      this._line = { on: true, speakers, listening: 0 };
      try {
        await this.cr.request("talk.start", { speakers, resume, ...(this._talk.volume !== null && { volume: this._talk.volume / 100 }) }, { timeout: 90000 });
      } catch (err) {
        this._line = { on: false };
        this._talkTrouble = err?.message ?? String(err);
      }
    }

    disconnectedCallback() {
      super.disconnectedCallback();
      if (this._line.on) this.cr.request("talk.stop").catch(() => {}); // never an open microphone without its button on screen
    }
  };

export const talkStyles = css`
  .talk { position: relative; display: grid; justify-items: center; align-content: center; gap: 8px; width: 148px; height: 148px; margin: 6px auto; border-radius: 50%; background: var(--h3-fill); font-size: 14px; font-weight: 500; }
  .talk .icon { width: 44px; height: 44px; }
  .talk i { position: absolute; inset: 0; border-radius: 50%; border: 3px solid var(--h3-line); transform: scale(calc(1 + var(--level) * 0.14)); transition: transform 0.1s; }
  .talk.calling i { border-color: var(--cr-warning); animation: working 0.8s ease-in-out infinite alternate; }
  .talk.live { background: color-mix(in srgb, var(--cr-alarm) 30%, var(--h3-card)); }
  .talk.live i { border-color: var(--cr-alarm); }
  .menu .choices .act:disabled { opacity: 0.6; }
`;
