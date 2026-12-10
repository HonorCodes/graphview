import {
  GRAPH_FRAME_HEIGHT,
  GRAPH_FRAME_WIDTH,
  GRAPH_UNIT_GAP,
  graphOutlinesClash,
  graphSlotPosition,
  graphUnitOutline,
  type GraphPoint,
  type GraphRect,
  type GraphSlotGeometryName,
  type GraphUnitLinks,
} from "./GraphView.logic";
import {
  GRAPH_NO_ORBITS,
  reconcileGraphOrbits,
  type GraphOrbitLayout,
  type GraphOrbitSlot,
  type GraphOrbitSlots,
} from "./graphOrbit.logic";
import {
  GRAPH_CARD_CENTRE,
  GRAPH_DEEP_STACK_CENTRE,
  graphSpokeEnds,
  relaxGraphOrbits,
} from "./graphOrbitRelax.logic";
import { reconcileGraphOrbitRings } from "./graphOrbitRings.logic";

/** A hub gathers even one free lane round it; held lanes are only obstacles. */
const GRAPH_ORBIT_MIN_LANES = 1;
const SPOKE_CLEARANCE = 8;
const PLACE_STEP = 16;
const FINE_STEP = 2;
const MAX_REACH = 20_000;
/** Roughly how far out a first-ring stack sits, for the slant of the spoke to its deep middle. */
const TYPICAL_REACH = 240;
const ORBIT_GAP = 2 * GRAPH_UNIT_GAP.x;
/** The ring's slot counts a settled orbit chooses among. */
const FIRST_RING_SLOTS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
/**
 * A settled orbit is one ring: a second ring's lanes must stand far enough out for their spokes
 * to pass between the first ring's cards, which makes a board wider than the ringed orbits do.
 */
const MAX_RINGS = 1;
/**
 * The most lanes a board's one orbit settles round its hub: one ring of the largest slot count.
 * A board with a larger orbit, or with more than one, takes ringed orbits instead.
 */
const RELAXED_MAX_LANES = 12;
/** The ring a unit linked to nothing is saved on once it is tucked in beside a settled orbit. */
const BESIDE_RING = -1;
/** The widest gap to its nearest unit at which a unit linked to nothing counts as tucked in. */
const TUCK_REACH = 80;
/** The most a unit linked to nothing turns round the hub as it is tucked in, so it keeps its side. */
const TUCK_TURN = Math.PI / 4;
/** How much nearer the hub a place in line with its neighbour's edge or middle counts. */
const TUCK_IN_LINE = 48;
/** The visible board's width over its height when none was measured. */
const GRAPH_ORBIT_DEFAULT_VIEW = 1.4;

const CARD_CENTRE = GRAPH_CARD_CENTRE;
const HUB_OUTLINE = graphUnitOutline({ x: 0, y: 0 }, 1);
/** The middle of a hub's outline, from which the relaxation measures each lane's turn. */
const HUB_MIDDLE = {
  x: HUB_OUTLINE.x + HUB_OUTLINE.width / 2,
  y: HUB_OUTLINE.y + HUB_OUTLINE.height / 2,
};
const DEEP_STACK_CENTRE = GRAPH_DEEP_STACK_CENTRE;

/** How many first-ring slots of a shape keep room for a stack, or every slot of every ring. */
type Roomy = number | "all";

