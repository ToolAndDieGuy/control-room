// The numbers behind cr-table: which entity a cell shows, the columns' totals and shares, and the order of the rows. Pure.

import { isNumeric } from "../kit/format.js";

/** The entity of a cell: the row's own, its second or third (`of: entity2`), or the row's with part of its id swapped. */
export function cellEntity(row, column) {
  const base = row[column.of || "entity"];
  if (!base) return null;
  if (column.find) return String(base).replace(String(column.find), String(column.replace ?? ""));
  return base;
}

/** A cell's number: its state or attribute, times another entity's number when asked (kWh x price). */
export function cellNumber(states, row, column) {
  const id = cellEntity(row, column);
  const state = states[id];
  if (!state) return NaN;
  const raw = column.attribute ? state.attributes?.[column.attribute] : isNumeric(state) ? state.state : NaN;
  const value = raw === null || raw === "" ? NaN : Number(raw);
  if (!column.times) return value;
  return value * Number(states[column.times]?.state);
}

/** {sum, most, count} of a column over these rows. */
export function columnSums(states, rows, column) {
  const values = rows.map((row) => cellNumber(states, row, column)).filter(Number.isFinite);
  return { sum: values.reduce((a, b) => a + b, 0), most: values.length ? Math.max(...values) : 0, count: values.length };
}

/** Rows in the order of one column (numbers by size, words by letter); what has no value goes last either way. */
export function sortRows(rows, key, descending) {
  const way = descending ? -1 : 1;
  const blank = (v) => v === null || v === undefined || v === "" || (typeof v === "number" && !Number.isFinite(v));
  return [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    if (blank(x) || blank(y)) return blank(x) - blank(y);
    if (typeof x === "number" && typeof y === "number") return way * (x - y);
    return way * String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
  });
}
