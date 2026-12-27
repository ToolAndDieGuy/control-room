// The pack's one look. A calm box of lines and cells; grey is normal, and colour always means something:
//   blue    running, or for your information     amber  look at this soon     red  act now
// Every card uses these classes, so a change here changes them all.

import { TOKENS_CSS, css, unsafeCSS } from "../../../sdk/index.js";
import { CONFIRM_MS } from "./press.js";

export const kitStyles = css`
  :host {
    ${unsafeCSS(TOKENS_CSS)}
    display: block;
    container-type: inline-size;
    --in: calc(var(--cr-radius) * 0.75);
    --cell: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
    --line: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
    --quiet: var(--secondary-text-color);
    --level: var(--cr-normal);
  }
  :host([hidden]) {
    display: none;
  }
  * {
    box-sizing: border-box;
  }
  ha-card {
    padding: 8px;
    height: 100%;
    overflow: hidden;
  }
  .normal {
    --level: var(--cr-normal);
  }
  .advisory,
  .on {
    --level: var(--cr-advisory);
  }
  .warning {
    --level: var(--cr-warning);
  }
  .alarm {
    --level: var(--cr-alarm);
  }

  /* the title line */
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 32px;
    padding: 2px 8px 6px;
    border: 0;
    background: none;
    color: var(--primary-text-color);
    font: inherit;
    text-align: start;
  }
  .head > ha-icon {
    --mdc-icon-size: 20px;
    color: var(--quiet);
  }
  .head .title {
    font-size: 0.9375rem;
    font-weight: 500;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .head .side {
    flex: 1;
    min-width: 0;
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 4px 12px;
    flex-wrap: wrap;
    font-size: 0.8125rem;
    color: var(--quiet);
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  .head .chev {
    --mdc-icon-size: 18px;
    color: var(--quiet);
  }
  .dot {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }
  .dot::before {
    content: "";
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--level);
  }

  /* lines and cells */
  .rows {
    display: grid;
    gap: 4px;
  }
  .cells {
    display: grid;
    gap: 6px;
    grid-template-columns: repeat(auto-fill, minmax(min(var(--cell-width, 156px), 100%), 1fr));
  }
  .wide {
    grid-column: 1 / -1;
  }
  .row,
  .cell {
    position: relative;
    display: flex;
    align-items: center;
    border-radius: var(--in);
    min-width: 0;
  }
  .cell {
    background: var(--cell);
    align-items: stretch;
    overflow: hidden;
  }
  .row.warning,
  .cell.warning {
    background: color-mix(in srgb, var(--level) 14%, transparent);
  }
  .row.alarm,
  .cell.alarm {
    background: color-mix(in srgb, var(--level) 22%, transparent);
  }
  .hit {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 6px 12px 6px 8px;
    border: 0;
    border-radius: inherit;
    background: transparent;
    color: var(--primary-text-color);
    font: inherit;
    font-size: 0.875rem;
    line-height: 1.35;
    text-align: start;
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;
    touch-action: manipulation;
  }
  .cell .hit {
    gap: 10px;
    padding: 8px 10px 8px 8px;
    min-height: 56px;
  }
  .row > .btn,
  .row > .acts {
    margin-inline-end: 8px;
  }
  .acts {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .icon {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--level) 20%, transparent);
    color: var(--level);
    --mdc-icon-size: 20px;
  }
  .row.alarm .icon,
  .cell.alarm .icon {
    background: var(--level);
    color: #fff;
  }
  .row.on .icon,
  .cell.on .icon {
    background: var(--level);
    color: #fff;
  }
  .offline .icon {
    background: none;
    box-shadow: inset 0 0 0 1.5px var(--line);
    color: var(--quiet);
  }
  .offline .text,
  .offline .value {
    color: var(--quiet);
  }
  .icon.busy::after {
    content: "";
    position: absolute;
    inset: -3px;
    border-radius: 50%;
    border: 2px solid transparent;
    border-top-color: var(--cr-advisory);
    animation: turn 0.9s linear infinite;
  }
  @keyframes turn {
    to {
      transform: rotate(1turn);
    }
  }
  .text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .text b {
    font-weight: 500;
  }
  .text > b {
    margin-inline-end: 6px;
  }
  .stack > b,
  .stack > .msg {
    display: block;
    margin: 0;
  }
  /* a long name takes a second line before it's cut */
  .stack > b {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    line-height: 1.25;
  }
  .msg,
  .since,
  .note {
    color: var(--quiet);
  }
  .msg .note {
    padding: 0;
    font-size: inherit;
  }
  .stack > .msg {
    font-size: 0.8125rem;
  }
  .row.warning .msg,
  .row.alarm .msg,
  .cell.warning .msg,
  .cell.alarm .msg {
    color: var(--primary-text-color);
  }
  .since {
    flex: none;
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .value {
    flex: none;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .value small {
    color: var(--quiet);
    font-size: 0.8125em;
    margin-inline-start: 2px;
  }
  .big {
    font-size: 1.375rem;
    line-height: 1.15;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
  .note {
    font-size: 0.8125rem;
    line-height: 1.4;
    padding: 4px 8px;
  }
  .still .hit {
    cursor: default;
  }

  /* buttons */
  button {
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  button:disabled {
    cursor: default;
    opacity: 0.45;
  }
  .btn {
    position: relative;
    overflow: hidden;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 36px;
    min-width: 36px;
    padding: 4px 14px;
    border: 0;
    border-radius: 18px;
    background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
    color: var(--primary-text-color);
    font: inherit;
    font-size: 0.8125rem;
    font-weight: 500;
    line-height: 1.2;
    white-space: nowrap;
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;
    touch-action: manipulation;
    --mdc-icon-size: 18px;
  }
  .btn.round {
    padding: 0;
    width: 36px;
  }
  .btn.plain {
    background: none;
    color: var(--quiet);
  }
  .btn.chosen {
    background: color-mix(in srgb, var(--cr-advisory) 26%, transparent);
  }
  .btn.act {
    background: color-mix(in srgb, var(--level) 26%, transparent);
  }
  /* hold to confirm: the button fills while it's held */
  .btn::before {
    content: "";
    position: absolute;
    inset: 0;
    transform: scaleX(0);
    transform-origin: left;
    background: color-mix(in srgb, var(--cr-advisory) 55%, transparent);
    transition: transform 0.15s ease-out;
  }
  .btn[data-holding]::before {
    transform: scaleX(1);
    transition: transform ${unsafeCSS(CONFIRM_MS)}ms linear;
  }
  .btn > * {
    position: relative;
  }
  .more {
    display: block;
    width: 100%;
    min-height: 40px;
    margin-top: 4px;
    border: 0;
    border-radius: var(--in);
    background: transparent;
    color: var(--quiet);
    font: inherit;
    font-size: 0.8125rem;
  }
  @media (hover: hover) {
    button.hit:hover,
    .more:hover,
    button.head:hover,
    .btn:not(:disabled):hover {
      background-image: linear-gradient(var(--line), var(--line));
    }
  }
  button:focus-visible,
  input:focus-visible,
  select:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }

  /* the options that open under a line or cell when it's held */
  .drawer {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 8px 8px 10px;
    border-radius: var(--in);
    background: var(--cell);
    font-size: 0.8125rem;
  }
  .drawer .full {
    flex-basis: 100%;
    color: var(--quiet);
    line-height: 1.4;
  }
  .drawer .full b {
    color: var(--primary-text-color);
    font-weight: 500;
  }

  /* fields */
  input[type="text"],
  input[type="number"],
  input[type="time"],
  input[type="date"],
  input[type="datetime-local"],
  select {
    min-height: 36px;
    max-width: 100%;
    padding: 4px 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--card-background-color, transparent);
    color: var(--primary-text-color);
    color-scheme: light dark;
    font: inherit;
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }
  input[type="range"] {
    accent-color: var(--cr-advisory);
    min-width: 120px;
    flex: 1;
    height: 36px;
  }
  .switch {
    position: relative;
    flex: none;
    width: 44px;
    height: 26px;
    border: 0;
    border-radius: 13px;
    background: color-mix(in srgb, var(--primary-text-color) 22%, transparent);
    transition: background 0.15s;
  }
  .switch::after {
    content: "";
    position: absolute;
    top: 3px;
    left: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: #fff;
    transition: transform 0.15s;
  }
  .switch[aria-checked="true"] {
    background: var(--cr-advisory);
  }
  .switch[aria-checked="true"]::after {
    transform: translateX(18px);
  }

  /* drawings */
  .spark {
    display: block;
    width: 100%;
    height: 24px;
    overflow: visible;
  }
  .spark polyline {
    fill: none;
    stroke: color-mix(in srgb, var(--primary-text-color) 55%, transparent);
    stroke-width: 1.5;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .spark.advisory polyline,
  .spark.warning polyline,
  .spark.alarm polyline {
    stroke: var(--level);
  }
  .spark .band {
    fill: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
  }
  .gauge {
    position: relative;
    height: 6px;
    margin: 6px 0;
    border-radius: 3px;
    background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
  }
  .gauge span {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 3px;
  }
  .gauge .ok {
    background: color-mix(in srgb, var(--primary-text-color) 16%, transparent);
  }
  .gauge .seen {
    top: 2px;
    bottom: 2px;
    background: color-mix(in srgb, var(--primary-text-color) 45%, transparent);
  }
  .gauge .mark {
    top: -4px;
    bottom: -4px;
    width: 4px;
    margin-left: -2px;
    background: var(--primary-text-color);
  }
  .advisory .gauge .mark,
  .warning .gauge .mark,
  .alarm .gauge .mark {
    background: var(--level);
  }
  .share {
    display: block;
    height: 6px;
    min-width: 40px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
    overflow: hidden;
  }
  .share > span {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: color-mix(in srgb, var(--primary-text-color) 45%, transparent);
  }
  .share.advisory > span,
  .share.warning > span,
  .share.alarm > span {
    background: var(--level);
  }
  .strip {
    position: relative;
    height: 14px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--primary-text-color) 9%, transparent);
    overflow: hidden;
  }
  .strip span {
    position: absolute;
    top: 0;
    bottom: 0;
    min-width: 1px;
    background: color-mix(in srgb, var(--primary-text-color) 45%, transparent);
  }
  .strip .running {
    background: var(--cr-advisory);
  }
  .strip .warning,
  .strip .alarm {
    background: var(--level);
  }
  .strip .gone {
    background: repeating-linear-gradient(
      45deg,
      transparent 0 3px,
      color-mix(in srgb, var(--primary-text-color) 25%, transparent) 3px 5px
    );
  }

  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  @container (max-width: 420px) {
    .row .text:not(.inline) > b,
    .row .text:not(.inline) > .msg {
      display: block;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .icon.busy::after {
      animation-duration: 4s;
    }
    .switch,
    .switch::after {
      transition: none;
    }
  }
`;
