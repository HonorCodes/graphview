import { describe, expect, it } from "vite-plus/test";

import {
  GRAPH_TAB_WALK_FRESH,
  graphCentreRanking,
  graphTabStep,
  GRAPH_KEY_PAN_REST,
  GRAPH_SPACE_UP,
  graphNeedsYouOrder,
  graphPanIntoView,
  graphReadingOrder,
  graphSpaceKey,
  graphStepInOrder,
  stepGraphKeyPan,
} from "./graphNavigation.logic";

describe("graphReadingOrder", () => {
  it("reads rows top to bottom and each row left to right, slightly uneven tops included", () => {
    const order = graphReadingOrder(
      [
        { id: "bottom-left", x: 0, y: 400, tie: 0 },
        { id: "top-right", x: 600, y: 10, tie: 0 },
        { id: "top-left", x: 0, y: 30, tie: 0 },
        { id: "top-middle", x: 300, y: 0, tie: 0 },
        { id: "bottom-right", x: 500, y: 380, tie: 0 },
      ],
      48,
    );
    expect(order).toEqual(["top-left", "top-middle", "top-right", "bottom-left", "bottom-right"]);
  });

  it("orders the cards of one stack by their place in it", () => {
    const order = graphReadingOrder(
      [
        { id: "third", x: 0, y: 0, tie: 2 },
        { id: "front", x: 0, y: 0, tie: 0 },
        { id: "second", x: 0, y: 0, tie: 1 },
      ],
      48,
    );
    expect(order).toEqual(["front", "second", "third"]);
  });
});

describe("graphStepInOrder", () => {
  const order = ["a", "b", "c"];

  it("steps forward and back, wrapping at both ends", () => {
    expect(graphStepInOrder(order, "a", 1)).toBe("b");
    expect(graphStepInOrder(order, "c", 1)).toBe("a");
    expect(graphStepInOrder(order, "a", -1)).toBe("c");
  });

  it("starts at the first going forward and the last going back", () => {
    expect(graphStepInOrder(order, null, 1)).toBe("a");
    expect(graphStepInOrder(order, "gone", -1)).toBe("c");
    expect(graphStepInOrder([], null, 1)).toBeNull();
  });
});

describe("graphNeedsYouOrder", () => {
  it("lists Input, then Approval, then Request, latest first within each, and nothing else", () => {
    const order = graphNeedsYouOrder([
      { key: "request", status: "request", activityAt: "2026-03-09T10:00:00.000Z" },
      { key: "working", status: "working", activityAt: "2026-03-09T12:00:00.000Z" },
      { key: "approval", status: "approval", activityAt: "2026-03-09T09:00:00.000Z" },
      { key: "input-old", status: "input", activityAt: "2026-03-09T08:00:00.000Z" },
      { key: "input-new", status: "input", activityAt: "2026-03-09T11:00:00.000Z" },
      { key: "failed", status: "failed", activityAt: "2026-03-09T12:00:00.000Z" },
    ]);
    expect(order).toEqual(["input-new", "input-old", "approval", "request"]);
  });
});

describe("graphPanIntoView", () => {
  const view = { x: 100, y: 50, width: 800, height: 600 };

  it("does not move for a card already in view", () => {
    expect(graphPanIntoView({ x: 300, y: 200, width: 270, height: 96 }, view, 40)).toEqual({
      dx: 0,
      dy: 0,
    });
  });

  it("moves only as far as brings a card past an edge back inside the margin", () => {
    expect(graphPanIntoView({ x: 800, y: 600, width: 270, height: 96 }, view, 40)).toEqual({
      dx: -210,
      dy: -86,
    });
    expect(graphPanIntoView({ x: 20, y: 0, width: 270, height: 96 }, view, 40)).toEqual({
      dx: 120,
      dy: 90,
    });
  });
});

describe("graphSpaceKey", () => {
  it("fits on a tap, and not after a hold that panned", () => {
    const down = graphSpaceKey(GRAPH_SPACE_UP, "down");
    expect(graphSpaceKey(down.state, "up").fit).toBe(true);
    const panned = graphSpaceKey(graphSpaceKey(down.state, "down").state, "pan");
    expect(graphSpaceKey(panned.state, "up").fit).toBe(false);
  });

  it("ignores a pan with Space up and a release it never saw pressed", () => {
    expect(graphSpaceKey(GRAPH_SPACE_UP, "pan").state).toBe(GRAPH_SPACE_UP);
    expect(graphSpaceKey(GRAPH_SPACE_UP, "up").fit).toBe(false);
  });
});

