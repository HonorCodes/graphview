import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { describe, expect, it } from "vite-plus/test";

import {
  GRAPH_CHIME_START,
  graphNextPingAt,
  graphOffscreenLayout,
  nextGraphPingEpisode,
  observeGraphNeedsYou,
  type GraphChimeDetector,
} from "./graphNeedsYou.logic";

function look(
  detector: GraphChimeDetector,
  statuses: Record<string, ThreadListStatus>,
  now: number,
  watched: string | null = null,
) {
  return observeGraphNeedsYou(detector, {
    statuses: new Map(Object.entries(statuses)),
    watched,
    now,
  });
}

describe("observeGraphNeedsYou", () => {
  it("stays quiet on the first look, even for sessions already waiting", () => {
    expect(look(GRAPH_CHIME_START, { a: "input", b: "approval", c: "working" }, 0).chime).toBe(
      false,
    );
  });

  it("chimes when a session seen working starts to wait, from any status", () => {
    const first = look(GRAPH_CHIME_START, { a: "working", b: "ready", c: "failed" }, 0);
    expect(look(first.detector, { a: "input", b: "ready", c: "failed" }, 1000).chime).toBe(true);
    expect(look(first.detector, { a: "working", b: "request", c: "failed" }, 1000).chime).toBe(
      true,
    );
    expect(look(first.detector, { a: "working", b: "ready", c: "approval" }, 1000).chime).toBe(
      true,
    );
  });

  it("stays quiet when a waiting session moves to another waiting status", () => {
    const first = look(GRAPH_CHIME_START, { a: "input" }, 0);
    expect(look(first.detector, { a: "approval" }, 1000).chime).toBe(false);
  });

  it("stays quiet for a session that first appears already waiting", () => {
    const first = look(GRAPH_CHIME_START, { a: "working" }, 0);
    expect(look(first.detector, { a: "working", b: "input" }, 1000).chime).toBe(false);
  });

  it("stays quiet for the session the user is watching", () => {
    const first = look(GRAPH_CHIME_START, { a: "working", b: "working" }, 0);
    expect(look(first.detector, { a: "input", b: "working" }, 1000, "a").chime).toBe(false);
    expect(look(first.detector, { a: "input", b: "input" }, 1000, "a").chime).toBe(true);
  });

  it("makes one chime of three sessions starting to wait within a few seconds", () => {
    let detector = look(
      GRAPH_CHIME_START,
      { a: "working", b: "working", c: "working" },
      0,
    ).detector;
    const chimes: number[] = [];
    for (const [now, statuses] of [
      [10_000, { a: "input", b: "working", c: "working" }],
      [11_500, { a: "input", b: "approval", c: "working" }],
      [13_000, { a: "input", b: "approval", c: "request" }],
    ] as const) {
      const result = look(detector, statuses, now);
      if (result.chime) chimes.push(now);
      detector = result.detector;
    }
    expect(chimes).toEqual([10_000]);
    const later = look(detector, { a: "input", b: "approval", c: "working" }, 15_000);
    expect(look(later.detector, { a: "input", b: "approval", c: "input" }, 15_000).chime).toBe(
      true,
    );
  });
});

describe("the re-ping schedule", () => {
  const unattended = { waiting: true, attended: false };

  it("rings every twelve seconds from the start of the wait", () => {
    const episode = nextGraphPingEpisode(null, { ...unattended, now: 1000 });
    expect(graphNextPingAt(episode, 1000)).toBe(13_000);
    expect(graphNextPingAt(episode, 12_999)).toBe(13_000);
    expect(graphNextPingAt(episode, 13_000)).toBe(25_000);
  });

  it("stops once the window opens or the card is selected, and stays stopped", () => {
    const episode = nextGraphPingEpisode(null, { ...unattended, now: 1000 });
    const attended = nextGraphPingEpisode(episode, { waiting: true, attended: true, now: 5000 });
    expect(graphNextPingAt(attended, 5000)).toBeNull();
    const deselected = nextGraphPingEpisode(attended, { ...unattended, now: 9000 });
    expect(graphNextPingAt(deselected, 9000)).toBeNull();
  });

  it("stops when the session stops waiting, and starts afresh when it waits again", () => {
    const episode = nextGraphPingEpisode(null, { ...unattended, now: 1000 });
    const cleared = nextGraphPingEpisode(episode, { waiting: false, attended: false, now: 4000 });
    expect(graphNextPingAt(cleared, 4000)).toBeNull();
    const again = nextGraphPingEpisode(cleared, { ...unattended, now: 30_000 });
    expect(graphNextPingAt(again, 30_000)).toBe(42_000);
  });
});

describe("graphOffscreenLayout", () => {
  const base = {
    area: { width: 1000, height: 600 },
    chip: { width: 160, height: 28 },
    margin: 8,
    gap: 6,
    maxPerSide: 2,
  };
  const card = (key: string, centreX: number, centreY: number) => ({
    key,
    rect: { x: centreX - 100, y: centreY - 40, width: 200, height: 80 },
  });

  it("pins a chip to the edge each card lies beyond, on the line towards it", () => {
    const layout = graphOffscreenLayout({
      ...base,
      targets: [card("above", 500, -300), card("right", 1600, 300), card("shown", 500, 300)],
    });
    expect(layout.chips).toEqual([
      { key: "above", side: "top", x: 420, y: 8 },
      { key: "right", side: "right", x: 832, y: 286 },
    ]);
    expect(layout.overflow).toEqual([]);
  });

  it("leaves out a card that is partly in view", () => {
    expect(graphOffscreenLayout({ ...base, targets: [card("edge", 50, 300)] }).chips).toEqual([]);
  });

  it("stacks chips on one edge without overlap and folds the rest into +N", () => {
    const layout = graphOffscreenLayout({
      ...base,
      targets: [card("a", -500, 300), card("b", -600, 300), card("c", -700, 300)],
    });
    expect(layout.chips).toEqual([
      { key: "a", side: "left", x: 8, y: 286 },
      { key: "b", side: "left", x: 8, y: 320 },
    ]);
    expect(layout.overflow).toEqual([{ side: "left", x: 8, y: 354, keys: ["c"] }]);
  });

  it("keeps a stack inside the edge it runs into", () => {
    const layout = graphOffscreenLayout({
      ...base,
      targets: [card("a", -500, 880), card("b", -500, 880)],
    });
    expect(layout.chips.map((chip) => chip.y)).toEqual([530, 564]);
  });
});
