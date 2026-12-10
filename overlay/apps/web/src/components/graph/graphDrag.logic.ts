import type { GraphPoint } from "./GraphView.logic";

/** What a drag that picks up a node does. */
export type GraphDragKind = "moveStack" | "pullOut" | "moveCard";

export type GraphDragSubject =
  | { readonly type: "stack" }
  | {
      readonly type: "session";
      readonly stack: { readonly index: number; readonly size: number } | null;
    };

/**
 * A stack's tab and its front card carry the whole stack; any other member leaves it, or moves to
 * the stack it is dropped on. A topic of one is a single card, not a stack.
 */
export function graphDragKind(subject: GraphDragSubject): GraphDragKind {
  if (subject.type === "stack") return "moveStack";
  if (subject.stack === null || subject.stack.size < 2) return "moveCard";
  return subject.stack.index === 0 ? "moveStack" : "pullOut";
}

/**
 * Where each held node lies once the pointer has gone from `from` to `at`, both on the board: each
 * moves exactly as far as the pointer has since the press, so the grabbed point stays under it.
 */
export function graphHeldPositions(
  starts: ReadonlyMap<string, GraphPoint>,
  from: GraphPoint,
  at: GraphPoint,
): Map<string, GraphPoint> {
  return new Map(
    [...starts].map(([id, start]) => [
      id,
      { x: start.x + at.x - from.x, y: start.y + at.y - from.y },
    ]),
  );
}
