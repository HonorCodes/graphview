import { describe, expect, it } from "vite-plus/test";

import {
  graphFitViewport,
  graphLabelScale,
  graphUnitEdges,
  graphZoomLevel,
} from "./graphZoom.logic";

describe("graphZoomLevel", () => {
  it("picks the level from the zoom when there is none yet", () => {
    expect(graphZoomLevel(1, null)).toBe("cards");
    expect(graphZoomLevel(0.5, null)).toBe("cards");
    expect(graphZoomLevel(0.49, null)).toBe("chips");
    expect(graphZoomLevel(0.3, null)).toBe("chips");
    expect(graphZoomLevel(0.29, null)).toBe("labels");
    expect(graphZoomLevel(0.05, null)).toBe("labels");
  });

  it("holds a level until the zoom is clearly past its boundary, zooming out", () => {
    expect(graphZoomLevel(0.48, "cards")).toBe("cards");
    expect(graphZoomLevel(0.459, "cards")).toBe("chips");
    expect(graphZoomLevel(0.28, "chips")).toBe("chips");
    expect(graphZoomLevel(0.275, "chips")).toBe("labels");
    expect(graphZoomLevel(0.05, "cards")).toBe("labels");
  });

  it("holds a level until the zoom is clearly past its boundary, zooming in", () => {
    expect(graphZoomLevel(0.32, "labels")).toBe("labels");
    expect(graphZoomLevel(0.325, "labels")).toBe("chips");
    expect(graphZoomLevel(0.53, "chips")).toBe("chips");
    expect(graphZoomLevel(0.541, "chips")).toBe("cards");
    expect(graphZoomLevel(1, "labels")).toBe("cards");
  });
});

describe("graphLabelScale", () => {
  it("keeps a label's screen size as the board zooms out, down to the floor", () => {
    expect(graphLabelScale(0.3) * 0.3).toBeCloseTo(1);
    expect(graphLabelScale(0.29)).toBeCloseTo(3.448, 3);
    expect(graphLabelScale(0.27)).toBeCloseTo(3.704, 3);
  });

  it("shrinks a label with the board below the floor", () => {
    expect(graphLabelScale(0.1)).toBeCloseTo(3.704, 3);
    expect(graphLabelScale(0.1) * 0.1).toBeCloseTo(0.3704, 3);
    expect(graphLabelScale(0.04) * 0.04).toBeCloseTo(0.1481, 3);
  });
});

describe("graphUnitEdges", () => {
  it("draws one edge per pair of labels, whatever links their members", () => {
    const unit: Record<string, string> = {
      hub: "hub",
      a1: "ledger",
      a2: "ledger",
      b1: "infra",
      c1: "release",
    };
    const edges = graphUnitEdges(
      [
        { a: "hub", b: "a1" },
        { a: "a2", b: "hub" },
        { a: "hub", b: "b1" },
        { a: "a1", b: "a2" },
        { a: "b1", b: "c1" },
        { a: "c1", b: "b1" },
      ],
      (key) => unit[key]!,
    );
    expect(edges.map((edge) => edge.ends)).toEqual([
      ["hub", "ledger"],
      ["hub", "infra"],
      ["infra", "release"],
    ]);
    expect(edges[0]!.links).toEqual([
      { a: "hub", b: "a1" },
      { a: "a2", b: "hub" },
    ]);
  });
});

describe("graphFitViewport", () => {
  const view = { width: 1000, height: 800 };
  const margin = { top: 0, right: 0, bottom: 0, left: 0 };

  it("centres the cards at the largest zoom when nothing covers the board", () => {
    expect(
      graphFitViewport({
        boxes: [{ x: 0, y: 0, width: 100, height: 100 }],
        view,
        margin,
        overlay: null,
        maxZoom: 1,
      }),
    ).toEqual({ x: 450, y: 350, zoom: 1 });
  });

  it("lets a wide row of cards pass below a legend in the top-left corner", () => {
    expect(
      graphFitViewport({
        boxes: [{ x: 0, y: 0, width: 1000, height: 100 }],
        view,
        margin,
        overlay: { x: 0, y: 0, width: 200, height: 300 },
        maxZoom: 1,
      }),
    ).toEqual({ x: 0, y: 350, zoom: 1 });
  });

  it("shrinks a board that fills the view until it clears the legend at its side", () => {
    const fitted = graphFitViewport({
      boxes: [
        { x: 0, y: 0, width: 400, height: 400 },
        { x: 600, y: 400, width: 400, height: 400 },
      ],
      view,
      margin,
      overlay: { x: 0, y: 0, width: 200, height: 300 },
      maxZoom: 1,
    })!;
    expect(fitted.zoom).toBeCloseTo((1000 - 216) / 1000, 2);
    expect(fitted.x).toBeCloseTo(216, 0);
  });

  it("fits nothing when there are no cards", () => {
    expect(graphFitViewport({ boxes: [], view, margin, overlay: null, maxZoom: 1 })).toBeNull();
  });
});
