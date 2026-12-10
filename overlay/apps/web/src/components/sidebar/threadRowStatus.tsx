import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import {
  AlarmClockIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  MessageCircleQuestionIcon,
  ShieldQuestionIcon,
  UnplugIcon,
  UserRoundIcon,
} from "lucide-react";
import { msg, useGT, useMessages } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";
import { useNowMinute } from "../../hooks/useNowMinute";
import { formatRelativeTime, parseTimestampDate } from "../../timestampFormat";
import { cn } from "~/lib/utils";

const TOP_STATUS_ICONS = {
  connection: UnplugIcon,
  working: CircleDashedIcon,
  waiting: CircleDotDashedIcon,
  input: MessageCircleQuestionIcon,
  request: UserRoundIcon,
  approval: ShieldQuestionIcon,
  failed: CircleAlertIcon,
  done: CircleCheckIcon,
  woke: AlarmClockIcon,
} as const;

export function TopStatusIcon(props: { icon: keyof typeof TOP_STATUS_ICONS; className: string }) {
  const Icon = TOP_STATUS_ICONS[props.icon];
  return <Icon aria-hidden className={cn("shrink-0", props.className)} />;
}

export function isThreadRowWoke(input: {
  readonly lastVisitedAt: string | undefined;
  readonly wokeAt: string | null;
  readonly settledOverride: "settled" | "active" | null;
}): boolean {
  const lastVisitedDate =
    input.lastVisitedAt === undefined ? null : parseTimestampDate(input.lastVisitedAt);
  const wokeAtDate = input.wokeAt === null ? null : parseTimestampDate(input.wokeAt);
  return (
    wokeAtDate !== null &&
    (lastVisitedDate === null || lastVisitedDate < wokeAtDate) &&
    input.settledOverride !== "settled"
  );
}

/** The status a thread row shows in place of its time: label, icon and tone. */
export function useThreadRowTopStatus(input: {
  readonly status: ThreadListStatus;
  readonly isUnread: boolean;
  readonly isWoke: boolean;
  readonly goalActive: boolean;
}) {
  const gt = useGT();
  const { status, isUnread, isWoke } = input;
  const runStatus =
    status === "preparing" || status === "working"
      ? {
          label:
            status === "preparing"
              ? gt`Setting up`
              : input.goalActive
                ? gt({ context: "thread status: working on a goal" })`Goal`
                : gt({ context: "thread status" })`Working`,
          icon: "working" as const,
          className: "text-info-foreground",
        }
      : status === "waiting"
        ? {
            label: gt({ context: "thread status" })`Waiting`,
            icon: "waiting" as const,
            className: "text-muted-foreground",
          }
        : status === "approval"
          ? {
              label: gt({ context: "thread status: needs approval" })`Approval`,
              icon: "approval" as const,
              className: "text-warning-foreground",
            }
          : status === "input"
            ? {
                label: gt({ context: "thread status: needs user input" })`Input`,
                icon: "input" as const,
                className: "text-indigo-600 dark:text-indigo-300",
              }
            : status === "request"
              ? {
                  label: gt({ context: "thread status: guest request" })`Request`,
                  icon: "request" as const,
                  className: "text-guest-foreground",
                }
              : status === "limited"
                ? {
                    label: gt({ context: "thread status: usage limited" })`Limited`,
                    icon: "failed" as const,
                    className: "text-warning-foreground",
                  }
                : status === "failed"
                  ? {
                      label: gt({ context: "thread status" })`Failed`,
                      icon: "failed" as const,
                      className: "text-error-foreground",
                    }
                  : isWoke
                    ? {
                        label: gt({ context: "thread status: woke from snooze" })`Woke`,
                        icon: "woke" as const,
                        className: "text-warning-foreground",
                      }
                    : isUnread
                      ? {
                          label: gt({ context: "thread status" })`Done`,
                          icon: "done" as const,
                          className: "text-success-foreground",
                        }
                      : null;
  return status === "connecting" || status === "reconnecting" || status === "offline"
    ? {
        label:
          status === "connecting"
            ? gt`Connecting`
            : status === "reconnecting"
              ? gt`Reconnecting`
              : gt`Offline`,
        icon: "connection" as const,
        className: "text-muted-foreground",
      }
    : runStatus;
}

function compactSidebarTimeLabel(timestamp: string, nowMs: number, resolve: MessageResolver) {
  const parts = formatRelativeTime(timestamp, nowMs, resolve);
  if (parts === null) return "";
  return parts.suffix === null ? resolve(msg({ context: "relative time" })`now`) : parts.value;
}

// Subscribes to the minute tick itself, so only the label re-renders each
// minute. The minute is passed as the clock so it is the formatter's input.
export function RelativeTimeLabel(props: { timestamp: string | null }) {
  const nowMinute = useNowMinute();
  const m = useMessages();
  return props.timestamp === null
    ? null
    : compactSidebarTimeLabel(props.timestamp, Date.parse(`${nowMinute}:00.000Z`), m);
}
