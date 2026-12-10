import { useAtomMount, useAtomValue } from "@effect/atom-react";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadCurrentPullRequestLink } from "@t3tools/client-runtime/thread-pull-requests";
import { resolveEnvironmentMachineKind, type ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { plural, part, useGT, useMessages } from "gt-react";
import { useEffect, useState, type CSSProperties, type MouseEvent } from "react";

import {
  HandIcon,
  MapPinIcon,
  MessageCircleQuestionIcon,
  PinIcon,
  ShieldAlertIcon,
} from "lucide-react";

import { useThreadHasUnsentDraft } from "~/composerDraftStore";
import { useClientSettings } from "~/hooks/useSettings";
import { useSupportsMultiplePullRequests } from "~/hooks/useSupportsMultiplePullRequests";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { useEnvironment } from "~/state/environments";
import { useProject } from "~/state/entities";
import { useSidebarLinkedIssueState } from "~/state/issues";
import { useSharedThreadPullRequestBadge } from "~/state/pullRequests";
import { useEnvironmentQuery } from "~/state/query";
import { useThreadRunningTerminalIds } from "~/state/terminalSessions";
import { vcsBranchRevalidation, vcsEnvironment } from "~/state/vcs";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";
import { ThreadDetailsIssueRows } from "../chat/ThreadDetailsIssueRows";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { IssueGlyph, issueStatePresentation } from "../issue/issuePresentation";
import { ProjectFavicon } from "../ProjectFavicon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { sidebarProviderEntriesAtom } from "../Sidebar";
import {
  useRetainedValue,
  useSidebarRowSubscriptionLease,
  withoutRemovedCheckout,
} from "../Sidebar.logic";
import { resolveSidebarRowLayout } from "../sidebar/sidebarRowLayout";
import {
  SidebarDraftIndicator,
  SidebarProviderStack,
  SidebarSubagentsBadge,
} from "../sidebar/SidebarThreadRow";
import {
  RelativeTimeLabel,
  TopStatusIcon,
  useThreadRowTopStatus,
} from "../sidebar/threadRowStatus";
import {
  LINKED_ITEMS_PREVIEW_LIMIT,
  LinkedItemsOverflow,
  prStatusIndicator,
  ThreadLinkBadge,
  ThreadPullRequestBadgeControl,
  ThreadTerminalStatusButton,
  ThreadWorktreeIndicator,
  useLinkedThreadPullRequestWithSupport,
} from "../ThreadStatusIndicators";
import { MiddleTruncate } from "../ui/middle-truncate";
import { Badge } from "../ui/badge";
import { InlineButton } from "../ui/button";
import type { GraphHubSummary } from "./graphLinks.logic";
import { type GraphZoomLevel } from "./graphZoom.logic";
import { GRAPH_MOTION_MS, GRAPH_STAGGER_MS, useGraphMotion } from "./graphMotion";
import { graphNeedsYouStatus, type GraphNeedsYouStatus } from "./graphNeedsYou.logic";
import { useGraphPing } from "./graphPing";
import { graphHueStyle } from "./graphHue";
import { GraphTopicLabel } from "./GraphTopicLabel";
import {
  GRAPH_CARD_HEIGHT,
  GRAPH_CARD_WIDTH,
  graphStackMemberOffset,
  graphStackSize,
} from "./GraphView.logic";
import { GraphGroupNameInput } from "./GraphNameInput";
import { createGraphSignal, useGraphSignal, type GraphSignal } from "./graphSignal";
import { useGraphWindowPointer, type GraphWindowPointer } from "./graphWindowPointer";
import type { GraphSession } from "./useGraphSessions";

export interface GraphCardData {
  readonly [key: string]: unknown;
  readonly session: GraphSession;
  readonly hue: number | null;
  /** Its place in a stack, and which stack is fanned out; null for a card on its own. */
  readonly stack: {
    readonly groupId: string;
    readonly index: number;
    readonly size: number;
    readonly fanned: GraphSignal<string | null>;
  } | null;
  /** The node a drag would drop onto now; a card reads only whether that is itself. */
  readonly dropTarget: GraphSignal<string | null>;
  /** The session the next Tab would pick, while the view rests and nothing is picked. */
  readonly nextCue: GraphSignal<string | null>;
  /** Linked into two or more other topics: its linked sessions, and how many need the user. */
  readonly hub: GraphHubSummary | null;
  /** Waiting for the topic model to place it. */
  readonly categorising: boolean;
  /** Hover and focus of the board's windows: the card looks selected while its window is pointed at. */
  readonly windowPointer: GraphWindowPointer;
  /** The topic of a card alone in it, shown as a light tab above the card; null in a stack. */
  readonly topicName: string | null;
  /** The topic of a card alone in it, named on its label far out even with tabs hidden. */
  readonly topicLabel: string | null;
  /** How much of the session the board's zoom leaves room for. */
  readonly level: GraphZoomLevel;
  /** Its session's window is open on the board, so a wait there is already in front of the user. */
  readonly windowOpen: boolean;
  /** The title is being edited in place; the edit ends with the new title, or null to cancel. */
  readonly renaming: boolean;
  readonly onRenameEnd: (key: string, title: string | null) => void;
  /** Pinned where it is: no layout, Tidy included, moves it. */
  readonly pinned: boolean;
}

export type GraphSessionNodeType = Node<GraphCardData, "session">;

const EMPTY_PROVIDER_ENTRIES = new Map();
const NOT_STACKED = createGraphSignal<string | null>(null);

export function useOpenGraphThread() {
  const navigate = useNavigate();
  return (threadRef: ScopedThreadRef) =>
    navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(threadRef) });
}

