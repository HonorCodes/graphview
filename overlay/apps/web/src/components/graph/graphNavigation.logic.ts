import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

import { compareGraphAttention } from "./GraphView.logic";

/** A card where the board draws it, and its order among cards drawn at the same place. */
export interface GraphPlacedCard {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Breaks ties between cards at one place, such as the members of a collapsed stack. */
  readonly tie: number;
}

/**
 * Cards in reading order: rows top to bottom, each row left to right. A card belongs to the row
 * started by the highest card above it when it starts less than `rowHeight` below that card.
 */
export function graphReadingOrder(
  cards: readonly GraphPlacedCard[],
  rowHeight: number,
): readonly string[] {
  const byTop = cards.toSorted((a, b) => a.y - b.y || a.x - b.x || a.tie - b.tie);
  const rows: GraphPlacedCard[][] = [];
  for (const card of byTop) {
    const row = rows.at(-1);
    if (row && card.y - row[0]!.y < rowHeight) row.push(card);
    else rows.push([card]);
  }
  return rows.flatMap((row) =>
    row.toSorted((a, b) => a.x - b.x || a.tie - b.tie).map((card) => card.id),
  );
}

/** The id after `current` in `order`, or before it going back, wrapping at both ends. */
export function graphStepInOrder(
  order: readonly string[],
  current: string | null,
  direction: 1 | -1,
): string | null {
  if (order.length === 0) return null;
  const index = current === null ? -1 : order.indexOf(current);
  if (index < 0) return direction === 1 ? order[0]! : order.at(-1)!;
  return order[(index + direction + order.length) % order.length]!;
}

const NEEDS_YOU_RANK: Partial<Record<ThreadListStatus, number>> = {
  input: 0,
  approval: 1,
  request: 2,
};

/**
 * Sessions waiting on the user, most urgent first: Input, then Approval, then Request, and within
 * one, the latest activity first.
 */
export function graphNeedsYouOrder(
  sessions: readonly {
    readonly key: string;
    readonly status: ThreadListStatus;
    readonly activityAt: string | null;
  }[],
): readonly string[] {
  return sessions
    .flatMap((session) => {
      const rank = NEEDS_YOU_RANK[session.status];
      return rank === undefined ? [] : [{ key: session.key, rank, activityAt: session.activityAt }];
    })
    .toSorted(compareGraphAttention)
    .map((entry) => entry.key);
}

export interface GraphScreenRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * How far to pan, in screen pixels, so `card` sits inside `view` with `margin` around it: zero
 * when it already does, and the smallest move that brings it in otherwise. A card larger than the
 * view lines up its top-left corner.
 */
export function graphPanIntoView(
  card: GraphScreenRect,
  view: GraphScreenRect,
  margin: number,
): { readonly dx: number; readonly dy: number } {
  const axis = (start: number, size: number, viewStart: number, viewSize: number) => {
    const low = viewStart + margin;
    const high = viewStart + viewSize - margin;
    if (start < low || size > high - low) return low - start;
    if (start + size > high) return high - (start + size);
    return 0;
  };
  return {
    dx: axis(card.x, card.width, view.x, view.width),
    dy: axis(card.y, card.height, view.y, view.height),
  };
}

/** A session as the board draws it now, on screen: its card, its strip in a stack, or its chip. */
export interface GraphTabCandidate {
  readonly id: string;
  readonly rect: GraphScreenRect;
}

function overlapsView(rect: GraphScreenRect, view: GraphScreenRect): boolean {
  return (
    rect.x < view.x + view.width &&
    view.x < rect.x + rect.width &&
    rect.y < view.y + view.height &&
    view.y < rect.y + rect.height
  );
}

/**
 * Sessions by how near what the board draws for them is to the centre of `view`: those in view
 * first, then those out of it, each nearest first. `candidates` come in reading order, which
 * settles a tie.
 */
