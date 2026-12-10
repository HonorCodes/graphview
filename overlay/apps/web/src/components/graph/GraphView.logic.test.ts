import { describe, expect, it } from "vite-plus/test";

import {
  graphLayoutCrossings,
  graphLinkBends,
  graphUnitPairKey,
  graphStackMemberHidden,
  graphFannedStackBounds,
  graphPointNear,
  compareGraphAttention,
  graphAttentionRank,
  graphCardPositions,
  graphHubsChanged,
  graphHubSignature,
  GRAPH_CARD_HEIGHT,
  GRAPH_CARD_WIDTH,
  graphSlotPosition,
  graphStackMemberOffset,
  graphStackSize,
  GRAPH_FRAME_HEIGHT,
  GRAPH_FRAME_WIDTH,
  reconcileGraphSlots,
  tidyGraphSlots,
  type GraphPoint,
} from "./GraphView.logic";

const NO_PINS = new Map<string, GraphPoint>();

function ids(count: number) {
  return Array.from({ length: count }, (_, index) => `session-${index}`);
}

function layout(sessionIds: readonly string[], pinned = NO_PINS) {
  const slots = tidyGraphSlots({ ids: sessionIds, pinned });
  return graphCardPositions({ ids: sessionIds, slots, pinned });
}

/** What a unit draws at rest: a card with its tab from y 6, or a collapsed stack of `count`. */
function footprint(frame: GraphPoint, count: number) {
  if (count < 2) return { x: frame.x, y: frame.y + 6, width: 272, height: 120 };
  return { x: frame.x, y: frame.y, ...graphStackSize(count) };
}

/** Pairs of units nearer than 40 pixels side to side and 36 above and below. */
function overlappingPairs(
  positions: ReadonlyMap<string, GraphPoint>,
  counts: ReadonlyMap<string, number> = new Map(),
) {
  const entries = [...positions].map(
    ([id, frame]) => [id, footprint(frame, counts.get(id) ?? 1)] as const,
  );
  const pairs: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [aId, a] = entries[i]!;
      const [bId, b] = entries[j]!;
      const separatedX = a.x + a.width + 40 <= b.x || b.x + b.width + 40 <= a.x;
      const separatedY = a.y + a.height + 36 <= b.y || b.y + b.height + 36 <= a.y;
      if (!separatedX && !separatedY) pairs.push(`${aId}/${bId}`);
    }
  }
  return pairs;
}

/** The middle of a single card with its tab. */
function centreOf(point: GraphPoint) {
  return { x: point.x + 136, y: point.y + 66 };
}

