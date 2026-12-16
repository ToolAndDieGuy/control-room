// Design tokens: ISA-101 style. Grey is normal; colour only for the abnormal: blue = running/advisory,
// amber = warning, red = alarm. The colours follow the theme's own named colours (the same ones Mushroom's
// icon_color uses) unless overridden on the Center's Settings page. Plain strings, no DOM work at import.

export const LEVELS = Object.freeze(["normal", "advisory", "warning", "alarm"]);

/** CSS custom properties to put on a :host (wrap with Lit's unsafeCSS). */
export const TOKENS_CSS = `
  --cr-normal: var(--cr-color-normal, rgb(var(--rgb-grey, 158, 158, 158)));
  --cr-advisory: var(--cr-color-advisory, rgb(var(--rgb-blue, 33, 150, 243)));
  --cr-warning: var(--cr-color-warning, rgb(var(--rgb-amber, 255, 193, 7)));
  --cr-alarm: var(--cr-color-alarm, rgb(var(--rgb-red, 244, 67, 54)));
  --cr-radius: var(--ha-card-border-radius, 12px);
  --cr-gap: 12px;
`;

/** A level name from a number (0..3) or a name; anything else is normal. */
export function levelName(level) {
  if (typeof level === "number" && Number.isFinite(level)) return LEVELS[Math.max(0, Math.min(3, Math.round(level)))];
  const n = Number(level);
  if (level !== "" && level !== null && Number.isFinite(n)) return levelName(n);
  return LEVELS.includes(level) ? level : "normal";
}

export const levelVar = (level) => `var(--cr-${levelName(level)})`;

/** Put the Settings page's colour overrides on the document (empty = the theme's own). */
export function applyColorOverrides(colors, root = globalThis.document?.documentElement) {
  if (!root?.style) return;
  for (const level of LEVELS) {
    const value = colors?.[level];
    if (value) root.style.setProperty(`--cr-color-${level}`, value);
    else root.style.removeProperty(`--cr-color-${level}`);
  }
}
