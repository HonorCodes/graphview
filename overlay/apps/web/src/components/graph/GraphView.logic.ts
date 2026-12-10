import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

import {
  GRAPH_LINK_SAG,
  graphCurveCrosses,
  graphCurveCrossings,
  graphLinkBend,
  graphLinkCurve,
  type GraphLinkCurve,
} from "./graphCurve.logic";

export const GRAPH_CARD_WIDTH = 272;
/** A card with its badge line. A loose card without one is shorter; stacked cards keep this. */
export const GRAPH_CARD_HEIGHT = 96;
const GRAPH_STACK_TAB_HEIGHT = 30;
const STACK_PEEK_X = 10;
const STACK_PEEK_Y = 26;
const STACK_MAX_PEEK = 3;
const STACK_FAN_GAP = 10;
/** The footprint every layout slot reserves: a tab and a collapsed stack at its deepest. */
export const GRAPH_FRAME_WIDTH = GRAPH_CARD_WIDTH + STACK_MAX_PEEK * STACK_PEEK_X;
export const GRAPH_FRAME_HEIGHT =
  GRAPH_STACK_TAB_HEIGHT + GRAPH_CARD_HEIGHT + STACK_MAX_PEEK * STACK_PEEK_Y;
/** Space kept between neighbouring units' outlines. */
export const GRAPH_UNIT_GAP = { x: 40, y: 36 } as const;
/** A single card's topic tab starts this far below the top of its frame. */
const SINGLE_TAB_TOP = 6;

/** How slot numbers become places. */
interface GraphSlotGeometry {
  readonly cellWidth: number;
  readonly cellHeight: number;
  /** Slots are numbered outward on rings this much wider than tall, to fill a landscape board. */
  readonly ringAspect: number;
  /** The point of a frame that sits on its cell's centre. */
  readonly anchor: GraphPoint;
  /** How far apart, at least, two hubs on the grid sit. */
  readonly hubSpacing: GraphPoint;
  /** Whether each row is as tall as the tallest unit in it, rather than every row one height. */
  readonly fitRows?: boolean;
}

const COMPACT_GEOMETRY: GraphSlotGeometry = {
  cellWidth: GRAPH_CARD_WIDTH + GRAPH_UNIT_GAP.x,
  cellHeight: GRAPH_STACK_TAB_HEIGHT - SINGLE_TAB_TOP + GRAPH_CARD_HEIGHT + GRAPH_UNIT_GAP.y,
  ringAspect: 2.05,
  anchor: {
    x: GRAPH_CARD_WIDTH / 2,
    y: SINGLE_TAB_TOP + (GRAPH_STACK_TAB_HEIGHT - SINGLE_TAB_TOP + GRAPH_CARD_HEIGHT) / 2,
  },
  hubSpacing: { x: 2 * (GRAPH_CARD_WIDTH + GRAPH_UNIT_GAP.x), y: 390 },
};

/** Columns room for a stack with the gap; rows as tall as what each holds. */
const LATTICE_GEOMETRY: GraphSlotGeometry = {
  cellWidth: GRAPH_FRAME_WIDTH + GRAPH_UNIT_GAP.x,
  cellHeight: GRAPH_STACK_TAB_HEIGHT + GRAPH_CARD_HEIGHT + GRAPH_UNIT_GAP.y,
  ringAspect: 2.2,
  anchor: COMPACT_GEOMETRY.anchor,
  hubSpacing: { x: 2 * (GRAPH_FRAME_WIDTH + GRAPH_UNIT_GAP.x), y: 390 },
  fitRows: true,
};

/**
 * The slot geometries a layout is saved in: compact cells round the Orbit layout's hubs, and a
 * lattice of aligned rows and columns for the Grid and Lattice layouts.
 */
const GEOMETRIES = {
  compact: COMPACT_GEOMETRY,
  lattice: LATTICE_GEOMETRY,
} as const satisfies Record<string, GraphSlotGeometry>;

export type GraphSlotGeometryName = keyof typeof GEOMETRIES;

export const GRAPH_SLOT_GEOMETRIES = Object.keys(GEOMETRIES) as readonly GraphSlotGeometryName[];

