import {
  GRAPH_CARD_HEIGHT,
  GRAPH_CARD_WIDTH,
  GRAPH_FRAME_HEIGHT,
  GRAPH_FRAME_WIDTH,
  GRAPH_LOOSE_CARD_OFFSET,
  GRAPH_UNIT_GAP,
  graphOutlinesClash,
  graphSlotPosition,
  graphUnitOutline,
  type GraphPoint,
  type GraphRect,
  type GraphUnitLinks,
} from "./GraphView.logic";
import {
  GRAPH_NO_ORBITS,
  type GraphOrbitLayout,
  type GraphOrbitSlot,
  type GraphOrbitSlots,
} from "./graphOrbit.logic";

/** A hub gathers even one free lane round it; held lanes are only obstacles. */
const GRAPH_ORBIT_MIN_LANES = 1;
const SPOKE_CLEARANCE = 8;
const RADIUS_STEP = 4;
const COARSE_RADIUS_STEP = 32;
const ORBIT_GAP = 2 * GRAPH_UNIT_GAP.x;
/** How much wider than tall an orbit's rings may be; each shape takes the one that fits best. */
const RING_ASPECTS = [1, 1.15, 1.3, 1.45, 1.6, 1.8, 2, 2.25, 2.5] as const;
/**
 * The first ring's slot counts an orbit chooses among. A second ring has as many, in the gaps of
 * the first, or twice as many, two to a gap; every further ring has twice the one inside it, in
 * the gaps of all of them.
 */
const FIRST_RING_SLOTS = [6, 8, 10, 12, 14, 16, 20] as const;
const MAX_RINGS = 6;
/** The visible board's width over its height when none was measured. */
const GRAPH_ORBIT_DEFAULT_VIEW = 1.4;

const CARD_CENTRE = {
  x: GRAPH_LOOSE_CARD_OFFSET.x + GRAPH_CARD_WIDTH / 2,
  y: GRAPH_LOOSE_CARD_OFFSET.y + GRAPH_CARD_HEIGHT / 2,
};
/** The middle of a stack's cards at its deepest, where its links aim. */
const DEEP_STACK_CENTRE = {
  x: GRAPH_FRAME_WIDTH / 2,
  y: GRAPH_LOOSE_CARD_OFFSET.y + (GRAPH_FRAME_HEIGHT - GRAPH_LOOSE_CARD_OFFSET.y) / 2,
};

/** How many first-ring slots of a shape keep room for a stack, past which every slot does. */
const ROOMY_COUNTS = [0, 1, 2, 3, 4, 6, 8] as const;
type Roomy = (typeof ROOMY_COUNTS)[number] | "all";

interface OrbitShape {
  readonly key: string;
  readonly ringSlots: readonly number[];
  readonly aspect: number;
  readonly roomy: Roomy;
  /** The slots, as `ring:index`, that keep room for a stack. */
  readonly roomySlots: ReadonlySet<string>;
  /** Each ring's radius, vertically; horizontally it is `aspect` times as far. */
  readonly radii: readonly number[];
  /** Each slot's place round its ring, as a share of a turn from straight up, clockwise. */
  readonly turns: readonly (readonly number[])[];
  /** The box the hub and every slot cover, relative to the hub's frame. */
  readonly box: GraphRect;
}

function ringSlotsOf(first: number, rings: number, doubled: boolean): number[] {
  return Array.from({ length: rings }, (_, ring) =>
    ring === 0 ? first : first * 2 ** (doubled ? ring : ring - 1),
  );
}

function capacity(ringSlots: readonly number[]): number {
  return ringSlots.reduce((sum, slots) => sum + slots, 0);
}

function outlineSize(tall: boolean) {
  const outline = graphUnitOutline({ x: 0, y: 0 }, tall ? 2 : 1);
  return { width: outline.width + GRAPH_UNIT_GAP.x, height: outline.height + GRAPH_UNIT_GAP.y };
}

