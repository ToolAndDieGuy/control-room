// The cards' own settings forms, drawn by Home Assistant's card editor (and the Board's): fields in plain words.
//
//   static getConfigForm() { return form([text("title", "Title"), entities("entities", "What to show", [...])]); }

export const field = (name, label, selector, extra = {}) => ({ name, label, selector, ...extra });

export const text = (name, label, extra) => field(name, label, { text: {} }, extra);
export const longText = (name, label, extra) => field(name, label, { text: { multiline: true } }, extra);
export const icon = (name, label, extra) => field(name, label, { icon: {} }, extra);
export const yes = (name, label, extra) => field(name, label, { boolean: {} }, extra);
export const count = (name, label, { min = 0, max = 100, unit, step = 1, ...extra } = {}) =>
  field(name, label, { number: { min, max, step, mode: "box", ...(unit ? { unit_of_measurement: unit } : {}) } }, extra);
export const decimal = (name, label, extra) => field(name, label, { number: { mode: "box", step: "any" } }, extra);
export const choose = (name, label, options, { multiple = false, ...extra } = {}) =>
  field(name, label, { select: { mode: "dropdown", multiple, custom_value: false, options: options.map(([value, text2]) => ({ value, label: text2 })) } }, extra);
export const typed = (name, label, options = [], { multiple = false, ...extra } = {}) =>
  field(name, label, { select: { mode: "dropdown", multiple, custom_value: true, options } }, extra);
export const entity = (name, label, { domain, multiple = false, ...extra } = {}) =>
  field(name, label, { entity: { ...(domain ? { filter: { domain } } : {}), multiple } }, extra);
export const area = (name, label, { multiple = false, ...extra } = {}) => field(name, label, { area: multiple ? { multiple } : {} }, extra);
const label = (name, text2) => field(name, text2, { label: { multiple: true } });
/** An action to run: Home Assistant's own picker. */
export const action = (name, label, extra) => field(name, label, { ui_action: { default_action: "none" } }, extra);

/**
 * A list of things, each with its own little form: added, edited, reordered and removed in the editor. A row is known by
 * its `title` field (and `note` under it); with `title: null` by everything that's filled in.
 */
export const list = (name, label, fields, { title = fields[0].name, note = title === "entity" && fields.some((f) => f.name === "name") ? "name" : undefined, ...extra } = {}) =>
  field(
    name,
    label,
    {
      object: {
        multiple: true,
        ...(title ? { label_field: title } : {}),
        ...(note ? { description_field: note } : {}),
        fields: Object.fromEntries(fields.map(({ name: key, label: text2, selector, required }) => [key, { label: text2, selector, ...(required ? { required } : {}) }])),
      },
    },
    extra,
  );

/** One thing with a little form of its own. */
export const one = (name, label, fields, extra) => {
  const { object } = list(name, label, fields).selector;
  return field(name, label, { object: { label_field: object.label_field, fields: object.fields } }, extra);
};

/** The fields every row about an entity starts with. */
export const row = (...more) => [
  { ...entity("entity", "Entity"), required: true },
  text("name", "Name (empty: its own)"),
  icon("icon", "Icon (empty: its own)"),
  ...more,
];

const DOMAINS = [
  ["light", "Lights"],
  ["switch", "Switches"],
  ["fan", "Fans"],
  ["cover", "Doors and covers"],
  ["lock", "Locks"],
  ["climate", "Thermostats"],
  ["media_player", "TVs and speakers"],
  ["binary_sensor", "Door, motion and other on/off sensors"],
  ["sensor", "Sensors"],
  ["automation", "Automations"],
  ["script", "Scripts"],
  ["scene", "Scenes"],
  ["update", "Updates"],
  ["vacuum", "Vacuums"],
  ["humidifier", "Humidifiers"],
  ["button", "Buttons"],
  ["input_boolean", "Toggle helpers"],
  ["input_number", "Number helpers"],
  ["counter", "Counters"],
];
export const ruleFields = [
  choose("domain", "Kind", DOMAINS, { multiple: true }),
  area("area", "Room", { multiple: true }),
  label("label", "Label"),
  typed("integration", "Integration", [], { multiple: true }),
  typed("device_class", "Device class", ["battery", "temperature", "humidity", "power", "energy", "door", "motion", "problem", "connectivity"], { multiple: true }),
  typed("match", "Entity id pattern (sensor.*_status)", [], { multiple: true }),
];
export const include = (title = "Also find by itself") => list("include", title, ruleFields, { title: null });
export const exclude = (title = "But never these") => list("exclude", title, [entity("entity", "Entity"), ...ruleFields], { title: null });

