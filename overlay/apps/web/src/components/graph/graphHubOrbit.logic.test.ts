import { describe, expect, it } from "vite-plus/test";

import {
  graphCardPositions,
  graphHubLayoutChanged,
  graphHubLayoutInEffect,
  graphLayoutCrossings,
  graphLayoutGeometry,
  graphStackSize,
  graphUnitPairKey,
  reconcileGraphSlots,
  repackGraphSlots,
  tidyGraphSlots,
  type GraphPoint,
} from "./GraphView.logic";
import {
  graphOrbitLanes,
  graphOrbitRepackDue,
  graphOrbitsSettle,
  reconcileGraphHubOrbits,
  reconcileSavedGraphOrbits,
} from "./graphHubOrbit.logic";
import { reconcileGraphOrbits, type GraphOrbitSlot } from "./graphOrbit.logic";
import { reconcileGraphOrbitRings } from "./graphOrbitRings.logic";
import { applyGraphBoardEdit, diffGraphBoard, type GraphBoardState } from "./graphUndo.logic";

function hubWith(lanes: number, hub = "hub", stacked = 0) {
  const ids = Array.from({ length: lanes }, (_, index) => `lane-${String(index).padStart(2, "0")}`);
  const neighbours = new Map<string, Set<string>>([[hub, new Set(ids)]]);
  for (const id of ids) neighbours.set(id, new Set([hub]));
  const counts = new Map<string, number>(ids.slice(0, stacked).map((id) => [id, 9] as const));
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

function hubCrossings(
  frames: ReadonlyMap<string, GraphPoint>,
  neighbours: ReadonlyMap<string, ReadonlySet<string>>,
  hubs: readonly string[],
  counts = new Map<string, number>(),
) {
  const hubEdges = new Map<string, Set<string>>();
  const bends = new Map<string, number>();
  for (const hub of hubs) {
    for (const other of neighbours.get(hub) ?? []) {
      hubEdges.set(hub, new Set([...(hubEdges.get(hub) ?? []), other]));
      hubEdges.set(other, new Set([...(hubEdges.get(other) ?? []), hub]));
      bends.set(graphUnitPairKey(hub, other), 0);
    }
  }
  return graphLayoutCrossings({ frames, neighbours: hubEdges, bends, counts });
}

/** The lanes in clockwise order round the hub, from straight up. */
function clockwise(frames: ReadonlyMap<string, GraphPoint>, hub = "hub") {
  const centre = frames.get(hub)!;
  return [...frames]
    .filter(([id]) => id !== hub)
    .map(([id, frame]) => {
      const turn = Math.atan2(frame.x - centre.x, -(frame.y - centre.y));
      return [id, (turn + 2 * Math.PI) % (2 * Math.PI)] as const;
    })
    .toSorted((a, b) => a[1] - b[1])
    .map(([id]) => id);
}

const NO_PINS = new Map<string, GraphPoint>();

const HUB30_LANE_LINKS = [
  [0, 9],
  [3, 17],
  [11, 12],
  [20, 28],
  [6, 24],
] as const;

/**
 * The demo's conductor with `sessions` lanes spread over fourteen topics, a topic of two or more
 * sessions one stack, and the stacks of the sessions in `laneLinks` linked to each other.
 */
function demoHub(sessions: number, laneLinks: readonly (readonly [number, number])[]) {
  const topicOf = (session: number) => Math.floor((session * 14) / sessions);
  const sizes = new Map<number, number>();
  for (let session = 0; session < sessions; session++) {
    sizes.set(topicOf(session), (sizes.get(topicOf(session)) ?? 0) + 1);
  }
  const unitOf = (session: number) =>
    sizes.get(topicOf(session))! >= 2 ? `stack-${topicOf(session)}` : `lane-${session}`;
  const ids = ["hub"];
  const neighbours = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (a === b) return;
    neighbours.set(a, new Set([...(neighbours.get(a) ?? []), b]));
    neighbours.set(b, new Set([...(neighbours.get(b) ?? []), a]));
  };
  for (let session = 0; session < sessions; session++) {
    if (!ids.includes(unitOf(session))) ids.push(unitOf(session));
    link("hub", unitOf(session));
  }
  for (const [a, b] of laneLinks) link(unitOf(a), unitOf(b));
  const counts = new Map(
    [...sizes].flatMap(([topic, size]) => (size >= 2 ? [[`stack-${topic}`, size] as const] : [])),
  );
  return { ids, links: { neighbours, hubs: ["hub"] }, counts };
}

/** Two hubs of six lanes each, and one lane linked to both. */
function twoHubs() {
  const first = hubWith(6, "hub");
  const second = hubWith(6, "other");
  const ids = [...first.ids, ...second.ids.map((id) => (id === "other" ? id : `${id}-b`))];
  const neighbours = new Map<string, Set<string>>();
  for (const [hub, lanes] of [
    ["hub", first.ids.slice(1)],
    ["other", second.ids.slice(1).map((id) => `${id}-b`)],
  ] as const) {
    neighbours.set(hub, new Set(lanes));
    for (const lane of lanes) neighbours.set(lane, new Set([hub]));
  }
  ids.push("both");
  neighbours.set("both", new Set(["hub", "other"]));
  neighbours.get("hub")!.add("both");
  neighbours.get("other")!.add("both");
  return { ids, links: { neighbours, hubs: ["hub", "other"] }, counts: new Map<string, number>() };
}