describe("graph layout", () => {
  it("centres a single session on the board", () => {
    const positions = layout(["only"]);
    expect(centreOf(positions.get("only")!)).toEqual({ x: 0, y: 0 });
  });

  it("places forty sessions without any two cards overlapping, around the centre", () => {
    const positions = layout(ids(40));
    expect(positions.size).toBe(40);
    expect(overlappingPairs(positions)).toEqual([]);
    const centres = [...positions.values()].map(centreOf);
    const meanX = centres.reduce((sum, point) => sum + point.x, 0) / centres.length;
    const meanY = centres.reduce((sum, point) => sum + point.y, 0) / centres.length;
    expect(Math.abs(meanX)).toBeLessThan(GRAPH_FRAME_WIDTH);
    expect(Math.abs(meanY)).toBeLessThan(GRAPH_FRAME_HEIGHT);
  });

  it("puts earlier sessions nearer the centre than later ones", () => {
    const positions = layout(ids(12));
    const distance = (id: string) => Math.hypot(...Object.values(centreOf(positions.get(id)!)));
    expect(distance("session-0")).toBeLessThanOrEqual(distance("session-11"));
  });

  it("keeps every slot when the sessions are reordered by a status change", () => {
    const before = tidyGraphSlots({ ids: ids(10), pinned: NO_PINS });
    const reordered = ["session-7", ...ids(10).filter((id) => id !== "session-7")];
    const after = reconcileGraphSlots({ previous: before, ids: reordered, pinned: NO_PINS });
    expect(graphCardPositions({ ids: reordered, slots: after, pinned: NO_PINS })).toEqual(
      graphCardPositions({ ids: ids(10), slots: before, pinned: NO_PINS }),
    );
  });

  it("leaves the others in place when a session leaves, and fills the gap with the next arrival", () => {
    const initial = ids(10);
    const before = tidyGraphSlots({ ids: initial, pinned: NO_PINS });
    const beforePositions = graphCardPositions({ ids: initial, slots: before, pinned: NO_PINS });
    const remaining = initial.filter((id) => id !== "session-1");
    const afterLeave = reconcileGraphSlots({ previous: before, ids: remaining, pinned: NO_PINS });
    const leftPositions = graphCardPositions({
      ids: remaining,
      slots: afterLeave,
      pinned: NO_PINS,
    });
    for (const id of remaining) expect(leftPositions.get(id)).toEqual(beforePositions.get(id));

    const withArrival = [...remaining, "newcomer"];
    const afterArrival = reconcileGraphSlots({
      previous: afterLeave,
      ids: withArrival,
      pinned: NO_PINS,
    });
    const arrivedPositions = graphCardPositions({
      ids: withArrival,
      slots: afterArrival,
      pinned: NO_PINS,
    });
    expect(arrivedPositions.get("newcomer")).toEqual(beforePositions.get("session-1"));
    for (const id of remaining) expect(arrivedPositions.get(id)).toEqual(beforePositions.get(id));
  });

  it("returns the previous slots unchanged when nothing moved", () => {
    const before = tidyGraphSlots({ ids: ids(5), pinned: NO_PINS });
    expect(reconcileGraphSlots({ previous: before, ids: ids(5), pinned: NO_PINS })).toBe(before);
  });

  it("never moves a pinned card and keeps new cards off it", () => {
    const pinned = new Map([
      ["session-3", { x: -GRAPH_FRAME_WIDTH / 2, y: -GRAPH_FRAME_HEIGHT / 2 }],
    ]);
    const positions = layout(ids(20), pinned);
    expect(positions.get("session-3")).toEqual(pinned.get("session-3"));
    expect(overlappingPairs(positions)).toEqual([]);
  });

  it("puts lattice neighbours a stack and a gap apart, 342 across, and rows of cards 162 down", () => {
    expect(graphSlotPosition(0, "lattice")).toEqual({ x: -136, y: -66 });
    const nearest = Array.from({ length: 9 }, (_, slot) => graphSlotPosition(slot, "lattice"));
    expect(nearest).toContainEqual({ x: 206, y: -66 });
    expect(nearest).toContainEqual({ x: -136, y: 96 });
    expect(nearest).toContainEqual({ x: -478, y: -228 });
  });

  it("puts orbit boards' grid neighbours a card and a gap apart, 312 across and 156 down", () => {
    expect(graphSlotPosition(0)).toEqual({ x: -136, y: -66 });
    const nearest = Array.from({ length: 9 }, (_, slot) => graphSlotPosition(slot, "compact"));
    expect(nearest).toContainEqual({ x: 176, y: -66 });
    expect(nearest).toContainEqual({ x: -136, y: 90 });
    expect(nearest).toContainEqual({ x: -448, y: -222 });
  });

  it("keeps a stack of any size clear of its neighbours", () => {
    const sessionIds = ids(16);
    const counts = new Map(
      sessionIds.filter((_, index) => index % 3 === 0).map((id) => [id, 9] as const),
    );
    const slots = tidyGraphSlots({ ids: sessionIds, pinned: NO_PINS, counts });
    expect(
      overlappingPairs(
        graphCardPositions({ ids: sessionIds, slots, pinned: NO_PINS, counts }),
        counts,
      ),
    ).toEqual([]);
  });

  it("tidies unpinned cards back into slots while pins stay put", () => {
    const pinned = new Map([["session-0", { x: 900, y: -400 }]]);
    const sessionIds = ids(8);
    const scattered = reconcileGraphSlots({
      previous: new Map(sessionIds.map((id, index) => [id, index * 3 + 5] as const)),
      ids: sessionIds,
      pinned,
    });
    const tidied = tidyGraphSlots({ ids: sessionIds, pinned });
    const scatteredPositions = graphCardPositions({ ids: sessionIds, slots: scattered, pinned });
    const tidiedPositions = graphCardPositions({ ids: sessionIds, slots: tidied, pinned });
    expect(tidiedPositions.get("session-0")).toEqual({ x: 900, y: -400 });
    const spread = (positions: ReadonlyMap<string, GraphPoint>) =>
      Math.max(
        ...sessionIds
          .filter((id) => id !== "session-0")
          .map((id) => Math.hypot(...Object.values(centreOf(positions.get(id)!)))),
      );
    expect(spread(tidiedPositions)).toBeLessThan(spread(scatteredPositions));
    expect(overlappingPairs(tidiedPositions)).toEqual([]);
  });
});

