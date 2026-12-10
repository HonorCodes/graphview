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
