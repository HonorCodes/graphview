import { describe, expect, it } from "vite-plus/test";

import { graphStackSize, type GraphPoint } from "./GraphView.logic";
import { reconcileGraphOrbits, type GraphOrbitSlot } from "./graphOrbit.logic";
import { applyGraphBoardEdit, diffGraphBoard, type GraphBoardState } from "./graphUndo.logic";

function hubWith(lanes: number, hub = "hub", stacked = 0) {
  const ids = Array.from({ length: lanes }, (_, index) => `lane-${String(index).padStart(2, "0")}`);
  const neighbours = new Map<string, Set<string>>([[hub, new Set(ids)]]);
  for (const id of ids) neighbours.set(id, new Set([hub]));
  const counts = new Map(ids.slice(0, stacked).map((id) => [id, 9] as const));
  return { ids: [hub, ...ids], links: { neighbours, hubs: [hub] }, counts };
}

/** What a unit draws at rest: a card with the tab above it from y 6, or a collapsed stack. */
function footprint(frame: GraphPoint, count: number) {
  if (count < 2) return { x: frame.x, y: frame.y + 6, width: 272, height: 120 };
  return { x: frame.x, y: frame.y, ...graphStackSize(count) };
}

/** Pairs of units nearer than 40 pixels side to side and 36 above and below. */
function crowded(frames: ReadonlyMap<string, GraphPoint>, counts = new Map<string, number>()) {
  const list = [...frames].map(
    ([id, frame]) => [id, footprint(frame, counts.get(id) ?? 1)] as const,
  );
  const tolerance = 1e-6;
  return list.flatMap(([a, first], index) =>
    list
      .slice(index + 1)
      .filter(
        ([, second]) =>
          first.x + first.width + 40 > second.x + tolerance &&
          second.x + second.width + 40 > first.x + tolerance &&
          first.y + first.height + 36 > second.y + tolerance &&
          second.y + second.height + 36 > first.y + tolerance,
      )
      .map(([b]) => `${a}/${b}`),
  );
}

const NO_PINS = new Map<string, GraphPoint>();

/** The box every unit's footprint covers, and the share of it footprints fill. */
function coverage(frames: ReadonlyMap<string, GraphPoint>, counts = new Map<string, number>()) {
  const rects = [...frames].map(([id, frame]) => footprint(frame, counts.get(id) ?? 1));
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const width = Math.max(...rects.map((rect) => rect.x + rect.width)) - left;
  const height = Math.max(...rects.map((rect) => rect.y + rect.height)) - top;
  const filled = rects.reduce((sum, rect) => sum + rect.width * rect.height, 0);
  return { width, height, filled: filled / (width * height) };
}

/** Lattice cells, as `column:row`, read off the slots a layout gave. */
function cellsOf(slots: ReadonlyMap<string, { readonly ring: number; readonly index: number }>) {
  return new Map([...slots].map(([id, slot]) => [id, { column: slot.index, row: slot.ring }]));
}

/**
 * What a tidy block is: every cell has a neighbour beside, above or below it; of its edge rows
 * and columns at most one is less than half full; and the hub is in its middle cell, or one of
 * the two middle cells on an axis with an even count.
 */
function strays(cells: ReadonlyMap<string, { readonly column: number; readonly row: number }>) {
  const taken = new Set([...cells.values()].map((cell) => `${cell.column}:${cell.row}`));
  const problems: string[] = [];
  for (const [id, cell] of cells) {
    const beside = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dy]) => taken.has(`${cell.column + dx!}:${cell.row + dy!}`));
    if (!beside) problems.push(`${id} alone`);
  }
  const columns = [...cells.values()].map((cell) => cell.column);
  const rows = [...cells.values()].map((cell) => cell.row);
  const [left, right, top, bottom] = [
    Math.min(...columns),
    Math.max(...columns),
    Math.min(...rows),
    Math.max(...rows),
  ];
  const width = right - left + 1;
  const height = bottom - top + 1;
  const sparse = [
    rows.filter((row) => row === top).length * 2 < width,
    rows.filter((row) => row === bottom).length * 2 < width,
    columns.filter((column) => column === left).length * 2 < height,
    columns.filter((column) => column === right).length * 2 < height,
  ].filter(Boolean).length;
  if (sparse > 1) problems.push(`${sparse} edges under half full`);
  const hub = cells.get("hub");
  if (
    hub &&
    (Math.abs(hub.column - (left + right) / 2) > 0.5 ||
      Math.abs(hub.row - (top + bottom) / 2) > 0.5)
  ) {
    problems.push("hub off centre");
  }
  return problems;
}

