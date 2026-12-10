import { describe, expect, it } from "vite-plus/test";

import { relaxGraphOrbits, type GraphRelaxBody } from "./graphOrbitRelax.logic";

/** A card's outline with its tab, 272 by 120 from 6 below its frame's top. */
function outline(frame: { x: number; y: number }) {
  return { x: frame.x, y: frame.y + 6, width: 272, height: 120 };
}

/** Whether two cards come nearer than 40 pixels side to side and 36 above and below. */
function tooNear(a: { x: number; y: number }, b: { x: number; y: number }) {
  const first = outline(a);
  const second = outline(b);
  return (
    first.x + first.width + 40 > second.x &&
    second.x + second.width + 40 > first.x &&
    first.y + first.height + 36 > second.y &&
    second.y + second.height + 36 > first.y
  );
}

function ringOf(count: number, reach: number): GraphRelaxBody[] {
  return [
    { id: "hub", frame: { x: 0, y: 0 }, count: 1, fixed: true },
    ...Array.from({ length: count }, (_, index) => {
      const turn = index / count;
      return {
        id: `lane-${index}`,
        frame: {
          x: Math.round(Math.sin(2 * Math.PI * turn) * reach * 2),
          y: Math.round(-Math.cos(2 * Math.PI * turn) * reach),
        },
        count: 1,
        hubs: ["hub"],
        slot: { turn, aspect: 2 },
      };
    }),
  ];
}

function pairs(frames: ReadonlyMap<string, { x: number; y: number }>) {
  const list = [...frames];
  return list.flatMap(([a, first], index) =>
    list.slice(index + 1).flatMap(([b, second]) => (tooNear(first, second) ? [`${a}/${b}`] : [])),
  );
}

describe("relaxGraphOrbits", () => {
  it("draws six cards from far out to rest a gap from the hub, within the iteration bound", () => {
    const relaxed = relaxGraphOrbits({ bodies: ringOf(6, 600) });
    expect(relaxed.clear).toBe(true);
    expect(relaxed.iterations).toBeLessThan(300);
    expect(pairs(relaxed.frames)).toEqual([]);
    expect(relaxed.frames.get("hub")).toEqual({ x: 0, y: 0 });
    const above = outline(relaxed.frames.get("lane-0")!);
    expect(-(above.y + above.height) + 6).toBeLessThanOrEqual(36 + 2);
  });

  it("comes to the same pixels from the same start", () => {
    expect(relaxGraphOrbits({ bodies: ringOf(8, 500) }).frames).toEqual(
      relaxGraphOrbits({ bodies: ringOf(8, 500) }).frames,
    );
  });

  it("leaves a pinned card where it is and settles the others round it", () => {
    const pin = { id: "pin", frame: { x: 320, y: -40 }, count: 1, fixed: true };
    const relaxed = relaxGraphOrbits({ bodies: [...ringOf(6, 500), pin] });
    expect(relaxed.frames.get("pin")).toEqual({ x: 320, y: -40 });
    expect(pairs(relaxed.frames)).toEqual([]);
  });

  it("sits a card linked to two hubs between them and draws a loose card in beside an orbit", () => {
    const relaxed = relaxGraphOrbits({
      bodies: [
        { id: "a", frame: { x: 0, y: 0 }, count: 1, fixed: true },
        { id: "b", frame: { x: 1200, y: 0 }, count: 1, fixed: true },
        { id: "shared", frame: { x: 600, y: 900 }, count: 1, hubs: ["a", "b"] },
        { id: "loose", frame: { x: -2000, y: 0 }, count: 1, loose: true },
      ],
    });
    const shared = relaxed.frames.get("shared")!;
    expect(shared.x).toBeGreaterThan(0);
    expect(shared.x).toBeLessThan(1200);
    expect(shared.y).toBeLessThan(900);
    expect(relaxed.frames.get("loose")!.x).toBeGreaterThan(-2000);
    expect(pairs(relaxed.frames)).toEqual([]);
  });

  it("moves a card off the spoke of a card behind it", () => {
    const relaxed = relaxGraphOrbits({
      bodies: [
        { id: "hub", frame: { x: 0, y: 0 }, count: 1, fixed: true },
        { id: "far", frame: { x: 0, y: -700 }, count: 1, fixed: true, hubs: ["hub"] },
        { id: "near", frame: { x: 0, y: -400 }, count: 1, fixed: false },
      ],
    });
    const near = outline(relaxed.frames.get("near")!);
    const spokeX = 136;
    expect(near.x > spokeX + 8 || near.x + near.width < spokeX - 8).toBe(true);
  });

  it("settles a card with no slot turn, or on top of the hub, to finite places a gap apart", () => {
    const bodies = ringOf(5, 200).map((body, index) =>
      index === 1
        ? { ...body, slot: { turn: Number.NaN, aspect: 2 } }
        : index === 2
          ? { ...body, frame: { x: 0, y: 0 } }
          : index === 3
            ? { ...body, floor: Number.POSITIVE_INFINITY, slot: { turn: 0.6, aspect: 0 } }
            : body,
    );
    const { frames } = relaxGraphOrbits({ bodies });
    expect(frames.size).toBe(6);
    for (const frame of frames.values()) {
      expect(Number.isFinite(frame.x) && Number.isFinite(frame.y)).toBe(true);
    }
    const settled = [...frames.values()];
    for (const [at, frame] of settled.entries()) {
      for (const other of settled.slice(at + 1)) expect(tooNear(frame, other)).toBe(false);
    }
  });

  it("keeps a card where it started when settling would send it off the board", () => {
    const { frames } = relaxGraphOrbits({
      bodies: [
        { id: "hub", frame: { x: 0, y: 0 }, count: 1, fixed: true },
        { id: "lane", frame: { x: 400, y: 0 }, count: 1, hubs: ["hub"], floor: 1e9 },
      ],
    });
    expect(frames.get("lane")).toEqual({ x: 400, y: 0 });
  });
});
