import { describe, expect, it } from "vite-plus/test";

import {
  graphLinkRecency,
  graphQuietLinkRest,
  graphQuietLinkStrength,
  type GraphLinkMode,
  graphLinks,
  indexGraphLinks,
  graphHubSummary,
  isGraphLinkHub,
  linkedGroupsOf,
  type GraphLinkSource,
} from "./graphLinks.logic";

function source(
  key: string,
  delegatedBy: string[] = [],
  forkedFrom: string[] = [],
): GraphLinkSource {
  return { key, delegatedBy, forkedFrom };
}

describe("graph links", () => {
  it("links only sessions that are both on the board, once per pair, strongest kind first", () => {
    const links = graphLinks(
      [
        source("lane", ["conductor"], ["conductor"]),
        source("conductor"),
        source("orphan", ["gone"]),
      ],
      [
        ["lane", "conductor"],
        ["orphan", "lane"],
        ["orphan", "settled-away"],
      ],
    );
    expect(links).toEqual([
      { a: "conductor", b: "lane", kind: "delegation", parent: "conductor" },
      { a: "lane", b: "orphan", kind: "message", parent: null },
    ]);
  });

  it("turns a learned launch into a delegation that outranks a message on the same pair", () => {
    const index = indexGraphLinks(
      graphLinks(
        [source("worker"), source("conductor"), source("other")],
        [
          ["worker", "conductor"],
          ["other", "worker"],
        ],
        [
          ["conductor", "worker"],
          ["conductor", "not-on-board"],
        ],
      ),
    );
    expect(index.delegatedChildren).toEqual(new Map([["conductor", 1]]));
    expect([...(index.neighbours.get("worker") ?? [])].toSorted()).toEqual(["conductor", "other"]);
  });

  it("counts delegated children and lists neighbours both ways", () => {
    const index = indexGraphLinks(
      graphLinks(
        [source("hub"), source("a", ["hub"]), source("b", ["hub"]), source("c", [], ["a"])],
        [],
      ),
    );
    expect(index.delegatedChildren.get("hub")).toBe(2);
    expect(index.delegatedChildren.get("a")).toBeUndefined();
    expect([...(index.neighbours.get("a") ?? [])].toSorted()).toEqual(["c", "hub"]);
  });

  it("finds the other groups a session links into, and calls it a hub at two or more", () => {
    const groups: Record<string, string> = { a: "ledger", b: "tree", c: "tree", own: "netcode" };
    const groupOf = (key: string) => groups[key] ?? null;
    const index = indexGraphLinks(
      graphLinks(
        [source("hub"), source("a", ["hub"]), source("b", ["hub"]), source("c", ["hub"])],
        [],
      ),
    );
    expect([...linkedGroupsOf("hub", index, groupOf)].toSorted()).toEqual(["ledger", "tree"]);
    expect(isGraphLinkHub("hub", index, groupOf)).toBe(true);

    const oneGroup = indexGraphLinks(
      graphLinks([source("hub"), source("b", ["hub"]), source("c", ["hub"])], []),
    );
    expect(isGraphLinkHub("hub", oneGroup, groupOf)).toBe(false);
  });

  it("summarises a session linked into two or more other topics by its links, of any kind", () => {
    const groups: Record<string, string | null> = {
      conductor: null,
      release: "Release",
      infra: "Infra",
      crafting: "Crafting",
      ledger: "Ledger",
      blade: "Ledger",
    };
    const groupOf = (key: string) => groups[key] ?? null;
    const asking = new Set(["infra", "ledger"]);
    const index = indexGraphLinks(
      graphLinks(
        [
          source("conductor"),
          source("release"),
          source("infra"),
          source("crafting"),
          source("ledger"),
          source("blade", ["ledger"]),
        ],
        [
          ["conductor", "release"],
          ["infra", "conductor"],
          ["conductor", "crafting"],
          ["ledger", "conductor"],
        ],
      ),
    );
    expect(graphHubSummary("conductor", index, groupOf, (key) => asking.has(key))).toEqual({
      linked: 4,
      needYou: 2,
    });
    expect(graphHubSummary("ledger", index, groupOf, (key) => asking.has(key))).toBeNull();
    expect(graphHubSummary("release", index, groupOf, () => false)).toBeNull();
  });
});

