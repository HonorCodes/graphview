import type { Edge, Node, NodeChange, XYPosition } from "@xyflow/react";

/** Fields the canvas owns once a node is drawn: its measured size and, mid-drag, its place. */
const CANVAS_FIELDS = new Set(["measured", "dragging", "position", "data"]);

function isPlainObject(value: unknown): value is object {
  return (
    typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}

function shallowEqual(a: object, b: object, same: (x: unknown, y: unknown) => boolean): boolean {
  const entries = Object.entries(a);
  const other = new Map(Object.entries(b));
  return (
    entries.length === other.size &&
    entries.every(([key, value]) => other.has(key) && same(value, other.get(key)))
  );
}

/** Equal, or plain objects and arrays two levels deep with equal leaves: a session rebuilt unchanged. */
function sameValue(a: unknown, b: unknown, depth = 2): boolean {
  if (Object.is(a, b)) return true;
  if (depth === 0) return false;
  const same = (x: unknown, y: unknown) => sameValue(x, y, depth - 1);
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, index) => same(value, b[index]));
  }
  return isPlainObject(a) && isPlainObject(b) && shallowEqual(a, b, same);
}

function samePosition(a: XYPosition, b: XYPosition): boolean {
  return a.x === b.x && a.y === b.y;
}

interface GraphMergeOptions {
  /** A rubber band is out: the canvas keeps its selection. */
  readonly keepSelection: boolean;
  /** Something is held: every node already drawn outside a stack keeps its place. */
  readonly keepPlaces?: boolean;
}

function keepsPlace(shown: Node, options: GraphMergeOptions): boolean {
  return shown.dragging === true || (options.keepPlaces === true && shown.parentId === undefined);
}

function sameNode(shown: Node, next: Node, options: GraphMergeOptions): boolean {
  const shownFields = new Map(Object.entries(shown));
  const nextFields = new Map(Object.entries(next));
  for (const key of new Set([...shownFields.keys(), ...nextFields.keys()])) {
    if (CANVAS_FIELDS.has(key) || (options.keepSelection && key === "selected")) continue;
    if (!sameValue(shownFields.get(key), nextFields.get(key))) return false;
  }
  return (
    shallowEqual(shown.data, next.data, (a, b) => sameValue(a, b)) &&
    (keepsPlace(shown, options) || samePosition(shown.position, next.position))
  );
}

/**
 * The nodes to draw when the board lays out `next`: every node that did not change keeps the
 * object drawn now, so the canvas neither redraws it nor forgets its measured size, and a node
 * being dragged keeps the place the pointer gave it. Returns `shown` itself when nothing changed.
 */
export function mergeGraphFlowNodes<N extends Node>(
  shown: N[],
  next: readonly N[],
  options: GraphMergeOptions = { keepSelection: false },
): N[] {
  const shownById = new Map(shown.map((node) => [node.id, node] as const));
  let changed = shown.length !== next.length;
  const merged = next.map((node, index) => {
    const previous = shownById.get(node.id);
    if (previous && sameNode(previous, node, options)) {
      if (shown[index] !== previous) changed = true;
      return previous;
    }
    changed = true;
    if (!previous) return node;
    return {
      ...node,
      ...(previous.measured ? { measured: previous.measured } : {}),
      ...(keepsPlace(previous, options) ? { position: previous.position } : {}),
      ...(previous.dragging === true ? { dragging: true } : {}),
      ...(options.keepSelection ? { selected: previous.selected === true } : {}),
    };
  });
  return changed ? merged : shown;
}

/**
 * Applies what the canvas reports about its own nodes: a size it measured, or a place a drag or
 * a key moved a node to, and, with `select`, what a rubber band selects. Every other change stays
 * with the board.
 */
export function applyGraphFlowChanges<N extends Node>(
  nodes: N[],
  changes: Iterable<NodeChange<N>>,
  options: { readonly select: boolean } = { select: false },
): N[] {
  const updates = new Map<
    string,
    {
      position?: XYPosition;
      dragging?: boolean;
      measured?: { width: number; height: number };
      selected?: boolean;
    }
  >();
  for (const change of changes) {
    if (change.type === "select" && options.select) {
      updates.set(change.id, { ...updates.get(change.id), selected: change.selected });
      continue;
    }
    if (change.type === "position" && change.position) {
      updates.set(change.id, {
        ...updates.get(change.id),
        position: change.position,
        dragging: change.dragging === true,
      });
    } else if (change.type === "dimensions" && change.dimensions) {
      updates.set(change.id, { ...updates.get(change.id), measured: { ...change.dimensions } });
    }
  }
  if (updates.size === 0) return nodes;
  return nodes.map((node) => {
    const update = updates.get(node.id);
    return update ? { ...node, ...update } : node;
  });
}

/** The edges to draw: each edge that did not change keeps the object drawn now. */
export function mergeGraphFlowEdges<E extends Edge>(shown: E[], next: readonly E[]): E[] {
  const shownById = new Map(shown.map((edge) => [edge.id, edge] as const));
  let changed = shown.length !== next.length;
  const merged = next.map((edge, index) => {
    const previous = shownById.get(edge.id);
    if (
      previous &&
      shallowEqual(previous, edge, (a, b) =>
        isPlainObject(a) && isPlainObject(b)
          ? shallowEqual(a, b, (x, y) => sameValue(x, y))
          : sameValue(a, b),
      )
    ) {
      if (shown[index] !== previous) changed = true;
      return previous;
    }
    changed = true;
    return edge;
  });
  return changed ? merged : shown;
}
