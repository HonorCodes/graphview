import type { GraphRect } from "./GraphView.logic";

/** Something a rubber band can select: the ids it selects, where it is drawn, and what is drawn over it. */
export interface GraphBoxTarget {
  readonly ids: readonly string[];
  readonly rect: GraphRect;
  readonly covers: readonly GraphRect[];
}

function intersection(a: GraphRect, b: GraphRect): GraphRect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}

function minus(rect: GraphRect, cut: GraphRect): GraphRect[] {
  const overlap = intersection(rect, cut);
  if (overlap === null) return [rect];
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const overlapRight = overlap.x + overlap.width;
  const overlapBottom = overlap.y + overlap.height;
  const pieces: GraphRect[] = [
    { x: rect.x, y: rect.y, width: rect.width, height: overlap.y - rect.y },
    { x: rect.x, y: overlapBottom, width: rect.width, height: bottom - overlapBottom },
    { x: rect.x, y: overlap.y, width: overlap.x - rect.x, height: overlap.height },
    { x: overlapRight, y: overlap.y, width: right - overlapRight, height: overlap.height },
  ];
  return pieces.filter((piece) => piece.width > 0 && piece.height > 0);
}

/** The ids of every target whose drawn, uncovered part the box overlaps at all. */
export function graphBoxHits(box: GraphRect, targets: readonly GraphBoxTarget[]): Set<string> {
  const hits = new Set<string>();
  for (const target of targets) {
    const overlap = intersection(box, target.rect);
    if (overlap === null) continue;
    let visible = [overlap];
    for (const cover of target.covers) visible = visible.flatMap((piece) => minus(piece, cover));
    if (visible.length > 0) for (const id of target.ids) hits.add(id);
  }
  return hits;
}

/** The selection a rubber band makes: what it touches, added to what was selected with Shift. */
export function graphBoxSelection(
  before: ReadonlySet<string>,
  hits: ReadonlySet<string>,
  additive: boolean,
): Set<string> {
  return additive ? new Set([...before, ...hits]) : new Set(hits);
}

/** The rectangle between two corners, whichever way the band was drawn. */
export function graphBoxBetween(
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
): GraphRect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}
