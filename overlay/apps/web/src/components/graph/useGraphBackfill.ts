import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useEffect, useRef } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import {
  applyGraphScans,
  beginGraphScans,
  EMPTY_GRAPH_SCAN_BATCH,
  graphHistoryLinks,
  graphScanDue,
  settleGraphScan,
  type GraphScanResult,
} from "./graphBackfill.logic";
import { readGraphThreadHistory } from "./graphHistoryRead";
import {
  EMPTY_GRAPH_READ_QUEUE,
  finishSenderRead,
  requestSenderRead,
  startSenderReads,
} from "./graphMessages.logic";
import { useGraphHistory } from "./graphViewPreferences";
import type { GraphSession } from "./useGraphSessions";

function stampOf(session: GraphSession): string {
  return session.thread.latestUserMessageAt ?? "";
}

async function scanSession(session: GraphSession): Promise<GraphScanResult | null> {
  const { environmentId, id } = session.thread;
  const stamp = stampOf(session);
  const history = await readGraphThreadHistory({ environmentId, threadId: id });
  if (history === null) return null;
  const links = graphHistoryLinks({
    key: session.key,
    items: history.items,
    firstRunIds: history.firstRunIds,
    keyOf: (threadId, threadEnvironmentId) =>
      scopedThreadKey(
        scopeThreadRef(
          threadEnvironmentId === undefined
            ? environmentId
            : EnvironmentId.make(threadEnvironmentId),
          ThreadId.make(threadId),
        ),
      ),
  });
  return { key: session.key, stamp, links };
}

/**
 * Reads each board session's recent history once, a few at a time, and stores the launches and
 * messages it finds in one write when the last read settles.
 */
export function useGraphBackfill(sessions: readonly GraphSession[]) {
  const [history, setHistory] = useGraphHistory();
  const taken = useRef(new Set<string>());
  const opening = useRef(true);
  const queue = useRef(EMPTY_GRAPH_READ_QUEUE);
  const batch = useRef(EMPTY_GRAPH_SCAN_BATCH);
  const live = useRef<ReadonlyMap<string, GraphSession>>(new Map());
  const scannedNow = useStableCallback(() => history.scanned);
  const apply = useStableCallback((results: readonly GraphScanResult[]) =>
    setHistory((current) => applyGraphScans(current, results)),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the history of sessions new to the board from their environments, once each
  useEffect(() => {
    const due = graphScanDue({
      sessions: sessions.map((session) => ({ key: session.key, stamp: stampOf(session) })),
      scanned: scannedNow(),
      taken: taken.current,
      opening: opening.current,
    });
    if (sessions.length > 0) opening.current = false;
    live.current = new Map(sessions.map((session) => [session.key, session] as const));
    if (due.length === 0) return;
    for (const key of due) {
      taken.current.add(key);
      queue.current = requestSenderRead(queue.current, key);
    }
    batch.current = beginGraphScans(batch.current, due);
    const settle = (key: string, result: GraphScanResult | null) => {
      queue.current = finishSenderRead(queue.current, key);
      const settled = settleGraphScan(batch.current, key, result);
      batch.current = settled.batch;
      if (settled.apply !== null) apply(settled.apply);
      pump();
    };
    const pump = () => {
      const { queue: started, start } = startSenderReads(queue.current);
      queue.current = started;
      for (const key of start) {
        const session = live.current.get(key);
        if (session === undefined) settle(key, null);
        else void scanSession(session).then((result) => settle(key, result));
      }
    };
    pump();
  }, [sessions, scannedNow, apply]);
}
