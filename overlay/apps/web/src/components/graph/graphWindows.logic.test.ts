import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { GraphWindowsSchema } from "./graphViewPreferences";
import {
  graphWindowShownRect,
  toggleGraphWindowMaximized,
  clampGraphWindow,
  closeGraphWindow,
  EMPTY_GRAPH_WINDOWS,
  focusGraphWindow,
  graphWindowDrawnRect,
  graphWindowMotionTarget,
  graphWindowReveal,
  openGraphWindow,
  placeGraphWindow,
  updateGraphWindow,
} from "./graphWindows.logic";

const AREA = { width: 1200, height: 800 };
const decodeWindows = Schema.decodeUnknownSync(GraphWindowsSchema);
const encodeWindows = Schema.encodeSync(GraphWindowsSchema);

describe("placeGraphWindow", () => {
  const card = (x: number, y: number) => ({ x, y, width: 272, height: 96 });
  const LEGEND = { x: 16, y: 16, width: 224, height: 300 };
  const first = { x: 508, y: 12, width: 680, height: 656 };
  const WIDE = { width: 2000, height: 1000 };
  const wideFirst = { x: 1128, y: 12, width: 860, height: 820 };

  it("opens as a wide panel at the top right, short of the board's height, wider on a wider board and capped", () => {
    expect(
      placeGraphWindow({ area: AREA, card: card(100, 300), legend: LEGEND, taken: [] }),
    ).toEqual(first);
    expect(
      placeGraphWindow({ area: WIDE, card: card(100, 300), legend: LEGEND, taken: [] }),
    ).toEqual(wideFirst);
    expect(
      placeGraphWindow({
        area: { width: 1500, height: 900 },
        card: null,
        legend: null,
        taken: [],
      }),
    ).toEqual({ x: 798, y: 12, width: 690, height: 738 });
  });

  it("fills a narrow board's width, short of its margins", () => {
    expect(
      placeGraphWindow({ area: { width: 500, height: 700 }, card: null, legend: null, taken: [] }),
    ).toEqual({ x: 12, y: 12, width: 476, height: 574 });
  });

  it("keeps a usable height on a short board, short of its margins", () => {
    expect(
      placeGraphWindow({ area: { width: 900, height: 250 }, card: null, legend: null, taken: [] }),
    ).toEqual({ x: 208, y: 12, width: 680, height: 220 });
    expect(
      placeGraphWindow({ area: { width: 900, height: 200 }, card: null, legend: null, taken: [] }),
    ).toEqual({ x: 208, y: 12, width: 680, height: 176 });
  });

  it("puts the next window to the left while a whole one fits, then cascades from the top right", () => {
    const second = placeGraphWindow({ area: WIDE, card: null, legend: null, taken: [wideFirst] });
    expect(second).toEqual({ x: 256, y: 12, width: 860, height: 820 });
    expect(
      placeGraphWindow({ area: WIDE, card: null, legend: null, taken: [wideFirst, second] }),
    ).toEqual({ x: 1096, y: 44, width: 860, height: 820 });
    expect(
      placeGraphWindow({ area: AREA, card: card(100, 300), legend: LEGEND, taken: [first] }),
    ).toEqual({ x: 476, y: 44, width: 680, height: 656 });
    expect(
      placeGraphWindow({
        area: AREA,
        card: null,
        legend: null,
        taken: [first, { x: 476, y: 44, width: 680, height: 656 }],
      }),
    ).toEqual({ x: 444, y: 76, width: 680, height: 656 });
  });

  it("goes to the left instead of covering its own card", () => {
    expect(
      placeGraphWindow({ area: WIDE, card: card(1300, 200), legend: null, taken: [] }),
    ).toEqual({ x: 256, y: 12, width: 860, height: 820 });
    expect(placeGraphWindow({ area: AREA, card: card(700, 200), legend: null, taken: [] })).toEqual(
      { x: 0, y: 144, width: 680, height: 656 },
    );
  });

  it("covers its card only when every other place covers the legend", () => {
    expect(
      placeGraphWindow({ area: AREA, card: card(700, 200), legend: LEGEND, taken: [] }),
    ).toEqual(first);
  });
});

