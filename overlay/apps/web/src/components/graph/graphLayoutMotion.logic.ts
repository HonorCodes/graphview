interface Point {
  readonly x: number;
  readonly y: number;
}

/** A node as the canvas lays it out: its place inside its parent, or on the board without one. */
export interface GraphMotionNode {
  readonly id: string;
  readonly position: Point;
  readonly parentId?: string | undefined;
  /** Held by the pointer: it goes where the pointer puts it, at once. */
  readonly dragging?: boolean | undefined;
  readonly className?: string | undefined;
}

interface Moving {
  readonly x: number;
  readonly y: number;
  /** Milliseconds before it starts towards its place. */
  readonly delay: number;
  /** Just let go by the pointer: it stays above everything until it has settled. */
  readonly lifted?: boolean;
}

/**
 * Where each node belongs and, for those still on their way, where they are drawn now. Places
 * are relative to the parent, as React Flow keeps them, so a stack's cards ride along with it.
 */
export interface GraphLayoutMotion {
  readonly targets: ReadonlyMap<
    string,
    { readonly position: Point; readonly parentId?: string; readonly dragging?: boolean }
  >;
  readonly moving: ReadonlyMap<string, Moving>;
  /** Nodes that appeared on a board already drawn, which pop in where they belong. */
  readonly entering: ReadonlySet<string>;
}

export const GRAPH_LAYOUT_AT_REST: GraphLayoutMotion = {
  targets: new Map(),
  moving: new Map(),
  entering: new Set(),
};

/** The share of the way left a node covers each second; the mock's 12.5 per second feel. */
const MOTION_RATE = 12.5;
const SETTLED_PX = 0.5;

function drawnPosition(motion: GraphLayoutMotion, id: string): Point | null {
  const moving = motion.moving.get(id);
  return moving ?? motion.targets.get(id)?.position ?? null;
}

function drawnAbsolute(motion: GraphLayoutMotion, id: string, depth = 0): Point | null {
  const own = drawnPosition(motion, id);
  const parentId = motion.targets.get(id)?.parentId;
  if (!own || parentId === undefined || depth > 8) return own;
  const parent = drawnAbsolute(motion, parentId, depth + 1);
  return parent ? { x: own.x + parent.x, y: own.y + parent.y } : own;
}

function samePoint(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y;
}

/**
 * Takes the layout the board wants now. A moved node starts from where it is drawn, mid-way or
 * not, or from its old place on the board when it changed parent; cards of one stack setting off
 * together leave `stagger` ms apart. Held nodes, new nodes and everything without `animate` go
 * straight to their place. Returns `motion` itself when nothing changed.
 */
