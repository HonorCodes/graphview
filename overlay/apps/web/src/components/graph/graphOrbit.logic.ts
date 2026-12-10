import {
  GRAPH_LATTICE_COLUMN,
  GRAPH_UNIT_GAP,
  graphLatticeRowTops,
  graphOutlinesClash,
  graphSlotPosition,
  graphUnitOutline,
  type GraphPoint,
  type GraphRect,
  type GraphUnitLinks,
} from "./GraphView.logic";

/**
 * Where a unit sits in a hub's block: the hub it was placed for, if any, its lattice row and
 * column counted from the first hub's cell, and the lattice shape, so a slot is only ever read in
 * the shape it was given in. A hub's orbit reads `ring` and `index` as a ring and its slot on it.
 */
export interface GraphOrbitSlot {
  readonly hub: string;
  readonly ring: number;
  readonly index: number;
  readonly shape?: string;
  /** Where a settled orbit's unit came to rest: its frame's offset from its hub's frame. */
  readonly x?: number;
  readonly y?: number;
}

export type GraphOrbitSlots = ReadonlyMap<string, GraphOrbitSlot>;

export interface GraphOrbitLayout {
  readonly slots: GraphOrbitSlots;
  /** Each clustered unit's frame, top-left, and each hub's. */
  readonly frames: ReadonlyMap<string, GraphPoint>;
  /** The ground each cluster, with its hub, keeps clear of every other unit. */
  readonly bounds: readonly GraphRect[];
}

export const GRAPH_NO_ORBITS: GraphOrbitLayout = {
  slots: new Map(),
  frames: new Map(),
  bounds: [],
};

/** A hub gathers even one free lane round it; held lanes are only obstacles. */
const GRAPH_ORBIT_MIN_LANES = 1;
/** The visible board's width over its height when none was measured. */
const GRAPH_ORBIT_DEFAULT_VIEW = 1.4;
const LATTICE_SHAPE = "lattice";
/** How far apart two rows of single cards are, for weighing how near a cell is to the hub. */
const ROW_PITCH = graphUnitOutline({ x: 0, y: 0 }, 1).height + GRAPH_UNIT_GAP.y;
/** Two extents closer than this, in pixels, are the same size. */
const EXTENT_TIE = 0.5;

interface LatticeCell {
  readonly column: number;
  readonly row: number;
}

interface Occupant {
  readonly cell: LatticeCell;
  readonly count: number;
  readonly topic: string | null;
  /** The hub whose block the unit counts toward, or none for units outside every block. */
  readonly hub: string | null;
}

function cellKey(cell: LatticeCell): string {
  return `${cell.column}:${cell.row}`;
}

function latticeRowTops(occupants: Iterable<Occupant>) {
  const tall = new Set<number>();
  for (const occupant of occupants) if (occupant.count >= 2) tall.add(occupant.cell.row);
  return graphLatticeRowTops((row) => tall.has(row));
}

function outlineIn(
  origin: GraphPoint,
  topOf: (row: number) => number,
  cell: LatticeCell,
  count: number,
): GraphRect {
  return graphUnitOutline(
    { x: origin.x + cell.column * GRAPH_LATTICE_COLUMN, y: origin.y + topOf(cell.row) },
    count,
  );
}

/** How large the units' box shows in a view `view` times as wide as tall: its larger side. */
function extentOf(occupants: readonly Occupant[], view: number): number {
  const topOf = latticeRowTops(occupants);
  const rects = occupants.map((occupant) =>
    outlineIn({ x: 0, y: 0 }, topOf, occupant.cell, occupant.count),
  );
  const width =
    Math.max(...rects.map((rect) => rect.x + rect.width)) -
    Math.min(...rects.map((rect) => rect.x));
  const height =
    Math.max(...rects.map((rect) => rect.y + rect.height)) -
    Math.min(...rects.map((rect) => rect.y));
  return Math.max(width / view, height);
}

