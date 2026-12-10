import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import type { ThreadId } from "@t3tools/contracts";
import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";

import {
  useDelegatedUnderParent,
  useQuietThreadShells,
  useServerConfigs,
} from "../../state/entities";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt, useSnoozeWakeClock } from "../Sidebar.logic";
import { isThreadRowWoke } from "../sidebar/threadRowStatus";
import { compareGraphAttention, graphAttentionRank } from "./GraphView.logic";

export interface GraphSession {
  readonly key: string;
  readonly thread: EnvironmentThreadShell;
  readonly status: ThreadListStatus;
  readonly isUnread: boolean;
  readonly isWoke: boolean;
  /** Board keys of the sessions that delegated this one, or that it was forked from. */
  readonly delegatedBy: readonly string[];
  readonly forkedFrom: readonly string[];
}

function linkSourcesOf(thread: EnvironmentThreadShell) {
  const keyOf = (environmentId: EnvironmentThreadShell["environmentId"], threadId: ThreadId) =>
    scopedThreadKey(scopeThreadRef(environmentId, threadId));
  const delegatedBy: string[] = [];
  const forkedFrom: string[] = [];
  const parent = thread.lineage.parentThreadId;
  if (parent !== null) {
    (thread.lineage.relationshipToParent === "fork" ? forkedFrom : delegatedBy).push(
      keyOf(thread.environmentId, parent),
    );
  }
  if (thread.delegatedFrom) {
    delegatedBy.push(keyOf(thread.delegatedFrom.environmentId, thread.delegatedFrom.threadId));
  }
  if (thread.forkedFrom?.type === "run") {
    forkedFrom.push(keyOf(thread.environmentId, thread.forkedFrom.threadId));
  }
  return { delegatedBy, forkedFrom };
}

/** The sessions the sidebar lists as live (Pinned, the inbox and Working), most urgent first. */
export function useGraphSessions(): readonly GraphSession[] {
  const threads = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const serverConfigs = useServerConfigs();
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const now = new Date(useSnoozeWakeClock(threads)).toISOString();
  const partition = partitionThreadList({
    threads,
    now,
    delegatedUnderParent,
    snoozeEnvironmentIds: serverConfigs,
    settlementEnvironmentIds: serverConfigs,
    workingShelfEnabled: true,
  });
  return [...partition.pinnedThreads, ...partition.activeThreads, ...partition.workingThreads]
    .map((thread) => {
      const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
      const lastVisitedAt = resolveThreadLastVisitedAt(
        thread.lastVisitedAt,
        localLastVisitedAtById[key],
      );
      const status = resolveThreadListRowStatus({ ...thread, lastVisitedAt });
      const isUnread = hasUnseenCompletion({ ...thread, lastVisitedAt });
      const isWoke = isThreadRowWoke({
        lastVisitedAt,
        wokeAt: threadWokeAt(thread, { now }),
        settledOverride: thread.settledOverride,
      });
      return {
        session: { key, thread, status, isUnread, isWoke, ...linkSourcesOf(thread) },
        attention: {
          key,
          rank: graphAttentionRank({ status, isUnread: isUnread || isWoke }),
          activityAt: resolveThreadActivityTimestamp(thread),
        },
      };
    })
    .toSorted((a, b) => compareGraphAttention(a.attention, b.attention))
    .map((entry) => entry.session);
}
