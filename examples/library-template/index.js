// A Control Room card library. The loader imports this file on every page once the library is switched on in
// the Control Room Center (Settings → Advanced). It registers the library (its id must match library.json) and its cards.
import { createLibrary } from "/control_room/sdk.js";
import { HelloCard } from "./cards/hello-card.js";

const library = createLibrary({ id: "my-cards" });

library.defineCard("my-hello-card", HelloCard, {
  name: "Hello",
  description: "Shows an entity, a live template, and asks the coordinator for a toast when tapped.",
});