/** The slots with room for a stack: `roomy` of the first ring's, evenly from the bottom one. */
function roomySlotsOf(ringSlots: readonly number[], roomy: Roomy): Set<string> {
  if (roomy === "all") {
    return new Set(
      ringSlots.flatMap((count, ring) =>
        Array.from({ length: count }, (_, index) => `${ring}:${index}`),
      ),
    );
  }
  const first = ringSlots[0]!;
  return new Set(
    Array.from(
      { length: roomy },
      (_, order) => `0:${(Math.floor(first / 2) + Math.round((order * first) / roomy)) % first}`,
    ),
  );
}

const ELLIPSE_SAMPLES = 720;

/**
 * Turns at which `count` units sit evenly round an ellipse of `aspect`, measured by how much of a
 * unit's own width or height, with its gap, each step covers: units spread so neighbours are
 * equally far apart in units, not in angle, so the narrow ends do not crowd.
 */
function evenTurns(aspect: number, tall: boolean, count: number, offset: number): number[] {
  const size = outlineSize(tall);
  const lengths = [0];
  for (let sample = 1; sample <= ELLIPSE_SAMPLES; sample++) {
    const a = (2 * Math.PI * (sample - 1)) / ELLIPSE_SAMPLES;
    const b = (2 * Math.PI * sample) / ELLIPSE_SAMPLES;
    const dx = Math.abs(aspect * (Math.sin(b) - Math.sin(a))) / size.width;
    const dy = Math.abs(Math.cos(b) - Math.cos(a)) / size.height;
    lengths.push(lengths.at(-1)! + Math.max(dx, dy));
  }
  const total = lengths.at(-1)!;
  return Array.from({ length: count }, (_, index) => {
    const along = (((index + offset) / count) % 1) * total;
    let sample = 1;
    while (sample < ELLIPSE_SAMPLES && lengths[sample]! < along) sample++;
    const before = lengths[sample - 1]!;
    const share = (along - before) / Math.max(lengths[sample]! - before, 1e-9);
    return (sample - 1 + share) / ELLIPSE_SAMPLES;
  });
}

function offsetAt(aspect: number, radius: number, turn: number): GraphPoint {
  const angle = 2 * Math.PI * turn;
  return { x: Math.sin(angle) * radius * aspect, y: -Math.cos(angle) * radius };
}

function grow(rect: GraphRect, by: number): GraphRect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    width: rect.width + 2 * by,
    height: rect.height + 2 * by,
  };
}

/** Whether the segment from `from` to `to` passes through `box`. */
function segmentHitsBox(from: GraphPoint, to: GraphPoint, box: GraphRect): boolean {
  let low = 0;
  let high = 1;
  const clip = (start: number, delta: number, min: number, max: number) => {
    if (delta === 0) return start > min && start < max;
    let t0 = (min - start) / delta;
    let t1 = (max - start) / delta;
    if (t0 > t1) [t0, t1] = [t1, t0];
    low = Math.max(low, t0);
    high = Math.min(high, t1);
    return low < high;
  };
  return (
    clip(from.x, to.x - from.x, box.x, box.x + box.width) &&
    clip(from.y, to.y - from.y, box.y, box.y + box.height)
  );
}

function spokeEnds(roomy: boolean): readonly GraphPoint[] {
  return roomy ? [CARD_CENTRE, DEEP_STACK_CENTRE] : [CARD_CENTRE];
}

const shapes = new Map<string, OrbitShape>();

/**
 * An orbit of `ringSlots` on rings of `aspect`, each ring at the smallest radius at which no
 * slot's outline, a stack's in a roomy slot, comes within a gap of the hub's or another slot's,
 * and no spoke from the hub to a slot of this ring or any ring outside it passes under a slot of
 * this ring.
 */