describe("link-aware layout", () => {
  const firstSlots = Array.from({ length: 9 }, (_, slot) => graphSlotPosition(slot));
  const stepX = Math.min(
    ...firstSlots.map((slot) => Math.abs(slot.x - firstSlots[0]!.x)).filter((d) => d > 0),
  );
  const stepY = Math.min(
    ...firstSlots.map((slot) => Math.abs(slot.y - firstSlots[0]!.y)).filter((d) => d > 0),
  );
  const adjacent = (a: GraphPoint, b: GraphPoint) =>
    Math.abs(a.x - b.x) <= stepX + 1 &&
    Math.abs(a.y - b.y) <= stepY + 1 &&
    (a.x !== b.x || a.y !== b.y);
  const linked = (pairs: ReadonlyArray<readonly [string, string]>) => {
    const neighbours = new Map<string, Set<string>>();
    for (const [a, b] of pairs) {
      neighbours.set(a, new Set([...(neighbours.get(a) ?? []), b]));
      neighbours.set(b, new Set([...(neighbours.get(b) ?? []), a]));
    }
    return neighbours;
  };
  const place = (
    ids: readonly string[],
    pairs: ReadonlyArray<readonly [string, string]>,
    hubs: readonly string[],
  ) => {
    const slots = tidyGraphSlots({
      ids,
      pinned: NO_PINS,
      links: { neighbours: linked(pairs), hubs },
    });
    return graphCardPositions({ ids, slots, pinned: NO_PINS });
  };

  it("matches the plain ring layout when there are no links", () => {
    const sessionIds = ids(12);
    const slots = tidyGraphSlots({
      ids: sessionIds,
      pinned: NO_PINS,
      links: { neighbours: new Map(), hubs: [] },
    });
    expect(slots).toEqual(new Map(sessionIds.map((id, slot) => [id, slot] as const)));
  });

  it("centres a hub and gathers its five stacks around it before anything else", () => {
    const unitIds = ["s1", "x1", "s2", "s3", "hub", "x2", "s4", "s5"];
    const positions = place(
      unitIds,
      ["s1", "s2", "s3", "s4", "s5"].map((stack) => ["hub", stack] as const),
      ["hub"],
    );
    expect(centreOf(positions.get("hub")!)).toEqual({ x: 0, y: 0 });
    for (const stack of ["s1", "s2", "s3", "s4", "s5"]) {
      expect(adjacent(positions.get(stack)!, positions.get("hub")!)).toBe(true);
    }
    expect(overlappingPairs(positions)).toEqual([]);
  });

  it("spaces two hubs apart and puts the stack they share between them", () => {
    const positions = place(
      ["h1", "a", "b", "shared", "h2", "c", "d"],
      [
        ["h1", "a"],
        ["h1", "b"],
        ["h1", "shared"],
        ["h2", "c"],
        ["h2", "d"],
        ["h2", "shared"],
      ],
      ["h1", "h2"],
    );
    expect(adjacent(positions.get("h1")!, positions.get("h2")!)).toBe(false);
    expect(adjacent(positions.get("shared")!, positions.get("h1")!)).toBe(true);
    expect(adjacent(positions.get("shared")!, positions.get("h2")!)).toBe(true);
    for (const [hub, lane] of [
      ["h1", "a"],
      ["h1", "b"],
      ["h2", "c"],
      ["h2", "d"],
    ] as const) {
      expect(adjacent(positions.get(lane)!, positions.get(hub)!)).toBe(true);
    }
    expect(overlappingPairs(positions)).toEqual([]);
  });

  it("puts a linked pair side by side even with no hub", () => {
    const positions = place(["a", "x", "y", "z", "b"], [["a", "b"]], []);
    expect(adjacent(positions.get("a")!, positions.get("b")!)).toBe(true);
  });

  it("keeps a delegation chain contiguous", () => {
    const positions = place(
      ["a", "x", "c", "y", "b"],
      [
        ["a", "b"],
        ["b", "c"],
      ],
      [],
    );
    expect(adjacent(positions.get("a")!, positions.get("b")!)).toBe(true);
    expect(adjacent(positions.get("b")!, positions.get("c")!)).toBe(true);
    expect(overlappingPairs(positions)).toEqual([]);
  });
});

