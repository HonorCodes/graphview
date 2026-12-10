import { describe, expect, it } from "vite-plus/test";

import { graphAnythingInView, graphDrawnRect, graphViewRect } from "./graphOverview.logic";

const view = { x: 0, y: 0, width: 1000, height: 600 };

describe("graphAnythingInView", () => {
  it("finds a card inside the view and none when every card lies outside it", () => {
    expect(graphAnythingInView(view, [{ x: 400, y: 200, width: 272, height: 96 }])).toBe(true);
    expect(
      graphAnythingInView(view, [
        { x: 1200, y: 200, width: 272, height: 96 },
        { x: -400, y: 700, width: 272, height: 96 },
      ]),
    ).toBe(false);
  });

  it("counts a card that only touches the view's edge or pokes in by a corner", () => {
    expect(graphAnythingInView(view, [{ x: 1000, y: 100, width: 272, height: 96 }])).toBe(true);
    expect(graphAnythingInView(view, [{ x: -271, y: -95, width: 272, height: 96 }])).toBe(true);
    expect(graphAnythingInView(view, [{ x: -273, y: 0, width: 272, height: 96 }])).toBe(false);
  });

  it("finds nothing on an empty board", () => {
    expect(graphAnythingInView(view, [])).toBe(false);
  });
});

describe("graphViewRect", () => {
  it("turns the viewport into the board area on screen", () => {
    expect(graphViewRect({ x: -200, y: 100, zoom: 0.5 }, { width: 800, height: 400 })).toEqual({
      x: 400,
      y: -200,
      width: 1600,
      height: 800,
    });
  });
});

describe("graphDrawnRect", () => {
  const stack = { x: 0, y: 0, width: 302, height: 204 };

  it("is the laid-out box itself while cards or chips are drawn", () => {
    expect(graphDrawnRect(stack, "cards", 1)).toBe(stack);
    expect(graphDrawnRect(stack, "chips", 0.4)).toBe(stack);
  });

  it("is the label centred on the box at the labels level, scaled to stay readable", () => {
    const label = graphDrawnRect(stack, "labels", 0.1);
    expect(label.x + label.width / 2).toBeCloseTo(151);
    expect(label.y + label.height / 2).toBeCloseTo(102);
    expect(label.width).toBeCloseTo(112 / 0.27, 3);
    const far = { x: 0, y: 0, width: 1000, height: 600 };
    expect(graphAnythingInView({ x: 330, y: 100, width: 10, height: 10 }, [stack])).toBe(false);
    expect(
      graphAnythingInView({ x: 330, y: 100, width: 10, height: 10 }, [
        graphDrawnRect(stack, "labels", 0.1),
      ]),
    ).toBe(true);
    expect(graphAnythingInView(far, [graphDrawnRect({ ...stack, x: 2000 }, "labels", 0.1)])).toBe(
      false,
    );
  });
});