describe("graphLinkRecency", () => {
  const now = 1_000_000_000;
  it("steps down from a message just now to nothing a minute and a half later", () => {
    expect(graphLinkRecency(now, now - 5_000)).toBe(3);
    expect(graphLinkRecency(now, now - 45_000)).toBe(2);
    expect(graphLinkRecency(now, now - 61_000)).toBe(1);
    expect(graphLinkRecency(now, now - 90_000)).toBe(0);
    expect(graphLinkRecency(now, null)).toBe(0);
  });
});

describe("graphQuietLinkRest", () => {
  it("rests a link between lanes at 0.6 and a hub's at 0.5 up to ten links", () => {
    expect(graphQuietLinkRest({ hubLink: false, hubLinks: 0 })).toBe(0.6);
    expect(graphQuietLinkRest({ hubLink: false, hubLinks: 30 })).toBe(0.6);
    expect(graphQuietLinkRest({ hubLink: true, hubLinks: 3 })).toBe(0.5);
    expect(graphQuietLinkRest({ hubLink: true, hubLinks: 10 })).toBe(0.5);
  });

  it("rests a crowded hub's links fainter, by the root of ten over their count, never below 0.25", () => {
    expect(graphQuietLinkRest({ hubLink: true, hubLinks: 13 })).toBeCloseTo(0.43853, 4);
    expect(graphQuietLinkRest({ hubLink: true, hubLinks: 20 })).toBeCloseTo(0.35355, 4);
    expect(graphQuietLinkRest({ hubLink: true, hubLinks: 30 })).toBeCloseTo(0.28868, 4);
    expect(graphQuietLinkRest({ hubLink: true, hubLinks: 60 })).toBe(0.25);
  });
});

describe("graphQuietLinkStrength", () => {
  const at = (
    mode: GraphLinkMode,
    rest: number,
    recency: 0 | 1 | 2 | 3,
    focused = false,
    running = false,
  ) => graphQuietLinkStrength({ mode, rest, recency, focused, running });
  const steps = [3, 2, 1, 0] as const;

  it("draws a hub link at rest in Auto and steps it back down to rest after a message", () => {
    const fade = steps.map((step) => at("auto", 0.35, step));
    for (const [index, expected] of [0.87, 0.7075, 0.545, 0.35].entries()) {
      expect(fade[index]).toBeCloseTo(expected, 9);
    }
  });

  it("draws a link between lanes at rest in Auto and steps it back down to rest", () => {
    const fade = steps.map((step) => at("auto", 0.5, step));
    for (const [index, expected] of [0.9, 0.775, 0.65, 0.5].entries()) {
      expect(fade[index]).toBeCloseTo(expected, 9);
    }
  });

  it("lights a link fully while an end is focused or a message is crossing, in Auto and On demand", () => {
    expect(at("auto", 0.35, 0, true)).toBe(1);
    expect(at("auto", 0.5, 0, false, true)).toBe(1);
    expect(at("demand", 0.35, 0, true)).toBe(1);
    expect(at("demand", 0.5, 0, false, true)).toBe(1);
  });

  it("draws nothing at rest On demand, and fades a link out in steps after a message", () => {
    expect(steps.map((step) => at("demand", 0.35, step))).toEqual([0.8, 0.55, 0.3, 0]);
    expect(at("demand", 0.5, 0)).toBe(0);
  });

  it("draws nothing in None, focused, crossing or at rest", () => {
    expect([at("none", 0.35, 3, true, true), at("none", 0.5, 0, true), at("none", 0.5, 0)]).toEqual(
      [0, 0, 0],
    );
  });
});

describe("graphLinks message times", () => {
  it("carries the latest time a message crossed a pair, and none for a pair saved without one", () => {
    const sessions = ["a", "b", "c"].map((key) => ({ key, delegatedBy: [], forkedFrom: [] }));
    expect(
      graphLinks(sessions, [
        ["a", "b", 100],
        ["b", "a", 300],
        ["b", "c"],
      ]),
    ).toEqual([
      { a: "a", b: "b", kind: "message", parent: null, lastActiveAt: 300 },
      { a: "b", b: "c", kind: "message", parent: null },
    ]);
  });
});