describe("stepGraphKeyPan", () => {
  const frame = 1 / 60;

  it("eases up to speed and holds it, faster with Shift", () => {
    let pan = GRAPH_KEY_PAN_REST;
    const speeds: number[] = [];
    for (let step = 0; step < 60; step++) {
      pan = stepGraphKeyPan(pan, { x: 1, y: 0, fast: false }, frame);
      speeds.push(pan.vx);
    }
    expect(speeds[0]).toBeGreaterThan(0);
    expect(speeds[0]).toBeLessThan(200);
    expect(speeds.every((speed, index) => index === 0 || speed >= speeds[index - 1]!)).toBe(true);
    expect(speeds.at(-1)).toBeCloseTo(900, 0);
    const fast = stepGraphKeyPan(pan, { x: 1, y: 0, fast: true }, 1);
    expect(fast.vx).toBeCloseTo(2250, 0);
  });

  it("goes no faster diagonally than straight", () => {
    const pan = stepGraphKeyPan(GRAPH_KEY_PAN_REST, { x: 1, y: -1, fast: false }, 1);
    expect(Math.hypot(pan.vx, pan.vy)).toBeCloseTo(900, 0);
    expect(pan.vy).toBeLessThan(0);
  });

  it("eases down to exact rest once the keys are up", () => {
    let pan = { vx: 900, vy: 0 };
    let frames = 0;
    while (pan !== GRAPH_KEY_PAN_REST && frames < 120) {
      const next = stepGraphKeyPan(pan, { x: 0, y: 0, fast: false }, frame);
      expect(next.vx).toBeLessThan(pan.vx);
      pan = next;
      frames++;
    }
    expect(pan).toBe(GRAPH_KEY_PAN_REST);
    expect(frames).toBeGreaterThan(5);
    expect(frames).toBeLessThan(60);
  });
});

describe("graphCentreRanking", () => {
  const view = { x: 0, y: 0, width: 1000, height: 600 };
  const card = (id: string, x: number, y: number) => ({
    id,
    rect: { x, y, width: 200, height: 80 },
  });

  it("ranks sessions by the distance from the view's centre to the nearest edge of what is drawn", () => {
    expect(
      graphCentreRanking(
        [card("far", 20, 20), card("covering", 420, 260), card("near", 700, 280)],
        view,
      ),
    ).toEqual(["covering", "near", "far"]);
  });

  it("puts every session in view before any out of it, however near", () => {
    expect(graphCentreRanking([card("beyond", 1010, 280), card("corner", 790, 510)], view)).toEqual(
      ["corner", "beyond"],
    );
  });

  it("settles a tie by reading order", () => {
    expect(graphCentreRanking([card("left", 200, 260), card("right", 600, 260)], view)).toEqual([
      "left",
      "right",
    ]);
    expect(graphCentreRanking([card("right", 600, 260), card("left", 200, 260)], view)).toEqual([
      "right",
      "left",
    ]);
  });

  it("ranks each member of a stack by its own strip", () => {
    const stack = [
      { id: "front", rect: { x: 400, y: 380, width: 272, height: 96 } },
      { id: "second", rect: { x: 410, y: 354, width: 272, height: 26 } },
      { id: "third", rect: { x: 420, y: 328, width: 272, height: 26 } },
    ];
    expect(graphCentreRanking(stack, view)).toEqual(["third", "second", "front"]);
  });
});

describe("graphTabStep", () => {
  it("picks the nearest at the first Tab, then walks outward and back on the same ranking", () => {
    let ranked = 0;
    const rank = () => {
      ranked++;
      return ranked === 1 ? ["a", "b", "c"] : ["c", "b", "a"];
    };
    const first = graphTabStep(GRAPH_TAB_WALK_FRESH, "c", 1, rank);
    expect(first.next).toBe("a");
    const second = graphTabStep(first.walk, "a", 1, rank);
    expect(second.next).toBe("b");
    const third = graphTabStep(second.walk, "b", 1, rank);
    expect(third.next).toBe("c");
    expect(graphTabStep(third.walk, "c", -1, rank).next).toBe("b");
    expect(graphTabStep(third.walk, "c", 1, rank).next).toBe("a");
    expect(ranked).toBe(1);
  });

  it("keeps the ranking while a session it picked is revealed, and takes a new one after a move", () => {
    const walk = graphTabStep(GRAPH_TAB_WALK_FRESH, null, 1, () => ["near", "out-of-view"]).walk;
    const revealed = graphTabStep(walk, "near", 1, () => ["out-of-view", "near"]);
    expect(revealed.next).toBe("out-of-view");
    expect(graphTabStep(revealed.walk, "out-of-view", 1, () => []).next).toBe("near");
    expect(graphTabStep(GRAPH_TAB_WALK_FRESH, "near", -1, () => ["moved", "near"]).next).toBe(
      "moved",
    );
  });
});
