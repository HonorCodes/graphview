import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { useEffect, useState } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { randomUUID } from "~/lib/utils";
import { readPreparedConnection, useEnvironmentsWithScope } from "~/state/session";
import {
  applyGraphTopics,
  countGraphTopicChanges,
  graphGroupMembers,
  graphTopicOutcome,
  graphTopicQueue,
  graphTopicRegroupKeys,
  isGraphTopicEstablished,
  type GraphGroupsState,
  type GraphTopicStatus,
} from "./graphGroups.logic";
import { classifyTopics } from "./graphTopicClassifier";
import {
  pickTopicEnvironment,
  type GraphTopicClassifierSession,
} from "./graphTopicClassifier.logic";
import type { GraphSession } from "./useGraphSessions";

const QUIET_MS = 2_000;

// Sessions whose model request failed stay provisional until the user regroups or the app restarts.
const failedThisRun = new Set<string>();

export interface GraphTopicModel {
  /** Sessions waiting for the model or in its request. */
  readonly categorising: ReadonlySet<string>;
  /** The latest model run on this board: running, its outcome, or null before the first. */
  readonly status: GraphTopicStatus | null;
  readonly canRegroup: boolean;
  readonly regroup: () => void;
}

interface TopicRun {
  readonly keys: ReadonlySet<string>;
}

/**
 * Sends sessions the board placed by title words to the text-generation model once, in batches
 * after a quiet spell, and moves them into the topics it names.
 */
export function useGraphTopicModel(input: {
  readonly sessions: readonly GraphSession[];
  readonly state: GraphGroupsState;
  readonly update: (change: (current: GraphGroupsState) => GraphGroupsState) => void;
  readonly autoGroup: boolean;
  readonly projectNameOf: (session: GraphSession) => string;
}): GraphTopicModel {
  const { sessions, state, update, autoGroup } = input;
  const [run, setRun] = useState<TopicRun | null>(null);
  const [status, setStatus] = useState<GraphTopicStatus | null>(null);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set(failedThisRun));
  const environments = [...new Set(sessions.map((session) => session.thread.environmentId))].map(
    (environmentId) => ({ environmentId }),
  );
  const operable = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const usable = environments
    .map(({ environmentId }) => environmentId)
    .filter((environmentId) => operable.has(environmentId));
  const liveKeys = sessions.map((session) => session.key);
  const enabled = autoGroup && usable.length > 0;
  const queue = enabled ? graphTopicQueue(state, liveKeys, failed) : [];
  const categorising = new Set([...queue, ...(run?.keys ?? [])]);

  const classifierSession = (session: GraphSession): GraphTopicClassifierSession => ({
    key: session.key,
    title: session.thread.title,
    projectName: input.projectNameOf(session),
    issueRefs: (session.thread.issues ?? []).map((issue) => issue.displayKey),
    lastMessageExcerpt: session.thread.source.latestVisibleMessage?.text ?? "",
  });

  const start = useStableCallback(async (keys: readonly string[]) => {
    if (run !== null || keys.length === 0) return;
    const byKey = new Map(sessions.map((session) => [session.key, session] as const));
    let remaining = keys.filter((key) => byKey.has(key));
    const environmentId = pickTopicEnvironment(
      remaining.map((key) => byKey.get(key)!.thread.environmentId),
      usable,
    );
    const prepared = environmentId === null ? null : readPreparedConnection(environmentId);
    if (prepared === null) return;
    setRun({ keys: new Set(remaining) });
    setStatus({ kind: "running" });
    const topicNames = new Set(
      [...graphGroupMembers(state, liveKeys).keys()]
        .filter((id) => isGraphTopicEstablished(state, id))
        .map((id) => state.groups[id]!.name),
    );
    let changed = 0;
    let reason: string | null = null;
    while (remaining.length > 0) {
      const batch = remaining.map((key) => byKey.get(key)!);
      const result = await classifyTopics({
        prepared,
        sessions: batch.map(classifierSession),
        existingTopics: [...topicNames],
      });
      if (result.keys.length === 0) break;
      if (result.reason !== null) {
        reason = result.reason;
        for (const key of result.keys) failedThisRun.add(key);
        setFailed(new Set(failedThisRun));
        console.warn("The topic model could not group sessions on the graph view.", {
          reason: result.reason,
          detail: result.detail,
        });
        break;
      }
      for (const topic of result.topics.values()) if (topic !== "") topicNames.add(topic);
      update((current) => {
        const next = applyGraphTopics(current, {
          keys: result.keys,
          topics: result.topics,
          reason: result.reason,
          newGroupId: () => `auto:${randomUUID()}`,
          liveGroupIds: new Set(graphGroupMembers(current, liveKeys).keys()),
        });
        changed += countGraphTopicChanges(current, next, result.keys);
        return next;
      });
      remaining = remaining.filter((key) => !result.keys.includes(key));
      setRun({ keys: new Set(remaining) });
    }
    setRun(null);
    setStatus(graphTopicOutcome({ reason, changed, at: new Date().toISOString() }));
  });

  const queueKey = queue.join("\n");
  const idle = run === null;
  const startQueued = useStableCallback(() => void start(queue));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- waits for new sessions to stop arriving, then asks the environment's model to group them in one request
  useEffect(() => {
    if (!idle || queueKey === "") return;
    const timer = setTimeout(startQueued, QUIET_MS);
    return () => clearTimeout(timer);
  }, [queueKey, idle, startQueued]);

  return {
    categorising,
    status,
    canRegroup: enabled && run === null,
    regroup: () => void start(graphTopicRegroupKeys(state, liveKeys)),
  };
}
