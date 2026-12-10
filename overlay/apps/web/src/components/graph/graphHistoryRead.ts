import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { OrchestrationV2TurnItem, ScopedThreadRef } from "@t3tools/contracts";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { threadProjectionRead } from "~/state/orchestration";

const HISTORY_READ_TIMEOUT_MS = 10_000;

export interface GraphThreadHistory {
  readonly items: readonly OrchestrationV2TurnItem[];
  readonly firstRunIds: ReadonlySet<string>;
}

/**
 * The thread's latest history window in one read, without subscribing to it: the server caps a
 * window that carries turn items at a fixed row count, however long the thread is.
 */
export async function readGraphThreadHistory(
  ref: ScopedThreadRef,
): Promise<GraphThreadHistory | null> {
  const result = await runAtomCommand(
    appAtomRegistry,
    threadProjectionRead,
    {
      environmentId: ref.environmentId,
      input: {
        threadId: ref.threadId,
        fields: ["runs", "turnItems"],
        acceptPrunedOffWindowMessages: true,
        omitCheckpointFiles: true,
      },
    },
    {
      reportFailure: false,
      reportDefect: false,
      signal: AbortSignal.timeout(HISTORY_READ_TIMEOUT_MS),
    },
  );
  if (result._tag !== "Success") return null;
  return {
    items: result.value.turnItems,
    firstRunIds: new Set(
      result.value.runs.filter((run) => run.ordinal === 1).map((run) => String(run.id)),
    ),
  };
}