function orbitShape(ringSlots: readonly number[], aspect: number, roomy: Roomy): OrbitShape {
  const key = `${ringSlots.join(".")}:${aspect}:${roomy}`;
  const known = shapes.get(key);
  if (known) return known;
  const roomySlots = roomySlotsOf(ringSlots, roomy);
  const isRoomy = (ring: number, index: number) => roomySlots.has(`${ring}:${index}`);
  const hubCentre = CARD_CENTRE;
  const turns = ringSlots.map((count, ring) =>
    evenTurns(aspect, roomy === "all", count, ring === 0 ? 0 : 0.5),
  );
  const radii: number[] = [];
  const placed: GraphRect[] = [graphUnitOutline({ x: 0, y: 0 }, 1)];
  const size = outlineSize(roomy === "all");
  for (const [ring, ringTurns] of turns.entries()) {
    let radius = Math.max(
      (radii.at(-1) ?? 0) + RADIUS_STEP,
      Math.min(size.width / aspect, size.height) / 2,
    );
    const outward = turns.slice(ring + 1).flatMap((ringOut, offset) =>
      ringOut.map((turn, index) => ({
        turn,
        ends: spokeEnds(isRoomy(ring + 1 + offset, index)),
      })),
    );
    const clearAt = (radius: number) => {
      const frames = ringTurns.map((turn) => offsetAt(aspect, radius, turn));
      const outlines = frames.map((frame, index) =>
        graphUnitOutline(frame, isRoomy(ring, index) ? 2 : 1),
      );
      const clear = outlines.every((outline, position) => {
        if (placed.some((other) => graphOutlinesClash(outline, other))) return false;
        if (outlines.some((other, at) => at !== position && graphOutlinesClash(outline, other))) {
          return false;
        }
        const obstacle = grow(outline, SPOKE_CLEARANCE);
        const throughRing = frames.every(
          (frame, at) =>
            at === position ||
            spokeEnds(isRoomy(ring, at)).every(
              (end) =>
                !segmentHitsBox(hubCentre, { x: frame.x + end.x, y: frame.y + end.y }, obstacle),
            ),
        );
        return (
          throughRing &&
          outward.every(({ turn, ends }) => {
            const far = offsetAt(aspect, radius * 8, turn);
            return ends.every(
              (end) => !segmentHitsBox(hubCentre, { x: far.x + end.x, y: far.y + end.y }, obstacle),
            );
          })
        );
      });
      return clear ? outlines : null;
    };
    while (clearAt(radius) === null) radius += COARSE_RADIUS_STEP;
    for (
      let finer = radius - COARSE_RADIUS_STEP + RADIUS_STEP;
      finer < radius;
      finer += RADIUS_STEP
    ) {
      if (finer > (radii.at(-1) ?? 0) && clearAt(finer) !== null) {
        radius = finer;
        break;
      }
    }
    placed.push(...clearAt(radius)!);
    radii.push(radius);
  }
  const left = Math.min(...placed.map((rect) => rect.x));
  const top = Math.min(...placed.map((rect) => rect.y));
  const shape: OrbitShape = {
    key,
    ringSlots,
    aspect,
    roomy,
    roomySlots,
    radii,
    turns,
    box: {
      x: left,
      y: top,
      width: Math.max(...placed.map((rect) => rect.x + rect.width)) - left,
      height: Math.max(...placed.map((rect) => rect.y + rect.height)) - top,
    },
  };
  shapes.set(key, shape);
  return shape;
}

function shapeFromKey(key: string | undefined): OrbitShape | null {
  if (key === undefined) return null;
  const [slots, aspect, roomy] = key.split(":");
  const ringSlots = (slots ?? "").split(".").map(Number);
  const ringAspect = Number(aspect);
  const roomyCount = roomy === "all" ? "all" : Number(roomy);
  const first = ringSlots[0] ?? 0;
  if (
    !FIRST_RING_SLOTS.includes(first as (typeof FIRST_RING_SLOTS)[number]) ||
    ringSlots.length > MAX_RINGS ||
    (ringSlots.some((count, ring) => count !== ringSlotsOf(first, ring + 1, false)[ring]) &&
      ringSlots.some((count, ring) => count !== ringSlotsOf(first, ring + 1, true)[ring])) ||
    !RING_ASPECTS.includes(ringAspect as (typeof RING_ASPECTS)[number]) ||
    (roomyCount !== "all" && !ROOMY_COUNTS.includes(roomyCount as (typeof ROOMY_COUNTS)[number]))
  ) {
    return null;
  }
  return orbitShape(ringSlots, ringAspect, roomyCount as Roomy);
}

const CELL = graphUnitOutline({ x: 0, y: 0 }, 1);

