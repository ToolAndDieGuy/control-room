// Days ahead: one scale for all of them, and what's worth knowing in time. Pure.
//
// day: Home Assistant's forecast entry { datetime, condition, temperature, templow, precipitation,
//      precipitation_probability, wind_speed, wind_gust_speed }

const F = { freeze: 10, heat: 90 };
const C = { freeze: -12, heat: 32 };

/** What's pointed out when nobody chose: hard frost, heat, snow, a lot of rain, strong wind. In the entity's own units. */
export function usualRules({ temperature = "°F", precipitation = "in", wind = "mph" } = {}) {
  const t = temperature === "°C" ? C : F;
  return [
    { when: "low", below: t.freeze },
    { when: "high", above: t.heat },
    { when: "snow" },
    { when: "rain", above: precipitation === "mm" ? 25 : 1 },
    { when: "wind", above: { mph: 30, "km/h": 50, kn: 26, "m/s": 14 }[wind] ?? 30 },
  ];
}

const isSnow = (day) => /snow|hail/.test(day.condition ?? "");
const value = (day, when) =>
  ({
    low: day.templow,
    high: day.temperature,
    rain: isSnow(day) ? null : day.precipitation,
    snow: isSnow(day) ? (day.precipitation ?? 0) : null,
    wind: Math.max(day.wind_gust_speed ?? 0, day.wind_speed ?? 0) || null,
    chance: day.precipitation_probability,
  })[when];

const passes = (found, rule) => {
  if (found === null || found === undefined || !Number.isFinite(Number(found))) return false;
  const above = rule.above === undefined || rule.above === "" || rule.above === null || found >= Number(rule.above);
  const below = rule.below === undefined || rule.below === "" || rule.below === null || found <= Number(rule.below);
  return above && below;
};

/** [{when, day (the first one), value, days (how many in a row), text, level}] for the days ahead, one for each rule. */
export function headsUp(days, rules) {
  return rules
    .map((rule) => {
      const at = days.findIndex((day) => passes(value(day, rule.when), rule));
      if (at < 0) return null;
      let n = 1;
      while (days[at + n] && passes(value(days[at + n], rule.when), rule)) n += 1;
      // the worst of those days says how bad it gets
      const row = days.slice(at, at + n).map((day) => Number(value(day, rule.when)));
      return { when: rule.when, day: days[at], value: rule.when === "low" ? Math.min(...row) : Math.max(...row), days: n, text: rule.text || null, level: rule.level || "advisory" };
    })
    .filter(Boolean)
    .sort((a, b) => Date.parse(a.day.datetime) - Date.parse(b.day.datetime));
}

/** Today's sunrise and sunset, and how long it's light, from Home Assistant's sun: {rise, set, lasts} (ms) or null. */
export function daylight(sun) {
  let rise = Date.parse(sun?.attributes?.next_rising ?? "");
  const set = Date.parse(sun?.attributes?.next_setting ?? "");
  if (!Number.isFinite(rise) || !Number.isFinite(set)) return null;
  if (rise > set) rise -= 86400000; // it's up: today's sunrise was a day before the next one, give or take a minute
  const lasts = set - rise;
  return lasts > 0 && lasts < 86400000 ? { rise, set, lasts } : null; // far up north there are days without
}

/** The lowest and highest of all the days: their bars share it. */
export function weekRange(days) {
  const all = days.flatMap((day) => [day.templow, day.temperature]).filter(Number.isFinite);
  return all.length ? [Math.min(...all), Math.max(...all)] : [0, 1];
}
