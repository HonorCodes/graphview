import type { Edge, Node } from "@xyflow/react";
import { describe, expect, it } from "vite-plus/test";

import {
  applyGraphFlowChanges,
  mergeGraphFlowEdges,
  mergeGraphFlowNodes,
} from "./graphFlowNodes.logic";

function card(id: string, x: number, extra: Partial<Node> = {}): Node {
  return {
    id,
    position: { x, y: 0 },
    className: "card",
    data: { title: id, session: { key: id, links: [`${id}-link`] } },
    ...extra,
  };
}

describe("mergeGraphFlowNodes", () => {
  it("keeps the drawn array and objects when the board lays out the same nodes again", () => {
    const shown = [card("a", 0, { measured: { width: 272, height: 70 } }), card("b", 400)];
    const merged = mergeGraphFlowNodes(shown, [card("a", 0), card("b", 400)]);
    expect(merged).toBe(shown);
    expect(merged[0]?.measured).toEqual({ width: 272, height: 70 });
  });

  it("replaces only a changed node, which keeps the size the canvas measured", () => {
    const a = card("a", 0, { measured: { width: 272, height: 70 } });
    const b = card("b", 400, { measured: { width: 272, height: 96 } });
    const merged = mergeGraphFlowNodes([a, b], [card("a", 0), card("b", 400, { selected: true })]);
    expect(merged[0]).toBe(a);
    expect(merged[1]).not.toBe(b);
    expect(merged[1]).toMatchObject({ selected: true, measured: { width: 272, height: 96 } });
  });

  it("keeps the place of a node being dragged, and takes the laid-out place after release", () => {
    const dragged = card("a", 120, { dragging: true });
    const during = mergeGraphFlowNodes([dragged], [card("a", 0, { className: "other" })]);
    expect(during[0]?.position).toEqual({ x: 120, y: 0 });
    expect(during[0]?.className).toBe("other");
    const released = mergeGraphFlowNodes([card("a", 120, { dragging: false })], [card("a", 300)]);
    expect(released[0]?.position).toEqual({ x: 300, y: 0 });
  });

  it("holds the canvas's selection while a gesture keeps it", () => {
    const shown = [card("a", 0, { selected: true })];
    expect(mergeGraphFlowNodes(shown, [card("a", 0)], { keepSelection: true })).toBe(shown);
    const moved = mergeGraphFlowNodes(shown, [card("a", 50)], { keepSelection: true });
    expect(moved[0]).toMatchObject({ selected: true, position: { x: 50, y: 0 } });
    expect(mergeGraphFlowNodes(shown, [card("a", 0)])[0]?.selected).toBeUndefined();
  });

  it("keeps every drawn place outside a stack while something is held, and adds arrivals", () => {
    const loose = card("a", 0);
    const member = card("m", 10, { parentId: "group:s" });
    const shown = [loose, member];
    const next = [card("a", 300), card("m", 40, { parentId: "group:s" }), card("n", 600)];
    const held = mergeGraphFlowNodes(shown, next, { keepSelection: true, keepPlaces: true });
    expect(held.map((node) => [node.id, node.position.x])).toEqual([
      ["a", 0],
      ["m", 40],
      ["n", 600],
    ]);
    expect(held[0]).toBe(loose);
    const released = mergeGraphFlowNodes(held, next);
    expect(released[0]?.position).toEqual({ x: 300, y: 0 });
  });

  it("treats a rebuilt session with a different link as changed", () => {
    const shown = [card("a", 0)];
    const next = { ...card("a", 0), data: { title: "a", session: { key: "a", links: ["x"] } } };
    expect(mergeGraphFlowNodes(shown, [next])[0]).not.toBe(shown[0]);
  });

  it("adds new nodes and drops gone ones", () => {
    const a = card("a", 0);
    const merged = mergeGraphFlowNodes([a, card("b", 1)], [card("c", 2), card("a", 0)]);
    expect(merged.map((node) => node.id)).toEqual(["c", "a"]);
    expect(merged[1]).toBe(a);
  });
});

describe("applyGraphFlowChanges", () => {
  it("records measured sizes and drag places, leaving untouched nodes as they are", () => {
    const a = card("a", 0);
    const b = card("b", 400);
    const next = applyGraphFlowChanges(
      [a, b],
      [
        { id: "a", type: "dimensions", dimensions: { width: 272, height: 70 } },
        { id: "a", type: "position", position: { x: 10, y: 20 }, dragging: true },
      ],
    );
    expect(next[0]).toMatchObject({
      measured: { width: 272, height: 70 },
      position: { x: 10, y: 20 },
      dragging: true,
    });
    expect(next[1]).toBe(b);
  });

  it("leaves selection to the board unless a gesture holds it", () => {
    const nodes = [card("a", 0)];
    const change = [{ id: "a", type: "select", selected: true } as const];
    expect(applyGraphFlowChanges(nodes, change)).toBe(nodes);
    expect(applyGraphFlowChanges(nodes, change, { select: true })[0]?.selected).toBe(true);
  });
});

describe("mergeGraphFlowEdges", () => {
  const edge = (id: string, ends: readonly string[], lit = false): Edge => ({
    id,
    source: "a",
    target: "b",
    data: { ends: [...ends], lit },
  });

  it("keeps unchanged edges and replaces one whose data changed", () => {
    const shown = [edge("ab", ["a", "b"]), edge("bc", ["b", "c"])];
    expect(mergeGraphFlowEdges(shown, [edge("ab", ["a", "b"]), edge("bc", ["b", "c"])])).toBe(
      shown,
    );
    const merged = mergeGraphFlowEdges(shown, [
      edge("ab", ["a", "b"], true),
      edge("bc", ["b", "c"]),
    ]);
    expect(merged[0]).not.toBe(shown[0]);
    expect(merged[1]).toBe(shown[1]);
  });
});