/**
 * How large a board of an orbit of `shape` and `extra` single cards beside it shows, when it fits
 * a view `view` times as wide as tall: the cards in rows above or below it, or in columns at its
 * sides, whichever shows larger.
 */
function shapeExtent(shape: OrbitShape, view: number, extra: number): number {
  const { width, height } = shape.box;
  if (extra === 0) return Math.max(width / view, height);
  const cellWidth = CELL.width + GRAPH_UNIT_GAP.x;
  const cellHeight = CELL.height + GRAPH_UNIT_GAP.y;
  const rows = Math.ceil(extra / Math.max(1, Math.floor((width + GRAPH_UNIT_GAP.x) / cellWidth)));
  const columns = Math.ceil(
    extra / Math.max(1, Math.floor((height + GRAPH_UNIT_GAP.y) / cellHeight)),
  );
  return Math.min(
    Math.max(width / view, height + rows * cellHeight),
    Math.max((width + columns * cellWidth) / view, height),
  );
}

function holds(shape: OrbitShape, lanes: number, stacks: number): boolean {
  return capacity(shape.ringSlots) >= lanes && (shape.roomy === "all" || shape.roomy >= stacks);
}

/**
 * The orbit shape for `lanes` units, `stacks` of them stacks, beside `extra` other units: of each
 * first-ring size with the fewest rings that hold the lanes, and each aspect, the one that shows
 * the board largest in a view `view` times as wide as tall. Stacks get the fewest roomy slots of
 * a fixed few, up to half the first ring; past that every slot is roomy.
 */
function graphOrbitShapeFor(input: {
  readonly lanes: number;
  readonly stacks: number;
  readonly extra: number;
  readonly view: number;
}): string {
  let best: { shape: OrbitShape; extent: number } | null = null;
  for (const first of FIRST_RING_SLOTS) {
    for (const doubled of [false, true]) {
      let rings = 1;
      while (capacity(ringSlotsOf(first, rings, doubled)) < input.lanes && rings < MAX_RINGS) {
        rings++;
      }
      const ringSlots = ringSlotsOf(first, rings, doubled);
      if (capacity(ringSlots) < input.lanes || (doubled && rings === 1)) continue;
      const roomy: Roomy =
        ROOMY_COUNTS.find((count) => count >= input.stacks && count <= first / 2) ?? "all";
      for (const aspect of RING_ASPECTS) {
        const shape = orbitShape(ringSlots, aspect, roomy);
        const extent = shapeExtent(shape, input.view, input.extra);
        if (best === null || extent < best.extent - 1e-6) best = { shape, extent };
      }
    }
  }
  return best!.shape.key;
}

function slotOffset(shape: OrbitShape, ring: number, index: number): GraphPoint {
  return offsetAt(shape.aspect, shape.radii[ring]!, shape.turns[ring]![index]!);
}

function angularDistance(a: number, b: number): number {
  const turn = Math.abs(a - b) % 1;
  return Math.min(turn, 1 - turn);
}

function meanTurn(turns: readonly number[]): number {
  const x = turns.reduce((sum, turn) => sum + Math.sin(2 * Math.PI * turn), 0);
  const y = turns.reduce((sum, turn) => sum + Math.cos(2 * Math.PI * turn), 0);
  return (Math.atan2(x, y) / (2 * Math.PI) + 1) % 1;
}

/**
 * Orbits in rings for a board with several hubs, or a hub with more lanes than one settled ring
 * holds: every straight spoke clear of every card. An orbit keeps its shape while its lanes fit, and
 * each lane its slot; outgrown, it takes a new shape and keeps the lanes' order round the hub.
 */