/**
 * A new block of `members` round a hub at cell 0:0, filled one by one inside a rectangle of
 * `columns` by `rows` cells with the hub in its middle cell, or on an axis with an even count the
 * middle cell nearer the top, and nearer the side `toward` faces, where the next block stands.
 */
function fillBlock(input: {
  readonly hub: Occupant;
  readonly members: readonly (readonly [id: string, unit: Omit<Occupant, "cell">])[];
  readonly columns: number;
  readonly rows: number;
  readonly view: number;
  readonly toward: "left" | "right";
}) {
  const half = (input.columns - 1) / 2;
  const left = -(input.toward === "right" ? Math.ceil(half) : Math.floor(half));
  const top = -Math.floor((input.rows - 1) / 2);
  const inside = (cell: LatticeCell) =>
    cell.column >= left &&
    cell.column < left + input.columns &&
    cell.row >= top &&
    cell.row < top + input.rows;
  const block = new Map<string, Occupant>([[cellKey(input.hub.cell), input.hub]]);
  const cells = new Map<string, Occupant>();
  for (const [id, unit] of input.members) {
    const cell = nearestFreeCell({
      occupied: block,
      measured: [...block.values()],
      unit,
      centre: input.hub.cell,
      view: input.view,
      allowed: inside,
    });
    const occupant = { ...unit, cell };
    block.set(cellKey(cell), occupant);
    cells.set(id, occupant);
  }
  return { cells, extent: extentOf([...block.values()], input.view) };
}

const SIDES: readonly LatticeCell[] = [
  { column: -1, row: 0 },
  { column: 1, row: 0 },
  { column: 0, row: -1 },
  { column: 0, row: 1 },
];

/**
 * The free cell a unit takes: the one that grows the box of `measured` least in the view's
 * shape; then the one with most occupied sides, so rows and columns fill before new ones start;
 * then one beside a unit of its topic; then the nearest `centre`, columns weighed by the view.
 */
function nearestFreeCell(input: {
  readonly occupied: ReadonlyMap<string, Occupant>;
  readonly measured: readonly Occupant[];
  readonly unit: Omit<Occupant, "cell">;
  readonly centre: { readonly column: number; readonly row: number };
  readonly view: number;
  readonly allowed: (cell: LatticeCell) => boolean;
}): LatticeCell {
  const around = [...input.occupied.values()].map((occupant) => occupant.cell);
  if (around.length === 0) around.push({ column: Math.round(input.centre.column), row: 0 });
  const columns = around.map((cell) => cell.column);
  const rows = around.map((cell) => cell.row);
  let best: {
    cell: LatticeCell;
    extent: number;
    sides: number;
    topical: number;
    distance: number;
  } | null = null;
  for (let reach = 1; best === null; reach++) {
    const allowed = reach > around.length + 4 ? () => true : input.allowed;
    for (let row = Math.min(...rows) - reach; row <= Math.max(...rows) + reach; row++) {
      for (
        let column = Math.min(...columns) - reach;
        column <= Math.max(...columns) + reach;
        column++
      ) {
        const cell = { column, row };
        if (input.occupied.has(cellKey(cell)) || !allowed(cell)) continue;
        const extent = extentOf([...input.measured, { ...input.unit, cell }], input.view);
        const neighbours = SIDES.flatMap(
          (side) =>
            input.occupied.get(cellKey({ column: column + side.column, row: row + side.row })) ??
            [],
        );
        const sides = neighbours.length;
        const topical =
          input.unit.topic !== null && neighbours.some((other) => other.topic === input.unit.topic)
            ? 1
            : 0;
        const distance = Math.hypot(
          ((column - input.centre.column) * GRAPH_LATTICE_COLUMN) / input.view,
          (row - input.centre.row) * ROW_PITCH,
        );
        const better =
          best === null ||
          extent < best.extent - EXTENT_TIE ||
          (extent < best.extent + EXTENT_TIE &&
            (sides > best.sides ||
              (sides === best.sides &&
                (topical > best.topical ||
                  (topical === best.topical && distance < best.distance - 1e-6)))));
        if (better) best = { cell, extent, sides, topical, distance };
      }
    }
  }
  return best.cell;
}

