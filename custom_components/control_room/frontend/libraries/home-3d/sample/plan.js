// A STAND-IN floor plan: an invented house, not anyone's home. The card uses it until its config has a `plan`.
// It is also the example of the plan format, which README.md describes. Lengths are feet; x runs right and y runs
// down the drawing, as on paper.
export const SAMPLE_PLAN = {
  standIn: true,
  unit: "ft",
  cut: 4,
  levels: [
    {
      id: "upper",
      name: "Upstairs",
      height: 8,
      rooms: [
        { id: "main_bedroom", name: "Main bedroom", floor: "carpet", at: [[0, 0], [18, 0], [18, 16], [0, 16]] },
        { id: "main_bath", name: "Main bath", floor: "tile", at: [[18, 0], [28, 0], [28, 9], [18, 9]] },
        { id: "bedroom_2", name: "Bedroom 2", floor: "carpet", at: [[28, 0], [40, 0], [40, 13], [28, 13]] },
        { id: "bedroom_3", name: "Bedroom 3", floor: "carpet", at: [[0, 16], [18, 16], [18, 28], [0, 28]] },
        { id: "landing", name: "Landing", floor: "wood", at: [[18, 9], [28, 9], [28, 28], [18, 28]] },
        { id: "upstairs_bath", name: "Upstairs bath", floor: "tile", at: [[28, 13], [40, 13], [40, 19], [28, 19]] },
        { id: "guest_room", name: "Guest room", floor: "wood", at: [[28, 19], [40, 19], [40, 28], [28, 28]] },
      ],
      walls: [
        { from: [0, 0], to: [40, 0], t: 0.5, openings: [win(5, 6), win(21, 3), win(31, 5)] },
        { from: [40, 0], to: [40, 28], t: 0.5, openings: [win(4, 5), win(15, 2.5), win(21, 5)] },
        { from: [40, 28], to: [0, 28], t: 0.5, openings: [win(4, 4), win(15, 5), win(28, 6)] },
        { from: [0, 28], to: [0, 0], t: 0.5, openings: [win(4, 4), win(18, 6)] },
        { from: [18, 0], to: [18, 28], openings: [door(4.5), door(11), door(18)] },
        { from: [18, 9], to: [28, 9] },
        { from: [28, 0], to: [28, 28], openings: [door(9.7), door(14.5), door(21)] },
        { from: [0, 16], to: [18, 16] },
        { from: [28, 13], to: [40, 13] },
        { from: [28, 19], to: [40, 19] },
      ],
      stairs: [{ at: [22.3, 20], size: [3.4, 7.5], steps: 9, up: "north", down: true }],
      furniture: [
        { at: [5.5, 1], size: [6.5, 7], h: 2, color: "#8f99a3" },
        { at: [5.5, 0.6], size: [6.5, 0.5], h: 3.4, color: "#6b5a4a" },
        { at: [3, 1], size: [1.8, 1.6], h: 2, color: "#6b5a4a" },
        { at: [12.8, 1], size: [1.8, 1.6], h: 2, color: "#6b5a4a" },
        { at: [19, 0.6], size: [5, 2.6], h: 1.9, color: "#d3d7d9" },
        { at: [24.7, 6.6], size: [2.8, 2], h: 2.8, color: "#d3d7d9" },
        { at: [34.5, 1], size: [4.8, 6.5], h: 1.9, color: "#9a8f86" },
        { at: [0.7, 19.5], size: [6.5, 4.8], h: 1.9, color: "#87958d" },
        { at: [35, 13.6], size: [4.6, 2.5], h: 1.9, color: "#d3d7d9" },
        { at: [33.5, 22.5], size: [6, 4.8], h: 1.9, color: "#8d8799" },
      ],
    },
    {
      id: "ground",
      name: "Ground floor",
      height: 9,
      rooms: [
        { id: "kitchen", name: "Kitchen", floor: "tile", at: [[0, 0], [16, 0], [16, 14], [0, 14]] },
        { id: "dining_room", name: "Dining room", floor: "wood", at: [[16, 0], [28, 0], [28, 14], [16, 14]] },
        { id: "utility", name: "Utility", floor: "tile", at: [[28, 0], [40, 0], [40, 10], [28, 10]] },
        { id: "half_bath", name: "Half bath", floor: "tile", at: [[28, 10], [40, 10], [40, 14], [28, 14]] },
        { id: "living_room", name: "Living room", floor: "wood", at: [[0, 14], [18, 14], [18, 28], [0, 28]] },
        { id: "hall", name: "Hall", floor: "wood", at: [[18, 14], [26, 14], [26, 28], [18, 28]] },
        { id: "study", name: "Study", floor: "carpet", at: [[26, 14], [40, 14], [40, 28], [26, 28]] },
        { id: "garage", name: "Garage", floor: "concrete", at: [[40, 4], [62, 4], [62, 28], [40, 28]] },
        { id: "patio", name: "Patio", floor: "stone", outdoor: true, at: [[4, -10], [27, -10], [27, 0], [4, 0]] },
        { id: "porch", name: "Porch", floor: "deck", outdoor: true, at: [[17, 28], [27, 28], [27, 33], [17, 33]] },
        { id: "driveway", name: "Driveway", floor: "concrete", outdoor: true, at: [[42, 28], [60, 28], [60, 40], [42, 40]] },
      ],
      walls: [
        { from: [0, 0], to: [40, 0], t: 0.5, openings: [win(3, 5, 3.4), door(11, 3, "patio_door"), win(19, 6), win(32, 3)] },
        { from: [40, 0], to: [40, 28], t: 0.5, openings: [door(5.5, 3, "garage_entry")] },
        { from: [40, 28], to: [0, 28], t: 0.5, openings: [win(3.5, 7), door(18.3, 3, "front_door"), win(27, 8, 2, "living_window")] },
        { from: [0, 28], to: [0, 0], t: 0.5, openings: [win(4, 6), win(18, 4)] },
        { from: [16, 0], to: [16, 14], openings: [door(4, 6)] },
        { from: [28, 0], to: [28, 14], openings: [door(3.5)] },
        { from: [0, 14], to: [40, 14], openings: [door(5, 6), door(20.5, 4)] },
        { from: [28, 10], to: [40, 10], openings: [door(3, 2.6)] },
        { from: [18, 14], to: [18, 28], openings: [door(3, 5)] },
        { from: [26, 14], to: [26, 28], openings: [door(2.5)] },
        { from: [40, 4], to: [62, 4], t: 0.5 },
        { from: [62, 4], to: [62, 28], t: 0.5, openings: [win(9, 4)] },
        { from: [62, 28], to: [40, 28], t: 0.5, openings: [{ at: 3, w: 16, type: "garage", id: "garage_door" }] },
      ],
      stairs: [{ at: [22.3, 20], size: [3.4, 7.5], steps: 9, up: "north" }],
      furniture: [
        { at: [0.4, 0.4], size: [10, 2.2], h: 3, color: "#c3c6c7" },
        { at: [0.4, 2.6], size: [2.2, 8], h: 3, color: "#c3c6c7" },
        { at: [6, 6], size: [5.5, 2.8], h: 3, color: "#7a6a58" },
        { at: [18.7, 5], size: [6.6, 3.4], h: 2.5, color: "#7a5f45" },
        { at: [34, 0.5], size: [5.4, 2.5], h: 3.2, color: "#d3d7d9" },
        { at: [37.4, 11], size: [2, 2.2], h: 1.6, color: "#d3d7d9" },
        { at: [0.8, 17.5], size: [3, 7.5], h: 2.1, color: "#6f7f8c" },
        { at: [0.6, 17.5], size: [0.9, 7.5], h: 3, color: "#6f7f8c" },
        { at: [6.2, 19.4], size: [2.4, 3.8], h: 1.3, color: "#7a5f45" },
        { at: [16.6, 21.5], size: [1, 5], h: 1.8, color: "#4a4d50" },
        { at: [30.5, 24.6], size: [6, 2.5], h: 2.5, color: "#7a5f45" },
        { at: [45, 9], size: [6.2, 14.5], h: 2.6, color: "#56616b" },
        { at: [45.4, 13], size: [5.4, 7], h: 3.9, color: "#39424a" },
      ],
    },
  ],
};

function win(at, w, sill = 2.4, id) {
  return { at, w, sill, type: "window", ...(id ? { id } : {}) };
}
function door(at, w = 2.8, id) {
  return { at, w, type: "door", ...(id ? { id } : {}) };
}
