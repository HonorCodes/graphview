import {
  GRAPH_CARD_HEIGHT,
  GRAPH_CARD_WIDTH,
  GRAPH_FRAME_HEIGHT,
  GRAPH_FRAME_WIDTH,
  GRAPH_LOOSE_CARD_OFFSET,
  GRAPH_UNIT_GAP,
  graphUnitOutline,
  type GraphPoint,
} from "./GraphView.logic";

/** The middle of a card, where its links aim. */
export const GRAPH_CARD_CENTRE: GraphPoint = {
  x: GRAPH_LOOSE_CARD_OFFSET.x + GRAPH_CARD_WIDTH / 2,
  y: GRAPH_LOOSE_CARD_OFFSET.y + GRAPH_CARD_HEIGHT / 2,
};
/** The middle of a stack's cards at its deepest, where its links aim. */
export const GRAPH_DEEP_STACK_CENTRE: GraphPoint = {
  x: GRAPH_FRAME_WIDTH / 2,
  y: GRAPH_LOOSE_CARD_OFFSET.y + (GRAPH_FRAME_HEIGHT - GRAPH_LOOSE_CARD_OFFSET.y) / 2,
};

/** The points of a unit's frame its hub spokes may end on. */
export function graphSpokeEnds(count: number): readonly GraphPoint[] {
  return count >= 2 ? [GRAPH_CARD_CENTRE, GRAPH_DEEP_STACK_CENTRE] : [GRAPH_CARD_CENTRE];
}

/**
 * Every strength and limit of the relaxation, tuned on the orbit fixtures. Strengths are the share
 * of the remaining distance a term closes in one iteration at full heat; heat cools each iteration
 * by `cooling` down to `coolest`.
 */
const RELAX = {
  maxIterations: 300,
  minIterations: 24,
  settled: 0.05,
  hardPasses: 30,
  outwardRounds: 60,
  outwardStep: 24,
  cooling: 0.965,
  coolest: 0,
  attraction: 0.3,
  angular: 0.12,
  linkPull: 0.01,
  centring: 0.25,
  gravity: 0.04,
  spokeClearance: 8,
  margin: 1,
  farthestMove: 20_000,
} as const;

export interface GraphRelaxBody {
  readonly id: string;
  /** Where the unit's frame starts, top-left. */
  readonly frame: GraphPoint;
  /** Sessions in the unit; two or more is a stack. */
  readonly count: number;
  /** A hub, a pin or any other unit the relaxation must not move. */
  readonly fixed?: boolean;
  /** The hubs the unit orbits, nearest first; a unit of two hubs is drawn to both. */
  readonly hubs?: readonly string[];
  /**
   * The unit's place round its first hub, as a share of a turn clockwise from straight up, measured
   * with horizontal distances divided by `aspect`, so slots spread evenly in units' widths.
   */
  readonly slot?: { readonly turn: number; readonly aspect: number };
  /** A unit linked to no hub, drawn gently to the nearest hub's orbit to sit beside it. */
  readonly loose?: boolean;
  /** How near its first hub's middle the unit's middle may come, to leave room for other spokes. */
  readonly floor?: number;
}

export interface GraphRelaxInput {
  readonly bodies: readonly GraphRelaxBody[];
  /** Links between orbiting units, which draw them weakly together. */
  readonly links?: readonly (readonly [string, string])[];
  /** Spokes from hubs to units outside the relaxation, which every moving unit keeps clear of. */
  readonly spokes?: readonly { readonly from: GraphPoint; readonly to: GraphPoint }[];
}

export interface GraphRelaxResult {
  readonly frames: ReadonlyMap<string, GraphPoint>;
  readonly iterations: number;
  /** Whether every gap and spoke clearance holds at rest. */
  readonly clear: boolean;
}

interface Body {
  readonly id: string;
  x: number;
  y: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** From the frame's top-left to the outline's middle. */
  readonly centre: GraphPoint;
  readonly ends: readonly GraphPoint[];
  readonly movable: boolean;
  readonly hubs: readonly number[];
  readonly slot: GraphRelaxBody["slot"];
  readonly loose: boolean;
  floor: number;
}

function wrapTurn(turn: number): number {
  return ((((turn + 0.5) % 1) + 1) % 1) - 0.5;
}

