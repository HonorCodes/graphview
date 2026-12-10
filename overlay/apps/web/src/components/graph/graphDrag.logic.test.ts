import { describe, expect, it } from "vite-plus/test";

import { graphDragKind } from "./graphDrag.logic";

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
