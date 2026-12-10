export type GraphWheelMode = "auto" | "zoom" | "pan";

export interface GraphWheelSample {
  readonly deltaMode: number;
  readonly deltaX: number;
  readonly deltaY: number;
}

const LINE_MODE = 1;
const MOUSE_NOTCH_MIN = 50;

/**
 * Whether a wheel event comes from a mouse wheel rather than a trackpad. A mouse scrolls in lines,
 * or in whole notches of 50 px or more on one axis; a trackpad sends small, fractional or two-axis
 * deltas.
 */
function isMouseWheel(event: GraphWheelSample): boolean {
  if (event.deltaMode === LINE_MODE) return true;
  return (
    event.deltaX === 0 &&
    Math.abs(event.deltaY) >= MOUSE_NOTCH_MIN &&
    Number.isInteger(event.deltaY)
  );
}

/** What a wheel event without Ctrl or Cmd does on the board. */
export function graphWheelAction(mode: GraphWheelMode, event: GraphWheelSample): "zoom" | "pan" {
  if (mode !== "auto") return mode;
  return isMouseWheel(event) ? "zoom" : "pan";
}
