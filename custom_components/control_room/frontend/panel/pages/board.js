// The Board: the dashboard itself, drawn with its real cards, and a side panel. The panel is the to-do queue until a
// card is chosen; then it's about that card. Every change goes through the services: re-read, backed up, saved with
// Home Assistant's own API, and offered back with Undo.

import { css, html, nothing } from "../../vendor/lit.js";
import { cardName, describePath, namer, sectionTitle, viewTitle } from "../../core/describe.js";
import { insertCards, moveCard, replaceText, suggestSection } from "../../core/edits.js";
import { buildQueue, problemsByCard, stillCards } from "../../core/queue.js";
import { HEADING_CARD } from "../../core/recipes.js";
import { applyOps } from "../../core/transforms.js";
import { clone, getAt, locate, plural } from "../../core/util.js";
import { CrPage, action, icon } from "../kit.js";
import "../board/canvas.js";
import "../board/composer.js";
import "../board/editor.js";
import "../board/find.js";
import "../board/inspector.js";
import "../board/move.js";
import "../board/replace.js";
import "../board/section.js";
import "../board/todo.js";

export const tag = "cr-page-board";
export const definition = {
  id: "page:board",
  description: "The Board: the dashboard drawn with its real cards, the to-do queue, and every edit.",
  requires: ["dashboard.*", "maintenance.*", "backups.*", "cards.*", "nav.*", "notify.*"],
  listens: ["maintenance.report", "backups.changed"],
};

const CALM_MS = 1000;

class BoardPage extends CrPage {
  static properties = {
    ...CrPage.properties,
    config: { state: true },
    report: { state: true },
    backups: { state: true },
    view: { state: true }, // index
    selected: { state: true }, // card path
    item: { state: true }, // the chosen to-do item's id
    pane: { state: true }, // {name, ...}: what the side panel shows instead of the queue
    draft: { state: true }, // {path, config} while editing, {list, index, cards} while adding
    tab: { state: true }, // on a phone: "todo" | "board"
    aslist: { state: true },
    working: { state: true },
    calm: { state: true }, // Home Assistant's object, at most once a second (a view can hold a hundred live cards)
    dragging: { state: true },
    pickers: { state: true },
  };