describe("clampGraphWindow", () => {
  const frame = { x: 900, y: 500, width: 440, height: 560 };

  it("keeps a window inside the board area as the area shrinks", () => {
    expect(clampGraphWindow(frame, AREA)).toEqual({ x: 760, y: 240, width: 440, height: 560 });
    expect(clampGraphWindow(frame, { width: 600, height: 400 })).toEqual({
      x: 160,
      y: 0,
      width: 440,
      height: 400,
    });
  });

  it("never draws below the minimum size unless the area is smaller", () => {
    expect(clampGraphWindow({ ...frame, width: 120, height: 90 }, AREA)).toMatchObject({
      width: 300,
      height: 220,
    });
    expect(clampGraphWindow(frame, { width: 250, height: 180 })).toEqual({
      x: 0,
      y: 0,
      width: 250,
      height: 180,
    });
  });
});

describe("window state", () => {
  const opened = openGraphWindow(EMPTY_GRAPH_WINDOWS, {
    key: "a",
    title: "Alpha",
    card: null,
    legend: null,
    area: AREA,
  });
  const two = openGraphWindow(opened, {
    key: "b",
    title: "Beta",
    card: null,
    legend: null,
    area: AREA,
  });

  it("opens the second window off the first, not on it", () => {
    expect(two.open).toEqual(["a", "b"]);
    expect(two.frames.a).toMatchObject({ x: 508, y: 12 });
    expect(two.frames.b).toMatchObject({ x: 476, y: 44, title: "Beta" });
  });

  it("brings a focused window to the front and leaves the order alone when it already is", () => {
    expect(focusGraphWindow(two, "a").open).toEqual(["b", "a"]);
    expect(focusGraphWindow(two, "b")).toBe(two);
    expect(focusGraphWindow(two, "closed")).toBe(two);
  });

  it("reopens a closed window where it was, and in front", () => {
    const moved = updateGraphWindow(two, "a", { x: 10, y: 20 });
    const closed = closeGraphWindow(moved, "a");
    expect(closed.open).toEqual(["b"]);
    const reopened = openGraphWindow(closed, {
      key: "a",
      title: "Alpha renamed",
      card: { x: 600, y: 400, width: 272, height: 96 },
      legend: null,
      area: AREA,
    });
    expect(reopened.open).toEqual(["b", "a"]);
    expect(reopened.frames.a).toEqual({
      x: 10,
      y: 20,
      width: 680,
      height: 656,
      title: "Alpha renamed",
    });
  });

  it("saves and loads the open windows, their order and every frame", () => {
    const saved = JSON.parse(JSON.stringify(encodeWindows(two)));
    expect(decodeWindows(saved)).toEqual(two);
  });

  it("loads frames saved while windows could collapse, dropping the flag", () => {
    const old = {
      open: ["a"],
      frames: { a: { x: 10, y: 20, width: 440, height: 560, collapsed: true, title: "Alpha" } },
    };
    expect(decodeWindows(old)).toEqual({
      open: ["a"],
      frames: { a: { x: 10, y: 20, width: 440, height: 560, title: "Alpha" } },
    });
  });
});