export type GraphHubLayout = "grid" | "lattice" | "orbit";

/** The geometry a fresh layout of the default hub layout, Orbit, takes. */
export const GRAPH_LAYOUT_GEOMETRY: GraphSlotGeometryName = "compact";

/** The geometry a fresh layout of `hubLayout` takes. */
export function graphLayoutGeometry(hubLayout: GraphHubLayout): GraphSlotGeometryName {
  return hubLayout === "orbit" ? "compact" : "lattice";
}

/** The hub layout in effect: the one chosen, or Orbit while none has been. */
export function graphHubLayoutInEffect(choice: GraphHubLayout | null): GraphHubLayout {
  return choice ?? "orbit";
}

/**
 * Whether a board laid out with `saved` (absent for the grid) is laid out again for the hub layout
 * chosen: only for a choice other than the one it was laid out with. A default never rearranges a
 * board.
 */
export function graphHubLayoutChanged(
  saved: GraphHubLayout | undefined,
  choice: GraphHubLayout | null,
): boolean {
  return choice !== null && (saved ?? "grid") !== choice;
}

/** The pitch of the lattice's columns: the widest unit, a stack, with the gap. */
export const GRAPH_LATTICE_COLUMN = LATTICE_GEOMETRY.cellWidth;

/** How far below its row's top a unit's outline reaches, for a row with a stack or not. */
function rowDepth(tall: boolean) {
  const outline = graphUnitOutline({ x: 0, y: 0 }, tall ? 2 : 1);
  return outline.y + outline.height;
}

/**
 * The frame top of each lattice row, from row 0's: each row is as deep as its deepest unit and
 * keeps the gap to the row beside it on row 0's side, so a row that gains a stack moves only the
 * rows beyond it away from row 0, and itself too when it is above row 0.
 */
export function graphLatticeRowTops(isTall: (row: number) => boolean): (row: number) => number {
  const tops = new Map<number, number>([[0, 0]]);
  const topOf = (row: number): number => {
    const known = tops.get(row);
    if (known !== undefined) return known;
    const top =
      row > 0
        ? topOf(row - 1) + rowDepth(isTall(row - 1)) + GRAPH_UNIT_GAP.y
        : topOf(row + 1) - GRAPH_UNIT_GAP.y - rowDepth(isTall(row));
    tops.set(row, top);
    return top;
  };
  return topOf;
}

function geometryOf(name: GraphSlotGeometryName = GRAPH_LAYOUT_GEOMETRY): GraphSlotGeometry {
  return GEOMETRIES[name];
}

export interface GraphPoint {
  readonly x: number;
  readonly y: number;
}

export type GraphSlots = ReadonlyMap<string, number>;

interface SlotCell {
  readonly column: number;
  readonly row: number;
  readonly distance: number;
  readonly angle: number;
}

const slotCellsByGeometry = new Map<GraphSlotGeometry, SlotCell[]>();

function slotCellsUpTo(geometry: GraphSlotGeometry, count: number): readonly SlotCell[] {
  const slotCells = slotCellsByGeometry.get(geometry) ?? [];
  slotCellsByGeometry.set(geometry, slotCells);
  let reach = Math.max(1, Math.sqrt(slotCells.length));
  while (slotCells.length < count) {
    reach *= 2;
    const radius = reach * geometry.cellWidth;
    const columns = Math.ceil(radius / geometry.cellWidth);
    const rows = Math.ceil(radius / (geometry.cellHeight * geometry.ringAspect));
    const cells: SlotCell[] = [];
    for (let column = -columns; column <= columns; column++) {
      for (let row = -rows; row <= rows; row++) {
        const x = column * geometry.cellWidth;
        const y = row * geometry.cellHeight * geometry.ringAspect;
        const distance = Math.hypot(x, y);
        if (distance > radius) continue;
        const angle = (Math.atan2(x, -y) + 2 * Math.PI) % (2 * Math.PI);
        cells.push({ column, row, distance, angle });
      }
    }
    cells.sort((a, b) => a.distance - b.distance || a.angle - b.angle);
    slotCells.splice(0, slotCells.length, ...cells);
  }
  return slotCells;
}

