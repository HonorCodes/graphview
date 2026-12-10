import { describe, expect, it } from "vite-plus/test";

import { assignGraphGroup, createGraphGroup, updateGraphGroup } from "./graphGroups.logic";
import {
  applyGraphBoardEdit,
  diffGraphBoard,
  EMPTY_GRAPH_UNDO,
  GRAPH_UNDO_LIMIT,
  recordGraphEdit,
  stepGraphUndo,
  type GraphBoardState,
} from "./graphUndo.logic";

const BOARD: GraphBoardState = {
  groups: {
    groups: { ledger: { name: "Ledger", colorIndex: 0 }, trees: { name: "Trees", colorIndex: 1 } },
    members: {
      lod: { groupId: "ledger", manual: false },
      wind: { groupId: "ledger", manual: false },
      oak: { groupId: "trees", manual: false },
      kerning: { groupId: null, manual: false },
    },
  },
  pins: { kerning: { x: 40, y: 80 } },
  slots: { "group:ledger": 0, "group:trees": 1, oak: 2 },
  orbits: {},
  arrangement: {},
};

function roundTrip(after: GraphBoardState) {
  const edit = diffGraphBoard(BOARD, after);
  expect(edit).not.toBeNull();
  const undone = applyGraphBoardEdit(after, edit!, "undo");
  expect(undone).toEqual(BOARD);
  expect(applyGraphBoardEdit(undone, edit!, "redo")).toEqual(after);
}

describe("graph board undo", () => {
  it("puts back a card or stack moved to a pin", () => {
    roundTrip({ ...BOARD, pins: { ...BOARD.pins, "group:ledger": { x: 400, y: -20 } } });
    roundTrip({ ...BOARD, pins: { kerning: { x: 300, y: 80 } } });
  });

  it("puts back a tidy into orbits: the orbit places, the slots and the geometry they were in", () => {
    roundTrip({
      ...BOARD,
      slots: { kerning: 7 },
      orbits: {
        "group:ledger": { hub: "oak", ring: 0, index: 3, shape: "10:1.6:1" },
        "group:trees": { hub: "oak", ring: 0, index: 5, shape: "10:1.6:1" },
      },
      arrangement: { slotGeometry: "compact", orbitView: 1.4, hubLayout: "orbit", hubs: "oak" },
    });
  });

  it("puts back a move of a unit from one orbit slot to another", () => {
    const orbiting = {
      ...BOARD,
      orbits: { "group:ledger": { hub: "oak", ring: 0, index: 3, shape: "10:1.6:0" } },
    };
    const edit = diffGraphBoard(orbiting, {
      ...orbiting,
      orbits: { "group:ledger": { hub: "oak", ring: 1, index: 0, shape: "10:1.6:0" } },
    })!;
    expect(edit.orbits.get("group:ledger")).toEqual([
      { hub: "oak", ring: 0, index: 3, shape: "10:1.6:0" },
      { hub: "oak", ring: 1, index: 0, shape: "10:1.6:0" },
    ]);
  });

  it("puts back a group, an ungroup and a move to another topic", () => {
    roundTrip({
      ...BOARD,
      groups: createGraphGroup(BOARD.groups, {
        id: "type",
        name: "Type",
        keys: ["kerning", "oak"],
        manual: true,
      }),
    });
    roundTrip({ ...BOARD, groups: assignGraphGroup(BOARD.groups, ["lod", "wind"], null) });
    roundTrip({ ...BOARD, groups: assignGraphGroup(BOARD.groups, ["oak"], "ledger") });
  });

  it("puts back a topic's name and its colour", () => {
    roundTrip({
      ...BOARD,
      groups: updateGraphGroup(BOARD.groups, "ledger", { name: "Meadow", named: true }),
    });
    roundTrip({ ...BOARD, groups: updateGraphGroup(BOARD.groups, "trees", { colorIndex: 7 }) });
  });

  it("puts back a Tidy that cleared pins and dealt new slots", () => {
    roundTrip({ ...BOARD, pins: {}, slots: { "group:ledger": 0, "group:trees": 3, oak: 1 } });
  });

  it("undoes only its own entries, keeping what changed since", () => {
    const moved = assignGraphGroup(BOARD.groups, ["oak"], "ledger");
    const edit = diffGraphBoard(BOARD, { ...BOARD, groups: moved })!;
    const later = {
      ...BOARD,
      groups: assignGraphGroup(moved, ["kerning"], "trees"),
    };
    const undone = applyGraphBoardEdit(later, edit, "undo");
    expect(undone.groups.members.oak).toEqual({ groupId: "trees", manual: false });
    expect(undone.groups.members.kerning).toEqual({ groupId: "trees", manual: true });
  });

  it("records nothing for a change outside the board's own state", () => {
    expect(diffGraphBoard(BOARD, { ...BOARD, groups: { ...BOARD.groups } })).toBeNull();
  });
});

describe("graph undo history", () => {
  const edit = (slot: number) =>
    diffGraphBoard(BOARD, { ...BOARD, slots: { ...BOARD.slots, oak: slot } })!;

  it("undoes newest first, redoes in order, and drops the redo list on a new edit", () => {
    let history = recordGraphEdit(recordGraphEdit(EMPTY_GRAPH_UNDO, edit(5)), edit(6));
    const first = stepGraphUndo(history, "undo")!;
    expect(first.edit.slots.get("oak")).toEqual([2, 6]);
    history = first.history;
    const redo = stepGraphUndo(history, "redo")!;
    expect(redo.edit.slots.get("oak")).toEqual([2, 6]);
    history = recordGraphEdit(history, edit(7));
    expect(stepGraphUndo(history, "redo")).toBeNull();
    expect(history.past).toHaveLength(2);
  });

  it("keeps the newest edits up to its limit", () => {
    let history = EMPTY_GRAPH_UNDO;
    for (let slot = 10; slot < 10 + GRAPH_UNDO_LIMIT + 5; slot++) {
      history = recordGraphEdit(history, edit(slot));
    }
    expect(history.past).toHaveLength(GRAPH_UNDO_LIMIT);
    expect(history.past[0]!.slots.get("oak")).toEqual([2, 15]);
    expect(stepGraphUndo(EMPTY_GRAPH_UNDO, "undo")).toBeNull();
  });
});
