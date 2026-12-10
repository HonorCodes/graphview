import { describe, expect, it } from "vite-plus/test";

import {
  graphAllPinned,
  graphHeldUnits,
  graphPlaceUnits,
  graphRecordsAfter,
  graphRecordsWithout,
  graphTidySummary,
  graphTogglePinned,
  type GraphFixedRecords,
} from "./graphFixed.logic";
import { graphSlotPosition, tidyGraphSlots } from "./GraphView.logic";

const BOARD: GraphFixedRecords = {
  dragged: { x: 900, y: 40 },
  pinned: { x: -300, y: 500, pinned: true },
};

describe("placed and pinned units", () => {
  it("places a dragged unit and keeps a pinned one pinned when it is dragged", () => {
    const moved = new Map([
      ["loose", { x: 10, y: 20 }],
      ["pinned", { x: -280, y: 520 }],
    ]);
    expect(graphPlaceUnits(BOARD, moved)).toEqual({
      dragged: { x: 900, y: 40 },
      pinned: { x: -280, y: 520, pinned: true },
      loose: { x: 10, y: 20 },
    });
  });

  it("keeps placed and pinned units still through an automatic layout", () => {
    const ids = ["dragged", "pinned", "free"];
    expect([...graphHeldUnits(BOARD, ids, "automatic")]).toEqual([
      ["dragged", { x: 900, y: 40 }],
      ["pinned", { x: -300, y: 500 }],
    ]);
    expect(graphRecordsAfter(BOARD, "automatic")).toBe(BOARD);
  });

  it("lays placed units out again on Tidy and forgets them, keeping pinned units", () => {
    const ids = ["dragged", "pinned", "free"];
    const held = graphHeldUnits(BOARD, ids, "tidy");
    expect([...held]).toEqual([["pinned", { x: -300, y: 500 }]]);
    expect(graphRecordsAfter(BOARD, "tidy")).toEqual({
      pinned: { x: -300, y: 500, pinned: true },
    });
    const slots = tidyGraphSlots({ ids, pinned: held });
    expect([...slots.keys()].toSorted()).toEqual(["dragged", "free"]);
  });

  it("lays everything out on Shift+Tidy and forgets every held place", () => {
    const ids = ["dragged", "pinned", "free"];
    expect(graphHeldUnits(BOARD, ids, "tidyAll").size).toBe(0);
    expect(graphRecordsAfter(BOARD, "tidyAll")).toEqual({});
    const slots = tidyGraphSlots({ ids, pinned: graphHeldUnits(BOARD, ids, "tidyAll") });
    expect([...slots.keys()].toSorted()).toEqual(["dragged", "free", "pinned"]);
  });

  it("reads a place saved before pins were explicit as placed, so Tidy moves it", () => {
    const saved: GraphFixedRecords = { a: { x: 1, y: 2 }, b: { x: 3, y: 4 } };
    expect(graphHeldUnits(saved, ["a", "b"], "automatic").size).toBe(2);
    expect(graphHeldUnits(saved, ["a", "b"], "tidy").size).toBe(0);
    expect(graphAllPinned(saved, ["a"])).toBe(false);
  });

  it("pins units where they show, and unpins them, placed, once all are pinned", () => {
    const frames = new Map([
      ["dragged", { x: 905, y: 45 }],
      ["pinned", { x: -300, y: 500 }],
    ]);
    const pinned = graphTogglePinned(BOARD, ["dragged", "pinned"], frames);
    expect(pinned).toEqual({
      dragged: { x: 905, y: 45, pinned: true },
      pinned: { x: -300, y: 500, pinned: true },
    });
    expect(graphTogglePinned(pinned, ["dragged"], frames)).toEqual({
      dragged: { x: 905, y: 45 },
      pinned: { x: -300, y: 500, pinned: true },
    });
  });

  it("lets a stale record hold no slot", () => {
    const origin = graphSlotPosition(0);
    const records: GraphFixedRecords = { gone: { ...origin, pinned: true } };
    const held = graphHeldUnits(records, ["card"], "automatic");
    expect(held.size).toBe(0);
    expect([...tidyGraphSlots({ ids: ["card"], pinned: held })]).toEqual([["card", 0]]);
    expect(graphRecordsWithout(records, (id) => id === "gone")).toEqual({});
    expect(graphRecordsWithout(records, () => false)).toBe(records);
  });
});

describe("graphTidySummary", () => {
  const before = new Map([
    ["a", { x: 0, y: 0 }],
    ["b", { x: 300, y: 0 }],
    ["c", { x: 600, y: 0 }],
  ]);

  it("counts the units that moved and the pinned units kept", () => {
    const after = new Map([
      ["a", { x: 0, y: 0 }],
      ["b", { x: 300, y: 160 }],
      ["c", { x: 0, y: 160 }],
    ]);
    const kept = new Map([["a", { x: 0, y: 0 }]]);
    expect(graphTidySummary({ before, after, kept })).toEqual({ moved: 2, keptPinned: 1 });
  });

  it("counts nothing to tidy when every unit is where Tidy would put it", () => {
    const after = new Map([...before, ["b", { x: 300.2, y: 0 }]]);
    expect(graphTidySummary({ before, after, kept: new Map() })).toEqual({
      moved: 0,
      keptPinned: 0,
    });
  });

  it("counts kept pinned units when only they could have moved", () => {
    const kept = new Map([["c", { x: 600, y: 0 }]]);
    expect(graphTidySummary({ before, after: before, kept })).toEqual({
      moved: 0,
      keptPinned: 1,
    });
  });
});