describe("graphWindowMotionTarget", () => {
  const board = { x: 240, y: 52, width: 1200, height: 900 };
  const window = { x: 700, y: 200, width: 440, height: 560 };

  it("travels to a loose card, or to a chip at chip zoom", () => {
    const rect = { x: 400, y: 300, width: 272, height: 70 };
    expect(graphWindowMotionTarget({ kind: "card", rect }, board)).toEqual({
      kind: "travel",
      rect,
    });
    const chip = { x: 500, y: 600, width: 96, height: 18 };
    expect(graphWindowMotionTarget({ kind: "card", rect: chip }, board)).toEqual({
      kind: "travel",
      rect: chip,
    });
  });

  it("travels to a stacked member's strip, or to its stack when the strip is covered", () => {
    const strip = { x: 410, y: 396, width: 272, height: 26 };
    const stack = { x: 400, y: 300, width: 302, height: 202 };
    expect(graphWindowMotionTarget({ kind: "stacked", strip, stack }, board)).toEqual({
      kind: "travel",
      rect: strip,
    });
    expect(graphWindowMotionTarget({ kind: "stacked", strip: null, stack }, board)).toEqual({
      kind: "travel",
      rect: stack,
    });
  });

  it("travels to the board's edge towards a card outside it", () => {
    expect(
      graphWindowMotionTarget(
        { kind: "card", rect: { x: 2000, y: 400, width: 272, height: 70 } },
        board,
      ),
    ).toEqual({ kind: "travel", rect: { x: 1416, y: 423, width: 24, height: 24 } });
    expect(
      graphWindowMotionTarget(
        { kind: "card", rect: { x: -900, y: -500, width: 272, height: 70 } },
        board,
      ),
    ).toEqual({ kind: "travel", rect: { x: 240, y: 52, width: 24, height: 24 } });
  });

  it("only fades when the session has no card on the board", () => {
    expect(graphWindowMotionTarget({ kind: "none" }, board)).toEqual({ kind: "fade" });
  });

  it("draws the window over its target by moving and cutting it, never scaling it", () => {
    expect(graphWindowReveal(window, { x: 400, y: 300, width: 220, height: 70 }, "8px")).toEqual({
      transform: "translate(-300px, 100px)",
      clipPath: "inset(0px 220px 490px 0px round 8px)",
    });
    expect(graphWindowReveal(window, window, "8px")).toEqual({
      transform: "translate(0px, 0px)",
      clipPath: "inset(0px 0px 0px 0px round 8px)",
    });
    expect(graphWindowReveal(window, { x: 690, y: 190, width: 500, height: 600 }, "8px")).toEqual({
      transform: "translate(-10px, -10px)",
      clipPath: "inset(0px 0px 0px 0px round 8px)",
    });
  });

  it("finds where a moving window is drawn part way", () => {
    const to = { x: 400, y: 300, width: 220, height: 70 };
    expect(graphWindowDrawnRect(window, to, 0)).toEqual(window);
    expect(graphWindowDrawnRect(window, to, 0.5)).toEqual({
      x: 550,
      y: 250,
      width: 330,
      height: 315,
    });
    expect(graphWindowDrawnRect(window, to, 1)).toEqual(to);
  });
});

describe("maximized windows", () => {
  const area = { width: 1200, height: 800 };
  const frame = { x: 600, y: 12, width: 560, height: 776, title: "alpha" };

  it("fills the whole area while maximized and returns to the exact rectangle after", () => {
    const state = { open: ["alpha"], frames: { alpha: frame } };
    const maximized = toggleGraphWindowMaximized(state, "alpha");
    expect(graphWindowShownRect(maximized.frames.alpha!, area)).toEqual({
      x: 0,
      y: 0,
      width: 1200,
      height: 800,
    });
    const restored = toggleGraphWindowMaximized(maximized, "alpha");
    expect(restored.frames.alpha).toEqual(frame);
    expect(graphWindowShownRect(restored.frames.alpha!, area)).toEqual({
      x: 600,
      y: 12,
      width: 560,
      height: 776,
    });
  });

  it("follows the area when it resizes while maximized, and leaves unknown windows alone", () => {
    const maximized = { ...frame, maximized: true };
    expect(graphWindowShownRect(maximized, { width: 900, height: 500 })).toEqual({
      x: 0,
      y: 0,
      width: 900,
      height: 500,
    });
    const state = { open: [], frames: {} };
    expect(toggleGraphWindowMaximized(state, "missing")).toBe(state);
  });
});
