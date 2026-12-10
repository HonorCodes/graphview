import { GRAPH_KEY_PAN_REST, stepGraphKeyPan, type GraphKeyPan } from "./graphNavigation.logic";

export interface GraphKeyPanDriver {
  /** A pan key went down: `direction` is where the view moves, `fast` whether Shift is held. */
  readonly press: (key: string, direction: { x: -1 | 0 | 1; y: -1 | 0 | 1 }, fast: boolean) => void;
  readonly release: (key: string, fast: boolean) => void;
  /** Focus left the board: every key counts as released. */
  readonly releaseAll: () => void;
}

function clampAxis(value: number): -1 | 0 | 1 {
  return value > 0 ? 1 : value < 0 ? -1 : 0;
}

/**
 * Pans the board while pan keys are held, one frame at a time: easing in on the first key, out
 * after the last, diagonally for two. `move` shifts the view by screen pixels.
 */
export function createGraphKeyPan(move: (dx: number, dy: number) => void): GraphKeyPanDriver {
  const held = new Map<string, { x: -1 | 0 | 1; y: -1 | 0 | 1 }>();
  let fast = false;
  let pan: GraphKeyPan = GRAPH_KEY_PAN_REST;
  let frame = 0;
  let last = 0;
  const tick = (now: number) => {
    const dt = last === 0 ? 1 / 60 : Math.min((now - last) / 1000, 1 / 20);
    last = now;
    let x = 0;
    let y = 0;
    for (const direction of held.values()) {
      x += direction.x;
      y += direction.y;
    }
    pan = stepGraphKeyPan(pan, { x: clampAxis(x), y: clampAxis(y), fast }, dt);
    if (pan.vx !== 0 || pan.vy !== 0) move(-pan.vx * dt, -pan.vy * dt);
    if (pan === GRAPH_KEY_PAN_REST && held.size === 0) {
      frame = 0;
      last = 0;
      return;
    }
    frame = requestAnimationFrame(tick);
  };
  return {
    press: (key, direction, shift) => {
      held.set(key, direction);
      fast = shift;
      if (frame === 0) frame = requestAnimationFrame(tick);
    },
    release: (key, shift) => {
      held.delete(key);
      fast = shift;
    },
    releaseAll: () => held.clear(),
  };
}