function slotCentreIn(geometry: GraphSlotGeometry, slot: number): GraphPoint {
  const cell = slotCellsUpTo(geometry, slot + 1)[slot]!;
  return { x: cell.column * geometry.cellWidth, y: cell.row * geometry.cellHeight };
}

function slotRow(geometry: GraphSlotGeometry, slot: number): number {
  return slotCellsUpTo(geometry, slot + 1)[slot]!.row;
}

/**
 * Frame top-left corners of units in `slots`: on a lattice geometry each row takes the height of
 * the tallest unit in it, so where a slot sits depends on what the other slots hold.
 */
function slotFrames(
  geometry: GraphSlotGeometry,
  slots: Iterable<readonly [string, number]>,
  countOf: (id: string) => number,
): (slot: number) => GraphPoint {
  if (!geometry.fitRows) {
    return (slot) => {
      const centre = slotCentreIn(geometry, slot);
      return { x: centre.x - geometry.anchor.x, y: centre.y - geometry.anchor.y };
    };
  }
  const tallRows = new Set<number>();
  for (const [id, slot] of slots) if (countOf(id) >= 2) tallRows.add(slotRow(geometry, slot));
  const topOf = graphLatticeRowTops((row) => tallRows.has(row));
  return (slot) => {
    const cell = slotCellsUpTo(geometry, slot + 1)[slot]!;
    return {
      x: cell.column * geometry.cellWidth - geometry.anchor.x,
      y: topOf(cell.row) - geometry.anchor.y,
    };
  };
}

/**
 * Top-left corner of the frame in `slot`, in the layout geometry `geometry` (the current one by
 * default). Slot 0 sits on the board's centre.
 */
export function graphSlotPosition(
  slot: number,
  geometry: GraphSlotGeometryName = GRAPH_LAYOUT_GEOMETRY,
): GraphPoint {
  const shape = geometryOf(geometry);
  const centre = slotCentreIn(shape, slot);
  return { x: centre.x - shape.anchor.x, y: centre.y - shape.anchor.y };
}

/**
 * What a unit of `count` sessions keeps clear of its neighbours, on the board: a single card with
 * its topic tab, or a stack at its deepest collapsed size however many cards it holds now.
 */
export function graphUnitOutline(frame: GraphPoint, count: number): GraphRect {
  return count >= 2
    ? { x: frame.x, y: frame.y, width: GRAPH_FRAME_WIDTH, height: GRAPH_FRAME_HEIGHT }
    : {
        x: frame.x,
        y: frame.y + SINGLE_TAB_TOP,
        width: GRAPH_CARD_WIDTH,
        height: GRAPH_STACK_TAB_HEIGHT - SINGLE_TAB_TOP + GRAPH_CARD_HEIGHT,
      };
}

/** Whether two outlines are nearer each other than the gap units keep between them. */
export function graphOutlinesClash(a: GraphRect, b: GraphRect): boolean {
  return (
    a.x < b.x + b.width + GRAPH_UNIT_GAP.x &&
    b.x < a.x + a.width + GRAPH_UNIT_GAP.x &&
    a.y < b.y + b.height + GRAPH_UNIT_GAP.y &&
    b.y < a.y + a.height + GRAPH_UNIT_GAP.y
  );
}

