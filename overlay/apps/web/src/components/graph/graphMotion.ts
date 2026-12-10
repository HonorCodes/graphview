import { useMediaQuery } from "~/hooks/useMediaQuery";

/**
 * The board's own motion, the same on every install: it follows only the system's reduced-motion
 * preference, never the app's panel animation setting.
 */
export const GRAPH_MOTION_MS = {
  /** Hover, press and focus feedback. */
  feedback: 150,
  /** A fade in or out, and a short fade standing in for motion under reduced motion. */
  fade: 200,
  /** A card or stack moving to a new place: fan-out, Tidy, a release easing into place. */
  move: 300,
  /** A session window growing from, or going back into, its card, or filling the board. */
  window: 340,
  /** One ring spreading from a card whose session has started to wait on the user. */
  ping: 700,
  /** The view gliding to fit, to a session or to a zoom step. */
  view: 400,
} as const;

/** Pause between cards of one stack setting off together, so a fan-out reads as a ripple. */
export const GRAPH_STAGGER_MS = 24;

export const GRAPH_EASE_OUT = "cubic-bezier(0.2, 0.8, 0.2, 1)";
/** For a view gliding to a new place: the mock's cubic ease out. */
export const graphViewEase = (t: number) => 1 - (1 - t) ** 3;

/** Whether the board animates: false when the system asks for reduced motion. */
export function useGraphMotion(): boolean {
  return !useMediaQuery("(prefers-reduced-motion: reduce)");
}

/** A finite ring around a card that says "here": a message arrived, or a window went back in. */
export function flashCard(board: HTMLElement, key: string, delay = 0) {
  const card = board.querySelector<HTMLElement>(`[data-graph-card="${CSS.escape(key)}"]`);
  card?.animate(
    [
      { boxShadow: "0 0 0 0 color-mix(in srgb, var(--ring) 70%, transparent)" },
      { boxShadow: "0 0 0 12px transparent" },
    ],
    { duration: 1050, delay, easing: GRAPH_EASE_OUT },
  );
}
