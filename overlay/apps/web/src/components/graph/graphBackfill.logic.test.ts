import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  applyGraphScans,
  beginGraphScans,
  EMPTY_GRAPH_HISTORY,
  EMPTY_GRAPH_SCAN_BATCH,
  graphHistoryLinks,
  graphScanDue,
  settleGraphScan,
  type GraphScanResult,
} from "./graphBackfill.logic";
import { graphLinks, indexGraphLinks } from "./graphLinks.logic";

function turnItem(fields: Record<string, unknown>): OrchestrationV2TurnItem {
  return { runId: null, ...fields } as unknown as OrchestrationV2TurnItem;
}

const keyOf = (threadId: string, environmentId = "env") => `${environmentId}:${threadId}`;

function result(key: string, stamp: string, delegations: [string, string][] = []): GraphScanResult {
  return { key, stamp, links: { delegations, messages: [] } };
}

describe("graphHistoryLinks", () => {
  it("reads launches, messages and their directions out of a history window", () => {
    const links = graphHistoryLinks({
      key: "env:conductor",
      firstRunIds: new Set(["run-1"]),
      keyOf,
      items: [
        turnItem({ type: "user_message", runId: "run-1", senderThreadId: "user-hub" }),
        turnItem({ type: "user_message", runId: "run-7", senderThreadId: "lane-a" }),
        turnItem({ type: "user_message", runId: "run-8", senderThreadId: "conductor" }),
        turnItem({ type: "user_message", runId: "run-9" }),
        turnItem({
          type: "user_message",
          runId: "run-10",
          linkedSender: { environmentId: "laptop", threadId: "far", title: "Far" },
        }),
        turnItem({ type: "thread_created", targetThreadId: "lane-a" }),
        turnItem({
          type: "dynamic_tool",
          toolName: "mcp__t3-code__t3_thread_launch",
          input: "Launch a lane for the ledger export (long prompt summarised)",
          output: { threadId: "lane-b" },
        }),
        turnItem({
          type: "dynamic_tool",
          toolName: "t3_thread_launch",
          input: { environmentId: "laptop", title: "Remote lane" },
          output: { threadId: "lane-r" },
        }),
        turnItem({ type: "dynamic_tool", toolName: "t3_thread_launch", input: {} }),
        turnItem({
          type: "dynamic_tool",
          toolName: "mcp__t3-code__t3_thread_send",
          input: { threadId: "lane-c", message: "status?" },
        }),
        turnItem({
          type: "dynamic_tool",
          toolName: "mcp__t3-code__t3_thread_read",
          input: { threadId: "lane-d" },
        }),
        turnItem({ type: "assistant_message", runId: "run-7", text: "lane-e" }),
      ],
    });
    expect(links).toEqual({
      delegations: [
        ["env:user-hub", "env:conductor"],
        ["env:conductor", "env:lane-a"],
        ["env:conductor", "env:lane-b"],
        ["env:conductor", "laptop:lane-r"],
      ],
      messages: [
        ["env:lane-a", "env:conductor"],
        ["laptop:far", "env:conductor"],
        ["env:conductor", "env:lane-c"],
      ],
    });
  });

  it("remembers a launch whose child is not on the board, and links it once the child appears", () => {
    const stored = applyGraphScans(EMPTY_GRAPH_HISTORY, [
      result("env:conductor", "t1", [["env:conductor", "env:later"]]),
    ]);
    const source = (key: string) => ({ key, delegatedBy: [], forkedFrom: [] });
    expect(graphLinks([source("env:conductor")], stored.messages, stored.delegations)).toEqual([]);
    const appeared = indexGraphLinks(
      graphLinks(
        [source("env:conductor"), source("env:later")],
        stored.messages,
        stored.delegations,
      ),
    );
    expect(appeared.delegatedChildren.get("env:conductor")).toBe(1);
  });
});

describe("graphScanDue", () => {
  const sessions = [
    { key: "new", stamp: "2026-12-08T10:00:00.000Z" },
    { key: "quiet", stamp: "2026-12-08T09:00:00.000Z" },
    { key: "messaged", stamp: "2026-12-08T11:00:00.000Z" },
    { key: "running", stamp: "" },
  ];
  const scanned = {
    quiet: "2026-12-08T09:00:00.000Z",
    messaged: "2026-12-08T10:30:00.000Z",
  };

  it("scans unscanned sessions, and on opening those messaged since their scan", () => {
    expect(graphScanDue({ sessions, scanned, taken: new Set(), opening: true })).toEqual([
      "new",
      "messaged",
      "running",
    ]);
    expect(graphScanDue({ sessions, scanned, taken: new Set(), opening: false })).toEqual([
      "new",
      "running",
    ]);
  });

  it("does nothing once every session is scanned or taken up", () => {
    expect(
      graphScanDue({
        sessions,
        scanned: { ...scanned, new: "2026-12-08T10:00:00.000Z" },
        taken: new Set(["messaged", "running"]),
        opening: true,
      }),
    ).toEqual([]);
  });
});

describe("graph scan batches", () => {
  it("applies nothing until the last scan out settles, then everything at once", () => {
    let batch = beginGraphScans(EMPTY_GRAPH_SCAN_BATCH, ["a", "b"]);
    batch = beginGraphScans(batch, ["b", "c"]);
    expect(batch.pending).toEqual(["a", "b", "c"]);

    const first = settleGraphScan(batch, "a", result("a", "t1", [["a", "x"]]));
    expect(first.apply).toBeNull();
    const failed = settleGraphScan(first.batch, "b", null);
    expect(failed.apply).toBeNull();
    const last = settleGraphScan(failed.batch, "c", result("c", "t3"));
    expect(last.batch).toEqual(EMPTY_GRAPH_SCAN_BATCH);
    expect(last.apply).toEqual([result("a", "t1", [["a", "x"]]), result("c", "t3")]);
  });

  it("applies nothing when every scan out failed", () => {
    const batch = beginGraphScans(EMPTY_GRAPH_SCAN_BATCH, ["a"]);
    expect(settleGraphScan(batch, "a", null)).toEqual({
      batch: EMPTY_GRAPH_SCAN_BATCH,
      apply: null,
    });
  });
});

describe("applyGraphScans", () => {
  it("marks each scanned session and adds each pair once, messages either way round", () => {
    const state = {
      delegations: [["hub", "a"]] as const,
      messages: [["a", "b"]] as const,
      scanned: { a: "t0" },
    };
    const next = applyGraphScans(state, [
      {
        key: "a",
        stamp: "t1",
        links: {
          delegations: [
            ["hub", "a"],
            ["a", "hub"],
          ],
          messages: [
            ["b", "a"],
            ["a", "c"],
          ],
        },
      },
      { key: "c", stamp: "", links: { delegations: [], messages: [["c", "a"]] } },
    ]);
    expect(next).toEqual({
      delegations: [
        ["hub", "a"],
        ["a", "hub"],
      ],
      messages: [
        ["a", "b"],
        ["a", "c"],
      ],
      scanned: { a: "t1", c: "" },
    });
  });

  it("returns the same state when a rescan finds nothing new", () => {
    const state = { delegations: [], messages: [["a", "b"]] as const, scanned: { a: "t1" } };
    expect(
      applyGraphScans(state, [
        { key: "a", stamp: "t1", links: { delegations: [], messages: [["b", "a"]] } },
      ]),
    ).toBe(state);
  });
});