/** The items the user's sidebar row layout shows, so a card shows the same ones. */
function useSidebarRowItemsShown(): ReadonlySet<string> {
  const stored = useClientSettings((settings) => settings.sidebarRowLayout);
  const layout = resolveSidebarRowLayout(stored);
  return new Set([...layout.top, ...layout.middle, ...layout.bottom].map((token) => token.id));
}

export const GRAPH_STATUS_COLOR: Record<GraphSession["status"], string> = {
  input: "var(--color-indigo-500)",
  approval: "var(--warning)",
  request: "var(--guest)",
  limited: "var(--warning)",
  failed: "var(--destructive)",
  preparing: "var(--info)",
  working: "var(--info)",
  waiting: "var(--muted-foreground)",
  ready: "var(--success)",
  connecting: "var(--muted-foreground)",
  reconnecting: "var(--muted-foreground)",
  offline: "var(--muted-foreground)",
};

export const GRAPH_NEEDS_YOU_ICON: Record<GraphNeedsYouStatus, typeof PinIcon> = {
  input: MessageCircleQuestionIcon,
  approval: ShieldAlertIcon,
  request: HandIcon,
};

/** Names what a waiting session waits for, on the card's top edge. */
function GraphNeedsYouBadge({ status }: { readonly status: GraphNeedsYouStatus }) {
  const gt = useGT();
  const label =
    status === "input"
      ? gt`Needs input`
      : status === "approval"
        ? gt`Needs approval`
        : gt({ context: "a guest's request waits on the user" })`Request`;
  const Icon = GRAPH_NEEDS_YOU_ICON[status];
  return (
    <span
      data-graph-needs-you-badge=""
      style={{ "--label": GRAPH_STATUS_COLOR[status] } as CSSProperties}
      className="pointer-events-none absolute -top-2.5 right-3 z-10 flex h-5 items-center gap-1 rounded-full border border-(--label) px-2 text-2xs font-semibold text-foreground shadow-sm"
    >
      <Icon aria-hidden className="size-3 text-(--label)" />
      {label}
    </span>
  );
}

/** Edges attach to these; nothing can be connected by hand. */
export function GraphNodeHandles() {
  return (
    <>
      <Handle type="target" position={Position.Top} isConnectable={false} className="invisible" />
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className="invisible"
      />
    </>
  );
}