/** Units whose frame is not where its row and column put it: rows share a top, columns a left edge. */
function misaligned(
  frames: ReadonlyMap<string, GraphPoint>,
  cells: ReadonlyMap<string, { readonly column: number; readonly row: number }>,
) {
  const hub = frames.get("hub")!;
  const tops = new Map<number, number>();
  const wrong: string[] = [];
  for (const [id, cell] of cells) {
    const frame = frames.get(id)!;
    if (frame.x !== hub.x + 342 * cell.column) wrong.push(`${id} column`);
    const top = tops.get(cell.row) ?? frame.y;
    tops.set(cell.row, top);
    if (frame.y !== top) wrong.push(`${id} row`);
  }
  return wrong;
}

/** How far each row's top is below the deepest unit of the row above it, top to bottom. */
function rowGaps(frames: ReadonlyMap<string, GraphPoint>, counts = new Map<string, number>()) {
  const bottoms = new Map<number, number>();
  for (const [id, frame] of frames) {
    const rect = footprint(frame, counts.get(id) ?? 1);
    bottoms.set(frame.y, Math.max(bottoms.get(frame.y) ?? rect.y, rect.y + rect.height));
  }
  const rows = [...bottoms].toSorted((a, b) => a[0] - b[0]);
  return rows.slice(1).map(([top], index) => top - rows[index]![1]);
}