describe("hub relayout", () => {
  const board = ["release", "infra", "crafting", "ledger", "conductor", "session-graph"];
  const neighbours = new Map<string, ReadonlySet<string>>([
    ["conductor", new Set(["release", "infra", "crafting", "ledger"])],
    ["release", new Set(["conductor"])],
    ["infra", new Set(["conductor"])],
    ["crafting", new Set(["conductor"])],
    ["ledger", new Set(["conductor"])],
  ]);
  const links = { neighbours, hubs: ["conductor"] };
  const saved = tidyGraphSlots({ ids: board, pinned: NO_PINS });

  it("keeps a hub where a link-free layout put it: the saved slot wins", () => {
    expect(saved.get("conductor")).toBe(4);
    expect(
      reconcileGraphSlots({ previous: saved, ids: board, pinned: NO_PINS, links }).get("conductor"),
    ).toBe(4);
  });

  it("lays out again when the hubs differ from the saved layout's, putting the hub in the centre", () => {
    expect(graphHubsChanged(undefined, links.hubs)).toBe(true);
    expect(graphHubsChanged(graphHubSignature(["conductor"]), links.hubs)).toBe(false);
    expect(graphHubsChanged(undefined, [])).toBe(false);
    expect(graphHubSignature(["b", "a"])).toBe(graphHubSignature(["a", "b"]));
    const relaid = tidyGraphSlots({ ids: board, pinned: NO_PINS, links });
    expect(relaid.get("conductor")).toBe(0);
    const hub = graphSlotPosition(0);
    for (const lane of ["release", "infra", "crafting", "ledger"]) {
      const slot = graphSlotPosition(relaid.get(lane)!);
      expect(Math.hypot(slot.x - hub.x, slot.y - hub.y)).toBeLessThan(3 * GRAPH_FRAME_WIDTH);
    }
  });

  it("never moves a pinned unit when it lays out again", () => {
    const pinned = new Map([["ledger", { x: 4000, y: 4000 }]]);
    const relaid = tidyGraphSlots({ ids: board, pinned, links });
    expect(relaid.has("ledger")).toBe(false);
    expect(graphCardPositions({ ids: board, slots: relaid, pinned }).get("ledger")).toEqual({
      x: 4000,
      y: 4000,
    });
  });
});

describe("stack geometry", () => {
  const cardRect = (index: number, fanned: boolean) => {
    const offset = graphStackMemberOffset(index, fanned);
    return {
      left: offset.x,
      top: offset.y,
      right: offset.x + GRAPH_CARD_WIDTH,
      bottom: offset.y + GRAPH_CARD_HEIGHT,
    };
  };

  it("cascades cards so each one behind shows a strip below the card in front of it", () => {
    for (const index of [1, 2, 3]) {
      const front = cardRect(index - 1, false);
      const behind = cardRect(index, false);
      expect(behind.bottom).toBeGreaterThan(front.bottom);
      expect(behind.left).toBeGreaterThan(front.left);
      expect(behind.top).toBeLessThan(front.bottom);
    }
  });

  it("keeps a collapsed stack inside one layout frame however many cards it holds", () => {
    const size = graphStackSize(9);
    expect(size.width).toBeLessThanOrEqual(GRAPH_FRAME_WIDTH);
    expect(size.height).toBeLessThanOrEqual(GRAPH_FRAME_HEIGHT);
    expect(cardRect(8, false).bottom).toBeLessThanOrEqual(size.height);
  });

  it("fans every card out whole, with no two overlapping", () => {
    const rects = [0, 1, 2, 3, 4].map((index) => cardRect(index, true));
    for (let i = 1; i < rects.length; i++) {
      expect(rects[i]!.top).toBeGreaterThanOrEqual(rects[i - 1]!.bottom);
      expect(rects[i]!.left).toBe(rects[0]!.left);
    }
  });
});

