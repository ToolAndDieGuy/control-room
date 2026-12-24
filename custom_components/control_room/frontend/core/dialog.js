// A small confirmation dialog (no dependencies), shown over everything. `hold: true` makes the confirm button a
// press-and-hold (the Control Room rule for destructive actions: hold + confirm).
//   const ok = await confirmDialog({ title, text, details: ["line", ...], confirm: "Delete", danger: true, hold: true });

const HOLD_MS = 900;

const STYLE = `
  :host { position: fixed; inset: 0; z-index: 10000; display: grid; place-items: center; font-family: var(--ha-font-family-body, Roboto, sans-serif); }
  .scrim { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.45); }
  .box { position: relative; width: min(560px, calc(100vw - 32px)); max-height: calc(100vh - 64px); display: flex; flex-direction: column;
    background: var(--card-background-color, #fff); color: var(--primary-text-color, #212121);
    border-radius: var(--ha-dialog-border-radius, 16px); box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35); }
  h2 { margin: 0; padding: 20px 24px 8px; font-size: 1.25rem; font-weight: 500; }
  .body { padding: 0 24px 8px; overflow: auto; line-height: 1.45; }
  .body p { margin: 8px 0; }
  ul { margin: 8px 0; padding-left: 20px; max-height: 40vh; overflow: auto; font-family: var(--ha-font-family-code, monospace); font-size: 0.85rem; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px 16px; }
  button { font: inherit; font-weight: 500; border-radius: 20px; padding: 8px 18px; cursor: pointer; border: 1px solid var(--divider-color, #ccc);
    background: transparent; color: var(--primary-text-color); position: relative; overflow: hidden; }
  button.confirm { background: var(--primary-color, #03a9f4); border-color: transparent; color: var(--text-primary-color, #fff); }
  @supports (color: oklch(from red l c h)) { button.confirm { color: oklch(from var(--primary-color, #03a9f4) clamp(0, (0.72 - l) * 1000, 1) 0 0); } }
  button.confirm.danger { background: var(--error-color, #db4437); }
  button.confirm .fill { position: absolute; inset: 0; width: 0; background: rgba(255, 255, 255, 0.35); }
  button.confirm.holding .fill { width: 100%; transition: width ${HOLD_MS}ms linear; }
  button:focus-visible { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: 2px; }
  .hint { font-size: 0.8rem; color: var(--secondary-text-color); padding: 0 24px; }
`;

function defineDialog() {
  if (customElements.get("cr-confirm-dialog")) return;

  class CrConfirmDialog extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
    }

    open({ title = "Are you sure?", text = "", details = [], confirm = "Confirm", cancel = "Cancel", danger = false, hold = false }) {
      const root = this.shadowRoot;
      root.innerHTML = `<style>${STYLE}</style><div class="scrim"></div>
      <div class="box" role="alertdialog" aria-modal="true" aria-labelledby="t" aria-describedby="b">
        <h2 id="t"></h2><div class="body" id="b"></div>
        ${hold ? '<div class="hint">Press and hold to confirm.</div>' : ""}
        <div class="actions"><button class="cancel"></button><button class="confirm"><span class="fill"></span><span class="label"></span></button></div>
      </div>`;
      root.getElementById("t").textContent = title;
      const body = root.getElementById("b");
      for (const para of String(text).split("\n").filter(Boolean)) {
        const p = document.createElement("p");
        p.textContent = para;
        body.append(p);
      }
      if (details.length) {
        const ul = document.createElement("ul");
        for (const line of details.slice(0, 200)) {
          const li = document.createElement("li");
          li.textContent = line;
          ul.append(li);
        }
        if (details.length > 200) {
          const li = document.createElement("li");
          li.textContent = `… and ${details.length - 200} more`;
          ul.append(li);
        }
        body.append(ul);
      }
      const cancelBtn = root.querySelector(".cancel");
      const confirmBtn = root.querySelector(".confirm");
      cancelBtn.textContent = cancel;
      confirmBtn.querySelector(".label").textContent = confirm;
      confirmBtn.classList.toggle("danger", danger);
      return new Promise((resolve) => {
        let timer = null;
        const done = (value) => {
          clearTimeout(timer);
          this.remove();
          resolve(value);
        };
        cancelBtn.addEventListener("click", () => done(false));
        root.querySelector(".scrim").addEventListener("click", () => done(false));
        this.addEventListener("keydown", (ev) => {
          if (ev.key === "Escape") done(false);
        });
        if (!hold) {
          confirmBtn.addEventListener("click", () => done(true));
        } else {
          const startHold = (ev) => {
            ev.preventDefault();
            confirmBtn.classList.add("holding");
            timer = setTimeout(() => done(true), HOLD_MS);
          };
          const stopHold = () => {
            confirmBtn.classList.remove("holding");
            clearTimeout(timer);
          };
          confirmBtn.addEventListener("pointerdown", startHold);
          confirmBtn.addEventListener("pointerup", stopHold);
          confirmBtn.addEventListener("pointerleave", stopHold);
          confirmBtn.addEventListener("keydown", (ev) => {
            if ((ev.key === "Enter" || ev.key === " ") && !ev.repeat) startHold(ev);
          });
          confirmBtn.addEventListener("keyup", stopHold);
        }
        requestAnimationFrame(() => cancelBtn.focus());
      });
    }
  }

  customElements.define("cr-confirm-dialog", CrConfirmDialog);
}

/** Ask for confirmation; resolves true (confirmed) or false. */
export function confirmDialog(options = {}) {
  defineDialog();
  const dialog = document.createElement("cr-confirm-dialog");
  document.body.append(dialog);
  return dialog.open(options);
}
