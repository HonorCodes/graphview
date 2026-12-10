import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";

export type GraphPair = readonly [string, string];

/** What one thread's history says: `[launcher, launched]` and `[sender, receiver]` pairs. */
export interface GraphHistoryLinks {
  readonly delegations: readonly GraphPair[];
  readonly messages: readonly GraphPair[];
}

/** Links learned from history, and the history stamp each session was last scanned at. */
export interface GraphHistoryState {
  readonly delegations: readonly GraphPair[];
  readonly messages: readonly GraphPair[];
  readonly scanned: Readonly<Record<string, string>>;
}

export const EMPTY_GRAPH_HISTORY: GraphHistoryState = {
  delegations: [],
  messages: [],
  scanned: {},
};

const MAX_HISTORY_PAIRS = 2_000;
const MAX_SCANNED = 2_000;

/** Board key of a thread: in `environmentId` when given, else in the scanned thread's own. */
export type GraphThreadKeyOf = (threadId: string, environmentId?: string) => string;

function stringField(value: unknown, field: string): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const found = (value as Record<string, unknown>)[field];
  return typeof found === "string" && found !== "" ? found : undefined;
}

/**
 * Reads launches and messages out of a thread's history. A message that opens the thread's first
 * run is its launch; a launch tool call or a created-thread record names the threads it started.
 */
export function graphHistoryLinks(input: {
  readonly key: string;
  readonly items: readonly OrchestrationV2TurnItem[];
  readonly firstRunIds: ReadonlySet<string>;
  readonly keyOf: GraphThreadKeyOf;
}): GraphHistoryLinks {
  const { key, keyOf } = input;
  const delegations: GraphPair[] = [];
  const messages: GraphPair[] = [];
  const add = (into: GraphPair[], from: string, to: string) => {
    if (from !== to) into.push([from, to]);
  };
  for (const item of input.items) {
    switch (item.type) {
      case "user_message": {
        const sender =
          item.senderThreadId !== undefined
            ? keyOf(item.senderThreadId)
            : item.linkedSender !== undefined
              ? keyOf(item.linkedSender.threadId, item.linkedSender.environmentId)
              : null;
        if (sender === null) break;
        const opensThread = item.runId !== null && input.firstRunIds.has(item.runId);
        add(opensThread ? delegations : messages, sender, key);
        break;
      }
      case "thread_created":
        add(delegations, key, keyOf(item.targetThreadId));
        break;
      case "dynamic_tool": {
        const tool = resolveT3McpToolId(item.toolName);
        const environmentId = stringField(item.input, "environmentId");
        if (tool === "t3_thread_launch") {
          const launched = stringField(item.output, "threadId");
          if (launched !== undefined) add(delegations, key, keyOf(launched, environmentId));
        } else if (tool === "t3_thread_send") {
          const target = stringField(item.input, "threadId");
          if (target !== undefined) add(messages, key, keyOf(target, environmentId));
        }
        break;
      }
      default:
        break;
    }
  }
  return { delegations, messages };
}

/** A session on the board and the stamp of its latest user-role message. */
export interface GraphScanCandidate {
  readonly key: string;
  readonly stamp: string;
}

/**
 * Sessions to scan: never scanned, or, when the board opens, messaged since their last scan.
 * Sessions this board already took up are left alone.
 */
export function graphScanDue(input: {
  readonly sessions: readonly GraphScanCandidate[];
  readonly scanned: Readonly<Record<string, string>>;
  readonly taken: ReadonlySet<string>;
  readonly opening: boolean;
}): readonly string[] {
  return input.sessions
    .filter((session) => {
      if (input.taken.has(session.key)) return false;
      const marker = input.scanned[session.key];
      return marker === undefined || (input.opening && session.stamp > marker);
    })
    .map((session) => session.key);
}

export interface GraphScanResult {
  readonly key: string;
  readonly stamp: string;
  readonly links: GraphHistoryLinks;
}

/** Scans still out, and what the finished ones found. Applied together once none are out. */
export interface GraphScanBatch {
  readonly pending: readonly string[];
  readonly results: readonly GraphScanResult[];
}

export const EMPTY_GRAPH_SCAN_BATCH: GraphScanBatch = { pending: [], results: [] };

export function beginGraphScans(batch: GraphScanBatch, keys: readonly string[]): GraphScanBatch {
  const added = keys.filter((key) => !batch.pending.includes(key));
  return added.length === 0 ? batch : { ...batch, pending: [...batch.pending, ...added] };
}

/**
 * Settles one scan; a failed one (`null`) leaves no marker, so the next board tries it again.
 * Returns the results to apply once the last scan out settles.
 */
export function settleGraphScan(
  batch: GraphScanBatch,
  key: string,
  result: GraphScanResult | null,
): { readonly batch: GraphScanBatch; readonly apply: readonly GraphScanResult[] | null } {
  const pending = batch.pending.filter((entry) => entry !== key);
  const results = result === null ? batch.results : [...batch.results, result];
  if (pending.length > 0) return { batch: { pending, results }, apply: null };
  return { batch: EMPTY_GRAPH_SCAN_BATCH, apply: results.length > 0 ? results : null };
}

function pairId(pair: GraphPair, ordered: boolean): string {
  const [a, b] = ordered || pair[0] < pair[1] ? pair : [pair[1], pair[0]];
  return `${a}\u0000${b}`;
}

function mergePairs(
  current: readonly GraphPair[],
  found: readonly GraphPair[],
  ordered: boolean,
): readonly GraphPair[] {
  const known = new Set(current.map((pair) => pairId(pair, ordered)));
  const added: GraphPair[] = [];
  for (const pair of found) {
    const id = pairId(pair, ordered);
    if (known.has(id)) continue;
    known.add(id);
    added.push(pair);
  }
  return added.length === 0 ? current : [...current, ...added].slice(-MAX_HISTORY_PAIRS);
}

/**
 * Adds what the scans found and marks each scanned session. Pairs naming a thread not on the
 * board are kept, so they link once it appears; the oldest go first past the cap.
 */
export function applyGraphScans(
  state: GraphHistoryState,
  results: readonly GraphScanResult[],
): GraphHistoryState {
  const delegations = mergePairs(
    state.delegations,
    results.flatMap((result) => result.links.delegations),
    true,
  );
  const messages = mergePairs(
    state.messages,
    results.flatMap((result) => result.links.messages),
    false,
  );
  const markersChanged = results.some((result) => state.scanned[result.key] !== result.stamp);
  if (delegations === state.delegations && messages === state.messages && !markersChanged) {
    return state;
  }
  const scanned = { ...state.scanned };
  for (const result of results) {
    delete scanned[result.key];
    scanned[result.key] = result.stamp;
  }
  return {
    delegations,
    messages,
    scanned: Object.fromEntries(Object.entries(scanned).slice(-MAX_SCANNED)),
  };
}
