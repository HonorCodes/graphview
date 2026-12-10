import { describe, expect, it } from "vite-plus/test";

import {
  drawGraphLayout,
  GRAPH_LAYOUT_AT_REST,
  retargetGraphLayout,
  settleGraphEntering,
  stepGraphLayout,
} from "./graphLayoutMotion.logic";

const ANIMATE = { animate: true, stagger: 24 };
const stack = { id: "stack", position: { x: 0, y: 0 } };
const member = (id: string, y: number, extra = {}) => ({
  id,
  position: { x: 0, y },
  parentId: "stack",
  ...extra,
});

function settle(motion: ReturnType<typeof retargetGraphLayout>) {
  let current = motion;
  for (let frame = 0; frame < 200 && current.moving.size > 0; frame++) {
    current = stepGraphLayout(current, 16);
  }
  return current;
}

describe("retargetGraphLayout", () => {
  it("draws a first layout where it belongs, with nothing moving or popping in", () => {
    const motion = retargetGraphLayout(GRAPH_LAYOUT_AT_REST, [stack, member("a", 30)], ANIMATE);
    expect(motion.moving.size).toBe(0);
    expect(motion.entering.size).toBe(0);
    expect(retargetGraphLayout(motion, [stack, member("a", 30)], ANIMATE)).toBe(motion);
  });

  it("eases a fan-out from the old places, the cards leaving one stagger apart", () => {
    const before = retargetGraphLayout(
      GRAPH_LAYOUT_AT_REST,
      [stack, member("a", 30), member("b", 56), member("c", 82)],
      ANIMATE,
    );
    const fanned = retargetGraphLayout(
      before,
      [stack, member("a", 30), member("b", 136), member("c", 242)],
      ANIMATE,
    );
    expect([...fanned.moving.keys()]).toEqual(["b", "c"]);
    expect(fanned.moving.get("b")).toEqual({ x: 0, y: 56, delay: 0 });
    expect(fanned.moving.get("c")).toEqual({ x: 0, y: 82, delay: 24 });
    const drawn = drawGraphLayout(fanned, [stack, member("b", 136)], "pop");
    expect(drawn[1]!.position).toEqual({ x: 0, y: 56 });
    const done = settle(fanned);
    expect(done.moving.size).toBe(0);
    expect(drawGraphLayout(done, [member("b", 136)], "pop")[0]!.position).toEqual({ x: 0, y: 136 });
  });

  it("turns a card around from where it is drawn when its place changes mid-way", () => {
    const start = retargetGraphLayout(GRAPH_LAYOUT_AT_REST, [stack, member("b", 56)], ANIMATE);
    let motion = retargetGraphLayout(start, [stack, member("b", 136)], ANIMATE);
    motion = stepGraphLayout(motion, 80);
    const midway = motion.moving.get("b")!.y;
    expect(midway).toBeGreaterThan(56);
    expect(midway).toBeLessThan(136);
    const back = retargetGraphLayout(motion, [stack, member("b", 56)], ANIMATE);
    expect(back.moving.get("b")!.y).toBe(midway);
    const next = stepGraphLayout(back, 16).moving.get("b")!.y;
    expect(next).toBeLessThan(midway);
  });

  it("starts a card that joins a stack from where it was drawn on the board", () => {
    const loose = { id: "card", position: { x: 500, y: 300 } };
    const start = retargetGraphLayout(
      GRAPH_LAYOUT_AT_REST,
      [{ ...stack, position: { x: 100, y: 100 } }, loose],
      ANIMATE,
    );
    const joined = retargetGraphLayout(
      start,
      [{ ...stack, position: { x: 100, y: 100 } }, member("card", 30)],
      ANIMATE,
    );
    expect(joined.moving.get("card")).toEqual({ x: 400, y: 200, delay: 0 });
  });

  it("moves a held card at once, and everything at once without animation", () => {
    const start = retargetGraphLayout(
      GRAPH_LAYOUT_AT_REST,
      [{ id: "a", position: { x: 0, y: 0 } }],
      ANIMATE,
    );
    const held = retargetGraphLayout(
      start,
      [{ id: "a", position: { x: 40, y: 10 }, dragging: true }],
      ANIMATE,
    );
    expect(held.moving.size).toBe(0);
    const still = retargetGraphLayout(start, [{ id: "a", position: { x: 40, y: 10 } }], {
      ...ANIMATE,
      animate: false,
    });
    expect(still.moving.size).toBe(0);
    expect(still.targets.get("a")?.position).toEqual({ x: 40, y: 10 });
  });

  it("pops in a node that appears on a drawn board, until it has settled", () => {
    const start = retargetGraphLayout(GRAPH_LAYOUT_AT_REST, [stack], ANIMATE);
    const added = retargetGraphLayout(
      start,
      [stack, { id: "new", position: { x: 9, y: 9 } }],
      ANIMATE,
    );
    expect([...added.entering]).toEqual(["new"]);
    const drawn = drawGraphLayout(
      added,
      [{ id: "new", position: { x: 9, y: 9 }, className: "card" }],
      "pop",
    );
    expect(drawn[0]!.className).toBe("card pop");
    expect(settleGraphEntering(added).entering.size).toBe(0);
  });
});

describe("held nodes", () => {
  it("draws a held node above everything and keeps it there until it lands", () => {
    const start = retargetGraphLayout(
      GRAPH_LAYOUT_AT_REST,
      [{ id: "a", position: { x: 0, y: 0 } }],
      ANIMATE,
    );
    const held = { id: "a", position: { x: 50, y: 0 }, dragging: true, zIndex: 0 };
    const holding = retargetGraphLayout(start, [held], ANIMATE);
    expect(drawGraphLayout(holding, [held], "pop")[0]!.zIndex).toBe(4000);
    const placed = { id: "a", position: { x: 200, y: 0 }, zIndex: 0 };
    const released = retargetGraphLayout(holding, [placed], ANIMATE);
    expect(released.moving.get("a")?.lifted).toBe(true);
    expect(drawGraphLayout(released, [placed], "pop")[0]!.zIndex).toBe(4000);
    const landed = settle(released);
    expect(drawGraphLayout(landed, [placed], "pop")[0]).toBe(placed);
  });
});
