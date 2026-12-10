import { describe, expect, it } from "vite-plus/test";

import {
  graphBoxBetween,
  graphBoxHits,
  graphBoxSelection,
  type GraphBoxTarget,
} from "./graphBoxSelect.logic";

const LEFT: GraphBoxTarget = {
  ids: ["left"],
  rect: { x: 0, y: 0, width: 200, height: 100 },
  covers: [],
};
const RIGHT: GraphBoxTarget = {
  ids: ["right"],
  rect: { x: 240, y: 0, width: 200, height: 100 },
  covers: [],
};

const FRONT = { x: 0, y: 300, width: 200, height: 100 };
const STRIP = { x: 0, y: 312, width: 200, height: 100 };
const HIDDEN = { x: 0, y: 312, width: 200, height: 100 };
const STACK: readonly GraphBoxTarget[] = [
  { ids: ["front"], rect: FRONT, covers: [] },
  { ids: ["strip"], rect: STRIP, covers: [FRONT] },
  { ids: ["hidden"], rect: HIDDEN, covers: [FRONT, STRIP] },
];

describe("graphBoxHits", () => {
  it("selects every card the box overlaps at all, not only those inside it", () => {
    const box = { x: 180, y: 80, width: 80, height: 60 };
    expect([...graphBoxHits(box, [LEFT, RIGHT])].toSorted()).toEqual(["left", "right"]);
  });

  it("selects nothing that only touches the box's edge", () => {
    const box = { x: 200, y: 0, width: 40, height: 100 };
    expect([...graphBoxHits(box, [LEFT, RIGHT])]).toEqual([]);
  });

  it("selects only the strip of a stack that a box touches below the front card", () => {
    const box = { x: 50, y: 405, width: 20, height: 4 };
    expect([...graphBoxHits(box, STACK)]).toEqual(["strip"]);
  });

  it("selects the front card alone where it hides the cards behind it", () => {
    const box = { x: 50, y: 330, width: 40, height: 40 };
    expect([...graphBoxHits(box, STACK)]).toEqual(["front"]);
  });

  it("selects a member hidden behind the strips nowhere it is drawn", () => {
    const box = { x: -20, y: 290, width: 260, height: 140 };
    expect([...graphBoxHits(box, STACK)].toSorted()).toEqual(["front", "strip"]);
  });

  it("selects a topic's sessions far out when the box touches its label", () => {
    const label: GraphBoxTarget = {
      ids: ["stack:trees"],
      rect: { x: 600, y: 600, width: 120, height: 32 },
      covers: [],
    };
    expect([...graphBoxHits({ x: 700, y: 620, width: 50, height: 50 }, [label])]).toEqual([
      "stack:trees",
    ]);
  });
});

describe("graphBoxSelection", () => {
  it("replaces the selection on a plain drag and adds to it with Shift", () => {
    const before = new Set(["a"]);
    const hits = new Set(["b"]);
    expect([...graphBoxSelection(before, hits, false)]).toEqual(["b"]);
    expect([...graphBoxSelection(before, hits, true)]).toEqual(["a", "b"]);
  });

  it("spans the two corners whichever way the band is drawn", () => {
    expect(graphBoxBetween({ x: 300, y: 50 }, { x: 100, y: 250 })).toEqual({
      x: 100,
      y: 50,
      width: 200,
      height: 200,
    });
  });
});
