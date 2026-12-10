/** What a thread shell says about its latest user-role messages. */
export interface GraphMessageStamp {
  readonly latestUserMessageAt: string | null;
  /** Undefined from servers that predate it: their agent messages cannot be told apart. */
  readonly latestUserAuthoredMessageAt: string | null | undefined;
  /** The latest run answers a background-work wake, which also arrives as a user-role message. */
  readonly backgroundWake: boolean;
}

/**
 * The threads that just received a message the user did not write: their latest user-role
 * message moved on while their latest user-authored one did not. A thread seen for the first
 * time, a user's own message, a wake and a thread's own reply never count.
 */
export function detectAgentMessages(
  previous: ReadonlyMap<string, GraphMessageStamp>,
  next: ReadonlyMap<string, GraphMessageStamp>,
): readonly string[] {
  const received: string[] = [];
  for (const [key, after] of next) {
    const before = previous.get(key);
    if (!before || after.latestUserAuthoredMessageAt === undefined || after.backgroundWake)
      continue;
    const advanced =
      after.latestUserMessageAt !== null &&
      (before.latestUserMessageAt === null ||
        after.latestUserMessageAt > before.latestUserMessageAt);
    if (advanced && after.latestUserAuthoredMessageAt === before.latestUserAuthoredMessageAt) {
      received.push(key);
    }
  }
  return received;
}

const GRAPH_MAX_SENDER_READS = 3;

/** Sender reads in flight, and the threads waiting for one. A thread is in at most one of them. */
export interface GraphReadQueue {
  readonly active: readonly string[];
  readonly pending: readonly string[];
}

export const EMPTY_GRAPH_READ_QUEUE: GraphReadQueue = { active: [], pending: [] };

/** Asks for a thread's sender; a thread already reading or waiting absorbs the request. */
export function requestSenderRead(queue: GraphReadQueue, key: string): GraphReadQueue {
  if (queue.active.includes(key) || queue.pending.includes(key)) return queue;
  return { ...queue, pending: [...queue.pending, key] };
}

/** Starts waiting reads up to the limit; returns the queue and the threads to read now. */
export function startSenderReads(queue: GraphReadQueue): {
  readonly queue: GraphReadQueue;
  readonly start: readonly string[];
} {
  const room = Math.max(0, GRAPH_MAX_SENDER_READS - queue.active.length);
  const start = queue.pending.slice(0, room);
  if (start.length === 0) return { queue, start };
  return {
    queue: { active: [...queue.active, ...start], pending: queue.pending.slice(room) },
    start,
  };
}

export function finishSenderRead(queue: GraphReadQueue, key: string): GraphReadQueue {
  return { ...queue, active: queue.active.filter((entry) => entry !== key) };
}

/** A message run on an edge, and whether one more is queued behind it. Ids count per edge. */
export interface GraphEdgeRun {
  readonly id: number;
  readonly from: string;
  readonly queued: boolean;
}

/** One run per message; messages arriving during a run queue at most one more. */
export function addEdgeRun(
  runs: ReadonlyMap<string, GraphEdgeRun>,
  edgeId: string,
  from: string,
): ReadonlyMap<string, GraphEdgeRun> {
  const next = new Map(runs);
  const current = runs.get(edgeId);
  next.set(edgeId, current ? { ...current, queued: true } : { id: 0, from, queued: false });
  return next;
}

export function endEdgeRun(
  runs: ReadonlyMap<string, GraphEdgeRun>,
  edgeId: string,
): ReadonlyMap<string, GraphEdgeRun> {
  const current = runs.get(edgeId);
  if (!current) return runs;
  const next = new Map(runs);
  if (current.queued) next.set(edgeId, { id: current.id + 1, from: current.from, queued: false });
  else next.delete(edgeId);
  return next;
}
