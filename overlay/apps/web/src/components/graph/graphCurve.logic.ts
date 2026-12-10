interface Point {
  readonly x: number;
  readonly y: number;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How far a link bows to one side, as a share of its length, unless cards stand in its way. */
export const GRAPH_LINK_SAG = 0.12;
/** The bows a link may take to pass between the cards on its way, gentlest first. */
const GRAPH_LINK_BENDS = [GRAPH_LINK_SAG, -GRAPH_LINK_SAG, 0.24, -0.24, 0.36, -0.36];
const SAMPLE_SPACING_PX = 16;
/** A curve that only grazes a card's rounded corner does not count as passing under it. */
const GRAZE_PX = 4;

/** The centre of the box around `rects`. */
function graphCardsCentre(rects: readonly Rect[]): Point {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
}

function rayExit(rect: Rect, from: Point, dx: number, dy: number): number | null {
  let enter = Number.NEGATIVE_INFINITY;
  let exit = Number.POSITIVE_INFINITY;
  for (const [start, delta, low, high] of [
    [from.x, dx, rect.x, rect.x + rect.width],
    [from.y, dy, rect.y, rect.y + rect.height],
  ] as const) {
    if (delta === 0) {
      if (start < low || start > high) return null;
      continue;
    }
    const a = (low - start) / delta;
    const b = (high - start) / delta;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }
  return exit >= Math.max(enter, 0) ? exit : null;
}

/**
 * Where a line from the centre of the cards `rects` towards `toward` leaves them: the farthest
 * point along it that is still on a card, so it is always on a drawn card's border.
 */
export function graphCardsAnchor(rects: readonly Rect[], toward: Point): Point {
  const centre = graphCardsCentre(rects);
  const dx = toward.x - centre.x;
  const dy = toward.y - centre.y;
  let farthest = 0;
  for (const rect of rects) farthest = Math.max(farthest, rayExit(rect, centre, dx, dy) ?? 0);
  return { x: centre.x + dx * farthest, y: centre.y + dy * farthest };
}

/** A link drawn as a quadratic curve from `from` to `to`, bowed through `control`. */
export interface GraphLinkCurve {
  readonly from: Point;
  readonly control: Point;
  readonly to: Point;
}

/** The curve between two sets of cards, bowed `sag` of its length to the left of its direction. */
export function graphLinkCurve(
  sourceCards: readonly Rect[],
  targetCards: readonly Rect[],
  sag: number,
): GraphLinkCurve {
  const from = graphCardsAnchor(sourceCards, graphCardsCentre(targetCards));
  const to = graphCardsAnchor(targetCards, graphCardsCentre(sourceCards));
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return {
    from,
    control: { x: (from.x + to.x) / 2 - dy * sag, y: (from.y + to.y) / 2 + dx * sag },
    to,
  };
}

export function graphLinkPath(curve: GraphLinkCurve): string {
  const { from, control, to } = curve;
  return `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`;
}

/** Whether the curve passes under `rect`, more than grazing it. */
export function graphCurveCrosses(curve: GraphLinkCurve, rect: Rect): boolean {
  const { from, control, to } = curve;
  const left = rect.x + GRAZE_PX;
  const right = rect.x + rect.width - GRAZE_PX;
  const top = rect.y + GRAZE_PX;
  const bottom = rect.y + rect.height - GRAZE_PX;
  if (
    Math.max(from.x, control.x, to.x) < left ||
    Math.min(from.x, control.x, to.x) > right ||
    Math.max(from.y, control.y, to.y) < top ||
    Math.min(from.y, control.y, to.y) > bottom
  ) {
    return false;
  }
  const span =
    Math.hypot(control.x - from.x, control.y - from.y) +
    Math.hypot(to.x - control.x, to.y - control.y);
  const samples = Math.max(8, Math.ceil(span / SAMPLE_SPACING_PX));
  for (let index = 0; index <= samples; index++) {
    const t = index / samples;
    const u = 1 - t;
    const x = u * u * from.x + 2 * u * t * control.x + t * t * to.x;
    const y = u * u * from.y + 2 * u * t * control.y + t * t * to.y;
    if (x > left && x < right && y > top && y < bottom) return true;
  }
  return false;
}

/** How many of `obstacles` (each a unit's cards) the curve passes under. */
export function graphCurveCrossings(
  curve: GraphLinkCurve,
  obstacles: Iterable<readonly Rect[]>,
): number {
  let count = 0;
  for (const cards of obstacles) {
    if (cards.some((rect) => graphCurveCrosses(curve, rect))) count++;
  }
  return count;
}

/**
 * The gentlest bow that takes the link between `obstacles` without passing under any or, when none
 * of the few allowed does, the one under the fewest: no link ever swings wide around the board.
 */
export function graphLinkBend(
  sourceCards: readonly Rect[],
  targetCards: readonly Rect[],
  obstacles: readonly (readonly Rect[])[],
): number {
  let best = { sag: GRAPH_LINK_SAG, crossings: Number.POSITIVE_INFINITY };
  for (const sag of GRAPH_LINK_BENDS) {
    const crossings = graphCurveCrossings(graphLinkCurve(sourceCards, targetCards, sag), obstacles);
    if (crossings === 0) return sag;
    if (crossings < best.crossings) best = { sag, crossings };
  }
  return best.sag;
}