export function reconcileGraphOrbitRings(input: {
  readonly previous: GraphOrbitSlots;
  readonly ids: readonly string[];
  readonly pinned: ReadonlyMap<string, GraphPoint>;
  readonly links: GraphUnitLinks;
  readonly topicOf?: (id: string) => string | null;
  /** Sessions in each unit; a unit not listed is a single card. */
  readonly counts?: ReadonlyMap<string, number>;
  /** The visible board's width over its height, for an orbit given a new shape now. */
  readonly view?: number | undefined;
  /** How soon each unit wants the inner rings in a new shape, lowest first. */
  readonly priorityOf?: (id: string) => number;
}): GraphOrbitLayout {
  const isStack = (id: string) => (input.counts?.get(id) ?? 1) >= 2;
  const live = new Set(input.ids);
  const countOf = (id: string) => input.counts?.get(id) ?? 1;
  const lanesOf = (hub: string) =>
    [...(input.links.neighbours.get(hub) ?? [])].filter(
      (id) => live.has(id) && !input.pinned.has(id) && !input.links.hubs.includes(id),
    );
  const hubs = input.links.hubs.filter(
    (hub) => live.has(hub) && lanesOf(hub).length >= GRAPH_ORBIT_MIN_LANES,
  );
  if (hubs.length === 0) return GRAPH_NO_ORBITS;
  const hubSet = new Set(hubs);
  const orbitHubsOf = (id: string) =>
    [...(input.links.neighbours.get(id) ?? [])].filter((other) => hubSet.has(other));
  const shared = input.ids.filter(
    (id) => !input.pinned.has(id) && !hubSet.has(id) && orbitHubsOf(id).length >= 2,
  );
  const sharedSet = new Set(shared);
  const topicOf = input.topicOf ?? (() => null);
  const priorityOf = input.priorityOf ?? (() => 0);
  const view = input.view ?? GRAPH_ORBIT_DEFAULT_VIEW;

  const plans = hubs.map((hub) => {
    const lanes = lanesOf(hub).filter((id) => !sharedSet.has(id) && orbitHubsOf(id)[0] === hub);
    const stacks = lanes.filter(isStack).length;
    const before = [...input.previous].filter(([, slot]) => slot.hub === hub);
    const keys = new Set(before.map(([, slot]) => slot.shape));
    const kept = keys.size === 1 ? shapeFromKey([...keys][0]) : null;
    const keptSlots = new Map(
      before.filter(([id]) => lanes.includes(id)).map(([id, slot]) => [id, slot] as const),
    );
    const roomyFree =
      kept === null
        ? 0
        : [...kept.roomySlots].filter(
            (key) => ![...keptSlots.values()].some((slot) => `${slot.ring}:${slot.index}` === key),
          ).length;
    const newStacks = lanes.filter((id) => isStack(id) && !keptSlots.has(id)).length;
    const keeps = kept !== null && holds(kept, lanes.length, stacks) && newStacks <= roomyFree;
    const shape = keeps
      ? kept
      : shapeFromKey(
          graphOrbitShapeFor({
            lanes: lanes.length,
            stacks,
            extra: input.ids.length - lanesOf(hub).length - 1,
            view,
          }),
        )!;
    const previousTurn = new Map(
      before.flatMap(([id, slot]) => {
        const old = shapeFromKey(slot.shape);
        const turn = old?.turns[slot.ring]?.[slot.index];
        return turn === undefined ? [] : [[id, turn] as const];
      }),
    );
    return { hub, lanes, shape, keeps, previousTurn };
  });

  const frames = new Map<string, GraphPoint>();
  const hubFrames = new Map<string, GraphPoint>();
  const centre = graphSlotPosition(0);
  let nextLeft = 0;
  for (const [order, plan] of plans.entries()) {
    const pin = input.pinned.get(plan.hub);
    const box = plan.shape.box;
    const between = order === 0 || shared.length === 0 ? 0 : GRAPH_FRAME_WIDTH + ORBIT_GAP;
    const frame = pin ?? {
      x: order === 0 ? centre.x : nextLeft + between - box.x,
      y: centre.y,
    };
    hubFrames.set(plan.hub, frame);
    frames.set(plan.hub, frame);
    nextLeft = frame.x + box.x + box.width + ORBIT_GAP;
  }

  const placeShared = new Map<string, number>();
  for (const id of shared) {
    const [first, second] = orbitHubsOf(id).toSorted(
      (a, b) => hubFrames.get(a)!.x - hubFrames.get(b)!.x,
    );
    const key = `${first}\u0000${second}`;
    const row = placeShared.get(key) ?? 0;
    placeShared.set(key, row + 1);
    const plan = plans.find((candidate) => candidate.hub === first)!;
    const rightEdge = hubFrames.get(first!)!.x + plan.shape.box.x + plan.shape.box.width;
    frames.set(id, {
      x: rightEdge + ORBIT_GAP / 2,
      y:
        centre.y +
        (row % 2 === 0 ? 1 : -1) * Math.ceil(row / 2) * (GRAPH_FRAME_HEIGHT + GRAPH_UNIT_GAP.y),
    });
  }

  const slots = new Map<string, GraphOrbitSlot>();
  const bounds: GraphRect[] = [];
  for (const plan of plans) {
    const { shape } = plan;
    const hubFrame = hubFrames.get(plan.hub)!;
    const frameAt = (slot: GraphOrbitSlot) => {
      const offset = slotOffset(shape, slot.ring, slot.index);
      return { x: hubFrame.x + offset.x, y: hubFrame.y + offset.y };
    };
    const blockers = [
      ...[...input.pinned].map(([id, pin]) => graphUnitOutline(pin, countOf(id))),
      ...shared.map((id) => graphUnitOutline(frames.get(id)!, countOf(id))),
    ];
    const hubCentre = { x: hubFrame.x + CARD_CENTRE.x, y: hubFrame.y + CARD_CENTRE.y };
    const sharedSpokes = [
      ...shared.filter((id) => orbitHubsOf(id).includes(plan.hub)),
      ...orbitHubsOf(plan.hub),
    ].map((id) => {
      const frame = frames.get(id)!;
      return { x: frame.x + CARD_CENTRE.x, y: frame.y + CARD_CENTRE.y };
    });
    const usable = (slot: GraphOrbitSlot, id: string) => {
      const roomy = shape.roomySlots.has(`${slot.ring}:${slot.index}`);
      if (isStack(id) && !roomy) return false;
      const outline = graphUnitOutline(frameAt(slot), roomy ? 2 : 1);
      if (blockers.some((other) => graphOutlinesClash(outline, other))) return false;
      const obstacle = grow(outline, SPOKE_CLEARANCE);
      return !sharedSpokes.some((end) => segmentHitsBox(hubCentre, end, obstacle));
    };
    const allSlots = shape.ringSlots.flatMap((count, ring) =>
      Array.from({ length: count }, (_, index) => ({
        hub: plan.hub,
        ring,
        index,
        shape: shape.key,
      })),
    );
    const taken = new Set<string>();
    const take = (id: string, slot: GraphOrbitSlot) => {
      slots.set(id, slot);
      taken.add(`${slot.ring}:${slot.index}`);
    };
    if (plan.keeps) {
      for (const id of plan.lanes) {
        const slot = input.previous.get(id);
        if (slot && slot.hub === plan.hub) take(id, slot);
      }
    }
    const fresh = plan.lanes.filter((id) => !slots.has(id));
    if (!plan.keeps) {
      const ordered = fresh.toSorted(
        (a, b) =>
          (plan.previousTurn.get(a) ?? 2) - (plan.previousTurn.get(b) ?? 2) ||
          priorityOf(a) - priorityOf(b) ||
          (topicOf(a) ?? "").localeCompare(topicOf(b) ?? "") ||
          a.localeCompare(b),
      );
      const targets = new Map<string, { ring: number; turn: number }>();
      let start = 0;
      for (const [ring, count] of shape.ringSlots.entries()) {
        const onRing = ordered.slice(start, start + count);
        for (const [order, id] of onRing.entries()) {
          const index = Math.floor((order * count) / onRing.length);
          targets.set(id, { ring, turn: shape.turns[ring]![index]! });
        }
        start += onRing.length;
      }
      for (const id of [...ordered.filter(isStack), ...ordered.filter((lane) => !isStack(lane))]) {
        const target = targets.get(id);
        if (target === undefined) continue;
        let best: { slot: GraphOrbitSlot; cost: number } | null = null;
        for (const slot of allSlots) {
          const key = `${slot.ring}:${slot.index}`;
          if (taken.has(key) || !usable(slot, id)) continue;
          const keepsRoom =
            !isStack(id) && shape.roomySlots.has(key) ? 0.5 / shape.ringSlots[slot.ring]! : 0;
          const cost =
            Math.abs(slot.ring - target.ring) +
            angularDistance(shape.turns[slot.ring]![slot.index]!, target.turn) +
            keepsRoom;
          if (best === null || cost < best.cost - 1e-9) best = { slot, cost };
        }
        if (best !== null) take(id, best.slot);
      }
    }
    for (const id of fresh
      .filter((lane) => !slots.has(lane))
      .toSorted(
        (a, b) => (topicOf(a) ?? "").localeCompare(topicOf(b) ?? "") || a.localeCompare(b),
      )) {
      const topic = topicOf(id);
      const onHub = [...slots].filter(([, slot]) => slot.hub === plan.hub);
      const related =
        topic === null
          ? []
          : onHub
              .filter(([other]) => topicOf(other) === topic)
              .map(([, slot]) => shape.turns[slot.ring]![slot.index]!);
      const last = onHub.at(-1)?.[1];
      const target =
        related.length > 0 ? meanTurn(related) : last ? shape.turns[last.ring]![last.index]! : 0;
      // A single card leaves the slots with room for a stack free while it has another.
      let chosen: GraphOrbitSlot | null = null;
      for (const spareRoomy of isStack(id) ? [false] : [true, false]) {
        for (let ring = 0; ring < shape.ringSlots.length && chosen === null; ring++) {
          let best: { slot: GraphOrbitSlot; distance: number } | null = null;
          for (const slot of allSlots) {
            const key = `${ring}:${slot.index}`;
            if (slot.ring !== ring || taken.has(key) || !usable(slot, id)) continue;
            if (spareRoomy && shape.roomySlots.has(key)) continue;
            const distance = angularDistance(shape.turns[ring]![slot.index]!, target);
            if (best === null || distance < best.distance - 1e-9) best = { slot, distance };
          }
          chosen = best?.slot ?? null;
        }
      }
      if (chosen !== null) take(id, chosen);
    }
    for (const [id, slot] of slots) {
      if (slot.hub === plan.hub) frames.set(id, frameAt(slot));
    }
    bounds.push(...orbitStrips(hubFrame, shape));
  }
  return { slots, frames, bounds };
}

