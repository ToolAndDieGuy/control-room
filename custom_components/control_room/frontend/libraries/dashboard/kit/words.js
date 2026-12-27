// A little formatting for notes, without letting any HTML in: paragraphs, "- " lists, **bold**, `code`, [links](/path),
// and live values: [[sensor.loop]] is what the sensor says right now, [[climate.house|temperature]] one attribute. Pure.

const INLINE = /\[\[([a-z0-9_]+\.[a-z0-9_]+)(?:\|([a-zA-Z0-9_]+))?\]\]|\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** One line as parts: strings and {entity, attribute} | {bold} | {code} | {link, text}. */
export function inline(text) {
  const out = [];
  let from = 0;
  for (const found of text.matchAll(INLINE)) {
    if (found.index > from) out.push(text.slice(from, found.index));
    const [whole, entity, attribute, bold, code, label, link] = found;
    if (entity) out.push({ entity, attribute: attribute ?? null });
    else if (bold) out.push({ bold: inline(bold) });
    else if (code) out.push({ code });
    else out.push(/^(https?:\/\/|\/)/.test(link) ? { link, text: label } : whole);
    from = found.index + whole.length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

/** A text as blocks: {p: parts} and {list: [parts, ...]}. */
export function blocks(text) {
  const out = [];
  let last = null;
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.trim();
    if (!line) {
      last = null;
      continue;
    }
    const point = line.match(/^[-*]\s+(.*)$/);
    if (point) {
      if (last?.list) last.list.push(inline(point[1]));
      else out.push((last = { list: [inline(point[1])] }));
    } else if (last?.p) last.p.push(" ", ...inline(line));
    else out.push((last = { p: inline(line) }));
  }
  return out;
}

/** The entities a text mentions. */
export const mentioned = (text) => [...String(text ?? "").matchAll(INLINE)].map((found) => found[1]).filter(Boolean);