function bodyOf(input: GraphRelaxBody, index: (id: string) => number): Body {
  const outline = graphUnitOutline({ x: 0, y: 0 }, input.count);
  const centre = { x: outline.x + outline.width / 2, y: outline.y + outline.height / 2 };
  return {
    id: input.id,
    x: input.frame.x + centre.x,
    y: input.frame.y + centre.y,
    halfWidth: outline.width / 2,
    halfHeight: outline.height / 2,
    centre,
    ends: graphSpokeEnds(input.count).map((end) => ({ x: end.x - centre.x, y: end.y - centre.y })),
    movable: input.fixed !== true,
    hubs: (input.hubs ?? []).map(index).filter((at) => at >= 0),
    slot:
      input.slot !== undefined &&
      Number.isFinite(input.slot.turn) &&
      Number.isFinite(input.slot.aspect) &&
      input.slot.aspect > 0
        ? input.slot
        : undefined,
    loose: input.loose === true,
    floor: input.floor !== undefined && Number.isFinite(input.floor) ? input.floor : 0,
  };
}

/** How far from `hub`'s middle, along the unit vector `(ux, uy)`, `body` first keeps its gap. */
function restLength(body: Body, hub: Body, ux: number, uy: number): number {
  const across = (body.halfWidth + hub.halfWidth + GRAPH_UNIT_GAP.x + RELAX.margin) / Math.abs(ux);
  const down = (body.halfHeight + hub.halfHeight + GRAPH_UNIT_GAP.y + RELAX.margin) / Math.abs(uy);
  return Math.min(across, down);
}

/** Pushes two bodies apart along the shallower axis until their gap holds; true if it had to. */
function separate(a: Body, b: Body): boolean {
  if (!a.movable && !b.movable) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const overX = a.halfWidth + b.halfWidth + GRAPH_UNIT_GAP.x + RELAX.margin - Math.abs(dx);
  const overY = a.halfHeight + b.halfHeight + GRAPH_UNIT_GAP.y + RELAX.margin - Math.abs(dy);
  if (overX <= 0 || overY <= 0) return false;
  const shareA = a.movable ? (b.movable ? 0.5 : 1) : 0;
  const shareB = 1 - shareA;
  if (overX <= overY) {
    const sign = dx > 0 || (dx === 0 && a.id < b.id) ? 1 : -1;
    a.x -= sign * overX * shareA;
    b.x += sign * overX * shareB;
  } else {
    const sign = dy > 0 || (dy === 0 && a.id < b.id) ? 1 : -1;
    a.y -= sign * overY * shareA;
    b.y += sign * overY * shareB;
  }
  return true;
}

/**
 * How far, and which way, `body` must move sideways off the segment from `from` to `to` for its
 * outline, grown by the spoke clearance, to clear it, with how far along the segment it lies.
 */
function spokeOverlap(body: Body, from: GraphPoint, to: GraphPoint) {
  const sx = to.x - from.x;
  const sy = to.y - from.y;
  const length = Math.hypot(sx, sy);
  if (length < 1e-9) return null;
  const ax = sx / length;
  const ay = sy / length;
  const nx = -ay;
  const ny = ax;
  const rx = body.x - from.x;
  const ry = body.y - from.y;
  const along = rx * ax + ry * ay;
  const reachAlong = body.halfWidth * Math.abs(ax) + body.halfHeight * Math.abs(ay);
  if (along + reachAlong <= 0 || along - reachAlong >= length) return null;
  const side = rx * nx + ry * ny;
  const reach =
    body.halfWidth * Math.abs(nx) + body.halfHeight * Math.abs(ny) + RELAX.spokeClearance;
  if (Math.abs(side) >= reach) return null;
  const push = (side >= 0 ? 1 : -1) * (reach - Math.abs(side) + RELAX.margin);
  return { x: nx * push, y: ny * push, share: Math.max(along, 1) / length };
}

/** Most an owner moves, as a multiple of a blocker's push, to turn its spoke off a fixed unit. */
const OWNER_TURN_LIMIT = 4;

/**
 * Clears a spoke of `blocker`: pushes the blocker sideways, or when it cannot move, turns the
 * spoke's owner the other way far enough that the spoke passes it; true if either had to move.
 */