export function retargetGraphLayout(
  motion: GraphLayoutMotion,
  nodes: readonly GraphMotionNode[],
  options: { readonly animate: boolean; readonly stagger: number },
): GraphLayoutMotion {
  const targets = new Map<string, { position: Point; parentId?: string; dragging?: boolean }>();
  const moving = new Map<string, Moving>();
  const entering = new Set<string>();
  const setOff: { id: string; parentId: string; y: number }[] = [];
  let changed = nodes.length !== motion.targets.size;
  for (const node of nodes) {
    targets.set(node.id, {
      position: node.position,
      ...(node.parentId === undefined ? {} : { parentId: node.parentId }),
      ...(node.dragging === true ? { dragging: true } : {}),
    });
    const before = motion.targets.get(node.id);
    if (motion.entering.has(node.id)) entering.add(node.id);
    if (!before) {
      changed = true;
      if (options.animate && motion.targets.size > 0) entering.add(node.id);
      continue;
    }
    const wasMoving = motion.moving.get(node.id);
    if (
      !samePoint(before.position, node.position) ||
      before.parentId !== node.parentId ||
      (before.dragging === true) !== (node.dragging === true)
    ) {
      changed = true;
    }
    const lifted = before.dragging === true || wasMoving?.lifted === true;
    if (!options.animate || node.dragging === true) {
      if (wasMoving) changed = true;
      continue;
    }
    if (before.parentId !== node.parentId) {
      const from = drawnAbsolute(motion, node.id);
      const parent = node.parentId === undefined ? null : drawnAbsolute(motion, node.parentId);
      if (from) {
        moving.set(node.id, {
          x: from.x - (parent?.x ?? 0),
          y: from.y - (parent?.y ?? 0),
          delay: 0,
          ...(lifted ? { lifted } : {}),
        });
      }
      continue;
    }
    if (!samePoint(before.position, node.position)) {
      const from = wasMoving ?? before.position;
      moving.set(node.id, { x: from.x, y: from.y, delay: 0, ...(lifted ? { lifted } : {}) });
      if (!wasMoving && node.parentId !== undefined) {
        setOff.push({ id: node.id, parentId: node.parentId, y: node.position.y });
      }
      continue;
    }
    if (wasMoving) moving.set(node.id, wasMoving);
  }
  const byParent = new Map<string, typeof setOff>();
  for (const entry of setOff)
    byParent.set(entry.parentId, [...(byParent.get(entry.parentId) ?? []), entry]);
  for (const group of byParent.values()) {
    for (const [index, entry] of group.toSorted((a, b) => a.y - b.y).entries()) {
      moving.set(entry.id, { ...moving.get(entry.id)!, delay: index * options.stagger });
    }
  }
  if (!changed && moving.size === motion.moving.size && entering.size === motion.entering.size) {
    return motion;
  }
  return { targets, moving, entering };
}

/** `elapsed` milliseconds on: each moving node closes in on its place and stops once there. */
export function stepGraphLayout(motion: GraphLayoutMotion, elapsed: number): GraphLayoutMotion {
  if (motion.moving.size === 0) return motion;
  const keep = Math.exp((-elapsed / 1000) * MOTION_RATE);
  const moving = new Map<string, Moving>();
  for (const [id, node] of motion.moving) {
    const target = motion.targets.get(id)?.position;
    if (!target) continue;
    if (node.delay > 0) {
      moving.set(id, { ...node, delay: Math.max(0, node.delay - elapsed) });
      continue;
    }
    const x = target.x + (node.x - target.x) * keep;
    const y = target.y + (node.y - target.y) * keep;
    if (Math.abs(x - target.x) < SETTLED_PX && Math.abs(y - target.y) < SETTLED_PX) continue;
    moving.set(id, { ...node, x, y, delay: 0 });
  }
  return { ...motion, moving };
}

/** The nodes that popped in have finished doing so. */
export function settleGraphEntering(motion: GraphLayoutMotion): GraphLayoutMotion {
  return motion.entering.size === 0 ? motion : { ...motion, entering: new Set() };
}

/** Above every stack, fanned or not, while held and until it lands. */
const HELD_Z = 4000;

/**
 * The nodes as drawn now: those on their way at their current place, a held or just-released node
 * above everything else, the rest as given.
 */
export function drawGraphLayout<N extends GraphMotionNode>(
  motion: GraphLayoutMotion,
  nodes: N[],
  enteringClassName: string,
): N[] {
  if (
    motion.moving.size === 0 &&
    motion.entering.size === 0 &&
    !nodes.some((node) => node.dragging === true)
  ) {
    return nodes;
  }
  return nodes.map((node) => {
    const moving = motion.moving.get(node.id);
    const entering = motion.entering.has(node.id);
    const held = node.dragging === true || moving?.lifted === true;
    if (!moving && !entering && !held) return node;
    return {
      ...node,
      ...(moving ? { position: { x: moving.x, y: moving.y } } : {}),
      ...(held ? { zIndex: HELD_Z } : {}),
      ...(entering ? { className: `${node.className ?? ""} ${enteringClassName}` } : {}),
    };
  });
}