function shapeView(shape: string | undefined): number | null {
  if (shape === undefined) return null;
  const [kind, view] = shape.split(":");
  const value = Number(view);
  return kind === LATTICE_SHAPE && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Each hub with enough lanes at the centre of a block of them on an aligned lattice, with every
 * other unit completing the block; several hubs' blocks stand one empty column apart. Cells are
 * kept once given, even under a card dropped on one; a new unit takes the nearest free cell.
 */
export function reconcileGraphOrbits(input: {
  readonly previous: GraphOrbitSlots;
  readonly ids: readonly string[];
  readonly pinned: ReadonlyMap<string, GraphPoint>;
  readonly links: GraphUnitLinks;
  readonly topicOf?: (id: string) => string | null;
  /** Sessions in each unit; a unit not listed is a single card. */
  readonly counts?: ReadonlyMap<string, number>;
  /** The visible board's width over its height, for a lattice laid out now. */
  readonly view?: number | undefined;
  /** How soon each unit wants the cells nearest its hub in a new layout, lowest first. */
  readonly priorityOf?: (id: string) => number;
}): GraphOrbitLayout {
  const live = new Set(input.ids);
  const countOf = (id: string) => input.counts?.get(id) ?? 1;
  const topicOf = input.topicOf ?? (() => null);
  const priorityOf = input.priorityOf ?? (() => 0);
  const lanesOf = (hub: string) =>
    [...(input.links.neighbours.get(hub) ?? [])].filter(
      (id) => live.has(id) && !input.pinned.has(id) && !input.links.hubs.includes(id),
    );
  const hubs = input.links.hubs.filter(
    (hub) => live.has(hub) && lanesOf(hub).length >= GRAPH_ORBIT_MIN_LANES,
  );
  if (hubs.length === 0) return GRAPH_NO_ORBITS;
  const hubSet = new Set(hubs);
  const hubsOf = (id: string) =>
    [...(input.links.neighbours.get(id) ?? [])].filter((other) => hubSet.has(other));
  const loose = input.ids.filter((id) => !hubSet.has(id) && !input.pinned.has(id));
  const isShared = (id: string) => hubsOf(id).length >= 2;
  const kept = [...input.previous].filter(
    ([id, slot]) =>
      live.has(id) && (hubSet.has(id) || !input.pinned.has(id)) && shapeView(slot.shape) !== null,
  );
  const view = shapeView(kept[0]?.[1].shape) ?? input.view ?? GRAPH_ORBIT_DEFAULT_VIEW;
  const shape = `${LATTICE_SHAPE}:${view}`;

  const occupied = new Map<string, Occupant>();
  const cells = new Map<string, LatticeCell>();
  const owners = new Map<string, string>();
  const occupy = (id: string, cell: LatticeCell, hub: string | null) => {
    occupied.set(cellKey(cell), { cell, count: countOf(id), topic: topicOf(id), hub });
    cells.set(id, cell);
    if (hub !== null) owners.set(id, hub);
  };
  const release = (id: string) => {
    const cell = cells.get(id);
    if (cell === undefined) return;
    occupied.delete(cellKey(cell));
    cells.delete(id);
  };
  const anchorPin = input.pinned.get(hubs[0]!);
  const originFor = (topOf: (row: number) => number) => {
    const cell = cells.get(hubs[0]!);
    if (anchorPin === undefined || cell === undefined) return graphSlotPosition(0);
    return {
      x: anchorPin.x - cell.column * GRAPH_LATTICE_COLUMN,
      y: anchorPin.y - topOf(cell.row),
    };
  };
  const pinOutlines = [...input.pinned]
    .filter(([id]) => id !== hubs[0])
    .map(([id, pin]) => graphUnitOutline(pin, countOf(id)));
  const forbidden = new Set<string>();
  const clearOfPins = (cell: LatticeCell, count: number) => {
    if (forbidden.has(cellKey(cell))) return false;
    const topOf = latticeRowTops(occupied.values());
    const outline = outlineIn(originFor(topOf), topOf, cell, count);
    return !pinOutlines.some((pin) => graphOutlinesClash(outline, pin));
  };
  const hubCell = (hub: string) => cells.get(hub) ?? { column: 0, row: 0 };
  const separating = (column: number) => {
    const hubColumns = hubs.flatMap((hub) => cells.get(hub)?.column ?? []);
    if (hubColumns.length < 2) return false;
    if (column <= Math.min(...hubColumns) || column >= Math.max(...hubColumns)) return false;
    return [...cells].every(([id, cell]) => cell.column !== column || isShared(id));
  };
  const place = (id: string, role: "lane" | "shared" | "extra", hub: string | null) => {
    const count = countOf(id);
    const measured = [...occupied.values()].filter(
      (occupant) => role !== "lane" || occupant.hub === hub,
    );
    const ends = hubsOf(id).map(hubCell);
    const centre =
      role === "lane"
        ? hubCell(hub!)
        : role === "shared"
          ? {
              column:
                (Math.min(...ends.map((c) => c.column)) + Math.max(...ends.map((c) => c.column))) /
                2,
              row: 0,
            }
          : {
              column: hubs.reduce((sum, other) => sum + hubCell(other).column, 0) / hubs.length,
              row: 0,
            };
    const cell = nearestFreeCell({
      occupied,
      measured,
      unit: { count, topic: topicOf(id), hub },
      centre,
      view: role === "lane" ? Math.max(view / hubs.length, 0.5) : view,
      allowed: (candidate) =>
        clearOfPins(candidate, count) && (role === "shared") === separating(candidate.column),
    });
    occupy(id, cell, hub);
  };

  const keptIds = new Set<string>();
  if (kept.length > 0) {
    for (const [id, slot] of kept) {
      const cell = { column: slot.index, row: slot.ring };
      if (occupied.has(cellKey(cell))) continue;
      occupy(id, cell, hubSet.has(id) ? id : hubSet.has(slot.hub) ? slot.hub : null);
      keptIds.add(id);
    }
    for (const hub of hubs) {
      if (cells.has(hub)) continue;
      const right = Math.max(...[...cells.values()].map((cell) => cell.column));
      occupy(hub, { column: right + 2, row: 0 }, hub);
    }
  } else {
    const topicSize = new Map<string, number>();
    for (const id of loose) {
      const topic = topicOf(id);
      if (topic !== null) topicSize.set(topic, (topicSize.get(topic) ?? 0) + 1);
    }
    const sizeOf = (id: string) => topicSize.get(topicOf(id) ?? "") ?? 1;
    const byUrgency = (a: string, b: string) =>
      priorityOf(a) - priorityOf(b) ||
      sizeOf(b) - sizeOf(a) ||
      (topicOf(a) ?? "").localeCompare(topicOf(b) ?? "") ||
      a.localeCompare(b);
    const extras = loose.filter((id) => hubsOf(id).length === 0).toSorted(byUrgency);
    const blockView = Math.max(view / hubs.length, 0.5);
    let right = 0;
    for (const [order, hub] of hubs.entries()) {
      const lanes = loose
        .filter((id) => !isShared(id) && hubsOf(id)[0] === hub)
        .toSorted(byUrgency);
      const members = hubs.length === 1 ? [...lanes, ...extras] : lanes;
      const hubUnit = { cell: { column: 0, row: 0 }, count: 1, topic: topicOf(hub), hub };
      const units = members.map(
        (id) =>
          [
            id,
            { count: countOf(id), topic: topicOf(id), hub: lanes.includes(id) ? hub : null },
          ] as const,
      );
      const total = members.length + 1;
      let best: ReturnType<typeof fillBlock> | null = null;
      for (let columns = 1; columns <= total; columns++) {
        const rows = Math.ceil(total / columns);
        if ((columns - 1) * rows >= total) continue;
        const filled = fillBlock({
          hub: hubUnit,
          members: units,
          columns,
          rows,
          view: blockView,
          toward: order === 0 && hubs.length > 1 ? "right" : "left",
        });
        if (best === null || filled.extent < best.extent - EXTENT_TIE) best = filled;
      }
      const blockCells = new Map<string, Occupant>([[hub, hubUnit], ...best!.cells]);
      const columns = [...blockCells.values()].map((occupant) => occupant.cell.column);
      const shift = order === 0 ? 0 : right + 2 - Math.min(...columns);
      for (const [id, { cell, hub: owner }] of blockCells) {
        occupy(id, { column: cell.column + shift, row: cell.row }, owner);
      }
      right = Math.max(...columns) + shift;
    }
    const others = loose.filter((id) => !cells.has(id) && !extras.includes(id));
    for (const id of others.filter(isShared).toSorted(byUrgency))
      place(id, "shared", hubsOf(id)[0]!);
    for (const id of extras.filter((id) => !cells.has(id))) place(id, "extra", null);
  }
  for (const id of loose) {
    if (cells.has(id)) continue;
    const [first] = hubsOf(id);
    if (isShared(id)) place(id, "shared", first!);
    else if (first !== undefined) place(id, "lane", first);
    else place(id, "extra", null);
  }
  for (let round = 0; round <= loose.length; round++) {
    const topOf = latticeRowTops(occupied.values());
    const origin = originFor(topOf);
    const clashing = loose.filter((id) => {
      if (keptIds.has(id)) return false;
      const outline = outlineIn(origin, topOf, cells.get(id)!, countOf(id));
      return pinOutlines.some((pin) => graphOutlinesClash(outline, pin));
    });
    if (clashing.length === 0) break;
    for (const id of clashing) {
      forbidden.add(cellKey(cells.get(id)!));
      const hub = owners.get(id) ?? null;
      release(id);
      place(id, isShared(id) ? "shared" : hub === null ? "extra" : "lane", hub);
    }
  }

  const topOf = latticeRowTops(occupied.values());
  const origin = originFor(topOf);
  const slots = new Map<string, GraphOrbitSlot>();
  const frames = new Map<string, GraphPoint>();
  const bounds: GraphRect[] = [];
  for (const [id, cell] of cells) {
    const frame = {
      x: origin.x + cell.column * GRAPH_LATTICE_COLUMN,
      y: origin.y + topOf(cell.row),
    };
    slots.set(id, { hub: owners.get(id) ?? "", ring: cell.row, index: cell.column, shape });
    const pin = input.pinned.get(id);
    frames.set(id, pin ?? frame);
    bounds.push(graphGrow(graphUnitOutline(frame, countOf(id))));
  }
  return { slots, frames, bounds };
}

/** An outline grown by the gap units keep, so a unit outside it keeps the gap to it. */
function graphGrow(rect: GraphRect): GraphRect {
  return {
    x: rect.x - GRAPH_UNIT_GAP.x,
    y: rect.y - GRAPH_UNIT_GAP.y,
    width: rect.width + 2 * GRAPH_UNIT_GAP.x,
    height: rect.height + 2 * GRAPH_UNIT_GAP.y,
  };
}

export function sameGraphOrbitSlots(a: GraphOrbitSlots, b: GraphOrbitSlots): boolean {
  if (a.size !== b.size) return false;
  for (const [id, slot] of a) {
    const other = b.get(id);
    if (
      !other ||
      other.hub !== slot.hub ||
      other.ring !== slot.ring ||
      other.index !== slot.index ||
      other.shape !== slot.shape ||
      other.x !== slot.x ||
      other.y !== slot.y
    ) {
      return false;
    }
  }
  return true;
}
