import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { ComposerHandleContext, type ComposerHandleRef } from "~/composerHandleContext";
import type { SideChatParentPanel } from "~/lib/sideChatPane";
import { useQuietThreadShell } from "~/state/entities";
import { environmentUnreachableAtom } from "~/state/presentation";
import { useEnvironmentShellStatus } from "~/state/shell";
import { useEnvironmentThread } from "~/state/threads";
import { isThreadRouteSnapshotAuthoritative, resolveThreadRouteRenderState } from "~/threadRoutes";
import ChatView from "../ChatView";
import { BackgroundThreadContext } from "../chat/backgroundThread";
import {
  swapTimelinePosition,
  type RememberedTimelinePosition,
} from "../chat/timelineScrollAnchoring";
import { useOpenThreadFamily } from "../ThreadRouteView";

/**
 * The real thread view in a board window, mounted the way a workflow step's pane mounts it: the
 * diff panel and terminal belong to the full view, so both lead there. `onMissing` runs once the
 * environment confirms the thread is gone.
 */
const setAsidePositions = new Map<string, RememberedTimelinePosition | undefined>();

/** Sets the thread's remembered timeline place aside once per open window; returns its key. */
function setAsideTimelinePosition(threadKey: string) {
  if (!setAsidePositions.has(threadKey)) {
    setAsidePositions.set(threadKey, swapTimelinePosition(threadKey, undefined));
  }
  return threadKey;
}

function restoreTimelinePosition(threadKey: string) {
  if (!setAsidePositions.has(threadKey)) return;
  swapTimelinePosition(threadKey, setAsidePositions.get(threadKey));
  setAsidePositions.delete(threadKey);
}

export default function GraphWindowThread(props: {
  /** The session's board key; a string, so the window's re-renders leave this view alone. */
  readonly threadKey: string;
  /** Filled by the thread view with its composer, as the full view's own handle is. */
  readonly composerRef: ComposerHandleRef;
  /** The window was just opened from its card and should take the keyboard once ready. */
  readonly focusWhenReady: boolean;
  readonly whenOpened: () => Promise<void>;
  /** Runs once the thread view is on screen and the window has finished opening. */
  readonly onReady: () => void;
  readonly onOpenFull: () => void;
  readonly onMissing: () => void;
}) {
  const threadRef = parseScopedThreadKey(props.threadKey)!;
  // A window always opens at the latest message: the thread view's remembered place, which the
  // full view keeps for its own return, is set aside while the window is open.
  const [setAside] = useState(() => setAsideTimelinePosition(props.threadKey));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- gives the full view its remembered place back when the window closes
  useEffect(() => {
    setAsideTimelinePosition(setAside);
    return () => restoreTimelinePosition(setAside);
  }, [setAside]);
  const gt = useGT();
  const shell = useQuietThreadShell(threadRef);
  const bootstrapComplete = isThreadRouteSnapshotAuthoritative(
    useEnvironmentShellStatus(threadRef.environmentId),
  );
  const environmentUnreachable = useAtomValue(environmentUnreachableAtom(threadRef.environmentId));
  const unlistedRef = shell === null ? threadRef : null;
  const unlistedThreadDetail = useEnvironmentThread(
    unlistedRef?.environmentId ?? null,
    unlistedRef?.threadId ?? null,
  );
  useOpenThreadFamily(threadRef, bootstrapComplete && unlistedRef !== null);
  const renderState = resolveThreadRouteRenderState({
    bootstrapComplete,
    serverThreadExists: shell !== null,
    serverThreadDeleted: shell?.deletedAt != null,
    unlistedThreadDetail,
    draftThreadExists: false,
    environmentUnreachable,
  });
  const missing = renderState === "missing";
  const onMissing = props.onMissing;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the window once its environment confirms the thread no longer exists
  useEffect(() => {
    if (missing) onMissing();
  }, [missing, onMissing]);
  const shown =
    renderState === "ready" || (renderState === "loading" && shell !== null)
      ? "thread"
      : renderState === "unreachable"
        ? "unreachable"
        : "loading";
  const { focusWhenReady, whenOpened, onReady } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the keyboard to the composer once the thread view is mounted and the window has finished growing out of its card
  useEffect(() => {
    if (!focusWhenReady || shown === "loading") return;
    let cancelled = false;
    void whenOpened().then(() => {
      if (!cancelled) onReady();
    });
    return () => {
      cancelled = true;
    };
  }, [focusWhenReady, shown, whenOpened, onReady]);
  const panel: SideChatParentPanel = {
    hostRef: threadRef,
    openToolDiff: props.onOpenFull,
    runShellCommand: props.onOpenFull,
  };
  if (shown === "unreachable") {
    return (
      <p className="p-3 text-xs text-muted-foreground" role="status">
        {gt`This thread is on an environment this app is not connected to.`}
      </p>
    );
  }
  if (shown === "loading") {
    return (
      <p className="p-3 text-xs text-muted-foreground" role="status">
        {gt`Loading the thread…`}
      </p>
    );
  }
  return (
    // The attribute is how the embedded chat knows the keyboard is meant for it.
    <div data-side-chat-pane className="flex min-h-0 flex-1 flex-col">
      <BackgroundThreadContext value>
        <ComposerHandleContext value={props.composerRef}>
          <ChatView
            environmentId={threadRef.environmentId}
            threadId={threadRef.threadId}
            routeKind="server"
            embedded={panel}
          />
        </ComposerHandleContext>
      </BackgroundThreadContext>
    </div>
  );
}