function orbitOf(
  board: ReturnType<typeof hubWith>,
  previous: ReadonlyMap<string, GraphOrbitSlot> = new Map(),
  extra: Partial<Parameters<typeof reconcileGraphHubOrbits>[0]> = {},
) {
  return reconcileGraphHubOrbits({
    previous,
    ids: board.ids,
    pinned: NO_PINS,
    links: board.links,
    counts: board.counts,
    ...extra,
  });
}

describe("reconcileGraphHubOrbits", () => {
  it.each([5, 8, 10, 13, 20, 30])(
    "rings one hub's %i lanes round it a gap apart, no spoke under a card",
    (lanes) => {
      const board = hubWith(lanes);
      const orbit = orbitOf(board);
      expect(orbit.frames.size).toBe(lanes + 1);
      expect(crowded(orbit.frames)).toEqual([]);
      expect(hubCrossings(orbit.frames, board.links.neighbours, ["hub"])).toBe(0);
      expect(orbit.frames.get("hub")).toEqual({ x: -136, y: -66 });
    },
  );

  it.each([
    [5, 2],
    [8, 3],
    [10, 3],
    [13, 4],
    [20, 6],
    [30, 12],
  ])("keeps %i lanes with %i stacks of nine apart and clear of spokes", (lanes, stacked) => {
    const board = hubWith(lanes, "hub", stacked);
    const orbit = orbitOf(board);
    expect(orbit.frames.size).toBe(lanes + 1);
    expect(crowded(orbit.frames, board.counts)).toEqual([]);
    expect(hubCrossings(orbit.frames, board.links.neighbours, ["hub"], board.counts)).toBe(0);
  });

  it("rings up to twelve lanes in one ring of as many slots, and more in several rings", () => {
    const shapeOf = (lanes: number) =>
      new Set([...orbitOf(hubWith(lanes)).slots.values()].map((slot) => slot.shape));
    expect([3, 4, 5, 6, 7, 8].map((lanes) => [...shapeOf(lanes)])).toEqual([
      ["3:0"],
      ["4:0"],
      ["5:0"],
      ["6:0"],
      ["7:0"],
      ["8:0"],
    ]);
    expect([...shapeOf(9)]).toEqual(["9:0"]);
    expect([...shapeOf(11)]).toEqual(["11:0"]);
    expect([...shapeOf(12)]).toEqual(["12:0"]);
    expect([...shapeOf(13)]).toEqual(["14:1.3:0"]);
    const sixty = hubWith(60);
    const orbit = orbitOf(sixty);
    expect(orbit.frames.size).toBe(61);
    expect(Math.max(...[...orbit.slots.values()].map((slot) => slot.ring))).toBeGreaterThanOrEqual(
      3,
    );
    expect(crowded(orbit.frames)).toEqual([]);
    expect(hubCrossings(orbit.frames, sixty.links.neighbours, ["hub"])).toBe(0);
  });

  it("moves no lane when one leaves, and puts it back where it was when it returns", () => {
    const seven = hubWith(7);
    const first = orbitOf(seven);
    const left = orbitOf(
      { ...seven, ids: seven.ids.filter((id) => id !== "lane-03") },
      first.slots,
    );
    expect(left.slots.has("lane-03")).toBe(false);
    for (const [id, frame] of left.frames) expect(frame).toEqual(first.frames.get(id));
    const back = orbitOf(seven, left.slots);
    expect(back.slots).toEqual(first.slots);
    expect(back.frames).toEqual(first.frames);
  });

  it("keeps the lanes' order round the hub when they outgrow the orbit's shape", () => {
    const first = orbitOf(hubWith(6));
    const grown = orbitOf(hubWith(7), first.slots);
    expect(grown.frames.size).toBe(8);
    expect(crowded(grown.frames)).toEqual([]);
    const order = clockwise(grown.frames).filter((id) => id !== "lane-06");
    const before = clockwise(first.frames);
    const rotation = order.indexOf(before[0]!);
    expect([...order.slice(rotation), ...order.slice(0, rotation)]).toEqual(before);
  });

  it("puts lanes that need the user or are working on the first ring when it lays out", () => {
    const board = hubWith(24);
    const urgent = new Set(["lane-21", "lane-22", "lane-23"]);
    const orbit = orbitOf(board, new Map(), {
      priorityOf: (id) => (urgent.has(id) ? 0 : 1),
    });
    for (const id of urgent) expect(orbit.slots.get(id)!.ring).toBe(0);
    expect(orbit.slots.get("lane-00")!.ring).toBe(0);
    expect(orbit.slots.get("lane-20")!.ring).toBeGreaterThan(0);
  });

  it("puts a new lane beside the lanes of its topic", () => {
    const topics: Record<string, string> = {
      "lane-00": "audio",
      "lane-01": "netcode",
      "lane-02": "netcode",
      "lane-03": "netcode",
      "lane-04": "audio",
    };
    const topicOf = (id: string) => topics[id] ?? null;
    const first = orbitOf(hubWith(4), new Map(), { topicOf });
    const joined = orbitOf(hubWith(5), first.slots, { topicOf });
    const order = clockwise(joined.frames);
    const at = order.indexOf("lane-04");
    expect([order.at(at - 1), order[(at + 1) % order.length]]).toContain("lane-00");
  });

  it("sits a unit linked to two hubs between their orbits", () => {
    const a = hubWith(5, "a");
    const b = hubWith(5, "b");
    const neighbours = new Map<string, Set<string>>([
      ["a", new Set([...a.links.neighbours.get("a")!, "shared"])],
      ["b", new Set([...[...b.links.neighbours.get("b")!].map((id) => `b-${id}`), "shared"])],
      ["shared", new Set(["a", "b"])],
    ]);
    for (const id of a.ids.slice(1)) neighbours.set(id, new Set(["a"]));
    for (const id of b.ids.slice(1)) neighbours.set(`b-${id}`, new Set(["b"]));
    const ids = ["a", "b", "shared", ...a.ids.slice(1), ...b.ids.slice(1).map((id) => `b-${id}`)];
    const orbit = reconcileGraphHubOrbits({
      previous: new Map(),
      ids,
      pinned: NO_PINS,
      links: { neighbours, hubs: ["a", "b"] },
    });
    expect(orbit.frames.size).toBe(ids.length);
    expect(crowded(orbit.frames)).toEqual([]);
    const x = (id: string) => orbit.frames.get(id)!.x;
    expect(x("shared")).toBeGreaterThan(x("a"));
    expect(x("shared")).toBeLessThan(x("b"));
    expect(hubCrossings(orbit.frames, neighbours, ["a", "b"])).toBe(0);
  });

  it("leaves pinned units where they are and keeps every slot off them", () => {
    const board = hubWith(8);
    const pin = orbitOf(board).frames.get("lane-03")!;
    const orbit = orbitOf(board, new Map(), { pinned: new Map([["lane-03", pin]]) });
    expect(orbit.frames.has("lane-03")).toBe(false);
    expect(orbit.slots.has("lane-03")).toBe(false);
    expect(crowded(new Map([...orbit.frames, ["lane-03", pin]]))).toEqual([]);
  });

  it("arranges a hub's two free lanes round it when six of its eight are pinned", () => {
    const board = hubWith(8);
    const fresh = orbitOf(board);
    const held = ["lane-00", "lane-01", "lane-02", "lane-03", "lane-04", "lane-05"];
    const pinned = new Map(held.map((id) => [id, fresh.frames.get(id)!] as const));
    const orbit = orbitOf(board, new Map(), { pinned });
    expect([...orbit.slots].map(([id, slot]) => [id, slot.hub])).toEqual([
      ["lane-06", "hub"],
      ["lane-07", "hub"],
    ]);
    expect(orbit.frames.get("hub")).toEqual(fresh.frames.get("hub"));
    const all = new Map([...orbit.frames, ...pinned]);
    expect(crowded(all)).toEqual([]);
    expect(hubCrossings(all, board.links.neighbours, ["hub"])).toBe(0);
  });

  it("arranges one or two free lanes round each of two hubs, the held lanes kept clear", () => {
    const board = twoHubs();
    const fresh = reconcileGraphHubOrbits({ previous: new Map(), ...board, pinned: NO_PINS });
    const free = new Set(["lane-00", "lane-00-b", "lane-01-b"]);
    const pinned = new Map(
      [...fresh.frames].filter(([id]) => id.startsWith("lane-") && !free.has(id)),
    );
    const orbit = reconcileGraphHubOrbits({ previous: new Map(), ...board, pinned });
    expect(
      [...orbit.slots]
        .filter(([id]) => id.startsWith("lane-"))
        .map(([id, slot]) => [id, slot.hub])
        .toSorted(),
    ).toEqual([
      ["lane-00", "hub"],
      ["lane-00-b", "other"],
      ["lane-01-b", "other"],
    ]);
    expect(crowded(new Map([...orbit.frames, ...pinned]))).toEqual([]);
  });

  it("orbits nothing without a hub, and a chain's two ends round its middle", () => {
    const none = { neighbours: new Map<string, Set<string>>(), hubs: [] };
    const chain = new Map([
      ["a", new Set(["b"])],
      ["b", new Set(["a", "c"])],
      ["c", new Set(["b"])],
    ]);
    const board = { previous: new Map(), ids: ["a", "b", "c"], pinned: NO_PINS };
    expect(reconcileGraphHubOrbits({ ...board, links: none }).frames.size).toBe(0);
    const orbit = reconcileGraphHubOrbits({ ...board, links: { neighbours: chain, hubs: ["b"] } });
    expect([...orbit.slots].map(([id, slot]) => [id, slot.hub]).toSorted()).toEqual([
      ["a", "b"],
      ["c", "b"],
    ]);
  });

  it("packs the grid's other units round the orbit, a gap apart and off its spokes", () => {
    const board = hubWith(13);
    const loose = ["x", "y", "z"];
    const orbit = reconcileGraphHubOrbits({
      previous: new Map(),
      ids: [...board.ids, ...loose],
      pinned: NO_PINS,
      links: board.links,
    });
    const grid = reconcileGraphSlots({
      previous: new Map(),
      ids: loose,
      pinned: orbit.frames,
      avoid: orbit.bounds,
      geometry: "compact",
    });
    const frames = new Map([
      ...orbit.frames,
      ...graphCardPositions({ ids: loose, slots: grid, pinned: NO_PINS, geometry: "compact" }),
    ]);
    expect(crowded(frames)).toEqual([]);
    expect(hubCrossings(frames, board.links.neighbours, ["hub"])).toBe(0);
    const reach = Math.max(
      ...[...orbit.frames.values()].map((frame) => Math.hypot(frame.x + 136, frame.y + 66)),
    );
    for (const id of loose) {
      const frame = frames.get(id)!;
      expect(Math.hypot(frame.x + 136, frame.y + 66)).toBeLessThan(reach + 2 * 312);
    }
  });

  it("puts a board back exactly where it was when a tidy is undone, and the tidy on redo", () => {
    const board = hubWith(12, "hub", 3);
    const first = orbitOf(board);
    const tidied = orbitOf(board, new Map(), {
      priorityOf: (id) => (id === "lane-11" ? 0 : 1),
    });
    expect(tidied.frames).not.toEqual(first.frames);
    const state = (slots: ReadonlyMap<string, GraphOrbitSlot>): GraphBoardState => ({
      groups: { groups: {}, members: {} },
      pins: {},
      slots: {},
      orbits: Object.fromEntries(slots),
      arrangement: { slotGeometry: "compact", hubLayout: "orbit" },
    });
    const edit = diffGraphBoard(state(first.slots), state(tidied.slots))!;
    const undone = applyGraphBoardEdit(state(tidied.slots), edit, "undo");
    expect(orbitOf(board, new Map(Object.entries(undone.orbits))).frames).toEqual(first.frames);
    const redone = applyGraphBoardEdit(undone, edit, "redo");
    expect(orbitOf(board, new Map(Object.entries(redone.orbits))).frames).toEqual(tidied.frames);
  });
});