interface OrbitShape {
  readonly key: string;
  readonly ringSlots: readonly number[];
  readonly roomy: Roomy;
  /** The slots, as `ring:index`, that keep room for a stack. */
  readonly roomySlots: ReadonlySet<string>;
  /** Each slot's direction from the hub, as a share of a turn from straight up, clockwise. */
  readonly turns: readonly (readonly number[])[];
  /** Each slot's frame, relative to the hub's frame. */
  readonly offsets: readonly (readonly GraphPoint[])[];
  /** The box the hub and every slot cover, relative to the hub's frame. */
  readonly box: GraphRect;
  /** Each slot's outline, a stack's in a roomy slot, relative to the hub's frame. */
  readonly outlines: readonly GraphRect[];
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
 * Turns at which `count` units sit evenly round an ellipse as much wider than tall as a unit with
 * its gap, measured in units' widths and heights, so neighbours are equally far apart in units.
 */
function evenTurns(tall: boolean, count: number, offset: number): number[] {
  const size = outlineSize(tall);
  const aspect = size.width / size.height;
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

/** The unit-length direction of a slot at `turn` on that ellipse. */
function directionAt(turn: number, tall: boolean): GraphPoint {
  const size = outlineSize(tall);
  const angle = 2 * Math.PI * turn;
  const x = (Math.sin(angle) * size.width) / size.height;
  const y = -Math.cos(angle);
  const length = Math.hypot(x, y);
  return { x: x / length, y: y / length };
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

function middleOf(rect: GraphRect): GraphPoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function edgeGap(a: GraphRect, b: GraphRect): number {
  return Math.hypot(
    Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width)),
    Math.max(0, b.y - (a.y + a.height), a.y - (b.y + b.height)),
  );
}

/**
 * The places an outline the size of `from` may take a gap from `beside` on each side: in line
 * with one of its edges or its middle, or as near as it comes to where `from` is.
 */
function placesBeside(beside: GraphRect, from: GraphRect) {
  const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
  const along = (start: number, length: number, size: number, now: number) => [
    { at: start, inLine: true },
    { at: start + length - size, inLine: true },
    { at: start + (length - size) / 2, inLine: true },
    { at: clamp(now, start - size, start + length), inLine: false },
  ];
  const across = along(beside.x, beside.width, from.width, from.x);
  const down = along(beside.y, beside.height, from.height, from.y);
  const above = beside.y - GRAPH_UNIT_GAP.y - from.height;
  const below = beside.y + beside.height + GRAPH_UNIT_GAP.y;
  const left = beside.x - GRAPH_UNIT_GAP.x - from.width;
  const right = beside.x + beside.width + GRAPH_UNIT_GAP.x;
  return [
    ...across.flatMap(({ at, inLine }) => [
      { x: at, y: above, inLine },
      { x: at, y: below, inLine },
    ]),
    ...down.flatMap(({ at, inLine }) => [
      { x: left, y: at, inLine },
      { x: right, y: at, inLine },
    ]),
  ];
}

interface TuckUnit {
  readonly id: string;
  readonly frame: GraphPoint;
  readonly count: number;
}

/**
 * Tucks units linked to nothing in beside a settled orbit. One within `TUCK_REACH` of a fixed or
 * tucked unit stays; each other, nearest first, takes the free place a gap from a placed unit, on
 * its side of the hub and no farther out, nearest the hub and its own line in, rows and columns
 * first. Returns the frames of the units it moved.
 */
function tuckBeside(input: {
  readonly units: readonly TuckUnit[];
  readonly fixed: readonly GraphRect[];
  readonly spokes: readonly { readonly from: GraphPoint; readonly to: GraphPoint }[];
  readonly hub: GraphPoint;
}): ReadonlyMap<string, GraphPoint> {
  const outlineOf = (unit: TuckUnit, frame = unit.frame) => graphUnitOutline(frame, unit.count);
  const clear = (rect: GraphRect, others: readonly GraphRect[]) =>
    others.every((other) => !graphOutlinesClash(rect, other)) &&
    input.spokes.every(
      (spoke) => !segmentHitsBox(spoke.from, spoke.to, grow(rect, SPOKE_CLEARANCE)),
    );
  const placed = [...input.fixed];
  const nearest = (rect: GraphRect) => Math.min(...placed.map((other) => edgeGap(rect, other)));
  const waiting = new Map(input.units.map((unit) => [unit.id, unit] as const));
  const othersThan = (id: string) => [
    ...placed,
    ...[...waiting.values()].filter((unit) => unit.id !== id).map((unit) => outlineOf(unit)),
  ];
  for (let tucked = true; tucked;) {
    tucked = false;
    for (const unit of waiting.values()) {
      const rect = outlineOf(unit);
      if (nearest(rect) > TUCK_REACH || !clear(rect, othersThan(unit.id))) continue;
      placed.push(rect);
      waiting.delete(unit.id);
      tucked = true;
    }
  }
  const turnOf = (point: GraphPoint) => Math.atan2(point.x - input.hub.x, input.hub.y - point.y);
  const reachOf = (point: GraphPoint) => Math.hypot(point.x - input.hub.x, point.y - input.hub.y);
  const moved = new Map<string, GraphPoint>();
  const order = [...waiting.values()].toSorted(
    (a, b) => nearest(outlineOf(a)) - nearest(outlineOf(b)) || a.id.localeCompare(b.id),
  );
  for (const unit of order) {
    waiting.delete(unit.id);
    const from = outlineOf(unit);
    const start = middleOf(from);
    const inward = { x: input.hub.x - start.x, y: input.hub.y - start.y };
    const length = Math.max(Math.hypot(inward.x, inward.y), 1e-9);
    const offset = outlineOf(unit, { x: 0, y: 0 });
    const others = othersThan(unit.id);
    let best: { frame: GraphPoint; rect: GraphRect; cost: number } | null = null;
    for (const beside of placed) {
      for (const place of placesBeside(beside, from)) {
        const frame = { x: Math.round(place.x - offset.x), y: Math.round(place.y - offset.y) };
        const rect = outlineOf(unit, frame);
        const middle = middleOf(rect);
        const turn = turnOf(middle) - turnOf(start);
        if (
          reachOf(middle) > reachOf(start) ||
          Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > TUCK_TURN ||
          !clear(rect, others)
        ) {
          continue;
        }
        const aside =
          Math.abs((middle.x - start.x) * inward.y - (middle.y - start.y) * inward.x) / length;
        const cost = reachOf(middle) + aside - (place.inLine ? TUCK_IN_LINE : 0);
        if (best === null || cost < best.cost - 1e-9) best = { frame, rect, cost };
      }
    }
    placed.push(best?.rect ?? from);
    if (best !== null) moved.set(unit.id, best.frame);
  }
  return moved;
}

function spokeEnds(roomy: boolean): readonly GraphPoint[] {
  return roomy ? [CARD_CENTRE, DEEP_STACK_CENTRE] : [CARD_CENTRE];
}

const shapes = new Map<string, OrbitShape>();

/**
 * An orbit of `ringSlots`, ring by ring, stacks first: each slot's card centre lies on its own
 * direction from the hub's, at the nearest distance where its outline, a stack's in a roomy slot,
 * keeps the gap to the hub and every slot placed before and no other slot's spoke, carried on
 * outward, passes under it.
 */
function orbitShape(ringSlots: readonly number[], roomy: Roomy): OrbitShape {
  const key = `${ringSlots.join(".")}:${roomy}`;
  const known = shapes.get(key);
  if (known) return known;
  const roomySlots = roomySlotsOf(ringSlots, roomy);
  const isRoomy = (ring: number, index: number) => roomySlots.has(`${ring}:${index}`);
  const tall = roomy === "all";
  const turns = ringSlots.map((count, ring) => evenTurns(tall, count, ring === 0 ? 0 : 0.5));
  const hub = graphUnitOutline({ x: 0, y: 0 }, 1);
  const placed: GraphRect[] = [hub];
  const offsets: GraphPoint[][] = turns.map(() => []);
  const outlines: GraphRect[] = [];
  const rays = turns.flatMap((ringTurns, ring) =>
    ringTurns.map((turn, index) => {
      const direction = directionAt(turn, tall);
      const ends = spokeEnds(isRoomy(ring, index)).map((end) => ({
        x: end.x - CARD_CENTRE.x + direction.x * TYPICAL_REACH,
        y: end.y - CARD_CENTRE.y + direction.y * TYPICAL_REACH,
      }));
      return {
        key: `${ring}:${index}`,
        far: ends.map((end) => {
          const length = Math.hypot(end.x, end.y);
          return {
            x: CARD_CENTRE.x + (end.x / length) * MAX_REACH,
            y: CARD_CENTRE.y + (end.y / length) * MAX_REACH,
          };
        }),
      };
    }),
  );
  for (const [ring, ringTurns] of turns.entries()) {
    const order = ringTurns
      .map((_, index) => index)
      .toSorted((a, b) => Number(isRoomy(ring, b)) - Number(isRoomy(ring, a)) || a - b);
    for (const index of order) {
      const direction = directionAt(ringTurns[index]!, tall);
      const roomySlot = isRoomy(ring, index);
      const others = rays.filter((ray) => ray.key !== `${ring}:${index}`);
      const frameAt = (reach: number) => ({ x: direction.x * reach, y: direction.y * reach });
      const clearAt = (reach: number) => {
        const outline = graphUnitOutline(frameAt(reach), roomySlot ? 2 : 1);
        if (placed.some((other) => graphOutlinesClash(outline, other))) return false;
        const obstacle = grow(outline, SPOKE_CLEARANCE);
        return others.every((ray) =>
          ray.far.every((far) => !segmentHitsBox(CARD_CENTRE, far, obstacle)),
        );
      };
      let reach = PLACE_STEP;
      while (!clearAt(reach) && reach < MAX_REACH) reach += PLACE_STEP;
      for (let finer = reach - PLACE_STEP + FINE_STEP; finer < reach; finer += FINE_STEP) {
        if (clearAt(finer)) {
          reach = finer;
          break;
        }
      }
      const outline = graphUnitOutline(frameAt(reach), roomySlot ? 2 : 1);
      placed.push(outline);
      outlines.push(outline);
      offsets[ring]![index] = frameAt(reach);
    }
  }
  const left = Math.min(...placed.map((rect) => rect.x));
  const top = Math.min(...placed.map((rect) => rect.y));
  const shape: OrbitShape = {
    key,
    ringSlots,
    roomy,
    roomySlots,
    turns,
    offsets,
    outlines,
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
  const parts = key.split(":");
  if (parts.length !== 2) return null;
  const [slots, roomy] = parts;
  const ringSlots = (slots ?? "").split(".").map(Number);
  const roomyCount = roomy === "all" ? "all" : Number(roomy);
  const first = ringSlots[0] ?? 0;
  if (
    !FIRST_RING_SLOTS.includes(first as (typeof FIRST_RING_SLOTS)[number]) ||
    ringSlots.length > MAX_RINGS ||
    (ringSlots.some((count, ring) => count !== ringSlotsOf(first, ring + 1, false)[ring]) &&
      ringSlots.some((count, ring) => count !== ringSlotsOf(first, ring + 1, true)[ring])) ||
    (roomyCount !== "all" &&
      !(Number.isInteger(roomyCount) && roomyCount >= 0 && roomyCount <= first))
  ) {
    return null;
  }
  return orbitShape(ringSlots, roomyCount);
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

/**
 * The orbit shape for `lanes` units, `stacks` of them stacks, beside `extra` other units: the one
 * with the fewest rings, then the fewest slots, that holds the lanes, so its slots are full and
 * the hub at their middle; among equals, the one that shows largest in a view `view` wide. Each stack gets a roomy slot on the first ring; past
 * its size every slot is roomy.
 */
function graphOrbitShapeFor(input: {
  readonly lanes: number;
  readonly stacks: number;
  readonly extra: number;
  readonly view: number;
}): OrbitShape {
  let best: { shape: OrbitShape; extent: number } | null = null;
  for (const first of FIRST_RING_SLOTS) {
    for (const doubled of [false]) {
      let rings = 1;
      while (capacity(ringSlotsOf(first, rings, doubled)) < input.lanes && rings < MAX_RINGS) {
        rings++;
      }
      const ringSlots = ringSlotsOf(first, rings, doubled);
      if (capacity(ringSlots) < input.lanes) continue;
      const roomy: Roomy = input.stacks <= first ? input.stacks : "all";
      const shape = orbitShape(ringSlots, roomy);
      const extent = shapeExtent(shape, input.view, input.extra);
      const rank = [ringSlots.length, capacity(ringSlots), extent];
      const bestRank = best && [
        best.shape.ringSlots.length,
        capacity(best.shape.ringSlots),
        best.extent,
      ];
      const better =
        bestRank === null ||
        rank[0]! < bestRank[0]! ||
        (rank[0] === bestRank[0] &&
          (rank[1]! < bestRank[1]! || (rank[1] === bestRank[1] && rank[2]! < bestRank[2]! - 1e-6)));
      if (better) best = { shape, extent };
    }
  }
  return best!.shape;
}

function slotOffset(shape: OrbitShape, ring: number, index: number): GraphPoint {
  return shape.offsets[ring]![index]!;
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

/** The direction `frame` shows in from `hub`, as a share of a turn clockwise from straight up. */
function turnFrom(hub: GraphPoint, frame: GraphPoint): number {
  return (Math.atan2(frame.x - hub.x, hub.y - frame.y) / (2 * Math.PI) + 1) % 1;
}

function boxOf(rects: readonly GraphRect[]): GraphRect {
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  return {
    x: left,
    y: top,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - left,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - top,
  };
}

function plus(a: GraphPoint, b: GraphPoint): GraphPoint {
  return { x: a.x + b.x, y: a.y + b.y };
}

function minus(a: GraphPoint, b: GraphPoint): GraphPoint {
  return { x: a.x - b.x, y: a.y - b.y };
}

export interface GraphHubOrbitInput {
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
  /** Gives every orbit a new shape now, its lanes in the order round the hub they show in. */
  readonly repack?: boolean;
  /** Settles every orbit's lanes again from where they show, keeping their slots. */
  readonly relax?: boolean;
  /** Where each unit shows now: the order and start of a settle. */
  readonly shown?: ReadonlyMap<string, GraphPoint>;
}

type GraphOrbitBoard = Pick<GraphHubOrbitInput, "ids" | "pinned" | "links">;

/** Whether a board's orbits settle close round their hubs: it has one, of a ring's lanes at most. */
export function graphOrbitsSettle(input: GraphOrbitBoard): boolean {
  const live = new Set(input.ids);
  const laneCounts = input.links.hubs.flatMap((hub) => {
    if (!live.has(hub)) return [];
    const lanes = [...(input.links.neighbours.get(hub) ?? [])].filter(
      (id) => live.has(id) && !input.pinned.has(id) && !input.links.hubs.includes(id),
    ).length;
    return lanes >= GRAPH_ORBIT_MIN_LANES ? [lanes] : [];
  });
  return laneCounts.length === 1 && laneCounts[0]! <= RELAXED_MAX_LANES;
}

/**
 * Each hub with enough lanes at the centre of an orbit. One orbit of a ring's lanes settles: rules
 * give each lane a slot, `relaxGraphOrbits` the spacing, kept until it settles again, and each
 * settle tucks units linked to nothing in beside it. Any other board takes ringed orbits, and an
 * orbit laid out in rings keeps them until it is re-packed.
 */
export function reconcileGraphHubOrbits(given: GraphHubOrbitInput): GraphOrbitLayout {
  const input = {
    ...given,
    previous: new Map([...given.previous].filter(([, slot]) => slot.ring !== BESIDE_RING)),
  };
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
  const laidInRings =
    input.repack !== true &&
    [...input.previous.values()].some(
      (slot) => hubs.includes(slot.hub) && shapeFromKey(slot.shape) === null,
    );
  if (laidInRings || !graphOrbitsSettle(input)) {
    return reconcileGraphOrbitRings(
      input.repack === true ? { ...input, previous: new Map() } : input,
    );
  }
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
  const heldOf = (hub: string) =>
    [...(input.links.neighbours.get(hub) ?? [])].filter(
      (id) => live.has(id) && input.pinned.has(id) && !input.links.hubs.includes(id),
    );

  const plans = hubs.map((hub) => {
    const lanes = lanesOf(hub).filter((id) => !sharedSet.has(id) && orbitHubsOf(id)[0] === hub);
    const held = heldOf(hub);
    const stacks = lanes.filter(isStack).length;
    const before = [...input.previous].filter(([, slot]) => slot.hub === hub);
    const keys = new Set(before.map(([, slot]) => slot.shape));
    const kept = keys.size === 1 ? shapeFromKey([...keys][0]) : null;
    const keeps =
      input.repack !== true &&
      kept !== null &&
      capacity(kept.ringSlots) >= lanes.length + held.length;
    const shape = keeps
      ? kept
      : graphOrbitShapeFor({
          lanes: lanes.length + held.length,
          stacks,
          extra: input.ids.length - lanesOf(hub).length - 1,
          view,
        });
    const hubShown = input.shown?.get(hub);
    const previousTurn = new Map(
      hubShown === undefined
        ? before.flatMap(([id, slot]) => {
            const old = shapeFromKey(slot.shape);
            const turn = old?.turns[slot.ring]?.[slot.index];
            return turn === undefined ? [] : [[id, turn] as const];
          })
        : lanes.flatMap((id) => {
            const frame = input.shown?.get(id);
            return frame === undefined ? [] : [[id, turnFrom(hubShown, frame)] as const];
          }),
    );
    for (const id of lanes) {
      const topic = topicOf(id);
      if (previousTurn.has(id) || topic === null) continue;
      const mates = lanes.flatMap((other) => {
        const turn = previousTurn.get(other);
        return other !== id && turn !== undefined && topicOf(other) === topic ? [turn] : [];
      });
      if (mates.length > 0) previousTurn.set(id, meanTurn(mates) + 1e-6);
    }
    const hubAt = hubShown ?? input.pinned.get(hub) ?? graphSlotPosition(0);
    for (const id of held) previousTurn.set(id, turnFrom(hubAt, input.pinned.get(id)!));
    return { hub, lanes, held, shape, keeps, previousTurn, hubShown };
  });

  const slots = new Map<string, GraphOrbitSlot>();
  for (const plan of plans) {
    assignSlots(
      { ...plan, lanes: [...plan.lanes, ...plan.held] },
      input.previous,
      slots,
      isStack,
      topicOf,
      priorityOf,
    );
    for (const id of plan.held) slots.delete(id);
  }

  const linkPairs = (lanes: readonly string[]) =>
    lanes.flatMap((a) =>
      [...(input.links.neighbours.get(a) ?? [])]
        .filter((b) => a < b && lanes.includes(b))
        .map((b) => [a, b] as const),
    );
  const aspectOf = (shape: OrbitShape) => {
    const size = outlineSize(shape.roomy === "all");
    return size.width / size.height;
  };
  /** Each lane of a plan: its slot's turn, whether it settles now, and where it starts from. */
  const lanesIn = (plan: (typeof plans)[number]) =>
    plan.lanes.flatMap((id) => {
      const slot = slots.get(id);
      if (slot === undefined) return [];
      const stored = input.previous.get(id);
      const storedOffset =
        stored !== undefined &&
        stored.hub === plan.hub &&
        stored.x !== undefined &&
        stored.y !== undefined
          ? { x: stored.x, y: stored.y }
          : null;
      const shownFrame = input.shown?.get(id);
      const seed =
        !plan.keeps || (storedOffset === null && shownFrame === undefined)
          ? slotOffset(plan.shape, slot.ring, slot.index)
          : shownFrame !== undefined && plan.hubShown !== undefined
            ? minus(shownFrame, plan.hubShown)
            : (storedOffset ?? slotOffset(plan.shape, slot.ring, slot.index));
      const settles = input.relax === true || !plan.keeps || storedOffset === null;
      return [{ id, slot, seed, settles }];
    });

  type Lane = ReturnType<typeof lanesIn>[number];
  /**
   * Settles a plan's lanes ring by ring, inner rings first and then held still, so each outer ring
   * settles into the gaps the inner ones leave; lanes that keep their places are held throughout.
   */
  const settleOrbit = (
    plan: (typeof plans)[number],
    lanes: readonly Lane[],
    hubFrame: GraphPoint,
    starts: ReadonlyMap<string, GraphPoint>,
    obstacles: readonly { readonly id: string; readonly frame: GraphPoint }[] = [],
    spokes: readonly { readonly from: GraphPoint; readonly to: GraphPoint }[] = [],
  ) => {
    const positions = new Map(starts);
    const aspect = aspectOf(plan.shape);
    const rings = [
      ...new Set(lanes.filter((lane) => lane.settles).map((lane) => lane.slot.ring)),
    ].toSorted((a, b) => a - b);
    const hubMiddle = plus(hubFrame, HUB_MIDDLE);
    const directionOf = (lane: Lane) => {
      const turn = 2 * Math.PI * plan.shape.turns[lane.slot.ring]![lane.slot.index]!;
      const x = Math.sin(turn) * aspect;
      const y = -Math.cos(turn);
      const length = Math.hypot(x, y);
      return { x: x / length, y: y / length };
    };
    const rayOf = (lane: Lane) => {
      const direction = directionOf(lane);
      return {
        from: hubMiddle,
        to: { x: hubMiddle.x + direction.x * MAX_REACH, y: hubMiddle.y + direction.y * MAX_REACH },
      };
    };
    /** The nearest the lane's middle may come to the hub's along its slot and clear every ray. */
    const floorOf = (lane: Lane, rays: readonly { from: GraphPoint; to: GraphPoint }[]) => {
      if (rays.length === 0) return 0;
      const direction = directionOf(lane);
      const outline = graphUnitOutline({ x: 0, y: 0 }, countOf(lane.id));
      for (let reach = 0; reach < MAX_REACH; reach += PLACE_STEP) {
        const box = grow(
          {
            ...outline,
            x: hubMiddle.x + direction.x * reach - outline.width / 2,
            y: hubMiddle.y + direction.y * reach - outline.height / 2,
          },
          SPOKE_CLEARANCE,
        );
        if (rays.every((ray) => !segmentHitsBox(ray.from, ray.to, box))) return reach;
      }
      return MAX_REACH;
    };
    for (const ring of rings) {
      const present = lanes.filter((lane) => lane.slot.ring <= ring || !lane.settles);
      const later = lanes.filter((lane) => lane.settles && lane.slot.ring > ring);
      const siblingRays = (lane: Lane, onRing: number) =>
        lanes.filter((other) => other !== lane && other.slot.ring === onRing).map(rayOf);
      const rays = later.map(rayOf);
      /** How near the hub's middle the ring inside `onRing` came: no outer lane comes nearer. */
      const innerReach = (onRing: number) => {
        const inside = lanes.filter((other) => other.slot.ring === onRing - 1);
        if (inside.length === 0) return 0;
        return Math.min(
          ...inside.map((other) => {
            const outline = graphUnitOutline(positions.get(other.id)!, countOf(other.id));
            return Math.hypot(
              outline.x + outline.width / 2 - hubMiddle.x,
              outline.y + outline.height / 2 - hubMiddle.y,
            );
          }),
        );
      };
      const result = relaxGraphOrbits({
        bodies: [
          { id: plan.hub, frame: hubFrame, count: 1, fixed: true },
          ...present.map((lane) => ({
            id: lane.id,
            frame: positions.get(lane.id)!,
            count: countOf(lane.id),
            fixed: !lane.settles || lane.slot.ring !== ring,
            hubs: [plan.hub],
            slot: { turn: plan.shape.turns[lane.slot.ring]![lane.slot.index]!, aspect },
            floor:
              lane.slot.ring !== ring
                ? 0
                : Math.max(
                    innerReach(ring),
                    floorOf(lane, [...rays, ...(ring > 0 ? siblingRays(lane, ring) : [])]),
                  ),
          })),
          ...obstacles.map((obstacle) => ({
            id: obstacle.id,
            frame: obstacle.frame,
            count: countOf(obstacle.id),
            fixed: true,
          })),
        ],
        links: linkPairs(present.map((lane) => lane.id)),
        spokes: [...spokes, ...rays],
      });
      for (const lane of present) positions.set(lane.id, result.frames.get(lane.id)!);
    }
    return positions;
  };

  const settled = plans.map((plan) => {
    const lanes = lanesIn(plan);
    const offsets = settleOrbit(
      plan,
      lanes,
      { x: 0, y: 0 },
      new Map(lanes.map((lane) => [lane.id, lane.seed] as const)),
    );
    return { plan, lanes, offsets };
  });

  const frames = new Map<string, GraphPoint>();
  const hubFrames = new Map<string, GraphPoint>();
  const boxes = new Map<string, GraphRect>();
  const centre = graphSlotPosition(0);
  let nextLeft = 0;
  for (const [order, { plan, offsets }] of settled.entries()) {
    const pin = input.pinned.get(plan.hub);
    const box = boxOf([
      graphUnitOutline({ x: 0, y: 0 }, 1),
      ...[...offsets].map(([id, offset]) => graphUnitOutline(offset, countOf(id))),
    ]);
    boxes.set(plan.hub, box);
    const between = order === 0 || shared.length === 0 ? 0 : GRAPH_FRAME_WIDTH + ORBIT_GAP;
    const frame = pin ?? {
      x: order === 0 ? centre.x : nextLeft + between - box.x,
      y: centre.y,
    };
    hubFrames.set(plan.hub, frame);
    frames.set(plan.hub, frame);
    nextLeft = frame.x + box.x + box.width + ORBIT_GAP;
  }

  const beside = new Map<string, GraphPoint>();
  const [onlyOrbit] = settled;
  const besideHub = settled.length === 1 ? onlyOrbit!.plan.hub : null;
  const orbiting = new Set(
    settled.flatMap(({ plan, lanes }) => [plan.hub, ...lanes.map((lane) => lane.id)]),
  );
  const unlinked = input.ids.filter(
    (id) =>
      !input.pinned.has(id) &&
      !orbiting.has(id) &&
      (input.links.neighbours.get(id)?.size ?? 0) === 0,
  );
  for (const id of besideHub === null ? [] : unlinked) {
    const slot = given.previous.get(id);
    if (slot?.ring !== BESIDE_RING || slot.hub !== besideHub) continue;
    if (slot.x === undefined || slot.y === undefined) continue;
    beside.set(id, plus(hubFrames.get(besideHub)!, { x: slot.x, y: slot.y }));
  }

  const placeShared = new Map<string, number>();
  for (const id of shared) {
    const [first, second] = orbitHubsOf(id).toSorted(
      (a, b) => hubFrames.get(a)!.x - hubFrames.get(b)!.x,
    );
    const key = `${first}\u0000${second}`;
    const row = placeShared.get(key) ?? 0;
    placeShared.set(key, row + 1);
    const box = boxes.get(first!)!;
    const rightEdge = hubFrames.get(first!)!.x + box.x + box.width;
    frames.set(id, {
      x: rightEdge + ORBIT_GAP / 2,
      y:
        centre.y +
        (row % 2 === 0 ? 1 : -1) * Math.ceil(row / 2) * (GRAPH_FRAME_HEIGHT + GRAPH_UNIT_GAP.y),
    });
  }

  const bounds: GraphRect[] = [];
  const placed = new Map<string, readonly string[]>();
  for (const { plan, lanes, offsets } of settled) {
    const hubFrame = hubFrames.get(plan.hub)!;
    const sharedHere = shared.filter((id) => orbitHubsOf(id).includes(plan.hub));
    const obstacles = [
      ...[...input.pinned].map(([id, frame]) => ({ id, frame })),
      ...shared.map((id) => ({ id, frame: frames.get(id)! })),
      ...[...placed].flatMap(([hub, ids]) =>
        [hub, ...ids].map((id) => ({ id, frame: frames.get(id)! })),
      ),
      ...(input.relax === true ? [] : [...beside].map(([id, frame]) => ({ id, frame }))),
    ];
    const near = obstacles.length > 0 && lanes.some((lane) => lane.settles);
    let final = new Map([...offsets].map(([id, offset]) => [id, plus(hubFrame, offset)] as const));
    if (near) {
      const hubCentre = plus(hubFrame, GRAPH_CARD_CENTRE);
      final = settleOrbit(
        plan,
        lanes,
        hubFrame,
        final,
        obstacles,
        sharedHere.flatMap((id) =>
          graphSpokeEnds(countOf(id)).map((end) => ({
            from: hubCentre,
            to: plus(frames.get(id)!, end),
          })),
        ),
      );
    }
    for (const lane of lanes) {
      const settledFrame = final.get(lane.id);
      const frame =
        settledFrame !== undefined && Number.isFinite(settledFrame.x + settledFrame.y)
          ? settledFrame
          : plus(hubFrame, lane.seed);
      final.set(lane.id, frame);
      frames.set(lane.id, frame);
      slots.set(lane.id, { ...lane.slot, x: frame.x - hubFrame.x, y: frame.y - hubFrame.y });
    }
    placed.set(
      plan.hub,
      lanes.map((lane) => lane.id),
    );
    bounds.push(
      ...orbitStrips([
        graphUnitOutline(hubFrame, 1),
        ...lanes.map((lane) => graphUnitOutline(final.get(lane.id)!, countOf(lane.id))),
      ]),
    );
  }

  if (besideHub !== null && input.relax === true && input.shown !== undefined) {
    const shown = input.shown;
    const hubFrame = hubFrames.get(besideHub)!;
    const units = unlinked.flatMap((id) => {
      const frame = shown.get(id);
      return frame === undefined ? [] : [{ id, frame, count: countOf(id) }];
    });
    const moving = new Set(units.map((unit) => unit.id));
    const hubCentre = plus(hubFrame, GRAPH_CARD_CENTRE);
    const tucked = tuckBeside({
      units,
      fixed: [
        ...[...orbiting].map((id) => graphUnitOutline(frames.get(id)!, countOf(id))),
        ...[...input.pinned].map(([id, frame]) => graphUnitOutline(frame, countOf(id))),
        ...[...shown]
          .filter(([id]) => live.has(id) && !orbiting.has(id) && !moving.has(id))
          .filter(([id]) => !input.pinned.has(id))
          .map(([id, frame]) => graphUnitOutline(frame, countOf(id))),
      ],
      spokes: onlyOrbit!.lanes.flatMap(({ id }) =>
        graphSpokeEnds(countOf(id)).map((end) => ({
          from: hubCentre,
          to: plus(frames.get(id)!, end),
        })),
      ),
      hub: plus(hubFrame, HUB_MIDDLE),
    });
    for (const unit of units) {
      const frame = tucked.get(unit.id) ?? (beside.has(unit.id) ? unit.frame : undefined);
      if (frame === undefined) beside.delete(unit.id);
      else beside.set(unit.id, frame);
    }
  }
  for (const [id, frame] of beside) {
    const hubFrame = hubFrames.get(besideHub!)!;
    const outline = graphUnitOutline(frame, countOf(id));
    frames.set(id, frame);
    slots.set(id, {
      hub: besideHub!,
      ring: BESIDE_RING,
      index: 0,
      shape: onlyOrbit!.plan.shape.key,
      x: frame.x - hubFrame.x,
      y: frame.y - hubFrame.y,
    });
    bounds.push({
      x: outline.x - GRAPH_UNIT_GAP.x / 2,
      y: outline.y - GRAPH_UNIT_GAP.y / 2,
      width: outline.width + GRAPH_UNIT_GAP.x,
      height: outline.height + GRAPH_UNIT_GAP.y,
    });
  }
  return { slots, frames, bounds };
}

/**
 * Gives each lane a slot: its own while the shape is kept; otherwise in the order the lanes showed
 * round the hub, then by need and topic, stacks first into roomy slots on a fresh layout. A lane
 * new to a kept shape takes the free slot nearest its topic's lanes, or the last lane given one.
 */
function assignSlots(
  plan: {
    readonly hub: string;
    readonly lanes: readonly string[];
    readonly shape: OrbitShape;
    readonly keeps: boolean;
    readonly previousTurn: ReadonlyMap<string, number>;
  },
  previous: GraphOrbitSlots,
  slots: Map<string, GraphOrbitSlot>,
  isStack: (id: string) => boolean,
  topicOf: (id: string) => string | null,
  priorityOf: (id: string) => number,
) {
  const { shape } = plan;
  const allSlots = shape.ringSlots.flatMap((count, ring) =>
    Array.from({ length: count }, (_, index) => ({ hub: plan.hub, ring, index, shape: shape.key })),
  );
  const taken = new Set<string>();
  const take = (id: string, slot: GraphOrbitSlot) => {
    slots.set(id, { hub: slot.hub, ring: slot.ring, index: slot.index, shape: shape.key });
    taken.add(`${slot.ring}:${slot.index}`);
  };
  if (plan.keeps) {
    for (const id of plan.lanes) {
      const slot = previous.get(id);
      if (slot?.hub === plan.hub && shape.turns[slot.ring]?.[slot.index] !== undefined) {
        take(id, slot);
      }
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
      const turnsFor = (shift: number) =>
        onRing.map((_, order) => {
          const index = (Math.floor((order * count) / onRing.length) + shift) % count;
          return shape.turns[ring]![index]!;
        });
      const moveFor = (shift: number) =>
        turnsFor(shift).reduce((sum, turn, order) => {
          const was = plan.previousTurn.get(onRing[order]!);
          return sum + (was === undefined ? 0 : angularDistance(was, turn));
        }, 0);
      let shift = 0;
      for (let candidate = 1; candidate < count; candidate++) {
        if (moveFor(candidate) < moveFor(shift) - 1e-9) shift = candidate;
      }
      for (const [order, turn] of turnsFor(shift).entries()) {
        targets.set(onRing[order]!, { ring, turn });
      }
      start += onRing.length;
    }
    const roomyFirst = plan.previousTurn.size === 0;
    const placing = roomyFirst
      ? [...ordered.filter(isStack), ...ordered.filter((lane) => !isStack(lane))]
      : ordered;
    for (const id of placing) {
      const target = targets.get(id);
      if (target === undefined) continue;
      let best: { slot: GraphOrbitSlot; cost: number } | null = null;
      for (const slot of allSlots) {
        const key = `${slot.ring}:${slot.index}`;
        const roomy = shape.roomySlots.has(key);
        if (taken.has(key) || (roomyFirst && isStack(id) && !roomy)) continue;
        const keepsRoom =
          roomyFirst && !isStack(id) && roomy ? 0.5 / shape.ringSlots[slot.ring]! : 0;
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
    .toSorted((a, b) => (topicOf(a) ?? "").localeCompare(topicOf(b) ?? "") || a.localeCompare(b))) {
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
    let chosen: GraphOrbitSlot | null = null;
    for (let ring = 0; ring < shape.ringSlots.length && chosen === null; ring++) {
      let best: { slot: GraphOrbitSlot; distance: number } | null = null;
      for (const slot of allSlots) {
        if (slot.ring !== ring || taken.has(`${ring}:${slot.index}`)) continue;
        const distance = angularDistance(shape.turns[ring]![slot.index]!, target);
        if (best === null || distance < best.distance - 1e-9) best = { slot, distance };
      }
      chosen = best?.slot ?? null;
    }
    if (chosen !== null) take(id, chosen);
  }
}

const ORBIT_STRIPS = 12;

/**
 * The ground an orbit covers, as horizontal strips each as wide as the outlines within it, with
 * the gap: the corners of its box stay free for the grid's units.
 */
function orbitStrips(outlines: readonly GraphRect[]): GraphRect[] {
  const covered = outlines.map((rect) => ({
    x: rect.x - GRAPH_UNIT_GAP.x / 2,
    y: rect.y - GRAPH_UNIT_GAP.y / 2,
    width: rect.width + GRAPH_UNIT_GAP.x,
    height: rect.height + GRAPH_UNIT_GAP.y,
  }));
  const top = Math.min(...covered.map((rect) => rect.y));
  const bottom = Math.max(...covered.map((rect) => rect.y + rect.height));
  const stripHeight = (bottom - top) / ORBIT_STRIPS;
  return Array.from({ length: ORBIT_STRIPS }, (_, strip) => {
    const stripTop = top + strip * stripHeight;
    const within = covered.filter(
      (rect) => rect.y < stripTop + stripHeight && rect.y + rect.height > stripTop,
    );
    const left = Math.min(...within.map((rect) => rect.x));
    const right = Math.max(...within.map((rect) => rect.x + rect.width));
    return { x: left, y: stripTop, width: Math.max(0, right - left), height: stripHeight };
  }).filter((strip) => strip.width > 0);
}

/**
 * A saved board's hub units, laid out as its hub layout lays them out: in rings or settled for
 * Orbit, on the lattice for Lattice. A board with no saved orbits has none.
 */
export function reconcileSavedGraphOrbits(
  geometry: GraphSlotGeometryName,
  input: GraphHubOrbitInput,
): GraphOrbitLayout {
  if (input.previous.size === 0) return GRAPH_NO_ORBITS;
  return geometry === "lattice" ? reconcileGraphOrbits(input) : reconcileGraphHubOrbits(input);
}

/** Each saved ring's slot count, from a settled or ringed orbit shape's key. */
function savedRingSlots(key: string | undefined): readonly number[] | null {
  const ringSlots = (key ?? "").split(":")[0]!.split(".").map(Number);
  return ringSlots.every((count) => Number.isInteger(count) && count > 0) ? ringSlots : null;
}

/**
 * Whether an orbit should be laid out anew now that lanes have left: a settled one with slots of
 * another shape or more than a fresh orbit of one lane more takes, so a lane leaving and coming
 * back changes nothing; a ringed one when a fresh one would have fewer rings or slots.
 */
export function graphOrbitRepackDue(input: GraphHubOrbitInput): boolean {
  const live = new Set(input.ids);
  const byHub = new Map<string, GraphOrbitSlot[]>();
  for (const [id, slot] of input.previous) {
    if (slot.ring === BESIDE_RING || !live.has(id) || input.pinned.has(id)) continue;
    if (!live.has(slot.hub)) continue;
    byHub.set(slot.hub, [...(byHub.get(slot.hub) ?? []), slot]);
  }
  const settles = graphOrbitsSettle(input);
  const fresh = settles ? null : reconcileGraphOrbitRings({ ...input, previous: new Map() }).slots;
  return [...byHub].some(([hub, lanes]) => {
    const keys = new Set(lanes.map((slot) => slot.shape));
    const saved = keys.size === 1 ? savedRingSlots([...keys][0]) : null;
    if (fresh !== null) {
      const now = [...fresh.values()].find((slot) => slot.hub === hub);
      const ringSlots = savedRingSlots(now?.shape);
      if (ringSlots === null) return false;
      return (
        saved === null || ringSlots.length < saved.length || capacity(ringSlots) < capacity(saved)
      );
    }
    const kept = keys.size === 1 ? shapeFromKey([...keys][0]) : null;
    if (kept === null || lanes.some((slot) => slot.x === undefined)) return true;
    if (lanes.length >= RELAXED_MAX_LANES) return false;
    const roomier = graphOrbitShapeFor({
      lanes: lanes.length + 1,
      stacks: 0,
      extra: 0,
      view: GRAPH_ORBIT_DEFAULT_VIEW,
    });
    return capacity(kept.ringSlots) > capacity(roomier.ringSlots);
  });
}

/** Which lanes orbit which hub, as one string that changes when a lane leaves, joins or moves hub. */
export function graphOrbitLanes(slots: GraphOrbitSlots): string {
  return [...slots]
    .filter(([, slot]) => slot.ring !== BESIDE_RING)
    .map(([id, slot]) => `${id}\u0000${slot.hub}`)
    .toSorted()
    .join("\u0001");
}
