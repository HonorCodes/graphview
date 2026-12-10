import { describe, expect, it } from "vite-plus/test";

import { graphChatTarget } from "./graphChatToggle.logic";

describe("graphChatTarget", () => {
  it("opens the window that has the keyboard over a newer window", () => {
    expect(graphChatTarget({ focusedWindow: "a", focusedCard: null, open: ["a", "b"] })).toBe("a");
  });

  it("opens the card that has the keyboard over the open windows", () => {
    expect(graphChatTarget({ focusedWindow: null, focusedCard: "c", open: ["a", "b"] })).toBe("c");
  });

  it("opens the most recently used window when nothing has the keyboard", () => {
    expect(graphChatTarget({ focusedWindow: null, focusedCard: null, open: ["b", "a"] })).toBe("a");
  });

  it("opens nothing when no window is open and nothing has the keyboard", () => {
    expect(graphChatTarget({ focusedWindow: null, focusedCard: null, open: [] })).toBeNull();
  });
});