function clearSpoke(blocker: Body, owner: Body | null, from: GraphPoint, to: GraphPoint): boolean {
  const overlap = spokeOverlap(blocker, from, to);
  if (overlap === null) return false;
  if (blocker.movable) {
    blocker.x += overlap.x;
    blocker.y += overlap.y;
    return true;
  }
  if (owner === null || !owner.movable) return false;
  const turn = Math.min(1 / overlap.share, OWNER_TURN_LIMIT);
  owner.x -= overlap.x * turn;
  owner.y -= overlap.y * turn;
  return true;
}

function spokesOf(bodies: readonly Body[], extra: GraphRelaxInput["spokes"]) {
  const spokes: { from: GraphPoint; to: GraphPoint; hub: number; owner: number }[] = [];
  for (const [owner, body] of bodies.entries()) {
    for (const hub of body.hubs) {
      const start = bodies[hub]!;
      const from = { x: start.x + start.ends[0]!.x, y: start.y + start.ends[0]!.y };
      for (const end of body.ends) {
        spokes.push({ from, to: { x: body.x + end.x, y: body.y + end.y }, hub, owner });
      }
    }
  }
  for (const spoke of extra ?? []) spokes.push({ ...spoke, hub: -1, owner: -1 });
  return spokes;
}

/** One pass of the hard rules: every spoke clear, then every gap; true if all already held. */
function enforce(
  bodies: readonly Body[],
  extra: GraphRelaxInput["spokes"],
  stuck?: Set<Body>,
): boolean {
  let held = true;
  for (const body of bodies) {
    if (!body.movable || body.floor <= 0 || body.hubs.length === 0) continue;
    const hub = bodies[body.hubs[0]!]!;
    const dx = body.x - hub.x;
    const dy = body.y - hub.y;
    const distance = Math.hypot(dx, dy);
    if (distance >= body.floor - 1e-6) continue;
    const scale = body.floor / Math.max(distance, 1e-9);
    body.x = hub.x + dx * scale;
    body.y = hub.y + dy * scale;
    held = false;
  }
  for (const spoke of spokesOf(bodies, extra)) {
    const owner = spoke.owner < 0 ? null : bodies[spoke.owner]!;
    for (const [at, body] of bodies.entries()) {
      if (at === spoke.hub || at === spoke.owner) continue;
      if (clearSpoke(body, owner, spoke.from, spoke.to)) {
        held = false;
        stuck?.add(body);
        if (owner !== null) stuck?.add(owner);
      }
    }
  }
  for (let a = 0; a < bodies.length; a++) {
    for (let b = a + 1; b < bodies.length; b++) {
      if (separate(bodies[a]!, bodies[b]!)) {
        held = false;
        stuck?.add(bodies[a]!);
        stuck?.add(bodies[b]!);
      }
    }
  }
  return held;
}

function pull(body: Body, hub: Body, strength: number) {
  const dx = body.x - hub.x;
  const dy = body.y - hub.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-9) return;
  const rest = restLength(body, hub, dx / distance, dy / distance);
  const step = strength * (distance - rest);
  body.x -= (dx / distance) * step;
  body.y -= (dy / distance) * step;
}

function turnTowards(body: Body, hub: Body, strength: number) {
  const slot = body.slot!;
  const across = (body.x - hub.x) / slot.aspect;
  const up = hub.y - body.y;
  const radius = Math.hypot(across, up);
  if (radius < 1e-9) return;
  const turn = Math.atan2(across, up) / (2 * Math.PI);
  const next = 2 * Math.PI * (turn + strength * wrapTurn(slot.turn - turn));
  body.x = hub.x + Math.sin(next) * radius * slot.aspect;
  body.y = hub.y - Math.cos(next) * radius;
}

/**
 * Settles orbiting units from their seed frames: drawn to their hub and turned to their slot, the
 * hub kept at its lanes' middle, with every gap and spoke clearance a hard rule after each step.
 * Deterministic; a unit whose settled frame is not finite or flies off keeps its seed frame.
 */