describe("reconcileSavedGraphOrbits", () => {
  const board = hubWith(10, "hub", 2);
  const input = (previous: ReadonlyMap<string, GraphOrbitSlot>) => ({
    previous,
    ids: board.ids,
    pinned: NO_PINS,
    links: board.links,
    counts: board.counts,
  });

  it("loads a board saved on the lattice or in a settled orbit exactly where it was", () => {
    const lattice = reconcileGraphOrbits(input(new Map()));
    const orbit = reconcileGraphHubOrbits(input(new Map()));
    expect(orbit.frames).not.toEqual(lattice.frames);
    expect(reconcileSavedGraphOrbits("lattice", input(lattice.slots)).frames).toEqual(
      lattice.frames,
    );
    expect(reconcileSavedGraphOrbits("compact", input(orbit.slots)).frames).toEqual(orbit.frames);
  });

  it.each([
    ["twenty sessions in fourteen topics", demoHub(20, [])],
    ["thirty sessions in fourteen topics, some stacks linked", demoHub(30, HUB30_LANE_LINKS)],
    ["sixty lanes, eight of them stacks", hubWith(60, "hub", 8)],
    ["two hubs of six lanes", twoHubs()],
  ] as const)("lays a board of %s in rings, and loads it where it was", (_, big) => {
    for (const view of [1.34, 1.6]) {
      const input = {
        previous: new Map(),
        ids: big.ids,
        pinned: NO_PINS,
        links: big.links,
        counts: big.counts,
        topicOf: (id: string) => (id.startsWith("stack-") ? id : null),
        view,
      };
      const rings = reconcileGraphOrbitRings(input);
      expect(reconcileGraphHubOrbits(input)).toEqual(rings);
      expect(reconcileSavedGraphOrbits("compact", { ...input, previous: rings.slots })).toEqual(
        rings,
      );
    }
  });

  it("lays out nothing for a board with no saved orbit", () => {
    expect(reconcileSavedGraphOrbits("compact", input(new Map())).frames.size).toBe(0);
  });
});