function rectsOverlap(a: GraphRect, b: GraphRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Links between layout units, and the units placed first as the board's centres. */
export interface GraphUnitLinks {
  readonly neighbours: ReadonlyMap<string, ReadonlySet<string>>;
  readonly hubs: readonly string[];
}

const NO_UNIT_LINKS: GraphUnitLinks = { neighbours: new Map(), hubs: [] };

/** One crossing costs as much as sitting this many slots farther from the units a unit links to. */
const CROSSING_COST = 1.5;
/** The width over height of the view a board beside an orbit is packed to fill. */
const SNUG_VIEW = 1.4;
/** The free slots, nearest the centre first, that a unit beside an orbit chooses among. */
const SNUG_CANDIDATES = 64;
/** The free slots nearest its links that a linked unit chooses among. */
const CANDIDATE_SLOTS = 40;

/** The cards a unit of `count` sessions draws when its frame is at `frame`, on the board. */
export function graphUnitCards(frame: GraphPoint, count: number): GraphRect[] {
  return graphStackCardRects(count).map((rect) => ({
    ...rect,
    x: rect.x + frame.x,
    y: rect.y + frame.y,
  }));
}

/** Each pair of linked units once, the lesser id first, as the board draws its edges. */
function linkedPairs(
  neighbours: ReadonlyMap<string, ReadonlySet<string>>,
  placed: (id: string) => boolean,
): (readonly [string, string])[] {
  const pairs: (readonly [string, string])[] = [];
  for (const [a, others] of neighbours) {
    for (const b of others) if (a < b && placed(a) && placed(b)) pairs.push([a, b]);
  }
  return pairs;
}

function linkCurveBetween(
  a: string,
  b: string,
  cardsOf: (id: string) => readonly GraphRect[],
  sag = GRAPH_LINK_SAG,
): GraphLinkCurve {
  return a < b
    ? graphLinkCurve(cardsOf(a), cardsOf(b), sag)
    : graphLinkCurve(cardsOf(b), cardsOf(a), sag);
}

/** A laid-out board: where each unit's frame is, how many sessions each holds, and its links. */
export interface GraphLaidOut {
  readonly frames: ReadonlyMap<string, GraphPoint>;
  /** Sessions in each unit; a unit not listed is a single card. */
  readonly counts?: ReadonlyMap<string, number>;
  readonly neighbours: ReadonlyMap<string, ReadonlySet<string>>;
}

function laidOutCards(board: GraphLaidOut) {
  const cards = new Map<string, GraphRect[]>();
  for (const [id, frame] of board.frames) {
    cards.set(id, graphUnitCards(frame, board.counts?.get(id) ?? 1));
  }
  return cards;
}

/** The key of the edge between units `a` and `b`, either way round. */
export function graphUnitPairKey(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

/**
 * How far each edge bows, keyed by `graphUnitPairKey`, for the lesser id as its source: the usual
 * bow, or a stronger one on either side when that takes it between the cards in its way.
 */
export function graphLinkBends(board: GraphLaidOut): ReadonlyMap<string, number> {
  const cards = laidOutCards(board);
  const bends = new Map<string, number>();
  for (const [a, b] of linkedPairs(board.neighbours, (id) => cards.has(id))) {
    const obstacles = [...cards].flatMap(([id, rects]) => (id === a || id === b ? [] : [rects]));
    bends.set(graphUnitPairKey(a, b), graphLinkBend(cards.get(a)!, cards.get(b)!, obstacles));
  }
  return bends;
}

/**
 * How many times an edge passes under a card or stack that is not one of its ends, each edge
 * counted once per unit it passes under, with each edge bowed as `bends` says.
 */
export function graphLayoutCrossings(
  board: GraphLaidOut & { readonly bends?: ReadonlyMap<string, number> },
): number {
  const cards = laidOutCards(board);
  let count = 0;
  for (const [a, b] of linkedPairs(board.neighbours, (id) => cards.has(id))) {
    const curve = linkCurveBetween(
      a,
      b,
      (id) => cards.get(id)!,
      board.bends?.get(graphUnitPairKey(a, b)) ?? GRAPH_LINK_SAG,
    );
    count += graphCurveCrossings(
      curve,
      [...cards].flatMap(([id, rects]) => (id === a || id === b ? [] : [rects])),
    );
  }
  return count;
}

/**
 * Gives every unpinned unit a slot, keeping slots it had. Hubs go first; each linked unit then
 * takes, near its links, the free slot whose edges pass under the fewest cards and that blocks
 * the fewest edges; the rest take the first free slot in no edge's way. A slot is free when the
 * unit's outline there keeps the gap to every unit already placed. Pins are never covered.
 */
export function reconcileGraphSlots(input: {
  readonly previous: GraphSlots;
  readonly ids: readonly string[];
  readonly pinned: ReadonlyMap<string, GraphPoint>;
  readonly links?: GraphUnitLinks;
  /** Sessions in each unit; a unit not listed is a single card. */
  readonly counts?: ReadonlyMap<string, number>;
  /** Areas no slot may reach into, such as hub orbits; a slot kept there is given up. */
  readonly avoid?: readonly GraphRect[];
  /** The slot geometry of `previous`, and of any slot given now; the current one by default. */
  readonly geometry?: GraphSlotGeometryName;
}): GraphSlots {
  const links = input.links ?? NO_UNIT_LINKS;
  const avoid = input.avoid ?? [];
  const shape = geometryOf(input.geometry);
  const countOf = (id: string) => input.counts?.get(id) ?? 1;
  const live = new Set(input.ids);
  let frameOf = slotFrames(
    shape,
    [...input.previous].filter(([id]) => live.has(id) && !input.pinned.has(id)),
    countOf,
  );
  const position = (slot: number) => frameOf(slot);
  const centreOfSlot = (slot: number) => slotCentreIn(shape, slot);
  const outlineAt = (id: string, slot: number) => graphUnitOutline(position(slot), countOf(id));
  const inAvoided = (id: string, slot: number) => {
    const outline = outlineAt(id, slot);
    return avoid.some((rect) => rectsOverlap(outline, rect));
  };
  const next = new Map<string, number>();
  const used = new Set<number>();
  for (const id of input.ids) {
    const slot = input.previous.get(id);
    if (input.pinned.has(id) || slot === undefined || inAvoided(id, slot)) continue;
    next.set(id, slot);
    used.add(slot);
  }
  const remaining = input.ids.filter((id) => !input.pinned.has(id) && !next.has(id));
  if (remaining.length === 0 && next.size === input.previous.size) return input.previous;
  frameOf = slotFrames(shape, next, countOf);
  const outlines: GraphRect[] = [];
  for (const [id, pin] of input.pinned) outlines.push(graphUnitOutline(pin, countOf(id)));
  const pinOutlines = [...outlines];
  for (const [id, slot] of next) outlines.push(outlineAt(id, slot));
  // On the lattice no two cells clash, whatever they hold; only pins and avoided areas can.
  const blocked = (id: string, slot: number) => {
    if (used.has(slot) || inAvoided(id, slot)) return true;
    const outline = outlineAt(id, slot);
    return (shape.fitRows ? pinOutlines : outlines).some((other) =>
      graphOutlinesClash(outline, other),
    );
  };
  const cardsAt = (id: string, frame: GraphPoint) => graphUnitCards(frame, countOf(id));
  const placedCards = new Map<string, GraphRect[]>();
  for (const id of input.ids) {
    const pin = input.pinned.get(id);
    const slot = next.get(id);
    if (pin) placedCards.set(id, cardsAt(id, pin));
    else if (slot !== undefined) placedCards.set(id, cardsAt(id, position(slot)));
  }
  const routes = linkedPairs(links.neighbours, (id) => placedCards.has(id)).map(([a, b]) => ({
    a,
    b,
    curve: linkCurveBetween(a, b, (id) => placedCards.get(id)!),
  }));
  const centreOf = (id: string) => {
    const pin = input.pinned.get(id);
    if (pin) return { x: pin.x + shape.anchor.x, y: pin.y + shape.anchor.y };
    const slot = next.get(id);
    return slot === undefined ? null : centreOfSlot(slot);
  };
  const place = (id: string, slot: number) => {
    next.set(id, slot);
    used.add(slot);
    if (shape.fitRows && countOf(id) >= 2) frameOf = slotFrames(shape, next, countOf);
    outlines.push(outlineAt(id, slot));
    placedCards.set(id, cardsAt(id, position(slot)));
    for (const neighbour of links.neighbours.get(id) ?? []) {
      if (!placedCards.has(neighbour)) continue;
      routes.push({
        a: id,
        b: neighbour,
        curve: linkCurveBetween(id, neighbour, (end) => placedCards.get(end)!),
      });
    }
  };
  const inTheWay = (id: string, slot: number) => {
    const cards = cardsAt(id, position(slot));
    return routes.filter(
      (route) =>
        route.a !== id &&
        route.b !== id &&
        cards.some((rect) => graphCurveCrosses(route.curve, rect)),
    ).length;
  };
  const crossingsAt = (id: string, slot: number) => {
    const own = cardsAt(id, position(slot));
    let count = inTheWay(id, slot);
    for (const neighbour of links.neighbours.get(id) ?? []) {
      if (!placedCards.has(neighbour)) continue;
      const curve = linkCurveBetween(id, neighbour, (end) =>
        end === id ? own : placedCards.get(end)!,
      );
      count += graphCurveCrossings(
        curve,
        [...placedCards].flatMap(([other, rects]) => (other === neighbour ? [] : [rects])),
      );
    }
    return count;
  };
  const firstFreeSlot = (id: string, skip: (slot: number) => boolean) => {
    let slot = 0;
    while (blocked(id, slot) || skip(slot)) slot++;
    return slot;
  };
  // Beside an orbit, a unit with no links takes the free slot that grows the board least, so it
  // fills a corner the orbit leaves before it starts a row.
  const snugSlot = (id: string) => {
    const covered = [...outlines, ...avoid];
    const left = Math.min(...covered.map((rect) => rect.x));
    const top = Math.min(...covered.map((rect) => rect.y));
    const right = Math.max(...covered.map((rect) => rect.x + rect.width));
    const bottom = Math.max(...covered.map((rect) => rect.y + rect.height));
    let best: { slot: number; extent: number } | null = null;
    for (let slot = 0, tried = 0; tried < SNUG_CANDIDATES; slot++) {
      if (blocked(id, slot) || inTheWay(id, slot) > 0) continue;
      tried++;
      const outline = outlineAt(id, slot);
      const width = Math.max(right, outline.x + outline.width) - Math.min(left, outline.x);
      const height = Math.max(bottom, outline.y + outline.height) - Math.min(top, outline.y);
      const extent = Math.max(width / SNUG_VIEW, height);
      if (best === null || extent < best.extent - 0.5) best = { slot, extent };
    }
    return best!.slot;
  };
  const searchLimit = (input.ids.length + used.size) * 6 + 48;
  const bestSlotNear = (id: string, target: GraphPoint) => {
    const candidates: { slot: number; distance: number }[] = [];
    for (let slot = 0; slot < searchLimit; slot++) {
      if (blocked(id, slot)) continue;
      const centre = centreOfSlot(slot);
      const distance = Math.hypot(
        (centre.x - target.x) / shape.cellWidth,
        (centre.y - target.y) / shape.cellHeight,
      );
      candidates.push({ slot, distance });
    }
    if (candidates.length === 0) return firstFreeSlot(id, () => false);
    let best = { slot: -1, cost: Number.POSITIVE_INFINITY };
    for (const { slot, distance } of candidates
      .toSorted((a, b) => a.distance - b.distance || a.slot - b.slot)
      .slice(0, CANDIDATE_SLOTS)) {
      const cost = distance + CROSSING_COST * crossingsAt(id, slot);
      if (cost < best.cost) best = { slot, cost };
    }
    return best.slot;
  };

  const hubCentres = links.hubs.flatMap((id) => centreOf(id) ?? []);
  const nearHub = (slot: number) => {
    const centre = centreOfSlot(slot);
    return hubCentres.some(
      (hub) =>
        Math.abs(hub.x - centre.x) < shape.hubSpacing.x &&
        Math.abs(hub.y - centre.y) < shape.hubSpacing.y,
    );
  };
  for (const hub of links.hubs) {
    const index = remaining.indexOf(hub);
    if (index < 0) continue;
    const slot = firstFreeSlot(hub, nearHub);
    place(hub, slot);
    hubCentres.push(centreOfSlot(slot));
    remaining.splice(index, 1);
  }
  while (remaining.length > 0) {
    let anchored: { index: number; centres: GraphPoint[] } | null = null;
    for (const [index, id] of remaining.entries()) {
      const centres = [...(links.neighbours.get(id) ?? [])].flatMap(
        (neighbour) => centreOf(neighbour) ?? [],
      );
      if (centres.length > (anchored?.centres.length ?? 0)) anchored = { index, centres };
    }
    if (anchored === null) {
      const id = remaining.shift()!;
      place(
        id,
        avoid.length > 0 ? snugSlot(id) : firstFreeSlot(id, (slot) => inTheWay(id, slot) > 0),
      );
      continue;
    }
    const target = {
      x: anchored.centres.reduce((sum, centre) => sum + centre.x, 0) / anchored.centres.length,
      y: anchored.centres.reduce((sum, centre) => sum + centre.y, 0) / anchored.centres.length,
    };
    const id = remaining[anchored.index]!;
    place(id, bestSlotNear(id, target));
    remaining.splice(anchored.index, 1);
  }
  if (next.size === input.previous.size) {
    let unchanged = true;
    for (const [id, slot] of next) {
      if (input.previous.get(id) !== slot) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) return input.previous;
  }
  return next;
}

/** Which units are hubs, as a value to compare with the one the saved layout was made for. */
export function graphHubSignature(hubs: readonly string[]): string {
  return hubs.toSorted().join("\n");
}

/**
 * Slots are kept for stability, so a layout saved before links were known keeps a hub wherever it
 * was. When the hubs differ from those the layout was made for, it is laid out afresh, once.
 */
export function graphHubsChanged(savedSignature: string | undefined, hubs: readonly string[]) {
  return (savedSignature ?? "") !== graphHubSignature(hubs);
}

/** A fresh layout: hubs, then linked units around them, then the rest, in `ids` order. */
export function tidyGraphSlots(input: {
  readonly ids: readonly string[];
  readonly pinned: ReadonlyMap<string, GraphPoint>;
  readonly links?: GraphUnitLinks;
  readonly counts?: ReadonlyMap<string, number>;
  readonly avoid?: readonly GraphRect[];
  readonly geometry?: GraphSlotGeometryName;
}): GraphSlots {
  return reconcileGraphSlots({ previous: new Map(), ...input });
}

/**
 * The grid after an orbit re-packs on the grid's slots: every unit linked to nothing takes the
 * place a tidy gives it beside the orbit's new ground; the rest keep their slots.
 */
export function repackGraphSlots(input: {
  readonly previous: GraphSlots;
  readonly ids: readonly string[];
  readonly pinned: ReadonlyMap<string, GraphPoint>;
  readonly links?: GraphUnitLinks;
  readonly counts?: ReadonlyMap<string, number>;
  readonly avoid?: readonly GraphRect[];
  readonly geometry?: GraphSlotGeometryName;
}): GraphSlots {
  const linked = (id: string) => (input.links?.neighbours.get(id)?.size ?? 0) > 0;
  const next = reconcileGraphSlots({
    ...input,
    previous: new Map([...input.previous].filter(([id]) => linked(id))),
  });
  const same =
    next.size === input.previous.size &&
    [...next].every(([id, slot]) => input.previous.get(id) === slot);
  return same ? input.previous : next;
}

/** A loose card sits where a stack's front card would, under the tab's space. */
export const GRAPH_LOOSE_CARD_OFFSET: GraphPoint = { x: 0, y: GRAPH_STACK_TAB_HEIGHT };

/** Size of a collapsed stack of `count` cards with its tab: the front card and a strip per card behind it. */
export function graphStackSize(count: number) {
  const behind = Math.min(Math.max(count - 1, 0), STACK_MAX_PEEK);
  return {
    width: GRAPH_CARD_WIDTH + behind * STACK_PEEK_X,
    height: GRAPH_STACK_TAB_HEIGHT + GRAPH_CARD_HEIGHT + behind * STACK_PEEK_Y,
  };
}

/** Where card `index` of a stack sits inside it: cascaded behind the front card, or fanned in a column. */
export function graphStackMemberOffset(index: number, fanned: boolean): GraphPoint {
  if (fanned) {
    return {
      x: 0,
      y: GRAPH_STACK_TAB_HEIGHT + index * (GRAPH_CARD_HEIGHT + STACK_FAN_GAP),
    };
  }
  const depth = Math.min(index, STACK_MAX_PEEK);
  return { x: depth * STACK_PEEK_X, y: GRAPH_STACK_TAB_HEIGHT + depth * STACK_PEEK_Y };
}

/**
 * Whether card `index` of a collapsed stack is out of sight: the front card and three strips
 * show, and every card after them waits, hidden, behind the last strip until the stack fans out.
 */
export function graphStackMemberHidden(index: number, fanned: boolean): boolean {
  return !fanned && index > STACK_MAX_PEEK;
}

export function graphCardPositions(input: {
  readonly ids: readonly string[];
  readonly slots: GraphSlots;
  readonly pinned: ReadonlyMap<string, GraphPoint>;
  readonly geometry?: GraphSlotGeometryName;
  /** Sessions in each unit; a unit not listed is a single card. */
  readonly counts?: ReadonlyMap<string, number>;
}): ReadonlyMap<string, GraphPoint> {
  const placed = input.ids.flatMap((id) => {
    const slot = input.slots.get(id);
    return input.pinned.has(id) || slot === undefined ? [] : [[id, slot] as const];
  });
  const frameOf = slotFrames(
    geometryOf(input.geometry),
    placed,
    (id) => input.counts?.get(id) ?? 1,
  );
  const positions = new Map<string, GraphPoint>();
  for (const id of input.ids) {
    const pin = input.pinned.get(id);
    const slot = input.slots.get(id);
    if (pin) positions.set(id, pin);
    else if (slot !== undefined) positions.set(id, frameOf(slot));
  }
  return positions;
}

/**
 * How urgently a session needs the user, lowest first: Input, then Approval, Request, Failed and
 * Limited, then Working, Waiting and Done, then everything already read.
 */
export function graphAttentionRank(input: {
  readonly status: ThreadListStatus;
  readonly isUnread: boolean;
}): number {
  switch (input.status) {
    case "input":
      return 0;
    case "approval":
    case "request":
    case "failed":
    case "limited":
      return 1;
    case "preparing":
    case "working":
      return 2;
    case "waiting":
      return 3;
    case "ready":
      return input.isUnread ? 4 : 5;
    case "connecting":
    case "reconnecting":
    case "offline":
      return 5;
  }
}

export interface GraphAttentionEntry {
  readonly key: string;
  readonly rank: number;
  readonly activityAt: string | null;
}

/** Most urgent first; within a rank, the latest activity first. */
export function compareGraphAttention(a: GraphAttentionEntry, b: GraphAttentionEntry): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  const activity = (b.activityAt ?? "").localeCompare(a.activityAt ?? "");
  return activity !== 0 ? activity : a.key.localeCompare(b.key);
}

export interface GraphRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The board area a fanned stack covers, its tab and every card with the gaps between them: while
 * the pointer is anywhere inside, the stack stays open.
 */
export function graphFannedStackBounds(frame: GraphPoint, count: number): GraphRect {
  const last = graphStackMemberOffset(Math.max(count - 1, 0), true);
  return {
    x: frame.x,
    y: frame.y,
    width: graphStackSize(count).width,
    height: last.y + GRAPH_CARD_HEIGHT,
  };
}

/**
 * The cards a collapsed stack of `count` draws, inside its frame: the front card and a strip per
 * card behind it. The tab above them is not among them, so nothing attaches to its empty band.
 */
export function graphStackCardRects(count: number): readonly GraphRect[] {
  const shown = Math.min(Math.max(count, 1), STACK_MAX_PEEK + 1);
  return Array.from({ length: shown }, (_, index) => ({
    ...graphStackMemberOffset(index, false),
    width: GRAPH_CARD_WIDTH,
    height: GRAPH_CARD_HEIGHT,
  }));
}

/** Whether `point` is inside `rect` or within `slack` of its edge. */
export function graphPointNear(point: GraphPoint, rect: GraphRect, slack: number): boolean {
  return (
    point.x >= rect.x - slack &&
    point.x <= rect.x + rect.width + slack &&
    point.y >= rect.y - slack &&
    point.y <= rect.y + rect.height + slack
  );
}
