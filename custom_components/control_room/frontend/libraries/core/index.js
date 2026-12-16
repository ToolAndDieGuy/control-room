// Control Room Core: the card library that ships with the integration.
import { createLibrary } from "../../sdk/index.js";
import { MaintenanceCard } from "./cards/maintenance-card.js";
import { LevelFrame } from "./cards/level-frame.js";

const library = createLibrary({ id: "core" });

library.defineCard("cr-maintenance-card", MaintenanceCard, {
  name: "Control Room maintenance",
  description: "The dashboard self-check: drift, renames, new devices, parked tiles and templates, with fixes for administrators.",
});
library.defineCard("cr-level-frame", LevelFrame, {
  name: "Control Room level frame",
  description: "Wraps any card and marks it blue, amber or red (advisory, warning, alarm); grey (normal) shows nothing.",
});