describe("hub layout options", () => {
  it("reads no choice as Orbit and keeps Grid, Orbit and Lattice as chosen", () => {
    expect(graphHubLayoutInEffect(null)).toBe("orbit");
    expect(graphHubLayoutInEffect("grid")).toBe("grid");
    expect(graphHubLayoutInEffect("orbit")).toBe("orbit");
    expect(graphHubLayoutInEffect("lattice")).toBe("lattice");
  });

  it("lays Orbit out on compact cells, and Lattice and Grid on the lattice", () => {
    expect(graphLayoutGeometry("orbit")).toBe("compact");
    expect(graphLayoutGeometry("lattice")).toBe("lattice");
    expect(graphLayoutGeometry("grid")).toBe("lattice");
  });

  it("lays a board out again only for a choice other than the layout it was saved with", () => {
    expect(graphHubLayoutChanged("orbit", null)).toBe(false);
    expect(graphHubLayoutChanged(undefined, null)).toBe(false);
    expect(graphHubLayoutChanged("orbit", "orbit")).toBe(false);
    expect(graphHubLayoutChanged(undefined, "grid")).toBe(false);
    expect(graphHubLayoutChanged("orbit", "lattice")).toBe(true);
    expect(graphHubLayoutChanged("lattice", "orbit")).toBe(true);
    expect(graphHubLayoutChanged(undefined, "orbit")).toBe(true);
  });
});

