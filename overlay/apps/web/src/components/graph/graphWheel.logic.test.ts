import { describe, expect, it } from "vite-plus/test";

import { graphWheelAction } from "./graphWheel.logic";

const PIXELS = 0;
const LINES = 1;

describe("graph wheel", () => {
  it("zooms for mouse wheels in Auto", () => {
    expect(graphWheelAction("auto", { deltaMode: PIXELS, deltaX: 0, deltaY: 100 })).toBe("zoom");
    expect(graphWheelAction("auto", { deltaMode: PIXELS, deltaX: 0, deltaY: -120 })).toBe("zoom");
    expect(graphWheelAction("auto", { deltaMode: LINES, deltaX: 0, deltaY: 3 })).toBe("zoom");
  });

  it("pans for trackpad scrolling in Auto", () => {
    expect(graphWheelAction("auto", { deltaMode: PIXELS, deltaX: 0, deltaY: 4.5 })).toBe("pan");
    expect(graphWheelAction("auto", { deltaMode: PIXELS, deltaX: 0, deltaY: 12 })).toBe("pan");
    expect(graphWheelAction("auto", { deltaMode: PIXELS, deltaX: 3, deltaY: 0 })).toBe("pan");
    expect(graphWheelAction("auto", { deltaMode: PIXELS, deltaX: -2, deltaY: 64 })).toBe("pan");
    expect(graphWheelAction("auto", { deltaMode: PIXELS, deltaX: 0, deltaY: 52.5 })).toBe("pan");
  });

  it("follows a fixed preference whatever the device", () => {
    expect(graphWheelAction("zoom", { deltaMode: PIXELS, deltaX: 3, deltaY: 1.5 })).toBe("zoom");
    expect(graphWheelAction("pan", { deltaMode: PIXELS, deltaX: 0, deltaY: 100 })).toBe("pan");
  });
});