const ORBIT_STRIPS = 12;

/**
 * The ground an orbit's slots can cover, as horizontal strips that follow its outermost ring:
 * the corners of its box stay free for the grid's other units.
 */
function orbitStrips(hubFrame: GraphPoint, shape: OrbitShape): GraphRect[] {
  const centre = { x: hubFrame.x + CARD_CENTRE.x, y: hubFrame.y + CARD_CENTRE.y };
  const radius = shape.radii.at(-1)!;
  const outline = graphUnitOutline({ x: 0, y: 0 }, shape.roomySlots.size > 0 ? 2 : 1);
  const above = CARD_CENTRE.y - outline.y + GRAPH_UNIT_GAP.y / 2;
  const below = outline.y + outline.height - CARD_CENTRE.y + GRAPH_UNIT_GAP.y / 2;
  const left = CARD_CENTRE.x - outline.x + GRAPH_UNIT_GAP.x / 2;
  const right = outline.x + outline.width - CARD_CENTRE.x + GRAPH_UNIT_GAP.x / 2;
  const top = -radius - above;
  const stripHeight = (2 * radius + above + below) / ORBIT_STRIPS;
  return Array.from({ length: ORBIT_STRIPS }, (_, strip) => {
    const stripTop = top + strip * stripHeight;
    const reachTop = stripTop - below;
    const reachBottom = stripTop + stripHeight + above;
    const nearest =
      reachTop <= 0 && reachBottom >= 0 ? 0 : Math.min(Math.abs(reachTop), Math.abs(reachBottom));
    const along =
      nearest >= radius ? 0 : shape.aspect * Math.sqrt(radius * radius - nearest * nearest);
    return {
      x: centre.x - along - left,
      y: centre.y + stripTop,
      width: 2 * along + left + right,
      height: stripHeight,
    };
  });
}