/** A hub with `lanes` linked units, `stacks` of them stacks of nine spread among the singles. */
function mixed(lanes: number, stacks: number) {
  const board = hubWith(lanes);
  const counts = new Map(
    Array.from(
      { length: stacks },
      (_, order) =>
        [`lane-${String(Math.floor((order * lanes) / stacks)).padStart(2, "0")}`, 9] as const,
    ),
  );
  return { ...board, counts };
}

/**
 * How tight an orbit sits: each first-ring lane's edge-to-edge distance to the hub, its slack past
 * the gap it must keep (the larger of its horizontal distance less 40 and its vertical distance
 * less 36, so a lane at the minimum has none), and how far the hub's middle is from the middle of
 * its lanes' middles.
 */
function tightness(
  frames: ReadonlyMap<string, GraphPoint>,
  counts: ReadonlyMap<string, number>,
  firstRing: readonly string[],
) {
  const hub = footprint(frames.get("hub")!, 1);
  const lanes = [...frames].filter(([id]) => id.startsWith("lane-"));
  const middle = (rect: { x: number; y: number; width: number; height: number }) => ({
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  });
  const apart = firstRing.map((id) => {
    const lane = footprint(frames.get(id)!, counts.get(id) ?? 1);
    const dx = Math.max(0, lane.x - (hub.x + hub.width), hub.x - (lane.x + lane.width));
    const dy = Math.max(0, lane.y - (hub.y + hub.height), hub.y - (lane.y + lane.height));
    return { gap: Math.hypot(dx, dy), slack: Math.max(dx - 40, dy - 36) };
  });
  const middles = lanes.map(([id, frame]) => middle(footprint(frame, counts.get(id) ?? 1)));
  const centre = middle(hub);
  return {
    gaps: apart.map((lane) => lane.gap),
    slacks: apart.map((lane) => lane.slack),
    offset: Math.hypot(
      middles.reduce((sum, point) => sum + point.x, 0) / middles.length - centre.x,
      middles.reduce((sum, point) => sum + point.y, 0) / middles.length - centre.y,
    ),
  };
}

/** The width and height an orbit's single cards cover. */
function extent(orbit: { readonly frames: ReadonlyMap<string, GraphPoint> }) {
  const rects = [...orbit.frames.values()].map((frame) => footprint(frame, 1));
  return {
    width:
      Math.max(...rects.map((rect) => rect.x + rect.width)) -
      Math.min(...rects.map((rect) => rect.x)),
    height:
      Math.max(...rects.map((rect) => rect.y + rect.height)) -
      Math.min(...rects.map((rect) => rect.y)),
  };
}

function expectTight(
  orbit: ReturnType<typeof reconcileGraphHubOrbits>,
  board: ReturnType<typeof mixed>,
) {
  const firstRing = [...orbit.slots].filter(([, slot]) => slot.ring === 0).map(([id]) => id);
  const { gaps, slacks, offset } = tightness(orbit.frames, board.counts, firstRing);
  expect(Math.max(...gaps)).toBeLessThanOrEqual(120);
  expect(Math.max(...gaps)).toBeLessThanOrEqual(2 * Math.min(...gaps));
  expect(Math.min(...slacks)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...slacks) - Math.min(...slacks)).toBeLessThanOrEqual(40);
  expect(offset).toBeLessThanOrEqual(60);
  expect(crowded(orbit.frames, board.counts)).toEqual([]);
  expect(hubCrossings(orbit.frames, board.links.neighbours, ["hub"], board.counts)).toBe(0);
}

