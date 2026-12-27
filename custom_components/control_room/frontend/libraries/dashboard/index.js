// Control Room Dashboard Cards: the pack made for the Control Room dashboard. Every card finds its own entities by rule
// when asked to, says whether a command really worked, and colours only what isn't normal.
//   kit/      what they share: the look, presses, words for times and numbers, limits, finding entities
//   models/   what they work out (no page needed, tested on their own)
//   cards/    one file a card, its settings explained at the top

import { createLibrary } from "../../sdk/index.js";
import { AlarmsCard } from "./cards/alarms-card.js";
import { BatteriesCard } from "./cards/batteries-card.js";
import { ChainCard } from "./cards/chain-card.js";
import { ClimateCard } from "./cards/climate-card.js";
import { ControlsCard } from "./cards/controls-card.js";
import { EntryCard } from "./cards/entry-card.js";
import { FlowCard } from "./cards/flow-card.js";
import { FunctionsCard } from "./cards/functions-card.js";
import { HeadingCard } from "./cards/heading-card.js";
import { HealthCard } from "./cards/health-card.js";
import { LogCard } from "./cards/log-card.js";
import { MachineCard } from "./cards/machine-card.js";
import { NextCard } from "./cards/next-card.js";
import { NoteCard } from "./cards/note-card.js";
import { OnNowCard } from "./cards/on-now-card.js";
import { ReadingsCard } from "./cards/readings-card.js";
import { RecapCard } from "./cards/recap-card.js";
import { RoomCard } from "./cards/room-card.js";
import { RuntimeCard } from "./cards/runtime-card.js";
import { SettingsCard } from "./cards/settings-card.js";
import { SituationCard } from "./cards/situation-card.js";
import { SystemsCard } from "./cards/systems-card.js";
import { TableCard } from "./cards/table-card.js";
import { TrendCard } from "./cards/trend-card.js";
import { UpdatesCard } from "./cards/updates-card.js";
import { UpkeepCard } from "./cards/upkeep-card.js";
import { WeatherCard } from "./cards/weather-card.js";

const library = createLibrary({ id: "dashboard" });

const CARDS = [
  ["cr-situation", SituationCard, "Situation", "The top of the page: the time, how the house is in one line, the weather, who's home and what's running."],
  ["cr-recap", RecapCard, "Since you last looked", "What came and went since you were last here: alarms, doors, jobs done, notes. Hides itself when there's nothing."],
  ["cr-alarms", AlarmsCard, "Alarms", "Every alarm, worst first, with the button that fixes it. Hold one to quiet it; what came and went is kept underneath."],
  ["cr-systems", SystemsCard, "Systems", "One cell for each part of the house: what it's doing, and whatever is wrong with it."],
  ["cr-heading", HeadingCard, "Section heading", "A section's title that knows how its section is."],
  ["cr-controls", ControlsCard, "Controls", "Buttons that say whether it worked. Hold one for a timer, brightness, or who switched it last."],
  ["cr-on-now", OnNowCard, "On right now", "Everything that's on, room by room: since when, by whom, and one tap to end it."],
  ["cr-room", RoomCard, "Room", "A whole room on one card, found from its area: climate, lights, doors and the rest."],
  ["cr-entry", EntryCard, "Doors and locks", "Doors, locks and the garage in one place, with a checked “lock up”."],
  ["cr-climate", ClimateCard, "Climate", "Thermostats with when they'll reach their target and how long they've run."],
  ["cr-weather", WeatherCard, "Weather", "The days ahead on one scale, and what to know in time, in your own words if you like."],
  ["cr-readings", ReadingsCard, "Readings", "Numbers with their normal range, where they're heading and when they'd pass a limit."],
  ["cr-trend", TrendCard, "Trend", "Graphs with limits drawn in, the period before behind them, and the numbers written out. Or bars for each day."],
  ["cr-runtime", RuntimeCard, "When it ran", "Every start and stop over the day, with how often and how long in words."],
  ["cr-table", TableCard, "Table", "A table that needs no template: rows by rule, bars, shares, costs, changes and totals. Tap a heading to sort."],
  ["cr-flow", FlowCard, "Flow", "Steps in a line, moving where something flows: the grid to the house, the burner to the tap."],
  ["cr-machine", MachineCard, "Machines", "Freezers, pumps and the like: running or not, whether that's usual, and their alarm's button."],
  ["cr-settings", SettingsCard, "Settings", "Helpers and automations to adjust, checked when set, with a way back to the usual value."],
  ["cr-next", NextCard, "Coming up", "Schedules, timers, dates and calendars in one order, with everything put on a timer from a card."],
  ["cr-upkeep", UpkeepCard, "Upkeep", "Jobs that come round: when each is due, who did it last, and one button that does all of “done”."],
  ["cr-batteries", BatteriesCard, "Batteries", "The ones to change first, and about how long the others have left."],
  ["cr-health", HealthCard, "Not reporting", "Devices that went quiet and for how long; reload them or put them away from here."],
  ["cr-updates", UpdatesCard, "Updates", "What can be updated, installed with a backup first; what you skipped, and what waits for a restart."],
  ["cr-chain", ChainCard, "Dependency chain", "What depends on what: where to start when several things fail at once."],
  ["cr-functions", FunctionsCard, "Functions", "Your Functions Board: how each function stands, pausing one for a while, and its versions."],
  ["cr-log", LogCard, "Log", "What happened, in words, together with notes and jobs done. Something that keeps flipping is one line."],
  ["cr-note", NoteCard, "Note", "Words that fold away, and stay folded for you. Live values need no template."],
];
for (const [type, card, name, description] of CARDS) library.defineCard(type, card, { name: `Control Room: ${name}`, description });
