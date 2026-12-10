import { describe, expect, it } from "vite-plus/test";

import { graphDragKind, graphHeldPositions } from "./graphDrag.logic";

describe("graphDragKind", () => {
  it("moves the whole stack from its tab or its front card", () => {
    expect(graphDragKind({ type: "stack" })).toBe("moveStack");
    expect(graphDragKind({ type: "session", stack: { index: 0, size: 3 } })).toBe("moveStack");
    expect(graphDragKind({ type: "session", stack: { index: 0, size: 2 } })).toBe("moveStack");
  });

  it("pulls out any member behind the front card", () => {
    expect(graphDragKind({ type: "session", stack: { index: 1, size: 3 } })).toBe("pullOut");
    expect(graphDragKind({ type: "session", stack: { index: 2, size: 3 } })).toBe("pullOut");
  });

  it("moves a loose card or a topic of one as a single card", () => {
    expect(graphDragKind({ type: "session", stack: null })).toBe("moveCard");
    expect(graphDragKind({ type: "session", stack: { index: 0, size: 1 } })).toBe("moveCard");
  });
});

describe("graphHeldPositions", () => {
  it("moves every held node by the pointer's whole way since the press", () => {
    const starts = new Map([
      ["card", { x: 100, y: 50 }],
      ["group:trees", { x: -40, y: 300 }],
    ]);
    expect(graphHeldPositions(starts, { x: 10, y: 20 }, { x: 40, y: -5 })).toEqual(
      new Map([
        ["card", { x: 130, y: 25 }],
        ["group:trees", { x: -10, y: 275 }],
      ]),
    );
  });

  it("leaves held nodes where they began while the pointer is back at the press", () => {
    const starts = new Map([["card", { x: 7.5, y: -3 }]]);
    expect(graphHeldPositions(starts, { x: 12, y: 9 }, { x: 12, y: 9 })).toEqual(
      new Map([["card", { x: 7.5, y: -3 }]]),
    );
  });
});