describe("tight orbits", () => {
  const mixes = [
    [6, 0],
    [6, 2],
    [6, 6],
    [7, 2],
    [8, 3],
    [4, 3],
  ] as const;
  const views = [
    [1440, 960],
    [2000, 1284],
  ] as const;

  it.each(
    mixes.flatMap(([lanes, stacks]) =>
      views.map(([width, height]) => [lanes, stacks, width, height] as const),
    ),
  )(
    "settles %i lanes with %i stacks close round the hub in a %ix%i view",
    (lanes, stacks, width, height) => {
      const board = mixed(lanes, stacks);
      const loose = ["x", "y"];
      const orbit = orbitOf({ ...board, ids: [...board.ids, ...loose] }, new Map(), {
        view: width / height,
      });
      expectTight(orbit, board);
      const grid = reconcileGraphSlots({
        previous: new Map(),
        ids: loose,
        pinned: orbit.frames,
        avoid: orbit.bounds,
        geometry: "compact",
        counts: board.counts,
      });
      const frames = new Map([
        ...orbit.frames,
        ...graphCardPositions({
          ids: loose,
          slots: grid,
          pinned: NO_PINS,
          geometry: "compact",
          counts: board.counts,
        }),
      ]);
      expect(crowded(frames, board.counts)).toEqual([]);
    },
  );

  it("moves nothing as seven of thirteen lanes leave, then re-packs the six round the hub in their order", () => {
    const board = mixed(13, 2);
    const view = 2000 / 1284;
    const first = orbitOf(board, new Map(), { view });
    const gone = new Set([
      "lane-01",
      "lane-02",
      "lane-03",
      "lane-04",
      "lane-05",
      "lane-07",
      "lane-08",
    ]);
    const left = { ...board, ids: board.ids.filter((id) => !gone.has(id)) };
    const kept = orbitOf(left, first.slots, { view });
    for (const [id, frame] of kept.frames) expect(frame).toEqual(first.frames.get(id));
    const settle = { ids: left.ids, pinned: NO_PINS, links: left.links, previous: kept.slots };
    expect(graphOrbitRepackDue(settle)).toBe(true);
    const repacked = orbitOf(left, kept.slots, {
      view,
      repack: true,
      relax: true,
      shown: kept.frames,
    });
    expect(new Set([...repacked.slots.values()].map((slot) => slot.shape))).toEqual(
      new Set(["6:2"]),
    );
    expectTight(repacked, left);
    const before = clockwise(kept.frames);
    const after = clockwise(repacked.frames);
    const rotation = after.indexOf(before[0]!);
    expect([...after.slice(rotation), ...after.slice(0, rotation)]).toEqual(before);
    expect(graphOrbitRepackDue({ ...settle, previous: repacked.slots })).toBe(false);
  });

  it("re-packs thirty lanes, ten gone, as a fresh tidy lays out the twenty left", () => {
    const thirty = hubWith(30, "hub", 4);
    const view = 1440 / 960;
    const first = orbitOf(thirty, new Map(), { view });
    const twenty = { ...thirty, ids: thirty.ids.slice(0, 21) };
    const kept = orbitOf(twenty, first.slots, { view });
    for (const [id, frame] of kept.frames) expect(frame).toEqual(first.frames.get(id));
    const settle = {
      ids: twenty.ids,
      pinned: NO_PINS,
      links: twenty.links,
      counts: twenty.counts,
      view,
      previous: kept.slots,
    };
    expect(graphOrbitRepackDue(settle)).toBe(true);
    const repacked = orbitOf(twenty, kept.slots, {
      view,
      repack: true,
      relax: true,
      shown: kept.frames,
    });
    expect(repacked).toEqual(orbitOf(twenty, new Map(), { view }));
    expect(graphOrbitRepackDue({ ...settle, previous: repacked.slots })).toBe(false);
  });

  it("re-packs twenty lanes, eight gone, into one ring settled round the hub", () => {
    const twenty = hubWith(20);
    const view = 1440 / 960;
    const first = orbitOf(twenty, new Map(), { view });
    const twelve = { ...twenty, ids: twenty.ids.slice(0, 13) };
    const kept = orbitOf(twelve, first.slots, { view });
    for (const [id, frame] of kept.frames) expect(frame).toEqual(first.frames.get(id));
    const settle = { ids: twelve.ids, pinned: NO_PINS, links: twelve.links, previous: kept.slots };
    expect(graphOrbitRepackDue(settle)).toBe(true);
    const repacked = orbitOf(twelve, kept.slots, {
      view,
      repack: true,
      relax: true,
      shown: kept.frames,
    });
    expect(new Set([...repacked.slots.values()].map((slot) => slot.shape))).toEqual(
      new Set(["12:0"]),
    );
    const { slacks, offset } = tightness(repacked.frames, twelve.counts, twelve.ids.slice(1));
    expect(Math.min(...slacks)).toBeGreaterThanOrEqual(0);
    expect(offset).toBeLessThanOrEqual(60);
    expect(crowded(repacked.frames)).toEqual([]);
    expect(hubCrossings(repacked.frames, twelve.links.neighbours, ["hub"])).toBe(0);
    const rings = extent(reconcileGraphOrbitRings({ ...settle, previous: new Map(), view }));
    expect(extent(repacked).width).toBeLessThanOrEqual(rings.width);
    expect(extent(repacked).height).toBeLessThanOrEqual(rings.height);
    expect(graphOrbitRepackDue({ ...settle, previous: repacked.slots })).toBe(false);
  });

  it("keeps an orbit's shape when one lane leaves and settles it again in place", () => {
    const seven = hubWith(7);
    const first = orbitOf(seven);
    const six = { ...seven, ids: seven.ids.filter((id) => id !== "lane-04") };
    const kept = orbitOf(six, first.slots);
    expect(
      graphOrbitRepackDue({
        ids: six.ids,
        pinned: NO_PINS,
        links: six.links,
        previous: kept.slots,
      }),
    ).toBe(false);
    const settled = orbitOf(six, kept.slots, { relax: true, shown: kept.frames });
    expect(crowded(settled.frames)).toEqual([]);
    expect(hubCrossings(settled.frames, six.links.neighbours, ["hub"])).toBe(0);
  });

  it.each([6, 7, 8])(
    "moves no lane of %i more than one slot's worth when a lane joins",
    (lanes) => {
      const first = orbitOf(hubWith(lanes));
      const joined = orbitOf(hubWith(lanes + 1), first.slots);
      const order = clockwise(joined.frames);
      const middle = (id: string) => {
        const frame = joined.frames.get(id)!;
        return { x: frame.x + 136, y: frame.y + 66 };
      };
      const slotWorth = Math.max(
        ...order.map((id, at) => {
          const next = middle(order[(at + 1) % order.length]!);
          return Math.hypot(next.x - middle(id).x, next.y - middle(id).y);
        }),
      );
      for (const [id, frame] of first.frames) {
        const now = joined.frames.get(id)!;
        expect(Math.hypot(now.x - frame.x, now.y - frame.y)).toBeLessThanOrEqual(slotWorth);
      }
    },
  );

  it("settles the same board to the same pixels every time", () => {
    const board = mixed(8, 3);
    expect(orbitOf(board).frames).toEqual(orbitOf(board).frames);
    expect(orbitOf(board).slots).toEqual(orbitOf(board).slots);
  });

  it("names an orbit's lanes and hubs, changing only when a lane leaves, joins or moves", () => {
    const slot: GraphOrbitSlot = { hub: "hub", ring: 0, index: 0 };
    const lanes = graphOrbitLanes(
      new Map([
        ["a", slot],
        ["b", slot],
      ]),
    );
    expect(
      graphOrbitLanes(
        new Map([
          ["b", { ...slot, x: 5 }],
          ["a", slot],
        ]),
      ),
    ).toBe(lanes);
    expect(graphOrbitLanes(new Map([["a", slot]]))).not.toBe(lanes);
    expect(
      graphOrbitLanes(
        new Map([
          ["a", slot],
          ["b", { ...slot, hub: "other" }],
        ]),
      ),
    ).not.toBe(lanes);
  });
});