  constructor() {
    super();
    this.view = 0;
    this.tab = "todo";
    this.pane = null;
    this.items = [];
    this.notes = [];
    this.problems = new Map();
    this.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && (this.pane || this.selected)) this.back();
    });
  }

  // loading -------------------------------------------------------------------------------------------------------

  activate() {
    this.listen("maintenance.report", (report) => this.onReport(report));
    this.listen("backups.changed", () => this.loadBackups());
    if (!this.config) {
      this.run("Load", async () => {
        await this.load();
        this.fromAddress();
        this.request("maintenance.report").catch(() => {});
        this.loadBackups();
        const found = await this.request("cards.elements", { names: ["ha-entity-picker"], wait: 5000 }, { timeout: 40000 }).catch(
          () => ({}),
        );
        this.pickers = Boolean(found["ha-entity-picker"]);
      });
    } else this.fromAddress();
  }

  async load() {
    const { config, hash } = await this.request("dashboard.load");
    this.config = config;
    this.hash = hash;
    if (this.selected && getAt(config, this.selected) === undefined) this.selected = null;
    if (this.view >= (config.views?.length ?? 0)) this.view = 0;
    this.sort();
  }

  loadBackups() {
    return this.request("backups.list", {}).then(
      (list) => (this.backups = list),
      () => (this.backups = []),
    );
  }

  /** ?view=power, ?path=views.3… (a card to show), ?add=tile (a card type to add). */
  fromAddress() {
    const { view, path, add } = this.params ?? {};
    const views = this.config?.views ?? [];
    if (path) {
      this.show({ path, view: locate(path).view });
      this.address();
      return;
    }
    if (view !== undefined) {
      const i = views.findIndex((v, n) => (v.path ?? String(n)) === view);
      if (i >= 0) this.view = i;
      if (this.items.length === 0 || view) this.tab = this.tab ?? "todo";
    }
    if (add) {
      this.address();
      this.startNew({ type: add });
    }
  }

  address() {
    const v = this.config?.views?.[this.view];
    this.request("nav.go", { page: "board", params: { view: v?.path ?? String(this.view) }, replace: true }).catch(() => {});
  }

  onReport(report) {
    this.report = report;
    const seen = report?.dashboard?.hash;
    // saved somewhere else (Home Assistant's own editor, another browser): show what's there now
    if (seen && this.seen && seen !== this.seen && !this.working && !this.draft) this.load().catch(() => {});
    this.seen = seen;
    this.sort();
  }

  sort() {
    const { items, notes } = buildQueue(this.report, this.config, namer(this.hass?.states));
    this.items = items;
    this.notes = notes;
    this.problems = problemsByCard(items);
    this.stills = stillCards(items, notes, this.config);
    if (this.item && !items.some((i) => i.id === this.item)) this.item = null;
  }

  willUpdate(changed) {
    if (changed.has("hass") && this.hass) {
      if (!this.calm) this.calm = this.hass;
      else if (!this._soon) {
        this._soon = setTimeout(() => {
          this._soon = null;
          this.calm = this.hass;
        }, CALM_MS);
      }
    }
  }

  updated(changed) {
    super.updated?.(changed);
    if (!["view", "tab", "size", "config"].some((k) => changed.has(k))) return;
    this.showTab();
    // the icons and the counts arrive a moment later and push the tabs along
    clearTimeout(this._tabs);
    this._tabs = setTimeout(() => this.showTab(), 500);
  }

  /** The tabs scroll sideways on a phone: keep the open view's in sight, without moving the page. */
  showTab() {
    const tab = this.renderRoot.querySelector(".views [aria-current]");
    const row = tab?.parentElement;
    if (!row || row.scrollWidth <= row.clientWidth) return;
    const a = tab.getBoundingClientRect();
    const b = row.getBoundingClientRect();
    row.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
  }

  // doing ---------------------------------------------------------------------------------------------------------

  /** Do one thing: one at a time, errors said plainly, and a chance to undo it. */
  async doing(what, id, fn) {
    if (this.working) return undefined;
    this.working = id || what;
    try {
      const result = await fn();
      if (result?.backup || result?.undo) {
        this.request("notify.toast", {
          message: result.said ?? what,
          action: { text: "Undo", run: result.undo ?? (() => this.undoLast(result, what)) },
        }).catch(() => {});
      } else if (result?.said) this.toast(result.said);
      return result;
    } catch (err) {
      if (err?.code === "conflict") {
        await this.load().catch(() => {});
        this.toast("The dashboard was changed somewhere else, so nothing was saved. This is the latest version: try again.");
      } else this.toast(`That didn't work: ${err?.message ?? err}`);
      return undefined;
    } finally {
      this.working = null;
    }
  }

  undoLast(result, what) {
    return this.doing("Undone", "undo", async () => {
      await this.request("backups.restore", { id: result.backup.id, baseHash: result.hash, reason: `Undid: ${what}`.slice(0, 200) });
      this.leave();
      await this.load();
      return { said: "Undone" };
    });
  }

  /** Save edit operations; `after` runs on the new config. */
  async patch(ops, reason, after) {
    if (!ops.length) return undefined;
    return this.doing(reason, null, async () => {
      const saved = await this.request("dashboard.patch", { ops, reason: reason.slice(0, 200), baseHash: this.hash });
      this.draft = null;
      await this.load();
      after?.();
      return saved;
    });
  }

  nameAt(path) {
    return cardName(getAt(this.config, path), namer(this.hass?.states));
  }

  // moving around -------------------------------------------------------------------------------------------------

  leave() {
    this.pane = null;
    this.draft = null;
    this.selected = null;
    this.item = null;
  }

  back() {
    if (this.pane?.placing) {
      this.pane = this.pane.placing;
      return;
    }
    const cameFrom = this.pane?.from;
    this.draft = null;
    this.pane = null;
    if (cameFrom === "card") return; // the card is still selected: its panel shows
    this.selected = null;
    if (this.size === "phone" && cameFrom === "todo") this.tab = "todo";
  }

  openView(index) {
    if (index === this.view) return;
    this.view = index;
    if (!this.pane || this.pane.name === "edit") this.leave();
    this.address();
    this.renderRoot.querySelector(".canvas")?.scrollTo({ top: 0 });
  }

  show({ path, view }) {
    const at = path ? describePath(this.config, path) : { viewIndex: view, cardPath: null };
    if (at.viewIndex !== null && at.viewIndex !== undefined && at.viewIndex !== this.view) {
      this.view = at.viewIndex;
      this.address();
    }
    this.tab = "board";
    if (at.cardPath) {
      this.selected = at.cardPath;
      this.updateComplete.then(() =>
        this.renderRoot.querySelector("cr-board-canvas")?.reveal(at.cardPath, this.size === "phone" ? "start" : "center"),
      );
    }
  }

  onSelect({ path, fix }) {
    if (this.pane?.name === "add") return; // choosing a place: cards aren't it
    this.draft = null;
    this.pane = null;
    this.selected = path;
    this.item = path && (fix || this.problems.has(path)) ? (this.problems.get(path)?.items[0]?.id ?? null) : null;
    if (path && this.size === "phone") {
      this.updateComplete.then(() => this.renderRoot.querySelector("cr-board-canvas")?.reveal(path, "start"));
    }
  }

  onItem({ item }) {
    this.item = item?.id ?? null;
    if (item?.cards[0] && this.size !== "phone") {
      this.show({ path: item.cards[0] });
      this.pane = { name: "todo" }; // keep the queue open beside the card
    }
  }

  // what the buttons do -------------------------------------------------------------------------------------------

  onDo({ what, item, entity, parked, integration, ids, backup, later }) {
    const from = this.pane?.name === "todo" || !this.selected ? "todo" : "card";
    switch (what) {
      case "show":
        if (item.cards[0]) this.show({ path: item.cards[0] });
        return undefined;
      case "replace":
        this.pane = { name: "replace", item, from };
        this.tab = "board";
        if (item.cards[0]) {
          this.show({ path: item.cards[0] });
        }
        return undefined;
      case "edit":
        if (item.cards[0]) {
          this.show({ path: item.cards[0] });
          this.pane = { name: "edit", from };
        }
        return undefined;
      case "remove":
        return this.removeEntity(item);
      case "rename": {
        const said = `${namer(this.hass?.states)(item.to)} updated in ${plural(item.places.length || 1, "place")}`;
        return this.doing(said, item.id, async () => {
          const r = await this.request(
            "maintenance.applyRenames",
            { renames: [{ from: item.entity, to: item.to }], reason: said },
            { timeout: 60000 },
          );
          await this.load();
          return { ...r, said };
        });
      }
      case "sync": {
        const said = `${plural(item.count, "tile")} ${item.hide ? "hidden" : "shown again"}`;
        return this.doing(said, item.id, async () => {
          const r = await this.request("maintenance.syncParked", { reason: said }, { timeout: 60000 });
          await this.load();
          return { ...r, said };
        });
      }
      case "add":
        return this.startAdding(item, from);
      case "dismiss":
        return this.doing("Dismissed", item.id, async () => {
          await this.request("maintenance.baseline", { action: "add_devices", deviceIds: ids });
          return {
            said: ids.length > 1 ? `${ids.length} entries dismissed` : `${item.title} won't be suggested again`,
            undo: () => this.request("maintenance.baseline", { action: "remove_devices", deviceIds: ids }),
          };
        });
      case "ignore":
        return this.doing("Ignored", item?.id, async () => {
          await this.request("maintenance.ignore", integration ? { integration } : { entityId: entity }, { timeout: 60000 });
          return { said: "You won't be told about these again. Settings has the list." };
        });
      case "park": {
        const name = namer(this.hass?.states)(entity);
        return this.doing("Put away", entity, async () => {
          await this.request("maintenance.park", { entityId: entity, parked, name }, { timeout: 60000 });
          await this.load();
          return {
            said: parked ? `${name} is put away: its tiles hide while it's offline` : `${name} is back`,
            undo: () => this.onDo({ what: "park", entity, parked: !parked }),
          };
        });
      }
      case "undo":
        return this.undoTo(backup, later);
      default:
        return undefined;
    }
  }

  async removeEntity(item) {
    const nameOf = namer(this.hass?.states);
    const plan = await this.request("maintenance.planRemoval", { entityId: item.entity }).catch(() => null);
    if (!plan) return undefined;
    const words = (path) => describePath(this.config, path, nameOf).text;
    if (!plan.removed.length) {
      this.toast("It's only mentioned inside a template or a rule there: edit that card to take it out.");
      if (item.cards[0]) this.show({ path: item.cards[0] });
      return undefined;
    }
    const ok = await this.confirm({
      title: `Remove ${item.kind === "gone" ? item.title.replace(/ no longer exists\.$/, "") : item.title} from the dashboard?`,
      text: `This goes from the dashboard. You can undo it.${plan.left.length ? `\n${plural(plan.left.length, "place")} mention it inside a template or a rule and stay as they are.` : ""}`,
      details: plan.removed.map((r) => `${words(r.path)}${r.kind === "row" ? "" : " (the whole card)"}`),
      confirm: "Remove",
      danger: true,
    });
    if (!ok) return undefined;
    const said = `Removed ${item.title.replace(/ no longer exists\.$/, "")}`;
    return this.doing(said, item.id, async () => {
      const r = await this.request("maintenance.removeEntity", { entityId: item.entity, reason: said }, { timeout: 60000 });
      this.leave();
      await this.load();
      return { ...r, said };
    });
  }

  async onReplace({ item, to }) {
    const nameOf = namer(this.hass?.states);
    const said = `Replaced ${item.entity.split(".")[1].replace(/_/g, " ")} with ${nameOf(to)}`;
    await this.doing(said, item.id, async () => {
      const r = await this.request(
        "maintenance.applyRenames",
        { renames: [{ from: item.entity, to }], reason: said.slice(0, 200) },
        { timeout: 60000 },
      );
      const back = this.pane?.from;
      this.leave();
      if (this.size === "phone" && back === "todo") this.tab = "todo";
      await this.load();
      return { ...r, said };
    });
  }

  async onReplaceText({ find, replacement, paths }) {
    const { config, changed } = replaceText(this.config, find, replacement, paths);
    if (!changed) return;
    const said = `Replaced “${find}” with “${replacement}” in ${plural(paths.length, "place")}`;
    await this.doing(said, "find", async () => {
      const r = await this.request("dashboard.save", { config, baseHash: this.hash, reason: said.slice(0, 200) });
      await this.load();
      return { ...r, said };
    });
  }

  async undoTo(backup, later) {
    const ok = await this.confirm({
      title: later ? "Undo everything back to here?" : "Undo this change?",
      text: later
        ? `This and the ${plural(later, "newer change")} above it are undone, and so is anything changed in Home Assistant's own editor since. You can undo that too.`
        : `The dashboard goes back to how it was just before “${backup.reason}”. Anything changed in Home Assistant's own editor since then is undone too.`,
      confirm: "Undo",
    });
    if (!ok) return undefined;
    return this.doing("Undone", "undo", async () => {
      const r = await this.request("backups.restore", { id: backup.id, reason: `Undid: ${backup.reason}`.slice(0, 200) });
      this.leave();
      await this.load();
      return { ...r, said: "Undone" };
    });
  }

  onAct({ what, path, columns }) {
    const card = getAt(this.config, path);
    if (card === undefined) return undefined;
    const name = this.nameAt(path);
    const parts = path.split(".");
    const list = parts.slice(0, -1).join(".");
    const index = Number(parts[parts.length - 1]);
    switch (what) {
      case "edit":
        this.selected = path;
        this.pane = { name: "edit", from: "card" };
        return undefined;
      case "move":
        this.selected = path;
        this.pane = { name: "move", from: "card" };
        return undefined;
      case "duplicate": {
        const made = insertCards(this.config, { list, index: index + 1 }, [clone(card)]);
        return this.patch(made.ops, `Duplicated ${name}`, () => (this.selected = made.path));
      }
      case "width":
        return this.patch(
          [{ op: "set", path: `${path}.grid_options`, value: { ...(card.grid_options ?? {}), columns } }],
          `Changed the width of ${name}`,
        );
      case "delete":
        return this.patch([{ op: "remove", path }], `Deleted ${name}`, () => this.leave());
      case "open":
        return this.request("nav.openDashboard", { view: this.config.views[this.view]?.path ?? this.view });
      default:
        return undefined;
    }
  }

  move(from, to) {
    const { ops, path } = moveCard(this.config, from, to);
    const name = this.nameAt(from);
    const place = describePath(this.config, `${to.list}.0`).place;
    return this.patch(ops, `Moved ${name} to ${place}`, () => {
      this.pane = null;
      this.show({ path });
    });
  }

  // adding --------------------------------------------------------------------------------------------------------

  startAdding(device, from, place = null) {
    let where = place;
    if (!where && device?.area) {
      const h = this.hass;
      const areaId = Object.values(h?.areas ?? {}).find((a) => a.name === device.area)?.area_id;
      const inArea = (id) => {
        const e = h?.entities?.[id];
        return Boolean(e) && (e.area_id ?? h?.devices?.[e.device_id]?.area_id) === areaId;
      };
      const best = areaId ? suggestSection(this.config, inArea) : null;
      if (best) where = { list: `views.${best.view}.sections.${best.section}.cards` };
    }
    this.selected = null;
    this.pane = { name: "add", device: device ?? null, from };
    this.draft = where ? { ...where, cards: [] } : null;
    this.tab = "board";
    if (where) this.toView(where.list);
  }

  toView(list) {
    const view = locate(list).view;
    if (view !== undefined && view !== this.view) {
      this.view = view;
      this.address();
    }
  }

  onPlace({ list, index }) {
    if (this.pane?.name === "add") {
      this.draft = { list, index, cards: this.draft?.cards ?? this._composed ?? [] };
      return;
    }
    this.startAdding(null, "board", { list, index });
  }

  onCompose({ cards }) {
    this._composed = cards;
    if (this.draft) this.draft = { ...this.draft, cards };
  }

  /** One card of any type: made from its own example, then edited before it's added. */
  async startNew({ type, config }) {
    const list = this.draft?.list ?? this.firstList();
    if (!list) return this.toast("This view has no sections yet: add one first.");
    const index = this.draft?.index;
    let made = config ? clone(config) : null;
    if (!made) {
      this.working = "new";
      made = await this.request("cards.preview", { type }, { timeout: 70000 }).then(
        (r) => r.config,
        () => ({ type }),
      );
      this.working = null;
    }
    this.selected = null;
    this.draft = { list, index, cards: [made] };
    this.pane = { name: "edit", isnew: true, value: made, from: "board" };
    this.tab = "board";
    return undefined;
  }

  firstList() {
    const v = this.config?.views?.[this.view];
    if (Array.isArray(v?.sections)) return v.sections.length ? `views.${this.view}.sections.0.cards` : null;
    return `views.${this.view}.cards`;
  }

  async onAdd() {
    const { list, index, cards } = this.draft ?? {};
    if (!cards?.length) return;
    const device = this.pane.device;
    const names = cards.map((c) => cardName(c, namer(this.hass?.states)));
    const made = insertCards(this.config, { list, index }, cards);
    const place = describePath(this.config, `${list}.0`).place;
    const result = await this.patch(
      made.ops,
      `Added ${names[0]}${names.length > 1 ? ` and ${names.length - 1} more` : ""} to ${place}`,
      () => {
        this.pane = null;
        this.show({ path: made.path });
      },
    );
    if (result && device) await this.request("maintenance.baseline", { action: "add_devices", deviceIds: [device.device] }).catch(() => {});
  }

  onDraft({ config }) {
    if (this.pane?.isnew) this.draft = { ...this.draft, cards: [config] };
    else this.draft = { path: this.selected, config };
  }

  onSave({ config }) {
    if (this.pane?.isnew) {
      this.draft = { ...this.draft, cards: [config] };
      return this.onAdd();
    }
    const path = this.selected;
    return this.patch(
      [{ op: "set", path, value: config }],
      `Edited ${cardName(config, namer(this.hass?.states))}`,
      () => (this.pane = null),
    );
  }

  onWhere() {
    this.pane = { ...this.pane, name: "move", placing: this.pane };
  }

  onChosen({ list }) {
    if (this.pane?.placing) {
      this.pane = this.pane.placing;
      this.draft = { list, cards: this._composed ?? [] };
      this.toView(list);
      return undefined;
    }
    return this.move(this.selected, { list });
  }

  // sections ------------------------------------------------------------------------------------------------------

  onSection({ what, path, name, by }) {
    const base = `views.${this.view}.sections`;
    if (what === "add") {
      const sections = this.config.views[this.view].sections;
      const value = { type: "grid", cards: [{ ...HEADING_CARD, heading: name }] };
      const ops = sections ? [{ op: "insert", path: `${base}.${sections.length}`, value }] : [{ op: "set", path: base, value: [value] }];
      return this.patch(ops, `Added the section ${name}`, () => {
        this.pane = null;
        this.updateComplete.then(() => this.renderRoot.querySelector("cr-board-canvas")?.reveal(`${base}.${sections?.length ?? 0}`));
      });
    }
    const section = getAt(this.config, path);
    const index = Number(path.split(".").pop());
    const old = sectionTitle(section, index);
    if (what === "rename") {
      const h = (section.cards ?? []).findIndex((c) => c?.type === "heading");
      const ops =
        typeof section.title === "string" && section.title
          ? [{ op: "set", path: `${path}.title`, value: name }]
          : h >= 0
            ? [{ op: "set", path: `${path}.cards.${h}.heading`, value: name }]
            : insertCards(this.config, { list: `${path}.cards`, index: 0 }, [{ ...HEADING_CARD, heading: name }]).ops;
      return this.patch(ops, `Renamed the section ${old} to ${name}`, () => (this.pane = null));
    }
    if (what === "shift") {
      return this.patch(
        [{ op: "move", from: path, to: `${base}.${index + by}` }],
        `Moved the section ${old}`,
        () => (this.pane = { name: "section", path: `${base}.${index + by}` }),
      );
    }
    return this.confirm({
      title: `Delete the section ${old}?`,
      text: `Its ${plural(section.cards?.length ?? 0, "card")} go with it. You can undo it.`,
      confirm: "Delete",
      danger: true,
    }).then((ok) => ok && this.patch([{ op: "remove", path }], `Deleted the section ${old}`, () => this.leave()));
  }

  // drawing -------------------------------------------------------------------------------------------------------

  /** The view as it would be with the edit in progress. */
  shownView() {
    if (!this.draft?.path || !this.draft.config) return this.config.views[this.view];
    try {
      return applyOps(this.config, [{ op: "set", path: this.draft.path, value: this.draft.config }]).views[this.view];
    } catch {
      return this.config.views[this.view];
    }
  }

  views() {
    const views = this.config.views ?? [];
    const problems = new Map();
    for (const card of this.problems.keys()) problems.set(locate(card).view, (problems.get(locate(card).view) ?? 0) + 1);
    const parentOf = (v) => views.findIndex((p) => !p.subview && p.path && String(v.back_path ?? "").endsWith(`/${p.path}`));
    const order = [];
    views.forEach((v, i) => {
      if (!v.subview) order.push(i, ...views.map((s, n) => (s.subview && parentOf(s) === i ? n : -1)).filter((n) => n >= 0));
    });
    views.forEach((_, i) => order.includes(i) || order.push(i));
    return html`<nav class="views" aria-label="Dashboard views">
      ${order.map((i) => {
        const v = views[i];
        const n = problems.get(i);
        return html`<button
          aria-current=${i === this.view ? "true" : nothing}
          class=${v.subview ? "sub" : ""}
          @click=${() => this.openView(i)}
          @dragover=${(e) => this.dragging && e.preventDefault()}
          @drop=${(e) => {
            if (!this.dragging) return;
            e.preventDefault();
            this.selected = this.dragging;
            this.pane = { name: "move", from: "card", view: i };
          }}
        >
          ${v.subview ? icon("mdi:subdirectory-arrow-right", 16) : v.icon ? icon(v.icon, 18) : nothing}<span>${viewTitle(v, i)}</span>${
            n ? html`<b aria-label="${n} to fix">${n}</b>` : nothing
          }
        </button>`;
      })}
    </nav>`;
  }

  panel() {
    const shared = { working: this.working ?? undefined, phone: this.size === "phone" };
    const name = this.pane?.name ?? (this.selected ? "card" : "todo");
    const parked = this.report?.parked?.members ?? [];
    switch (name) {
      case "card":
        return html`<cr-board-inspector
          .still=${this.stills?.get(this.selected)}
          .ctx=${this.ctx}
          .hass=${this.calm}
          .config=${this.config}
          .path=${this.selected}
          .problems=${this.problems.get(this.selected)?.items}
          .parked=${new Set(parked.map((p) => p.entity_id))}
          .working=${shared.working}
          .phone=${shared.phone}
        ></cr-board-inspector>`;
      case "edit": {
        const path = this.pane.isnew ? this.draft?.list : this.selected;
        return html`<cr-board-editor
          .still=${this.stills?.get(this.selected)}
          .ctx=${this.ctx}
          .hass=${this.calm}
          .dashboard=${this.config}
          .value=${this.pane.isnew ? this.pane.value : getAt(this.config, this.selected)}
          .kind=${this.selected?.includes(".badges.") ? "badge" : "card"}
          .place=${describePath(this.config, `${path}.0`).place}
          .isnew=${Boolean(this.pane.isnew)}
          .working=${shared.working}
          .phone=${shared.phone}
        ></cr-board-editor>`;
      }
      case "replace":
        return html`<cr-board-replace
          .hass=${this.calm}
          .item=${this.pane.item}
          .pickers=${this.pickers}
          .working=${shared.working}
        ></cr-board-replace>`;
      case "find":
        return html`<cr-board-find .hass=${this.calm} .config=${this.config} .working=${shared.working}></cr-board-find>`;
      case "move": {
        const placing = this.pane.placing;
        return html`<cr-board-move
          .config=${this.config}
          .name=${placing ? "it" : this.nameAt(this.selected)}
          .from=${placing ? "" : this.selected.split(".").slice(0, -1).join(".")}
          .view=${this.pane.view ?? this.view}
          .working=${shared.working}
        ></cr-board-move>`;
      }
      case "section":
        return html`<cr-board-section .config=${this.config} .path=${this.pane.path ?? ""} .working=${shared.working}></cr-board-section>`;
      default:
        return this.todo(shared, parked);
    }
  }

  todo(shared, parked) {
    return html`<cr-board-todo
      .ctx=${this.ctx}
      .hass=${this.calm}
      .config=${this.config}
      .items=${this.items}
      .notes=${this.notes}
      .stills=${this.stills}
      .parked=${parked}
      .backups=${this.backups}
      .chosen=${this.item ?? undefined}
      .working=${shared.working}
      .pickers=${this.pickers}
      .checked=${this.report?.generated_at}
      ?phone=${shared.phone}
    ></cr-board-todo>`;
  }

  render() {
    if (!this.config) {
      return html`<div class="page">
        ${this.renderError()}${this.error ? nothing : html`<div class="empty">Opening your dashboard…</div>`}
      </div>`;
    }
    if (this.config.strategy || !this.config.views?.length) {
      return html`<div class="page">
        <div class="empty">
          ${
            this.config.strategy
              ? "This dashboard is made automatically by a strategy, so there are no cards to change. Take control of it in Home Assistant, or choose another dashboard in Settings."
              : "This dashboard has no views yet. Add one in Home Assistant first."
          }
        </div>
      </div>`;
    }
    const phone = this.size === "phone";
    const adding = this.pane?.name === "add" || this.pane?.placing;
    const composer = adding
      ? html`<cr-board-composer
          ?hidden=${this.pane.name !== "add"}
          .ctx=${this.ctx}
          .hass=${this.calm}
          .device=${this.pane.device ?? null}
          .place=${this.draft?.list ? describePath(this.config, `${this.draft.list}.0`).place : ""}
          .working=${this.working ?? undefined}
          .pickers=${this.pickers}
        ></cr-board-composer>`
      : nothing;
    const board = html`<div class="canvas">
      <div class="over">
        <p>
          ${this.pane?.name === "add" ? `${phone ? "Tap" : "Click"} “Put it here” where it should go.` : `${phone ? "Tap" : "Click"} a card to change it. Nothing here switches a device.`}
        </p>
        ${action({ icon: "mdi:magnify", label: "Find and replace", run: () => (this.leave(), (this.pane = { name: "find" })) })}
        ${action({ icon: this.aslist ? "mdi:view-dashboard-outline" : "mdi:format-list-bulleted", label: this.aslist ? "Show as cards" : "Show as a list", run: () => (this.aslist = !this.aslist) })}
      </div>
      <cr-board-canvas
        .stills=${this.stills}
        .ctx=${this.ctx}
        .hass=${this.calm}
        .view=${this.shownView()}
        .index=${this.view}
        .selected=${this.selected}
        .problems=${this.problems}
        .parked=${new Set((this.report?.parked?.members ?? []).map((p) => p.entity_id))}
        .drafts=${this.draft?.cards ? this.draft : null}
        ?picking=${this.pane?.name === "add"}
        ?aslist=${this.aslist}
        ?phone=${phone}
      ></cr-board-canvas>
    </div>`;
    const busy = this.pane?.name && this.pane.name !== "todo";
    const sheet = phone && (busy || (this.selected && this.tab === "board"));
    return html`<div
      class="board ${phone ? "phone" : ""}"
      @cr-select=${(e) => this.onSelect(e.detail)}
      @cr-item=${(e) => this.onItem(e.detail)}
      @cr-do=${(e) => this.onDo(e.detail)}
      @cr-act=${(e) => this.onAct(e.detail)}
      @cr-back=${() => this.back()}
      @cr-replace=${(e) => this.onReplace(e.detail)}
      @cr-replace-text=${(e) => this.onReplaceText(e.detail)}
      @cr-show=${(e) => this.show(e.detail)}
      @cr-place=${(e) => this.onPlace(e.detail)}
      @cr-compose=${(e) => this.onCompose(e.detail)}
      @cr-type=${(e) => this.startNew(e.detail)}
      @cr-add=${() => this.onAdd()}
      @cr-draft=${(e) => this.onDraft(e.detail)}
      @cr-save=${(e) => this.onSave(e.detail)}
      @cr-where=${() => this.onWhere()}
      @cr-chosen=${(e) => this.onChosen(e.detail)}
      @cr-move=${(e) => this.move(e.detail.from, { list: e.detail.list, index: e.detail.index })}
      @cr-drag=${(e) => (this.dragging = e.detail.path)}
      @cr-section=${(e) => (this.leave(), (this.pane = { name: "section", path: e.detail.path }))}
      @cr-section-do=${(e) => this.onSection(e.detail)}
    >
      ${
        phone
          ? html`<div class="switch" role="group" aria-label="What to show">
              <button aria-pressed=${this.tab === "todo" ? "true" : "false"} @click=${() => (this.leave(), (this.tab = "todo"))}>
                ${this.items.length ? `To do: ${this.items.length}` : "To do"}
              </button>
              <button aria-pressed=${this.tab === "board" ? "true" : "false"} @click=${() => (this.tab = "board")}>Board</button>
            </div>`
          : nothing
      }
      ${
        phone && this.tab === "todo"
          ? html`<div class="todo">${this.todo({ working: this.working ?? undefined, phone }, this.report?.parked?.members ?? [])}</div>`
          : html`${this.views()} ${board}`
      }
      ${
        phone
          ? sheet
            ? html`<aside class="side sheet" aria-label="Details">${composer}${this.pane?.name === "add" ? nothing : this.panel()}</aside>`
            : nothing
          : html`<aside class="side" aria-label="To do and details">
              ${composer}${this.pane?.name === "add" ? nothing : this.panel()}
            </aside>`
      }
    </div>`;
  }

  static styles = [
    CrPage.styles,
    css`
      :host {
        height: 100%;
        --cr-panel: var(--ha-card-background, var(--card-background-color));
      }
      .board {
        height: 100%;
        display: grid;
        grid-template-columns: minmax(0, 1fr) 400px;
        grid-template-rows: auto minmax(0, 1fr);
      }
      :host([size="wide"]) .board {
        grid-template-columns: minmax(0, 1fr) 460px;
      }
      .views {
        grid-column: 1 / -1;
        display: flex;
        flex-wrap: wrap;
        padding: 0 12px;
        border-bottom: 1px solid var(--divider-color);
      }
      .views button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-height: 44px;
        padding: 0 12px;
        border: none;
        border-bottom: 3px solid transparent;
        background: none;
        color: var(--secondary-text-color);
        font: inherit;
        font-size: 0.925rem;
        white-space: nowrap;
        cursor: pointer;
      }
      .views button:hover {
        color: var(--primary-text-color);
      }
      .views button[aria-current] {
        color: var(--primary-text-color);
        font-weight: 500;
        border-bottom-color: var(--primary-color);
      }
      .views .sub {
        padding-left: 6px;
        gap: 2px;
        font-size: 0.875rem;
      }
      .views b {
        min-width: 20px;
        padding: 1px 6px;
        box-sizing: border-box;
        border-radius: 10px;
        background: var(--cr-warning);
        color: #1b1400;
        font-size: 0.8rem;
        font-weight: 500;
        text-align: center;
      }
      .canvas {
        min-width: 0;
        overflow: auto;
        padding: 16px 20px 64px;
      }
      .over {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-bottom: 16px;
      }
      .over p {
        flex: 1 1 260px;
        margin: 0;
        color: var(--secondary-text-color);
        font-size: 0.875rem;
      }
      .side {
        overflow: auto;
        padding: 16px;
        background: var(--cr-panel);
        border-left: 1px solid var(--divider-color);
      }
      .side [hidden] {
        display: none;
      }
      .board.phone {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: auto auto minmax(0, 1fr);
        position: relative;
      }
      .phone .views {
        flex-wrap: nowrap;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .phone .canvas {
        padding: 12px 12px 55vh;
      }
      .phone .over p {
        flex-basis: 100%;
      }
      .switch {
        display: flex;
        gap: 4px;
        margin: 10px 12px;
        padding: 4px;
        border-radius: 26px;
        background: var(--cr-panel);
      }
      .switch button {
        flex: 1;
        min-height: 44px;
        border: none;
        border-radius: 22px;
        background: none;
        color: var(--secondary-text-color);
        font: inherit;
        font-weight: 500;
        cursor: pointer;
      }
      .switch button[aria-pressed="true"] {
        background: var(--primary-color);
        color: var(--cr-on-primary);
      }
      .todo {
        grid-row: 2 / -1;
        overflow: auto;
        padding: 4px 12px 48px;
        --cr-inset: var(--cr-panel);
      }
      .sheet {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        max-height: 58%;
        box-sizing: border-box;
        border: none;
        border-radius: 20px 20px 0 0;
        box-shadow: 0 -6px 24px rgba(0, 0, 0, 0.5);
        z-index: 8;
      }
    `,
  ];
}

if (!customElements.get(tag)) customElements.define(tag, BoardPage);
