import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { ReactFlowProvider } from "@xyflow/react";
import { plural, part, T, useGT } from "gt-react";

import { MessageCircleQuestionIcon } from "lucide-react";
import { useState } from "react";

import { isElectron } from "~/env";
import { isMacPlatform } from "~/lib/utils";
import { Kbd, KbdGroup } from "../ui/kbd";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { GraphBoard } from "./GraphBoard";
import { useGraphChatToggleKey } from "./GraphChatToggle";
import { graphChatTarget } from "./graphChatToggle.logic";
import { useOpenGraphThread } from "./GraphSessionNode";
import { createGraphSignal, type GraphSignal } from "./graphSignal";
import { graphGroupMembers, graphGroupOf } from "./graphGroups.logic";
import { graphLinks, indexGraphLinks, isGraphLinkHub } from "./graphLinks.logic";
import { useGraphGroupsState, useGraphHistory, useGraphLearnedEdges } from "./graphViewPreferences";
import { useGraphGroups } from "./useGraphGroups";
import { useGraphSessions } from "./useGraphSessions";
import { GraphWindowLayer } from "./GraphWindowLayer";
import { GRAPH_KEY_BINDINGS, graphKeyLabels } from "./graphShortcuts";
import { useGraphWindows } from "./useGraphWindows";

export function GraphViewPage() {
  const gt = useGT();
  const sessions = useGraphSessions();
  const [storedGroups] = useGraphGroupsState();
  const [learnedEdges] = useGraphLearnedEdges();
  const [history] = useGraphHistory();
  const links = graphLinks(sessions, [...learnedEdges, ...history.messages], history.delegations);
  const linkIndex = indexGraphLinks(links);
  const standalone = new Set(
    sessions
      .filter((session) =>
        isGraphLinkHub(session.key, linkIndex, (key) => graphGroupOf(storedGroups, key)),
      )
      .map((session) => session.key),
  );
  const groups = useGraphGroups(sessions, standalone);
  const windows = useGraphWindows();
  const [selected, setSelected] = useState<ReadonlySet<string>>(NO_SELECTION);
  const [needsYouJump] = useState(() => createGraphSignal(0));
  const sessionByKey = new Map(sessions.map((session) => [session.key, session] as const));
  const openThread = useOpenGraphThread();
  const navigateToMainApp = useNavigateToMainApp();
  useGraphChatToggleKey(() => {
    const cardKey = document.activeElement?.closest<HTMLElement>(".react-flow__node")?.dataset.id;
    const target = graphChatTarget({
      focusedWindow: windows.pointer.get().focusedWindow,
      focusedCard: cardKey !== undefined && sessionByKey.has(cardKey) ? cardKey : null,
      open: windows.state.open,
    });
    const threadRef = target === null ? null : parseScopedThreadKey(target);
    void (threadRef ? openThread(threadRef) : navigateToMainApp());
  });
  const hueOf = (key: string) => {
    const groupId = graphGroupOf(groups.state, key, standalone);
    return groupId === null ? null : (groups.state.groups[groupId]?.colorIndex ?? null);
  };
  const selectedCount = [...selected].filter((key) => sessionByKey.has(key)).length;
  const needYou = sessions.filter((session) =>
    ["input", "approval", "request"].includes(session.status),
  ).length;
  const working = sessions.filter((session) =>
    ["preparing", "working"].includes(session.status),
  ).length;
  const groupCount = graphGroupMembers(
    groups.state,
    sessions.map((session) => session.key),
    standalone,
  ).size;
  return (
    <SidebarInset
      {...workspaceAreaProps("graph", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b border-border">
          <WorkspaceBreadcrumb ariaLabel={gt`Graph view breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T context="page title, sessions drawn as a board">Graph</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {selectedCount >= 2 ? <GraphSelectionHint count={selectedCount} /> : null}
          {sessions.length > 0 ? (
            <div className="flex min-w-0 items-center gap-3 truncate text-xs text-muted-foreground tabular-nums">
              <span>{gt`${{ count: sessions.length }} active`}</span>
              {needYou > 0 ? <GraphNeedsYouJump count={needYou} jump={needsYouJump} /> : null}
              {working > 0 ? (
                <span className="text-info-foreground">{gt`${{ count: working }} working`}</span>
              ) : null}
              <span>
                {gt`${plural(
                  { count: groupCount },
                  {
                    one: part`${{ count: groupCount }} group`,
                    other: part`${{ count: groupCount }} groups`,
                  },
                )}`}
              </span>
            </div>
          ) : null}
        </WorkspacePageHeader>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {sessions.length === 0 ? (
            <Empty className="flex-1">
              <EmptyHeader>
                <EmptyTitle>
                  <T>No live sessions</T>
                </EmptyTitle>
                <EmptyDescription>
                  <T>Pinned, active and working threads appear here as cards.</T>
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ReactFlowProvider>
              <GraphBoard
                sessions={sessions}
                groups={groups.state}
                updateGroups={groups.update}
                topicModel={groups.topicModel}
                links={links}
                linkIndex={linkIndex}
                standalone={standalone}
                windows={windows}
                selected={selected}
                onSelectedChange={setSelected}
                needsYouJump={needsYouJump}
              />
            </ReactFlowProvider>
          )}
          <GraphWindowLayer windows={windows} sessionByKey={sessionByKey} hueOf={hueOf} />
        </div>
      </div>
    </SidebarInset>
  );
}

const NO_SELECTION: ReadonlySet<string> = new Set();

/** The count of sessions that need the user, as a button to the next one, as `N` does. */
function GraphNeedsYouJump(props: { readonly count: number; readonly jump: GraphSignal<number> }) {
  const gt = useGT();
  const keys = graphKeyLabels(
    GRAPH_KEY_BINDINGS.find((binding) => binding.command === "nextNeedsYou")!,
    isMacPlatform(navigator.platform),
  )[0]!;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            data-graph-needs-you-jump=""
            onClick={() => props.jump.set(props.jump.get() + 1)}
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-needs-you/50 bg-needs-you/12 px-2 font-semibold text-needs-you hover:bg-needs-you/20"
          />
        }
      >
        <MessageCircleQuestionIcon aria-hidden className="size-3.5" />
        {gt`${{ count: props.count }} need you`}
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        <span className="flex items-center gap-2">
          {gt`Next session that needs you`}
          <KbdGroup>
            {keys.map((key) => (
              <Kbd key={key}>{key}</Kbd>
            ))}
          </KbdGroup>
        </span>
      </TooltipPopup>
    </Tooltip>
  );
}

function GraphSelectionHint({ count }: { readonly count: number }) {
  const gt = useGT();
  const mac = isMacPlatform(navigator.platform);
  const keysOf = (command: "group" | "ungroup") =>
    graphKeyLabels(
      GRAPH_KEY_BINDINGS.find((binding) => binding.command === command)!,
      mac,
    )[0]!;
  return (
    <div
      data-graph-selection-hint=""
      className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground"
    >
      <span className="font-medium text-foreground tabular-nums">{gt`${{ count }} selected`}</span>
      <KbdGroup>
        {keysOf("group").map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </KbdGroup>
      <span>{gt({ context: "verb, puts selected sessions in one topic" })`Group`}</span>
      <KbdGroup>
        {keysOf("ungroup").map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </KbdGroup>
      <span>{gt({ context: "verb, takes selected sessions out of their topics" })`Ungroup`}</span>
    </div>
  );
}