const SEVEN_GONE = new Set([
  "lane-01",
  "lane-02",
  "lane-03",
  "lane-04",
  "lane-05",
  "lane-07",
  "lane-08",
]);

/**
 * Thirteen lanes, two of them stacks, and two stacks linked to nothing that a tidy put beside the
 * orbit; then seven lanes leave and the grid keeps the two where the wider orbit left them.
 */
function thirteenLeftToSix(view: number, pinned: ReadonlyMap<string, GraphPoint> = NO_PINS) {
  const board = mixed(13, 2);
  const unlinked = ["loose-a", "loose-b"];
  const counts = new Map<string, number>([
    ...board.counts,
    ...unlinked.map((id) => [id, 2] as const),
  ]);
  const all = { ...board, ids: [...board.ids, ...unlinked], counts };
  const first = orbitOf(all, new Map(), { view, pinned });
  const placed = new Map([...pinned, ...first.frames]);
  const grid = tidyGraphSlots({
    ids: all.ids,
    pinned: placed,
    links: all.links,
    counts,
    avoid: first.bounds,
    geometry: "compact",
  });
  const left = { ...all, ids: all.ids.filter((id) => !SEVEN_GONE.has(id)) };
  const kept = orbitOf(left, first.slots, { view, pinned });
  const keptPlaced = new Map([...pinned, ...kept.frames]);
  const keptGrid = reconcileGraphSlots({
    previous: grid,
    ids: left.ids,
    pinned: keptPlaced,
    links: left.links,
    counts,
    avoid: kept.bounds,
    geometry: "compact",
  });
  const shown = graphCardPositions({
    ids: left.ids,
    slots: keptGrid,
    pinned: keptPlaced,
    geometry: "compact",
    counts,
  });
  const repacked = orbitOf(left, kept.slots, {
    view,
    pinned,
    repack: true,
    relax: true,
    shown,
  });
  return {
    left,
    counts,
    unlinked,
    shown,
    repacked,
    after: new Map([...shown, ...repacked.frames]),
  };
}

/** The ground a unit reserves: a card with its tab, or a stack at its deepest, 302 by 204. */
function reserve(frame: GraphPoint, count: number) {
  return count < 2 ? footprint(frame, count) : { x: frame.x, y: frame.y, width: 302, height: 204 };
}