export function GraphSessionNode({ id, data, selected }: NodeProps<GraphSessionNodeType>) {
  const windowAssociated = useGraphWindowPointer(
    data.windowPointer,
    (state) => state.hoveredWindow === id || state.focusedWindow === id,
  );
  const { session } = data;
  const dropTarget = useGraphSignal(data.dropTarget, (target) => target === id);
  const next = useGraphSignal(data.nextCue, (key) => key === id);
  const fanned = useGraphSignal(
    data.stack?.fanned ?? NOT_STACKED,
    (groupId) => groupId !== null && groupId === data.stack?.groupId,
  );
  const behind = data.stack !== null && data.stack.index > 0 && !fanned;
  const chip = data.level === "chips";
  const labels = data.level === "labels";
  const shownSelected = selected || windowAssociated;
  const needsYou = graphNeedsYouStatus(session.status);
  const motion = useGraphMotion();
  const [ring, clearRing] = useGraphPing(
    needsYou !== null,
    selected || data.windowOpen,
    motion && !labels,
  );
  const front = !behind && !chip;
  // Zoomed out to labels, a card shrinks into its topic's label: its stack's, or its own.
  const towardLabel = data.stack === null ? { x: 0, y: 0 } : stackLabelOffset(data.stack);
  const delay = (data.stack?.index ?? 0) * GRAPH_STAGGER_MS;
  // A card shrinks into its label and only then leaves the page; zooming back in brings it back
  // at once, growing out of the label. A zoom reversed mid-way turns the shrink around.
  const [cardShown, setCardShown] = useState(!labels);
  const [returning, setReturning] = useState(false);
  if (!labels && !cardShown) {
    setCardShown(true);
    setReturning(true);
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- unmounts the card once it has finished shrinking into its label, so far out the board draws labels alone
  useEffect(() => {
    if (!labels) return;
    const timer = setTimeout(() => setCardShown(false), GRAPH_MOTION_MS.move + delay);
    return () => clearTimeout(timer);
  }, [labels, delay]);
  const layerStyle = {
    "--graph-to-label-x": `${towardLabel.x}px`,
    "--graph-to-label-y": `${towardLabel.y}px`,
    transitionDelay: `${delay}ms`,
    animationDelay: `${delay}ms`,
  } as CSSProperties;
  return (
    <>
      <GraphNodeHandles />
      {labels && data.stack === null ? (
        <GraphTopicLabel
          name={data.topicLabel ?? session.thread.title}
          hue={data.topicLabel === null ? null : data.hue}
          count={data.topicLabel === null ? null : 1}
          needsYou={graphNeedsYouStatus(session.status) === null ? 0 : 1}
          hub={data.hub !== null}
          selected={shownSelected}
          titles={[session.thread.title]}
          index={0}
        />
      ) : null}
      {cardShown ? (
        <div
          data-graph-card-layer=""
          data-graph-returning={returning ? "" : undefined}
          style={layerStyle}
          className={cn(
            "size-full transition-[opacity,translate,scale] duration-(--graph-move) ease-(--graph-ease)",
            labels &&
              "pointer-events-none translate-x-(--graph-to-label-x) translate-y-(--graph-to-label-y) scale-40 opacity-0",
          )}
        >
          {!labels && data.topicName !== null && data.hue !== null ? (
            <div
              data-graph-topic-tab=""
              style={graphHueStyle(data.hue)}
              className={cn(
                "pointer-events-none absolute bottom-full left-0 mb-1 flex h-5 max-w-full items-center gap-1.5 rounded-md border border-graph-hue/25 bg-card/80 px-2 text-xs text-muted-foreground",
                chip && "origin-bottom-left scale-(--graph-chip-scale)",
              )}
            >
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--graph-hue)" />
              <span className="truncate">{data.topicName}</span>
            </div>
          ) : null}
          <GraphSessionCard
            {...data}
            selected={shownSelected}
            chip={chip}
            dropping={dropTarget}
            behind={behind}
          />
          {next && !selected ? (
            <span
              aria-hidden
              data-graph-next=""
              className="pointer-events-none absolute inset-0 rounded-xl border border-dashed border-ring/45"
            />
          ) : null}
          {needsYou !== null && front ? <GraphNeedsYouBadge status={needsYou} /> : null}
          {data.pinned && !behind ? (
            <GraphPinMarker className="absolute -top-2 left-2 z-1" />
          ) : null}
          {ring !== null && needsYou !== null ? (
            <span
              key={ring}
              aria-hidden
              data-graph-ping=""
              style={{ "--label": GRAPH_STATUS_COLOR[needsYou] } as CSSProperties}
              onAnimationEnd={() => clearRing(ring)}
              className="pointer-events-none absolute inset-0 rounded-xl"
            />
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** Marks a unit pinned where it is, saying how to unpin it. */
export function GraphPinMarker({ className }: { className?: string }) {
  const gt = useGT();
  const label = gt`Pinned in place. Press P or use the menu to unpin.`;
  return (
    <SharedTooltipTrigger
      render={
        <span
          role="img"
          aria-label={label}
          data-graph-pin-marker=""
          className={cn(
            "flex size-4.5 items-center justify-center rounded-full border border-border bg-popover text-muted-foreground shadow-sm/5",
            className,
          )}
        />
      }
      label={label}
      side="top"
    >
      <MapPinIcon aria-hidden className="size-2.5" />
    </SharedTooltipTrigger>
  );
}

/** From a stacked card's centre to its stack's centre, where the stack's label sits. */
function stackLabelOffset(stack: { readonly index: number; readonly size: number }) {
  const offset = graphStackMemberOffset(stack.index, false);
  const size = graphStackSize(stack.size);
  return {
    x: size.width / 2 - (offset.x + GRAPH_CARD_WIDTH / 2),
    y: size.height / 2 - (offset.y + GRAPH_CARD_HEIGHT / 2),
  };
}

function GraphSessionCard(
  props: GraphCardData & {
    readonly selected: boolean;
    readonly chip: boolean;
    readonly dropping: boolean;
    readonly behind: boolean;
  },
) {
  const { session, hue, behind, dropping, selected, chip, hub, categorising } = props;
  const { thread } = session;
  const gt = useGT();
  const sessionNameLabel = gt`Session name`;
  const topStatus = useThreadRowTopStatus({
    status: session.status,
    isUnread: session.isUnread,
    isWoke: session.isWoke,
    goalActive: thread.goal?.status === "active",
  });
  // A scaled chip takes no room, so a loose card, sized by its content, would shrink round the
  // unscaled chip and clip it: a chip keeps a card's height.
  const statusStyle = {
    ...graphHueStyle(hue),
    "--label": GRAPH_STATUS_COLOR[session.status],
    ...(chip ? { height: GRAPH_CARD_HEIGHT } : {}),
  } as CSSProperties;
  return (
    <div
      data-graph-card={session.key}
      data-graph-hub-card={hub !== null ? "" : undefined}
      data-graph-needs-you={graphNeedsYouStatus(session.status) ?? undefined}
      data-graph-chip={chip ? "" : undefined}
      style={statusStyle}
      className={cn(
        "relative size-full overflow-hidden rounded-xl border text-card-foreground shadow-sm/5",
        "transition-[translate,scale,box-shadow,border-color,background-color] duration-150 ease-(--graph-ease)",
        !behind &&
          "group-hover/graph-node:-translate-y-px group-hover/graph-node:shadow-md/10 group-active/graph-node:scale-99",
        "group-[.dragging]/graph-node:translate-y-0 group-[.dragging]/graph-node:scale-103 group-[.dragging]/graph-node:shadow-xl/25",
        "group-focus-visible/graph-node:ring-2 group-focus-visible/graph-node:ring-inset group-focus-visible/graph-node:ring-ring",
        hue !== null && "border-graph-hue/30 shadow-lg shadow-graph-hue/8",
        graphNeedsYouStatus(session.status) === null &&
          (selected
            ? "border-foreground/30"
            : hue === null && "border-border hover:border-foreground/20"),
        hub !== null && "border-dashed",
        selected && "[--graph-card-tint:var(--accent)]",
        chip &&
          hue !== null &&
          "[--graph-card-tint:color-mix(in_srgb,var(--graph-hue)_15%,transparent)]",
        dropping && "scale-102 ring-2 ring-primary ring-inset",
      )}
    >
      {hue !== null ? (
        <span aria-hidden className="absolute inset-y-0 left-0 w-0.75 bg-graph-hue" />
      ) : null}
      {chip ? (
        behind ? null : (
          <div className="flex h-(--graph-chip-height) w-(--graph-chip-width) origin-top-left scale-(--graph-chip-scale) items-center gap-2 pr-3 pl-4">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-(--label)" />
            {props.renaming ? (
              <GraphGroupNameInput
                name={thread.title}
                label={sessionNameLabel}
                className="h-6 min-w-0 flex-1"
                onDone={(title) => props.onRenameEnd(session.key, title)}
              />
            ) : (
              <span
                className="min-w-0 flex-1 truncate text-xs font-medium text-foreground"
                dir={textDirection(thread.title)}
              >
                {thread.title}
              </span>
            )}
          </div>
        )
      ) : behind ? (
        <div
          data-graph-card-strip=""
          className="absolute inset-x-0 bottom-0 flex h-6.5 items-center gap-2 pr-3 pl-4 text-xs"
        >
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--label)" />
          <span
            className="min-w-0 flex-1 truncate font-medium text-muted-foreground"
            dir={textDirection(thread.title)}
          >
            {thread.title}
          </span>
          {topStatus ? (
            <span className={cn("shrink-0 font-medium", topStatus.className)}>
              {topStatus.label}
            </span>
          ) : null}
        </div>
      ) : (
        <div className="flex size-full flex-col gap-2 pt-2.5 pr-3 pb-2.5 pl-4">
          <div className="flex h-5 min-w-0 items-center gap-2">
            <GraphProjectBadge thread={thread} />
            {props.renaming ? (
              <GraphGroupNameInput
                name={thread.title}
                label={sessionNameLabel}
                className="h-6 min-w-0 flex-1"
                onDone={(title) => props.onRenameEnd(session.key, title)}
              />
            ) : (
              <span
                className="min-w-0 flex-1 truncate text-start text-sm font-medium text-foreground"
                dir={textDirection(thread.title)}
              >
                {thread.title}
              </span>
            )}
            {topStatus ? (
              <Badge variant="label" className="shrink-0">
                <TopStatusIcon icon={topStatus.icon} className="size-3" />
                {topStatus.label}
              </Badge>
            ) : null}
          </div>
          <GraphCardDetails session={session} hub={hub} categorising={categorising} />
        </div>
      )}
    </div>
  );
}

export function GraphProjectBadge({
  thread,
}: {
  thread: Pick<GraphSession["thread"], "environmentId" | "projectId">;
}) {
  const project = useProject(scopeProjectRef(thread.environmentId, thread.projectId));
  return project ? <ProjectFavicon project={project} className="size-4 shrink-0" /> : null;
}

function GraphCardDetails({
  session,
  hub,
  categorising,
}: {
  session: GraphSession;
  hub: GraphHubSummary | null;
  categorising: boolean;
}) {
  const { thread } = session;
  const gt = useGT();
  const m = useMessages();
  const openThread = useOpenGraphThread();
  const openPrLink = useOpenPrLink();
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const { leaseLiveStatus, rowRef } = useSidebarRowSubscriptionLease(false);
  const environment = useEnvironment(thread.environmentId);
  const providerEntries =
    useAtomValue(sidebarProviderEntriesAtom).get(thread.environmentId) ?? EMPTY_PROVIDER_ENTRIES;
  const supportsMultiplePullRequests = useSupportsMultiplePullRequests(thread.environmentId);
  const linkedPullRequest = useLinkedThreadPullRequestWithSupport(
    thread.environmentId,
    thread.linkedPullRequest,
    leaseLiveStatus,
    thread.pullRequests,
    thread.branchPullRequest,
    thread.projectId,
    supportsMultiplePullRequests,
  );
  const prBadgeShape = useSharedThreadPullRequestBadge(
    thread.environmentId,
    thread.projectId,
    supportsMultiplePullRequests ? thread.pullRequests : undefined,
  );
  const pr = linkedPullRequest?.pr ?? null;
  const currentLinkedPr = supportsMultiplePullRequests
    ? resolveThreadCurrentPullRequestLink(thread.pullRequests)
    : null;
  const prStatus = prStatusIndicator(pr, linkedPullRequest?.sourceControlProvider, m);
  const openLinkedItems = () => {
    useRightPanelStore.getState().open(threadRef, "pull-requests");
    void openThread(threadRef);
  };
  const handlePrClick = (event: MouseEvent<HTMLElement>, targetUrl?: string) => {
    const url = targetUrl ?? pr?.url ?? currentLinkedPr?.url;
    if (url) openPrLink(event, url);
  };
  const issues = thread.issues ?? [];
  const firstIssue = issues[0];
  const rowShows = useSidebarRowItemsShown();
  const runningTerminalIds = useThreadRunningTerminalIds({
    environmentId: thread.environmentId,
    threadId: thread.id,
  });
  const hasUnsentDraft = useThreadHasUnsentDraft(threadRef);
  const project = useProject(scopeProjectRef(thread.environmentId, thread.projectId));
  const gitCwd = thread.worktreePath ?? project?.workspaceRoot ?? null;
  const branchTarget =
    rowShows.has("branch") &&
    leaseLiveStatus &&
    (thread.branch != null || thread.worktreePath !== null) &&
    gitCwd !== null
      ? { environmentId: thread.environmentId, cwd: gitCwd }
      : null;
  const gitStatus = useEnvironmentQuery(
    branchTarget === null
      ? null
      : vcsEnvironment.branch({
          environmentId: branchTarget.environmentId,
          input: { cwd: branchTarget.cwd },
        }),
  );
  useAtomMount(vcsBranchRevalidation(branchTarget));
  const visibleGitStatus = useRetainedValue(
    JSON.stringify([thread.environmentId, gitCwd]),
    gitStatus.data,
  );
  const checkoutThread = withoutRemovedCheckout(thread, visibleGitStatus, project);
  const issueState = useSidebarLinkedIssueState(
    thread.environmentId,
    leaseLiveStatus ? thread.issues : undefined,
  );
  const issueStatus = issueState === null ? null : issueStatePresentation(issueState);
  const issueLabel =
    issues.length === 1 && firstIssue
      ? gt`Issue ${{ key: firstIssue.displayKey }}: ${{ title: firstIssue.title }}`
      : gt`${plural(
          { count: issues.length },
          {
            one: part`${{ count: issues.length }} linked issue`,
            other: part`${{ count: issues.length }} linked issues`,
          },
        )}`;
  const prBadge =
    rowShows.has("pullRequest") && (prBadgeShape?.kind === "stack" || pr || currentLinkedPr) ? (
      <ThreadPullRequestBadgeControl
        render={<InlineButton />}
        badge={prBadgeShape}
        environmentId={thread.environmentId}
        projectId={thread.projectId}
        pullRequests={thread.pullRequests}
        number={pr?.number ?? currentLinkedPr?.number}
        url={pr?.url ?? currentLinkedPr?.url}
        status={prStatus}
        onOpenList={openLinkedItems}
        onOpenPullRequest={handlePrClick}
      />
    ) : null;
  const issueBadge =
    rowShows.has("issues") && firstIssue ? (
      <ThreadLinkBadge
        control={
          <InlineButton
            aria-label={issueLabel}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              openLinkedItems();
            }}
          />
        }
        Icon={issueStatus?.Icon ?? IssueGlyph.issue}
        toneClassName={issueStatus?.toneClassName ?? "text-muted-foreground"}
        text={issues.length === 1 ? firstIssue.displayKey : `+${issues.length}`}
        capText={false}
      >
        <ThreadDetailsIssueRows
          links={issues.slice(0, LINKED_ITEMS_PREVIEW_LIMIT)}
          threadRef={threadRef}
          compact={false}
          mountScope="sidebar-tooltip"
          onOpen={() => void openThread(threadRef)}
        />
        <LinkedItemsOverflow
          hidden={issues.length - LINKED_ITEMS_PREVIEW_LIMIT}
          onShowAll={openLinkedItems}
        />
      </ThreadLinkBadge>
    ) : null;
  const runningSubagents = thread.runningSubagentCount ?? 0;
  const branchShown = rowShows.has("branch") && Boolean(checkoutThread.branch);
  const badgeLine =
    hub !== null ||
    categorising ||
    (rowShows.has("terminals") && runningTerminalIds.length > 0) ||
    (rowShows.has("subagents") && runningSubagents > 0) ||
    prBadge !== null ||
    issueBadge !== null ||
    branchShown;
  return (
    <div ref={rowRef} className="flex min-w-0 flex-col gap-2 text-xs text-muted-foreground">
      <div className="flex h-5 min-w-0 items-center gap-2">
        <EnvironmentMachineIcon
          aria-hidden
          kind={resolveEnvironmentMachineKind(environment?.serverConfig ?? null)}
          className="size-3.5 shrink-0 text-icon-muted"
        />
        {environment?.label ? (
          <span className="shrink-0 whitespace-nowrap">{environment.label}</span>
        ) : null}
        <span className="min-w-1 flex-1" />
        {hasUnsentDraft ? <SidebarDraftIndicator threadId={thread.id} /> : null}
        {thread.pinnedAt !== null ? (
          <PinIcon
            aria-label={gt`Pinned`}
            role="img"
            className="size-3 shrink-0 text-muted-foreground/65"
          />
        ) : null}
        {rowShows.has("agents") ? (
          <SidebarProviderStack thread={thread} providerEntryByInstanceId={providerEntries} />
        ) : null}
        <span className="shrink-0 tabular-nums">
          <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(thread)} />
        </span>
      </div>
      {badgeLine ? (
        <div data-graph-card-badges="" className="flex h-5 min-w-0 items-center gap-2">
          {hub !== null ? (
            <span className="shrink-0 font-medium text-foreground/80">
              {gt`${{ count: hub.linked }} linked`}
              {hub.needYou > 0 ? (
                <span className="text-muted-foreground">
                  {" · "}
                  {gt`${{ count: hub.needYou }} need you`}
                </span>
              ) : null}
            </span>
          ) : null}
          {categorising ? (
            <Badge variant="outline" size="sm" className="shrink-0" data-graph-categorising="">
              {gt({
                context: "a session waiting for a model to pick its topic group",
              })`Categorising`}
            </Badge>
          ) : null}
          {branchShown ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <ThreadWorktreeIndicator thread={checkoutThread} />
              <MiddleTruncate value={checkoutThread.branch ?? ""} showTitle={false} />
            </span>
          ) : null}
          <span className="min-w-0 flex-1" />
          {rowShows.has("terminals") ? (
            <ThreadTerminalStatusButton
              threadRef={threadRef}
              terminalIds={runningTerminalIds}
              onThreadActivate={(ref) => void openThread(ref)}
            />
          ) : null}
          {rowShows.has("subagents") ? <SidebarSubagentsBadge count={runningSubagents} /> : null}
          {prBadge}
          {issueBadge}
        </div>
      ) : null}
    </div>
  );
}