describe("graph attention", () => {
  it("orders Input first, then the other asks, then work, waiting, done and read sessions", () => {
    const sessions = [
      { key: "read", status: "ready", isUnread: false },
      { key: "waiting", status: "waiting", isUnread: false },
      { key: "done", status: "ready", isUnread: true },
      { key: "working", status: "working", isUnread: false },
      { key: "limited", status: "limited", isUnread: false },
      { key: "approval", status: "approval", isUnread: false },
      { key: "input", status: "input", isUnread: false },
    ] as const;
    const ordered = sessions
      .map((session) => ({ key: session.key, rank: graphAttentionRank(session), activityAt: null }))
      .toSorted(compareGraphAttention)
      .map((entry) => entry.key);
    expect(ordered).toEqual(["input", "approval", "limited", "working", "waiting", "done", "read"]);
  });

  it("ranks Approval, Request, Failed and Limited alike, latest activity first", () => {
    const asks = (["approval", "request", "failed", "limited"] as const).map((status, index) => ({
      key: status,
      rank: graphAttentionRank({ status, isUnread: false }),
      activityAt: `2026-01-0${index + 1}T00:00:00.000Z`,
    }));
    expect(asks.toSorted(compareGraphAttention).map((entry) => entry.key)).toEqual([
      "limited",
      "failed",
      "request",
      "approval",
    ]);
  });
});

describe("graphFannedStackBounds", () => {
  const frame = { x: 100, y: 50 };

  it("covers the tab, every fanned card and the gaps between them", () => {
    const bounds = graphFannedStackBounds(frame, 3);
    for (let index = 0; index < 3; index++) {
      const offset = graphStackMemberOffset(index, true);
      const top = { x: frame.x + offset.x, y: frame.y + offset.y };
      expect(graphPointNear(top, bounds, 0)).toBe(true);
      expect(
        graphPointNear({ x: top.x + GRAPH_CARD_WIDTH, y: top.y + GRAPH_CARD_HEIGHT }, bounds, 0),
      ).toBe(true);
    }
    expect(graphPointNear({ x: frame.x + 10, y: frame.y + 2 }, bounds, 0)).toBe(true);
  });

  it("keeps a pointer moving straight from one card to the next inside the whole way", () => {
    const bounds = graphFannedStackBounds(frame, 4);
    const first = graphStackMemberOffset(0, true);
    const last = graphStackMemberOffset(3, true);
    for (let step = 0; step <= 100; step++) {
      const y = frame.y + first.y + ((last.y - first.y + GRAPH_CARD_HEIGHT) * step) / 100;
      expect(graphPointNear({ x: frame.x + 40, y }, bounds, 0)).toBe(true);
    }
  });

  it("leaves a point beyond the slack outside", () => {
    const bounds = graphFannedStackBounds(frame, 2);
    expect(graphPointNear({ x: frame.x - 13, y: frame.y + 40 }, bounds, 12)).toBe(false);
    expect(graphPointNear({ x: frame.x - 11, y: frame.y + 40 }, bounds, 12)).toBe(true);
  });
});

describe("graphStackMemberHidden", () => {
  it("shows a front card and three strips at distinct places, and hides the rest until fanned", () => {
    const shown = Array.from({ length: 7 }, (_, index) => index).filter(
      (index) => !graphStackMemberHidden(index, false),
    );
    expect(shown).toEqual([0, 1, 2, 3]);
    const places = shown.map((index) => JSON.stringify(graphStackMemberOffset(index, false)));
    expect(new Set(places).size).toBe(4);
    expect(Array.from({ length: 7 }, (_, index) => graphStackMemberHidden(index, true))).toEqual(
      Array.from({ length: 7 }, () => false),
    );
    const fanned = Array.from({ length: 7 }, (_, index) => graphStackMemberOffset(index, true).y);
    expect(
      fanned.every((y, index) => index === 0 || y - fanned[index - 1]! >= GRAPH_CARD_HEIGHT),
    ).toBe(true);
  });
});

