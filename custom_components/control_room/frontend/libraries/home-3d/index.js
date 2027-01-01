import { createLibrary } from "/control_room/sdk.js";
import { Home3dCard } from "./cards/home-3d-card.js";

const library = createLibrary({ id: "home-3d" });

library.defineCard("home-3d-card", Home3dCard, {
  name: "Home in 3D",
  description: "The home as a 3D model: a dot over everything that can be worked opens its own card.",
  preview: false,
});