export function relaxGraphOrbits(input: GraphRelaxInput): GraphRelaxResult {
  const order = new Map(input.bodies.map((body, at) => [body.id, at] as const));
  const bodies = input.bodies.map((body) => bodyOf(body, (id) => order.get(id) ?? -1));
  const hubIndexes = [...new Set(bodies.flatMap((body) => body.hubs))].toSorted((a, b) => a - b);
  const links = (input.links ?? []).flatMap(([a, b]) => {
    const first = order.get(a);
    const second = order.get(b);
    return first === undefined || second === undefined ? [] : [[first, second] as const];
  });
  let iterations = 0;
  let heat = 1;
  for (; iterations < RELAX.maxIterations; iterations++) {
    const before = bodies.map((body) => ({ x: body.x, y: body.y }));
    for (const hubAt of hubIndexes) {
      const hub = bodies[hubAt]!;
      const lanes = bodies.filter((body) => body.hubs[0] === hubAt);
      if (lanes.length === 0 || lanes.some((lane) => !lane.movable)) continue;
      const shiftX = hub.x - lanes.reduce((sum, body) => sum + body.x, 0) / lanes.length;
      const shiftY = hub.y - lanes.reduce((sum, body) => sum + body.y, 0) / lanes.length;
      for (const lane of lanes) {
        lane.x += RELAX.centring * heat * shiftX;
        lane.y += RELAX.centring * heat * shiftY;
      }
    }
    for (const body of bodies) {
      if (!body.movable) continue;
      for (const hubAt of body.hubs) {
        pull(body, bodies[hubAt]!, (RELAX.attraction * heat) / body.hubs.length);
      }
      if (body.slot !== undefined && body.hubs.length === 1) {
        turnTowards(body, bodies[body.hubs[0]!]!, RELAX.angular * heat);
      }
      if (body.loose && hubIndexes.length > 0) {
        const nearest = hubIndexes.reduce((best, at) =>
          Math.hypot(bodies[at]!.x - body.x, bodies[at]!.y - body.y) <
          Math.hypot(bodies[best]!.x - body.x, bodies[best]!.y - body.y)
            ? at
            : best,
        );
        pull(body, bodies[nearest]!, RELAX.gravity * heat);
      }
    }
    for (const [a, b] of links) {
      const first = bodies[a]!;
      const second = bodies[b]!;
      const dx = second.x - first.x;
      const dy = second.y - first.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 1e-9) continue;
      const rest = restLength(second, first, dx / distance, dy / distance);
      if (distance <= rest) continue;
      const step = (RELAX.linkPull * heat * (distance - rest)) / 2;
      if (first.movable) {
        first.x += (dx / distance) * step;
        first.y += (dy / distance) * step;
      }
      if (second.movable) {
        second.x -= (dx / distance) * step;
        second.y -= (dy / distance) * step;
      }
    }
    enforce(bodies, input.spokes);
    heat = Math.max(RELAX.coolest, heat * RELAX.cooling);
    const moved = Math.max(
      0,
      ...bodies.map((body, at) => Math.hypot(body.x - before[at]!.x, body.y - before[at]!.y)),
    );
    if (iterations >= RELAX.minIterations && moved < RELAX.settled) break;
  }
  let clear = false;
  for (let round = 0; round < RELAX.outwardRounds && !clear; round++) {
    for (let pass = 0; pass < RELAX.hardPasses && !clear; pass++) {
      clear = enforce(bodies, input.spokes);
    }
    if (clear) break;
    const stuck = new Set<Body>();
    enforce(bodies, input.spokes, stuck);
    for (const body of stuck) {
      if (!body.movable || body.hubs.length === 0) continue;
      const hub = bodies[body.hubs[0]!]!;
      body.floor = Math.hypot(body.x - hub.x, body.y - hub.y) + RELAX.outwardStep;
    }
  }
  return {
    frames: new Map(
      bodies.map((body, at) => {
        const start = input.bodies[at]!.frame;
        const x = Math.round(body.x - body.centre.x);
        const y = Math.round(body.y - body.centre.y);
        const settled =
          Number.isFinite(x + y) && Math.hypot(x - start.x, y - start.y) <= RELAX.farthestMove;
        return [body.id, settled ? { x, y } : start];
      }),
    ),
    iterations,
    clear,
  };
}
