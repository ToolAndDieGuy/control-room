// The cards' own settings forms, drawn by Home Assistant's card editor (and the Board's): fields in plain words.
//
//   static getConfigForm() { return form([text("title", "Title"), entities("entities", "What to show", [...])]); }

const field = (name, label, selector, extra = {}) => ({ name, label, selector, ...extra });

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
export const area = (name, label, extra) => field(name, label, { area: {} }, extra);
/** An action to run: Home Assistant's own picker. */
export const action = (name, label, extra) => field(name, label, { ui_action: { default_action: "none" } }, extra);

/** A list of things, each with its own little form: added, edited, reordered and removed in the editor. */
export const list = (name, label, fields, { title = fields[0].name, note, ...extra } = {}) =>
  field(
    name,
    label,
    {
      object: {
        multiple: true,
        label_field: title,
        ...(note ? { description_field: note } : {}),
        fields: Object.fromEntries(fields.map(({ name: key, label: text2, selector, required }) => [key, { label: text2, selector, ...(required ? { required } : {}) }])),
      },
    },
    extra,
  );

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
  area("area", "Room"),
  field("label", "Label", { label: {} }),
  typed("integration", "Integration", []),
  typed("device_class", "Device class", ["battery", "temperature", "humidity", "power", "energy", "door", "motion", "problem", "connectivity"]),
  text("match", "Entity id pattern (sensor.*_status)"),
];
export const include = (label = "Also find by itself") => list("include", label, ruleFields, { title: "domain", note: "match" });
export const exclude = (label = "But never these") =>
  list("exclude", label, [entity("entity", "Entity"), ...ruleFields], { title: "entity", note: "match" });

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
