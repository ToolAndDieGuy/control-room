// From Control Room's dashboard cards (libraries/dashboard/kit/press.js), so a press feels the same here.
// Tap, hold and hold-to-confirm for every button of a card, from one set of listeners on its root.
//
//   html`<button .press=${{ tap: fn, hold: fn }}>`            hold: after half a second
//   html`<button .press=${{ hold: fn, confirm: true, tap: hint }}>`   hold until the button has filled (CSS follows
//                                                             its data-holding attribute); a tap only runs `hint`
// Works with a mouse, a finger and the keyboard, and lets go when the finger starts to scroll.

const HOLD_MS = 500;
export const CONFIRM_MS = 900;
const SLIP_PX = 10;

const pressed = (event, root) => {
  for (const node of event.composedPath()) {
    if (node === root) return null;
    if (node?.press) return node;
  }
  return null;
};

export function attachPress(root) {
  let now = null;

  const release = () => {
    if (!now) return;
    clearTimeout(now.timer);
    now.el.removeAttribute("data-holding");
    window.removeEventListener("pointerup", release);
    window.removeEventListener("pointercancel", release);
    window.removeEventListener("pointermove", slipped);
  };
  const slipped = (event) => {
    if (now && Math.hypot(event.clientX - now.x, event.clientY - now.y) > SLIP_PX) release();
  };
  const begin = (el, x = 0, y = 0) => {
    release();
    const { press } = el;
    now = { el, x, y, held: false, timer: null };
    if (!press.hold) return;
    if (press.confirm) el.setAttribute("data-holding", "");
    now.timer = setTimeout(
      () => {
        now.held = true;
        el.removeAttribute("data-holding");
        window.dispatchEvent(new CustomEvent("haptic", { detail: press.confirm ? "success" : "medium" }));
        press.hold(el);
      },
      press.confirm ? CONFIRM_MS : HOLD_MS,
    );
  };

  root.addEventListener("pointerdown", (event) => {
    const el = event.button ? null : pressed(event, root);
    if (!el || el.disabled) return;
    begin(el, event.clientX, event.clientY);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("pointermove", slipped);
  });
  root.addEventListener("click", (event) => {
    const el = pressed(event, root);
    if (!el || el.disabled) return;
    const held = now?.el === el && now.held;
    now = null;
    if (!held) el.press.tap?.(el, event);
  });
  root.addEventListener("contextmenu", (event) => {
    if (pressed(event, root)?.press.hold) event.preventDefault();
  });
  // the keyboard: Enter or Space is a tap (the button's own click), and held down it fills a confirming button
  root.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const el = pressed(event, root);
    if (!el?.press.confirm || el.disabled) return;
    event.preventDefault();
    if (!event.repeat) begin(el);
  });
  root.addEventListener("keyup", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const el = pressed(event, root);
    if (!el?.press.confirm) return;
    const held = now?.held;
    release();
    now = null;
    if (!held) el.press.tap?.(el, event);
  });
}
