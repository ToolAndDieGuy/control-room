# A Control Room card library (template)

Copy this folder to `/config/control_room/libraries/my-cards/` (Samba share, Studio Code Server or the File editor),
then in the **Control Room Center → Settings → Advanced**:

1. Press **Look for new libraries**. *My cards* appears, switched on (`"enabled": true` in `library.json`).
2. Refresh the browser. The loader imports the library on every page.
3. Add the card to any dashboard: `type: custom:my-hello-card` (it's also in the card picker).

## The rules

- **`library.json`** names the library (`id` must match `createLibrary({ id })`), lists its cards, and declares what
  they may ask Control Room's coordinator for (`permissions`) and which events they may hear (`listens`). The
  coordinator refuses anything else, and the Center shows these lists on the library's entry.
- **Import only** `/control_room/sdk.js` and your own files. The SDK gives you `createLibrary`, `ControlRoomCard`
  (a LitElement with Home Assistant's card interface done), Lit itself (`html`, `css`, …) and the ISA-101 tokens.
- **Talk only through the coordinator**: `this.cr.request("notify.toast", {...})` from a card. Common permissions:
  `ha.subscribeTemplate` (live templates via `watchTemplate`), `ha.callService`, `notify.toast`, `notify.confirm`,
  `nav.go`, `cards.create` (hold other cards, e.g. Mushroom's), `maintenance.scan`.
- Files are served under a content hash, so after editing a file press **Look for new libraries** and refresh the browser.

## Using card packs (Mushroom and friends)

A Control Room card can hold any other card, including a pack's: ask for `cards.create` in `permissions` and
`await this.cr.request("cards.create", { config: { type: "custom:mushroom-template-card", ... } })`, then set the
returned element's `hass` whenever yours changes. The built-in `cr-level-frame` card does exactly this.