describe("reconcileGraphOrbits", () => {
  it.each([
    [5, 0],
    [8, 0],
    [10, 0],
    [13, 0],
    [20, 0],
    [30, 0],
    [5, 2],
    [8, 3],
    [10, 1],
    [13, 3],
    [20, 6],
    [30, 30],
  ])(
    "lays %i lanes, %i of them stacks, on aligned rows and columns round the hub",
    (lanes, stacked) => {
      const board = hubWith(lanes, "hub", stacked);
      const orbit = reconcileGraphOrbits({
        previous: new Map(),
        ids: board.ids,
        pinned: NO_PINS,
        links: board.links,
        counts: board.counts,
      });
      expect(orbit.frames.size).toBe(lanes + 1);
      expect(orbit.frames.get("hub")).toEqual({ x: -136, y: -66 });
      expect(crowded(orbit.frames, board.counts)).toEqual([]);
      const cells = cellsOf(orbit.slots);
      expect(misaligned(orbit.frames, cells)).toEqual([]);
      expect(strays(cells)).toEqual([]);
      for (const gap of rowGaps(orbit.frames, board.counts)) expect(gap).toBe(36);
    },
  );

  it("puts rows of single cards 162 apart and columns 342 apart", () => {
    const board = hubWith(8);
    const orbit = reconcileGraphOrbits({
      previous: new Map(),
      ids: board.ids,
      pinned: NO_PINS,
      links: board.links,
    });
    const places = [...orbit.frames.values()].map((frame) => `${frame.x},${frame.y}`).toSorted();
    expect(places).toEqual(
      [
        "-478,-228",
        "-478,-66",
        "-478,96",
        "-136,-228",
        "-136,-66",
        "-136,96",
        "206,-228",
        "206,-66",
        "206,96",
      ].toSorted(),
    );
  });

  it("fills the view's shape: a wide view makes a wide block, a tall view a tall one", () => {
    const board = hubWith(14);
    const box = (view: number) =>
      coverage(
        reconcileGraphOrbits({
          previous: new Map(),
          ids: board.ids,
          pinned: NO_PINS,
          links: board.links,
          view,
        }).frames,
      );
    const wide = box(2.5);
    const tall = box(0.8);
    expect(wide.width / wide.height).toBeGreaterThan(2);
    expect(tall.width / tall.height).toBeLessThan(1.3);
    expect(tall.width / tall.height).toBeLessThan(wide.width / wide.height / 1.5);
  });

  it("completes the block with units linked to no hub, after every lane", () => {
    const board = hubWith(9);
    const orbit = reconcileGraphOrbits({
      previous: new Map(),
      ids: [...board.ids, "quiet"],
      pinned: NO_PINS,
      links: board.links,
    });
    expect(orbit.frames.has("quiet")).toBe(true);
    const cells = cellsOf(orbit.slots);
    expect(strays(cells)).toEqual([]);
    const lanes = new Map([...cells].filter(([id]) => id !== "quiet"));
    expect(strays(lanes)).toEqual([]);
  });

  it("moves no unit as lanes join one by one up to thirty, or when one leaves", () => {
    const five = hubWith(5);
    let previous = reconcileGraphOrbits({
      previous: new Map(),
      ids: five.ids,
      pinned: NO_PINS,
      links: five.links,
    });
    for (let lanes = 6; lanes <= 30; lanes++) {
      const board = hubWith(lanes);
      const next = reconcileGraphOrbits({
        previous: previous.slots,
        ids: board.ids,
        pinned: NO_PINS,
        links: board.links,
      });
      for (const [id, frame] of previous.frames) expect(next.frames.get(id)).toEqual(frame);
      expect(crowded(next.frames)).toEqual([]);
      expect(misaligned(next.frames, cellsOf(next.slots))).toEqual([]);
      previous = next;
    }
    const thirty = hubWith(30);
    const left = reconcileGraphOrbits({
      previous: previous.slots,
      ids: thirty.ids.filter((id) => id !== "lane-07"),
      pinned: NO_PINS,
      links: thirty.links,
    });
    expect(left.frames.has("lane-07")).toBe(false);
    for (const [id, frame] of left.frames) expect(frame).toEqual(previous.frames.get(id));
  });

  it("moves only the rows beyond a row that gains a stack, outward, along one axis", () => {
    const board = hubWith(13);
    const before = reconcileGraphOrbits({
      previous: new Map(),
      ids: board.ids,
      pinned: NO_PINS,
      links: board.links,
    });
    const cells = cellsOf(before.slots);
    const below = [...cells].find(([id, cell]) => id !== "hub" && cell.row === 1)![0];
    const above = [...cells].find(([id, cell]) => id !== "hub" && cell.row === -1)![0];
    const grown = (id: string) =>
      reconcileGraphOrbits({
        previous: before.slots,
        ids: board.ids,
        pinned: NO_PINS,
        links: board.links,
        counts: new Map([[id, 2]]),
      });
    const downward = grown(below);
    const upward = grown(above);
    for (const [id, cell] of cells) {
      const was = before.frames.get(id)!;
      const shiftDown = cell.row > 1 ? 78 : 0;
      expect(downward.frames.get(id), id).toEqual({ x: was.x, y: was.y + shiftDown });
      const shiftUp = cell.row <= -1 ? -78 : 0;
      expect(upward.frames.get(id), id).toEqual({ x: was.x, y: was.y + shiftUp });
    }
    expect(crowded(downward.frames, new Map([[below, 2]]))).toEqual([]);
    expect(crowded(upward.frames, new Map([[above, 2]]))).toEqual([]);
  });

  it("puts lanes that need the user or are working beside the hub when it lays out", () => {
    const board = hubWith(13);
    const urgent = new Set(["lane-09", "lane-10", "lane-11", "lane-12"]);
    const orbit = reconcileGraphOrbits({
      previous: new Map(),
      ids: board.ids,
      pinned: NO_PINS,
      links: board.links,
      priorityOf: (id) => (urgent.has(id) ? 0 : 1),
    });
    for (const id of urgent) {
      const slot = orbit.slots.get(id)!;
      expect(Math.max(Math.abs(slot.index), Math.abs(slot.ring)), id).toBe(1);
    }
  });

  it("puts a topic's lanes side by side", () => {
    const board = hubWith(8);
    const topicOf = (id: string) => (id === "lane-02" || id === "lane-07" ? "netcode" : null);
    const orbit = reconcileGraphOrbits({
      previous: new Map(),
      ids: board.ids,
      pinned: NO_PINS,
      links: board.links,
      topicOf,
    });
    const a = orbit.slots.get("lane-02")!;
    const b = orbit.slots.get("lane-07")!;
    expect(Math.abs(a.index - b.index) + Math.abs(a.ring - b.ring)).toBe(1);
  });

  it("stands two hubs' blocks one empty column apart, a unit linked to both in it", () => {
    const a = hubWith(6, "a");
    const b = hubWith(6, "b");
    const neighbours = new Map<string, Set<string>>([
      ["a", new Set([...a.links.neighbours.get("a")!, "shared"])],
      ["b", new Set([...[...b.links.neighbours.get("b")!].map((id) => `b-${id}`), "shared"])],
      ["shared", new Set(["a", "b"])],
    ]);
    for (const id of a.ids.slice(1)) neighbours.set(id, new Set(["a"]));
    for (const id of b.ids.slice(1)) neighbours.set(`b-${id}`, new Set(["b"]));
    const ids = ["a", "b", "shared", ...a.ids.slice(1), ...b.ids.slice(1).map((id) => `b-${id}`)];
    const orbit = reconcileGraphOrbits({
      previous: new Map(),
      ids,
      pinned: NO_PINS,
      links: { neighbours, hubs: ["a", "b"] },
    });
    expect(orbit.frames.size).toBe(ids.length);
    expect(crowded(orbit.frames)).toEqual([]);
    const column = (id: string) => orbit.slots.get(id)!.index;
    const aColumns = ["a", ...a.ids.slice(1)].map(column);
    const bColumns = ["b", ...b.ids.slice(1).map((id) => `b-${id}`)].map(column);
    expect(column("shared")).toBe(Math.max(...aColumns) + 1);
    expect(Math.min(...bColumns)).toBe(column("shared") + 1);
    expect(orbit.slots.get("lane-00")?.hub).toBe("a");
  });

  it("leaves pins where they are and keeps every cell clear of them", () => {
    const board = hubWith(8);
    const free = reconcileGraphOrbits({
      previous: new Map(),
      ids: board.ids,
      pinned: NO_PINS,
      links: board.links,
    });
    const pin = free.frames.get("lane-03")!;
    const pinned = new Map([
      ["lane-03", pin],
      ["lane-05", { x: 250, y: -60 }],
    ]);
    const orbit = reconcileGraphOrbits({
      previous: free.slots,
      ids: board.ids,
      pinned,
      links: board.links,
    });
    expect(orbit.frames.has("lane-03")).toBe(false);
    expect(orbit.frames.has("lane-05")).toBe(false);
    expect(crowded(new Map([...orbit.frames, ...pinned]))).toEqual([]);
  });

  it("gathers nothing without a hub, and a chain's two ends round its middle", () => {
    expect(
      reconcileGraphOrbits({
        previous: new Map(),
        ids: ["a", "b", "c"],
        pinned: NO_PINS,
        links: { neighbours: new Map(), hubs: [] },
      }).frames.size,
    ).toBe(0);
    const chain = new Map([
      ["a", new Set(["b"])],
      ["b", new Set(["a", "c"])],
      ["c", new Set(["b"])],
    ]);
    expect(
      [
        ...reconcileGraphOrbits({
          previous: new Map(),
          ids: ["a", "b", "c"],
          pinned: NO_PINS,
          links: { neighbours: chain, hubs: ["b"] },
        }).frames.keys(),
      ].toSorted(),
    ).toEqual(["a", "b", "c"]);
  });

  it("puts a board back exactly where it was when a tidy is undone, and the tidy on redo", () => {
    const board = hubWith(12, "hub", 3);
    const layout = (previous: ReadonlyMap<string, GraphOrbitSlot>, view?: number) =>
      reconcileGraphOrbits({
        previous,
        ids: board.ids,
        pinned: NO_PINS,
        links: board.links,
        counts: board.counts,
        view,
      });
    const first = layout(new Map(), 1);
    const tidied = layout(new Map(), 2);
    const state = (slots: ReadonlyMap<string, GraphOrbitSlot>): GraphBoardState => ({
      groups: { groups: {}, members: {} },
      pins: {},
      slots: {},
      orbits: Object.fromEntries(slots),
      arrangement: { slotGeometry: "lattice" },
    });
    const edit = diffGraphBoard(state(first.slots), state(tidied.slots))!;
    const undone = applyGraphBoardEdit(state(tidied.slots), edit, "undo");
    const back = layout(new Map(Object.entries(undone.orbits)));
    expect(back.frames).toEqual(first.frames);
    const redone = applyGraphBoardEdit(undone, edit, "redo");
    expect(layout(new Map(Object.entries(redone.orbits))).frames).toEqual(tidied.frames);
  });
});