/** What to say about something: the state of an entity, or how many things fit ("8 lights on"). See models/facts.js. */
export const factList = (name = "facts", title = "What to say about it") =>
  list(
    name,
    title,
    [
      text("name", "Words: before a state, after a count"),
      entity("entity", "Say the state of"),
      choose("domain", "Or say how many there are: of kind", DOMAINS, { multiple: true }),
      area("area", "in this room", { multiple: true }),
      label("label", "with this label"),
      typed("match", "with an id like (sensor.*_status)", [], { multiple: true }),
      typed("state", "that say (on, open, 0; empty: that report)", [], { multiple: true }),
      text("zero", "Say this when there are none"),
      entity("exclude", "But never count", { multiple: true }),
    ],
    { title: null },
  );

export const limits = [
  decimal("low_alarm", "Alarm at or below"),
  decimal("low_warning", "Warning at or below"),
  decimal("low", "Normal from"),
  decimal("high", "Normal up to"),
  decimal("high_warning", "Warning at or above"),
  decimal("high_alarm", "Alarm at or above"),
];
export const LEVEL_OPTIONS = [
  ["normal", "Normal (grey)"],
  ["advisory", "For your information (blue)"],
  ["warning", "Warning (amber)"],
  ["alarm", "Alarm (red)"],
];

/** Fields as Home Assistant's form wants them, with the labels kept beside. `help`: {name: a line under the field}. */
export function form(fields, help = {}) {
  const labels = Object.fromEntries(fields.map((f) => [f.name, f.label]));
  return {
    schema: fields.map(({ label, ...f }) => f),
    computeLabel: (f) => labels[f.name] ?? f.title ?? f.name,
    computeHelper: (f) => help[f.name],
  };
}

// Between a card's config and its form --------------------------------------------------------------------------------

const many = (value) => (Array.isArray(value) ? value : [value]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const nothingIn = (value) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);

/** One setting the way its field takes it. */
function shaped(value, selector) {
  if (value === undefined || value === null) return value;
  const fields = selector?.object?.fields;
  if (fields) {
    const short = fields.entity ? "entity" : Object.keys(fields)[0]; // what a row is when it's written as one word
    const row = (item) =>
      item && typeof item === "object" ? Object.fromEntries(Object.entries(item).map(([key, inner]) => [key, shaped(inner, fields[key]?.selector)])) : { [short]: item };
    return selector.object.multiple ? many(value).map(row) : row(value);
  }
  if (selector?.entity?.multiple) return many(value).map((item) => item?.entity ?? item);
  if (selector?.select?.multiple) return many(value).map(String);
  return selector?.area?.multiple || selector?.label?.multiple ? many(value) : value;
}

/** What the form shows for a config: what's usual filled in, and lists written the short way as rows. */
export function toForm(config, { schema, defaults = {} }) {
  const data = { ...defaults, ...config };
  for (const { name, selector } of schema) if (name in data) data[name] = shaped(data[name], selector);
  return data;
}

/** Rows without the fields that were left empty. */
const tidy = (value) => {
  if (Array.isArray(value)) return value.map(tidy);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, inner]) => !nothingIn(inner))
      .map(([key, inner]) => [key, tidy(inner)]),
  );
};

/** The config after someone worked the form: settings nobody touched stay as they were written, usual ones unwritten. */
export function fromForm(data, config, { schema, defaults = {} }) {
  const before = toForm(config, { schema, defaults });
  const out = {};
  for (const key of new Set([...Object.keys(config), ...Object.keys(data)])) {
    const value = data[key];
    if (same(value, before[key])) {
      if (key in config) out[key] = config[key];
    } else if (key in defaults) {
      if (value !== undefined && value !== null) out[key] = tidy(value); // emptied on purpose: "" is not the usual title
    } else if (!nothingIn(value)) out[key] = tidy(value);
  }
  return out;
}
