// The settings of a card, in Home Assistant's card dialog and on the Board. The fields are the card's own (getConfigForm)
// and Home Assistant draws them (ha-form); what's done here is showing them as the card really works: what's usual is
// filled in, and a list written the short way ("light.kitchen") has rows like any other. What nobody touched is saved
// exactly as it was written.

import { fromForm, toForm } from "./form.js";

const TAG = "cr-card-editor";
const WAIT_MS = 8000;

/** Home Assistant's form arrives with its own card editors, so making one of those (never shown) brings it along. */
async function formReady() {
  if (customElements.get("ha-form")) return;
  const bring = async () => {
    const helpers = await window.loadCardHelpers?.();
    helpers?.createCardElement({ type: "button" });
    await customElements.whenDefined("hui-button-card");
    await customElements.get("hui-button-card").getConfigElement?.();
    await customElements.whenDefined("ha-form");
  };
  await Promise.race([bring().catch(() => {}), new Promise((resolve) => setTimeout(resolve, WAIT_MS))]);
}

class CardEditor extends HTMLElement {
  #hass;
  #config;
  #form;
  #element;

  /** What to draw: a card class (its form and its usual values). */
  set card(cls) {
    this.#form = { defaults: cls.defaults ?? {}, ...cls.getConfigForm() };
  }

  set hass(hass) {
    this.#hass = hass;
    if (this.#element) this.#element.hass = hass;
  }
  get hass() {
    return this.#hass;
  }

  setConfig(config) {
    this.#config = config;
    this.#show();
  }

  connectedCallback() {
    this.#show();
  }

  #show() {
    if (!this.#config || !this.isConnected) return;
    if (!this.#element) {
      this.#element = document.createElement("ha-form");
      Object.assign(this.#element, { schema: this.#form.schema, computeLabel: this.#form.computeLabel, computeHelper: this.#form.computeHelper });
      this.#element.addEventListener("value-changed", (event) => {
        event.stopPropagation();
        const config = fromForm(event.detail.value, this.#config, this.#form);
        this.#config = config;
        this.#element.data = event.detail.value;
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
      });
      this.append(this.#element);
    }
    this.#element.hass = this.#hass;
    this.#element.data = toForm(this.#config, this.#form);
  }
}

/** The editor element for a card class. */
export async function cardEditor(cls) {
  await formReady();
  if (!customElements.get(TAG)) customElements.define(TAG, CardEditor);
  const editor = document.createElement(TAG);
  editor.card = cls;
  return editor;
}