function linked(pairs: readonly (readonly [string, string])[]) {
  const neighbours = new Map<string, Set<string>>();
  for (const [a, b] of pairs) {
    neighbours.set(a, new Set([...(neighbours.get(a) ?? []), b]));
    neighbours.set(b, new Set([...(neighbours.get(b) ?? []), a]));
  }
  return neighbours;
}

describe("graphLayoutCrossings", () => {
  const row = new Map<string, GraphPoint>([
    ["a", { x: 0, y: 0 }],
    ["b", { x: 414, y: 0 }],
    ["c", { x: 828, y: 0 }],
  ]);
  const neighbours = linked([["a", "c"]]);

  it("counts an edge that passes under a card between its ends", () => {
    expect(graphLayoutCrossings({ frames: row, neighbours })).toBe(1);
  });

  it("bows that edge harder, below the card, rather than under it", () => {
    const bends = graphLinkBends({ frames: row, neighbours });
    expect(bends.get(graphUnitPairKey("a", "c"))).toBe(0.24);
    expect(graphLayoutCrossings({ frames: row, neighbours, bends })).toBe(0);
  });

  it("counts nothing when the cards between are not in the way", () => {
    const apart = new Map(row).set("b", { x: 414, y: 600 });
    expect(graphLayoutCrossings({ frames: apart, neighbours })).toBe(0);
  });
});

describe("hub-aware tidy", () => {
  function hubBoard(
    lanes: number,
    extra: readonly string[] = [],
    counts = new Map<string, number>(),
  ) {
    const laneIds = Array.from(
      { length: lanes },
      (_, index) => `lane-${String(index).padStart(2, "0")}`,
    );
    const neighbours = linked(laneIds.map((lane) => ["hub", lane] as const));
    const ids = ["hub", ...laneIds, ...extra];
    const slots = tidyGraphSlots({
      ids,
      pinned: NO_PINS,
      links: { neighbours, hubs: ["hub"] },
      counts,
    });
    const frames = graphCardPositions({ ids, slots, pinned: NO_PINS, counts });
    const bends = graphLinkBends({ frames, counts, neighbours });
    return { crossings: graphLayoutCrossings({ frames, counts, neighbours, bends }), frames };
  }

  it("gives every lane of a hub with up to eight a clear line to it", () => {
    for (let lanes = 1; lanes <= 8; lanes++) expect(hubBoard(lanes).crossings, `${lanes}`).toBe(0);
  });

  it("keeps the user's board clear and close: nine lanes, one a stack, and a quiet card", () => {
    const board = hubBoard(9, ["quiet"], new Map([["lane-00", 2]]));
    expect(board.crossings).toBe(0);
    expect(overlappingPairs(board.frames, new Map([["lane-00", 2]]))).toEqual([]);
    const xs = [...board.frames.values()].map((frame) => frame.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(4 * 342);
  });

  it("packs lanes past the eight round a hub close, letting a few links pass under cards", () => {
    const thirteen = hubBoard(13);
    expect(thirteen.crossings).toBeLessThanOrEqual(4);
    expect(overlappingPairs(thirteen.frames)).toEqual([]);
    const xs = [...thirteen.frames.values()].map((frame) => frame.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(5 * 342);
    expect(hubBoard(20).crossings).toBeLessThanOrEqual(10);
  });

  it("keeps a board of stacks round a hub apart: twelve lanes, three stacks, two quiet topics", () => {
    const counts = new Map([
      ["lane-00", 2],
      ["lane-01", 2],
      ["lane-02", 2],
      ["quiet-a", 2],
      ["quiet-b", 2],
    ]);
    const board = hubBoard(12, ["quiet-a", "quiet-b"], counts);
    expect(overlappingPairs(board.frames, counts)).toEqual([]);
    expect(board.crossings).toBeLessThanOrEqual(1);
  });

  it("lays out a board without links exactly as the plain ring", () => {
    const sessionIds = ids(12);
    expect(
      tidyGraphSlots({
        ids: sessionIds,
        pinned: NO_PINS,
        links: { neighbours: new Map(), hubs: [] },
      }),
    ).toEqual(tidyGraphSlots({ ids: sessionIds, pinned: NO_PINS }));
  });
});
