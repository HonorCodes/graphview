import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { useEffect, useRef } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { appAtomRegistry, subscribeAtomChanges } from "~/rpc/atomRegistry";
import { readThreadTurnItems } from "~/state/entities";
import { environmentThreadDetails, environmentThreadStateAtom } from "~/state/threads";
import {
  detectAgentMessages,
  EMPTY_GRAPH_READ_QUEUE,
  finishSenderRead,
  requestSenderRead,
  startSenderReads,
  type GraphMessageStamp,
} from "./graphMessages.logic";
import type { GraphSession } from "./useGraphSessions";

const SENDER_READ_TIMEOUT_MS = 5_000;
// The shell and the timeline carry their own clocks; a message is "the new one" within this slack.
const MESSAGE_CLOCK_SLACK_MS = 2_000;

function stampOf(session: GraphSession): GraphMessageStamp {
  return {
    latestUserMessageAt: session.thread.latestUserMessageAt,
    latestUserAuthoredMessageAt: session.thread.latestUserAuthoredMessageAt,
    backgroundWake: session.thread.source.latestRunBackgroundWake === true,
  };
}

function newestSender(ref: ScopedThreadRef, since: number): string | null | undefined {
  const items = readThreadTurnItems(ref);
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]!.item;
    if (item.type !== "user_message") continue;
    if (DateTime.toEpochMillis(item.updatedAt) < since - MESSAGE_CLOCK_SLACK_MS) return undefined;
    if (item.senderThreadId !== undefined) {
      return scopedThreadKey(scopeThreadRef(ref.environmentId, item.senderThreadId));
    }
    if (item.linkedSender !== undefined) {
      return scopedThreadKey(
        scopeThreadRef(item.linkedSender.environmentId, item.linkedSender.threadId),
      );
    }
    return null;
  }
  return undefined;
}

/**
 * Who sent a thread its newest message: holds the thread's detail open, the way hover prefetch
 * does, until the message shows up in its timeline, then lets go. Null when nobody did or it
 * never shows up.
 */
function readMessageSender(ref: ScopedThreadRef, since: number): Promise<string | null> {
  return new Promise((resolve) => {
    const release = appAtomRegistry.mount(
      environmentThreadStateAtom(ref.environmentId, ref.threadId),
    );
    let settled = false;
    let unsubscribe = () => {};
    const finish = (sender: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe();
      release();
      resolve(sender);
    };
    const timer = setTimeout(() => finish(null), SENDER_READ_TIMEOUT_MS);
    const check = () => {
      const sender = newestSender(ref, since);
      if (sender !== undefined) finish(sender);
    };
    unsubscribe = subscribeAtomChanges(environmentThreadDetails.quietThreadAtom(ref), check);
    check();
  });
}

/** Calls `onMessage(from, to)` when a session on the board sends one to another. */
export function useGraphMessages(
  sessions: readonly GraphSession[],
  onMessage: (from: string, to: string) => void,
) {
  const previous = useRef<ReadonlyMap<string, GraphMessageStamp> | null>(null);
  const queue = useRef(EMPTY_GRAPH_READ_QUEUE);
  const report = useStableCallback(onMessage);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- compares shells across updates and opens thread subscriptions to learn who sent a message
  useEffect(() => {
    const live = new Map(sessions.map((session) => [session.key, session] as const));
    const next = new Map(sessions.map((session) => [session.key, stampOf(session)] as const));
    const received = previous.current === null ? [] : detectAgentMessages(previous.current, next);
    previous.current = next;
    for (const key of received) queue.current = requestSenderRead(queue.current, key);
    const pump = () => {
      const { queue: started, start } = startSenderReads(queue.current);
      queue.current = started;
      for (const key of start) {
        const session = live.get(key);
        if (!session) {
          queue.current = finishSenderRead(queue.current, key);
          continue;
        }
        const since = Date.parse(session.thread.latestUserMessageAt ?? "") || 0;
        void readMessageSender(
          { environmentId: session.thread.environmentId, threadId: session.thread.id },
          since,
        ).then((sender) => {
          queue.current = finishSenderRead(queue.current, key);
          if (sender !== null && sender !== key) report(sender, key);
          pump();
        });
      }
    };
    pump();
  }, [sessions, report]);
}