export function graphCentreRanking(
  candidates: readonly GraphTabCandidate[],
  view: GraphScreenRect,
): readonly string[] {
  const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  return candidates
    .map(({ id, rect }) => {
      const dx = Math.max(rect.x - centre.x, 0, centre.x - (rect.x + rect.width));
      const dy = Math.max(rect.y - centre.y, 0, centre.y - (rect.y + rect.height));
      return { id, inView: overlapsView(rect, view), distance: Math.hypot(dx, dy) };
    })
    .toSorted((a, b) => Number(b.inView) - Number(a.inView) || a.distance - b.distance)
    .map((entry) => entry.id);
}

/** The order Tab walks, taken at the first Tab after the view moved; null until then. */
export interface GraphTabWalk {
  readonly ranking: readonly string[] | null;
}

export const GRAPH_TAB_WALK_FRESH: GraphTabWalk = { ranking: null };

/**
 * One Tab: the first after the view moved takes the ranking and picks its nearest session; later
 * ones walk outward from the current session, or inward going back, on that same ranking.
 */
export function graphTabStep(
  walk: GraphTabWalk,
  current: string | null,
  direction: 1 | -1,
  rank: () => readonly string[],
): { readonly walk: GraphTabWalk; readonly next: string | null } {
  if (walk.ranking === null) {
    const ranking = rank();
    return { walk: { ranking }, next: ranking[0] ?? null };
  }
  return { walk, next: graphStepInOrder(walk.ranking, current, direction) };
}

/** Space held for panning, and whether a pan used it. */
export interface GraphSpaceKey {
  readonly down: boolean;
  readonly panned: boolean;
}

export const GRAPH_SPACE_UP: GraphSpaceKey = { down: false, panned: false };

/**
 * Space is a key the user taps or holds. A tap, a press and release with no pan between, fits the
 * board; a hold that pans is only a pan. Repeats of a held key change nothing.
 */
export function graphSpaceKey(
  state: GraphSpaceKey,
  event: "down" | "pan" | "up",
): { readonly state: GraphSpaceKey; readonly fit: boolean } {
  switch (event) {
    case "down":
      return { state: state.down ? state : { down: true, panned: false }, fit: false };
    case "pan":
      return { state: state.down ? { down: true, panned: true } : state, fit: false };
    case "up":
      return { state: GRAPH_SPACE_UP, fit: state.down && !state.panned };
  }
}

/** Board pan velocity from held keys, in screen pixels per second. */
export interface GraphKeyPan {
  readonly vx: number;
  readonly vy: number;
}

export const GRAPH_KEY_PAN_REST: GraphKeyPan = { vx: 0, vy: 0 };

const KEY_PAN_SPEED = 900;
const KEY_PAN_FAST = 2.5;
const KEY_PAN_EASE_IN_S = 0.12;
const KEY_PAN_EASE_OUT_S = 0.09;
const KEY_PAN_STOP = 4;

/**
 * The velocity `dt` seconds on, easing towards what the held directions ask for: up to speed
 * quickly, down to rest a little quicker, diagonals no faster than straight. Rest is exactly zero.
 */
export function stepGraphKeyPan(
  pan: GraphKeyPan,
  held: {
    readonly x: -1 | 0 | 1;
    readonly y: -1 | 0 | 1;
    readonly fast: boolean;
  },
  dt: number,
): GraphKeyPan {
  const length = Math.hypot(held.x, held.y);
  const speed = KEY_PAN_SPEED * (held.fast ? KEY_PAN_FAST : 1);
  const target = {
    vx: length === 0 ? 0 : (held.x / length) * speed,
    vy: length === 0 ? 0 : (held.y / length) * speed,
  };
  const speeding = Math.hypot(target.vx, target.vy) >= Math.hypot(pan.vx, pan.vy);
  const keep = Math.exp(-dt / (speeding ? KEY_PAN_EASE_IN_S : KEY_PAN_EASE_OUT_S));
  const next = {
    vx: target.vx + (pan.vx - target.vx) * keep,
    vy: target.vy + (pan.vy - target.vy) * keep,
  };
  return length === 0 && Math.hypot(next.vx, next.vy) < KEY_PAN_STOP ? GRAPH_KEY_PAN_REST : next;
}
