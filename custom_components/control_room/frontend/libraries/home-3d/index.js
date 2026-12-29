import { createLibrary } from "/control_room/sdk.js";
import { Home3dCard } from "./cards/home-3d-card.js";

const library = createLibrary({ id: "home-3d" });

library.defineCard("home-3d-card", Home3dCard, {
  name: "Home in 3D",
  description: "The home as a 3D model: tap a light to switch it, tap a room to see everything in it.",
  preview: false,
});
