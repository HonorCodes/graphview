import { describe, expect, it } from "vite-plus/test";

import {
  addEdgeRun,
  detectAgentMessages,
  EMPTY_GRAPH_READ_QUEUE,
  endEdgeRun,
  finishSenderRead,
  requestSenderRead,
  startSenderReads,
  type GraphMessageStamp,
} from "./graphMessages.logic";

function stamp(
  latestUserMessageAt: string | null,
  latestUserAuthoredMessageAt: string | null | undefined,
  backgroundWake = false,
): GraphMessageStamp {
  return { latestUserMessageAt, latestUserAuthoredMessageAt, backgroundWake };
}

const T1 = "2026-12-08T10:00:00.000Z";
const T2 = "2026-12-08T10:01:00.000Z";
const T3 = "2026-12-08T10:01:01.000Z";

describe("agent message detection", () => {
  it("flags a thread whose user-role message advanced without a user-authored one", () => {
    const before = new Map([["lane", stamp(T1, T1)]]);
    expect(detectAgentMessages(before, new Map([["lane", stamp(T2, T1)]]))).toEqual(["lane"]);
  });

  it("ignores a message the user wrote", () => {
    const before = new Map([["lane", stamp(T1, T1)]]);
    expect(detectAgentMessages(before, new Map([["lane", stamp(T2, T2)]]))).toEqual([]);
  });

  it("ignores the thread's own reply, which leaves its user-role messages alone", () => {
    const before = new Map([["lane", stamp(T1, T1)]]);
    expect(detectAgentMessages(before, new Map([["lane", stamp(T1, T1)]]))).toEqual([]);
  });

  it("ignores background wakes, first sightings and servers that cannot tell", () => {
    const before = new Map([
      ["woken", stamp(T1, T1)],
      ["old-server", stamp(T1, undefined)],
    ]);
    const after = new Map([
      ["woken", stamp(T2, T1, true)],
      ["old-server", stamp(T2, undefined)],
      ["new", stamp(T2, T1)],
    ]);
    expect(detectAgentMessages(before, after)).toEqual([]);
  });

  it("reports two rapid messages between two updates as one", () => {
    const before = new Map([["lane", stamp(T1, T1)]]);
    expect(detectAgentMessages(before, new Map([["lane", stamp(T3, T1)]]))).toEqual(["lane"]);
  });
});

describe("sender reads", () => {
  it("runs at most three reads and folds repeat requests for a thread into one", () => {
    let queue = EMPTY_GRAPH_READ_QUEUE;
    for (const key of ["a", "b", "a", "c", "d", "d"]) queue = requestSenderRead(queue, key);
    const first = startSenderReads(queue);
    expect(first.start).toEqual(["a", "b", "c"]);
    expect(first.queue.pending).toEqual(["d"]);
    expect(requestSenderRead(first.queue, "a")).toBe(first.queue);
    const second = startSenderReads(finishSenderRead(first.queue, "b"));
    expect(second.start).toEqual(["d"]);
    expect(second.queue.active.toSorted()).toEqual(["a", "c", "d"]);
  });
});

describe("edge runs", () => {
  it("queues at most one more run while one is going, and ends cleanly", () => {
    let runs = addEdgeRun(new Map(), "edge", "sender");
    runs = addEdgeRun(runs, "edge", "sender");
    runs = addEdgeRun(runs, "edge", "sender");
    expect(runs.get("edge")).toEqual({ id: 0, from: "sender", queued: true });
    runs = endEdgeRun(runs, "edge");
    expect(runs.get("edge")).toEqual({ id: 1, from: "sender", queued: false });
    expect(endEdgeRun(runs, "edge").has("edge")).toBe(false);
  });
});