/** The edge-to-edge distance from the ground `id` reserves to the nearest other unit's. */
function nearestGap(
  frames: ReadonlyMap<string, GraphPoint>,
  counts: ReadonlyMap<string, number>,
  id: string,
) {
  const own = reserve(frames.get(id)!, counts.get(id) ?? 1);
  return Math.min(
    ...[...frames]
      .filter(([other]) => other !== id)
      .map(([other, frame]) => {
        const rect = reserve(frame, counts.get(other) ?? 1);
        return Math.hypot(
          Math.max(0, rect.x - (own.x + own.width), own.x - (rect.x + rect.width)),
          Math.max(0, rect.y - (own.y + own.height), own.y - (rect.y + rect.height)),
        );
      }),
  );
}

/** Which side of the hub's card a unit's footprint lies wholly on, if any. */
function sideOfHub(
  frames: ReadonlyMap<string, GraphPoint>,
  counts: ReadonlyMap<string, number>,
  id: string,
) {
  const hub = footprint(frames.get("hub")!, 1);
  const unit = footprint(frames.get(id)!, counts.get(id) ?? 1);
  if (unit.y + unit.height <= hub.y) return "above";
  if (unit.y >= hub.y + hub.height) return "below";
  if (unit.x + unit.width <= hub.x) return "left";
  if (unit.x >= hub.x + hub.width) return "right";
  return "over";
}

describe("units linked to nothing beside a settled orbit", () => {
  it.each([
    [1440, 960],
    [2000, 1284],
  ] as const)(
    "pulls two stacks the old orbit left behind in beside the six lanes left in a %ix%i view",
    (width, height) => {
      const { left, counts, unlinked, shown, repacked, after } = thirteenLeftToSix(width / height);
      for (const id of unlinked) {
        expect(nearestGap(shown, counts, id)).toBeGreaterThan(80);
        expect(nearestGap(after, counts, id)).toBeLessThanOrEqual(80);
        expect(sideOfHub(after, counts, id)).toBe(sideOfHub(shown, counts, id));
      }
      expect(crowded(after, counts)).toEqual([]);
      expect(hubCrossings(after, left.links.neighbours, ["hub"], counts)).toBe(0);
      expect(tightness(repacked.frames, counts, []).offset).toBeLessThanOrEqual(60);
    },
  );

  it("leaves a tucked unit where it is on a later settle, and loads it there", () => {
    const view = 1440 / 960;
    const { left, counts, unlinked, repacked, after } = thirteenLeftToSix(view);
    const board = { ...left, counts };
    const again = orbitOf(board, repacked.slots, { view, relax: true, shown: after });
    for (const id of unlinked) expect(again.frames.get(id)).toEqual(after.get(id));
    expect(orbitOf(board, repacked.slots, { view })).toEqual(repacked);
    expect(graphOrbitLanes(repacked.slots)).toBe(
      graphOrbitLanes(orbitOf(board, new Map(), { view }).slots),
    );
  });

  it("keeps a pinned unit linked to nothing still and tucks the other in clear of it", () => {
    const view = 1440 / 960;
    const unpinned = thirteenLeftToSix(view);
    const pin = unpinned.shown.get("loose-a")!;
    const { counts, repacked, after } = thirteenLeftToSix(view, new Map([["loose-a", pin]]));
    expect(repacked.frames.has("loose-a")).toBe(false);
    expect(after.get("loose-a")).toEqual(pin);
    expect(nearestGap(after, counts, "loose-b")).toBeLessThanOrEqual(80);
    expect(crowded(after, counts)).toEqual([]);
  });

  it("re-packs thirty lanes, ten gone, with units linked to nothing where a fresh tidy puts them", () => {
    const thirty = hubWith(30, "hub", 4);
    const unlinked = ["loose-a", "loose-b"];
    const all = { ...thirty, ids: [...thirty.ids, ...unlinked] };
    const view = 1440 / 960;
    const grid = (orbit: ReturnType<typeof orbitOf>, ids: readonly string[]) => ({
      ids,
      pinned: orbit.frames,
      links: all.links,
      counts: all.counts,
      avoid: orbit.bounds,
      geometry: "compact" as const,
    });
    const first = orbitOf(all, new Map(), { view });
    const tidied = tidyGraphSlots(grid(first, all.ids));
    const twenty = { ...all, ids: [...thirty.ids.slice(0, 21), ...unlinked] };
    const kept = orbitOf(twenty, first.slots, { view });
    const keptGrid = reconcileGraphSlots({ ...grid(kept, twenty.ids), previous: tidied });
    const settle = { ids: twenty.ids, pinned: NO_PINS, links: twenty.links, previous: kept.slots };
    expect(graphOrbitsSettle(settle)).toBe(false);
    const shown = graphCardPositions({
      ...grid(kept, twenty.ids),
      slots: keptGrid,
    });
    const repacked = orbitOf(twenty, kept.slots, { view, repack: true, relax: true, shown });
    const fresh = tidyGraphSlots(grid(orbitOf(twenty, new Map(), { view }), twenty.ids));
    expect(keptGrid).not.toEqual(fresh);
    expect(repackGraphSlots({ ...grid(repacked, twenty.ids), previous: keptGrid })).toEqual(fresh);
  });
});
