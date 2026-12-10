import {
  Panel,
  useReactFlow,
  useReactFlowStoreApi,
  useViewportStore,
  ViewportPortal,
  type EdgeTypes,
  type NodeChange,
  type NodeTypes,
  type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import type { ContextMenuItem } from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react";
import {
  CircleHelpIcon,
  HandIcon,
  LayoutGridIcon,
  MapIcon,
  SplineIcon,
  MaximizeIcon,
  MinusIcon,
  MousePointer2Icon,
  PlusIcon,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { contextMenuSourceOf } from "~/contextMenuSource";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useThreadActions } from "~/hooks/useThreadActions";
import { cn, isMacPlatform, randomUUID } from "~/lib/utils";
import { readEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { useEnvironments } from "~/state/environments";
import { useProjects } from "~/state/entities";
import { readLocalApi } from "~/localApi";
import { Button } from "../ui/button";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import "./graphView.css";
import { sharedTopicName } from "./graphAutoGroup.logic";
import {
  assignGraphGroup,
  createGraphGroup,
  GRAPH_GROUP_HUE_COUNT,
  graphGroupMembers,
  graphGroupOf,
  updateGraphGroup,
  type GraphGroupsState,
} from "./graphGroups.logic";
import { GraphCanvas, pointerOf } from "./GraphCanvas";
import { graphDragKind } from "./graphDrag.logic";
import { GraphLegend } from "./GraphLegend";
import { createGraphOverview } from "./graphOverview";
import { graphAnythingInView, graphDrawnRect, graphViewRect } from "./graphOverview.logic";
import { GraphLegendPanel, GraphOverviewMap } from "./GraphOverview";
import { GRAPH_LINK_SAG } from "./graphCurve.logic";
import { createGraphOffscreen, GraphOffscreenChips } from "./GraphOffscreenChips";
import { graphNeedsYouStatus } from "./graphNeedsYou.logic";
import { GraphLinkEdge, type GraphLinkEdgeType } from "./GraphLinkEdge";
import {
  graphHubSummary,
  graphLinkId,
  graphQuietLinkRest,
  type GraphLink,
  type GraphLinkIndex,
} from "./graphLinks.logic";
import { addEdgeRun, endEdgeRun, type GraphEdgeRun } from "./graphMessages.logic";
import {
  flashCard,
  GRAPH_EASE_OUT,
  GRAPH_MOTION_MS,
  graphViewEase,
  useGraphMotion,
} from "./graphMotion";
import { useGraphBackfill } from "./useGraphBackfill";
import { useGraphMessages } from "./useGraphMessages";
import { graphWheelAction } from "./graphWheel.logic";
import {
  graphFitViewport,
  graphLabelScale,
  graphUnitEdges,
  graphZoomLevel,
  type GraphBox,
  type GraphZoomLevel,
} from "./graphZoom.logic";
import { graphSearchMatches } from "./graphSearch.logic";
import {
  GRAPH_KEY_DIRECTIONS,
  graphBoardKeyBinding,
  graphKeyName,
  type GraphKeyCommand,
} from "./graphShortcuts";
import { createGraphKeyPan } from "./graphKeyPan";
import {
  GRAPH_SPACE_UP,
  graphNeedsYouOrder,
  graphPanIntoView,
  GRAPH_TAB_WALK_FRESH,
  graphCentreRanking,
  graphReadingOrder,
  graphSpaceKey,
  graphStepInOrder,
  graphTabStep,
} from "./graphNavigation.logic";
import {
  applyGraphBoardEdit,
  diffGraphBoard,
  EMPTY_GRAPH_UNDO,
  recordGraphEdit,
  stepGraphUndo,
  type GraphBoardState,
} from "./graphUndo.logic";
import { GraphShortcutsSheet } from "./GraphShortcutsSheet";
import {
  GraphSessionNode,
  useOpenGraphThread,
  type GraphSessionNodeType,
} from "./GraphSessionNode";
import { createGraphSignal, type GraphSignal } from "./graphSignal";
import { GraphStackNode, type GraphStackNodeType } from "./GraphStackNode";
import {
  graphCardPositions,
  GRAPH_CARD_HEIGHT,
  GRAPH_CARD_WIDTH,
  GRAPH_LOOSE_CARD_OFFSET,
  graphStackMemberOffset,
  graphFannedStackBounds,
  graphPointNear,
  graphStackMemberHidden,
  graphStackSize,
  graphHubsChanged,
  graphLinkBends,
  graphUnitPairKey,
  graphHubSignature,
  graphAttentionRank,
  graphHubLayoutChanged,
  graphLayoutGeometry,
  GRAPH_LAYOUT_GEOMETRY,
  reconcileGraphSlots,
  repackGraphSlots,
  tidyGraphSlots,
  type GraphPoint,
  type GraphRect,
  type GraphSlots,
} from "./GraphView.logic";
import {
  GRAPH_NO_ORBITS,
  reconcileGraphOrbits,
  sameGraphOrbitSlots,
  type GraphOrbitSlots,
} from "./graphOrbit.logic";
import {
  graphOrbitLanes,
  graphOrbitRepackDue,
  graphOrbitsSettle,
  reconcileGraphHubOrbits,
  reconcileSavedGraphOrbits,
} from "./graphHubOrbit.logic";
import {
  graphOrbitsRecord,
  graphPinsRecord,
  graphSlotsRecord,
  MAX_GRAPH_LEARNED_EDGES,
  readGraphBoardState,
  storedGraphOrbits,
  storedGraphSlots,
  useGraphHubLayout,
  useGraphLayout,
  useGraphLearnedEdges,
  useGraphLinkStyle,
  useGraphLinkVisibility,
  type GraphLinkVisibility,
  useGraphOverviewPinned,
  useGraphTopicLabels,
  useGraphWheelMode,
  writeGraphBoardState,
} from "./graphViewPreferences";
import {
  graphAllPinned,
  graphHeldUnits,
  graphPlaceUnits,
  graphRecordsAfter,
  graphRecordsWithout,
  graphTidySummary,
  graphTogglePinned,
  type GraphFixedRecords,
  type GraphLayoutPass,
  type GraphTidySummary,
} from "./graphFixed.logic";
import { graphBoxHits, type GraphBoxTarget } from "./graphBoxSelect.logic";
import type { GraphSession } from "./useGraphSessions";
import type { GraphTopicModel } from "./useGraphTopicModel";
import type { GraphWindows } from "./useGraphWindows";

type GraphNode = GraphSessionNodeType | GraphStackNodeType;

const NODE_TYPES = { session: GraphSessionNode, stack: GraphStackNode } satisfies NodeTypes;
const EDGE_TYPES = { link: GraphLinkEdge } satisfies EdgeTypes;
const NO_RUNS: ReadonlyMap<string, GraphEdgeRun> = new Map();
const MIN_ZOOM = 0.04;
const MAX_ZOOM = 2;
// The mock's zoom rate per pixel of mouse wheel.
const WHEEL_ZOOM_RATE = 0.0015;
// The receiver pulses as the first of the message's dots reaches it.
const MESSAGE_ARRIVAL_MS = 1170;
// Clear of the board's edges and of the controls and overview along the bottom.
const FIT_MARGIN = { top: 40, right: 40, bottom: 96, left: 40 } as const;

/** The legend's box on the board, open or collapsed, in the board's own pixels. */
function legendBox(board: HTMLElement): GraphBox | null {
  const legend = board.querySelector("[data-graph-legend]");
  if (!legend) return null;
  const outer = board.getBoundingClientRect();
  const rect = legend.getBoundingClientRect();
  return {
    x: rect.left - outer.left,
    y: rect.top - outer.top,
    width: rect.width,
    height: rect.height,
  };
}

/** The visible board's width over its height beside the legend, for the rings of a hub's orbit. */
function graphVisibleAspect(board: HTMLElement): number {
  const legend = legendBox(board);
  const left = Math.max(FIT_MARGIN.left, legend ? legend.x + legend.width : 0);
  const width = board.clientWidth - left - FIT_MARGIN.right;
  const height = Math.max(board.clientHeight - FIT_MARGIN.top - FIT_MARGIN.bottom, 1);
  return Math.round(Math.min(Math.max(width / height, 0.8), 3) * 20) / 20;
}
const STACK_PREFIX = "group:";
const RECENCY_TICK_MS = 20_000;
/** When a message crossed, for a link's recency; read as it arrives, never while drawing. */
function messageTime() {
  return Date.now();
}
const LINK_VISIBILITY_ORDER = ["auto", "demand", "none"] as const;
const UNGROUP_DISTANCE = 80;
/** How long the orbits' lanes stay put after one leaves or joins before the orbits settle. */
const GRAPH_ORBIT_SETTLE_DELAY_MS = 2000;
const FAN_OPEN_DELAY_MS = 110;
const FAN_CLOSE_DELAY_MS = 240;
const FAN_BOUNDS_SLACK = 12;
const ZOOM_STEP = 1.2;
/** The view must stay empty this long before the overview comes up on its own. */
const OVERVIEW_EMPTY_DELAY_MS = 300;
const PAN_INTO_VIEW_MARGIN = 48;
const NUDGE_STEP = 8;
const NUDGE_FAR = 40;
/** Commands a held key repeats; every other command runs once per press. */
const REPEATING_COMMANDS: ReadonlySet<GraphKeyCommand> = new Set([
  "nudge",
  "zoomIn",
  "zoomOut",
  "selectNext",
  "selectPrevious",
  "undo",
  "redo",
]);
/** How long Tidy's status line stays up. */
const TIDY_REPORT_MS = 4000;

interface GraphTidyReport extends GraphTidySummary {
  readonly id: number;
}
const NO_SELECTION: ReadonlySet<string> = new Set();

type GraphTool = "pointer" | "hand";
const ASK_STATUSES = new Set(["input", "approval", "request"]);
const HUE_NAMES = [
  msg({ context: "colour name, graph group colour" })`Violet`,
  msg({ context: "colour name, graph group colour" })`Orange`,
  msg({ context: "colour name, graph group colour" })`Green`,
  msg({ context: "colour name, graph group colour" })`Sky`,
  msg({ context: "colour name, graph group colour" })`Pink`,
  msg({ context: "colour name, graph group colour" })`Yellow`,
  msg({ context: "colour name, graph group colour" })`Blue`,
  msg({ context: "colour name, graph group colour" })`Teal`,
  msg({ context: "colour name, graph group colour" })`Red`,
  msg({ context: "colour name, graph group colour" })`Lime`,
];

type DropTarget =
  | { readonly kind: "group"; readonly groupId: string; readonly nodeId: string }
  | { readonly kind: "card"; readonly key: string; readonly nodeId: string };

function closeMenuOnLeave(openMenu: { readonly current: symbol | null }) {
  return () => {
    if (openMenu.current !== null) void readLocalApi()?.contextMenu.close();
  };
}

function stackNodeId(groupId: string) {
  return `${STACK_PREFIX}${groupId}`;
}

function frameOffset(nodeId: string): GraphPoint {
  return nodeId.startsWith(STACK_PREFIX) ? { x: 0, y: 0 } : GRAPH_LOOSE_CARD_OFFSET;
}

function minus(a: GraphPoint, b: GraphPoint): GraphPoint {
  return { x: a.x - b.x, y: a.y - b.y };
}

function plus(a: GraphPoint, b: GraphPoint): GraphPoint {
  return { x: a.x + b.x, y: a.y + b.y };
}

/** The nodes with `groupId`'s stack fanned out in a column above its neighbours. */
function fanGraphStack(nodes: GraphNode[], groupId: string | null): GraphNode[] {
  if (groupId === null) return nodes;
  return nodes.map((node) => {
    if (node.type === "stack") {
      return node.data.groupId === groupId ? { ...node, zIndex: 1000 } : node;
    }
    const stack = node.data.stack;
    if (stack === null || stack.groupId !== groupId) return node;
    return {
      ...node,
      position: graphStackMemberOffset(stack.index, true),
      hidden: false,
      zIndex: 1000 + stack.size - stack.index,
    };
  });
}

/** Chips draw at the screen size of a card at 100%, whatever the zoom. */
function writeChipScale(board: HTMLElement, zoom: number) {
  board.style.setProperty("--graph-chip-scale", `${1 / zoom}`);
  board.style.setProperty("--graph-label-scale", `${graphLabelScale(zoom)}`);
  board.style.setProperty("--graph-chip-width", `${GRAPH_CARD_WIDTH * zoom}px`);
  board.style.setProperty("--graph-chip-height", `${GRAPH_CARD_HEIGHT * zoom}px`);
}

export function GraphBoard(props: {
  readonly sessions: readonly GraphSession[];
  readonly groups: GraphGroupsState;
  readonly updateGroups: (change: (current: GraphGroupsState) => GraphGroupsState) => void;
  readonly topicModel: GraphTopicModel;
  readonly links: readonly GraphLink[];
  readonly linkIndex: GraphLinkIndex;
  readonly standalone: ReadonlySet<string>;
  readonly windows: GraphWindows;
  readonly selected: ReadonlySet<string>;
  readonly onSelectedChange: (selected: ReadonlySet<string>) => void;
  /** Bumped by the header's "need you" button: select the next session that needs the user. */
  readonly needsYouJump: GraphSignal<number>;
}) {
  const { sessions, groups, updateGroups, topicModel, links, linkIndex, standalone, windows } =
    props;
  const { selected, onSelectedChange: setSelected } = props;
  const gt = useGT();
  const m = useMessages();
  const flow = useReactFlow<GraphNode, GraphLinkEdgeType>();
  const openThread = useOpenGraphThread();
  const { settleThread } = useThreadActions();
  const messageMotion = useGraphMotion();
  const duration = messageMotion ? GRAPH_MOTION_MS.view : 0;
  const moveMs = messageMotion ? GRAPH_MOTION_MS.move : 0;
  const [wheelMode] = useGraphWheelMode();
  const [layout, setLayout] = useGraphLayout();
  const [tool, setTool] = useState<GraphTool>("pointer");
  const [query, setQuery] = useState("");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const projects = useProjects();
  const hostLabelById = new Map(
    useEnvironments().environments.map(
      (environment) => [environment.environmentId, environment.label] as const,
    ),
  );
  const [fanned] = useState(() => createGraphSignal<string | null>(null));
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renamingSessionKey, setRenamingSessionKey] = useState<string | null>(null);
  const [topicLabels, setTopicLabels] = useGraphTopicLabels();
  const [overviewPinned, setOverviewPinned] = useGraphOverviewPinned();
  const [overview] = useState(() => {
    const state = createGraphOverview({
      emptyDelayMs: OVERVIEW_EMPTY_DELAY_MS,
      fadeMs: () =>
        window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : GRAPH_MOTION_MS.fade,
    });
    state.setPinned(overviewPinned);
    return state;
  });
  const toggleOverview = () => {
    overview.setPinned(!overviewPinned);
    setOverviewPinned(!overviewPinned);
  };
  const [undo, setUndo] = useState(EMPTY_GRAPH_UNDO);
  const editStart = useRef<{ depth: number; before: GraphBoardState | null }>({
    depth: 0,
    before: null,
  });
  const space = useRef(GRAPH_SPACE_UP);
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const [dropTarget] = useState(() => createGraphSignal<string | null>(null));
  const [hovered] = useState(() => createGraphSignal<string | null>(null));
  // The session the next Tab would pick, shown faintly once the view rests; null to show none.
  const [nextCue] = useState(() => createGraphSignal<string | null>(null));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the Tab cue gives way as soon as anything is selected
  useEffect(() => {
    if (selected.size > 0) nextCue.set(null);
  }, [selected, nextCue]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the Tab cue gives way while a session window has the keyboard
  useEffect(
    () =>
      windows.pointer.subscribe(() => {
        if (windows.pointer.get().focusedWindow !== null) nextCue.set(null);
      }),
    [windows.pointer, nextCue],
  );
  const tabWalk = useRef(GRAPH_TAB_WALK_FRESH);
  // The time quiet links read their recency against, stepped a few times a minute.
  const [clock] = useState(() => createGraphSignal(Date.now()));
  // A pan that only reveals the session Tab picked keeps the order Tab walks.
  const revealing = useRef(false);
  const [offscreen] = useState(createGraphOffscreen);
  const nodeDrag = useRef(false);
  const shownZoom = useRef<number | null>(null);
  const shownLevel = useRef<GraphZoomLevel | null>(null);
  const [board, setBoard] = useState<HTMLDivElement | null>(null);
  const moveView = useStableCallback((dx: number, dy: number) => {
    if (board && !board.hasAttribute("data-graph-moving")) {
      board.setAttribute("data-graph-moving", "");
    }
    const viewport = flow.getViewport();
    void flow.setViewport({ x: viewport.x + dx, y: viewport.y + dy, zoom: viewport.zoom });
  });
  const [keyPan] = useState(() => createGraphKeyPan(moveView));
  const markLinkFocus = (key: string | null) => {
    board?.toggleAttribute("data-graph-link-focus", key !== null || selected.size > 0);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- marks the board while a card is selected or hovered, through one attribute on the board instead of a render of every link
  useEffect(() => {
    board?.toggleAttribute("data-graph-link-focus", selected.size > 0 || hovered.get() !== null);
  }, [board, selected, hovered]);
  const boardElement = useRef<HTMLDivElement | null>(null);
  const cardElement = (key: string) =>
    board?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(key)}"]`) ?? null;

  const collapseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingFan = useRef<string | null | undefined>(undefined);
  const dragStartPointer = useRef<GraphPoint>({ x: 0, y: 0 });
  const openMenu = useRef<symbol | null>(null);
  const [runs, setRuns] = useState<ReadonlyMap<string, GraphEdgeRun>>(NO_RUNS);
  const [zoomLevel, setZoomLevel] = useState<GraphZoomLevel>("cards");
  /**
   * A card, stack, selection or rubber band is held: nothing lays the board out until it lets go.
   * A ref, so a press does not render the board.
   */
  const holding = useRef(false);
  const far = zoomLevel === "labels";
  const [, setLearnedEdges] = useGraphLearnedEdges();

  const sessionByKey = new Map(sessions.map((session) => [session.key, session] as const));
  const membersByGroup = graphGroupMembers(
    groups,
    sessions.map((session) => session.key),
    standalone,
  );
  const groupOf = (key: string) => {
    const groupId = graphGroupOf(groups, key, standalone);
    return groupId && membersByGroup.has(groupId) ? groupId : null;
  };
  const topicNameOf = (key: string) => {
    const groupId = groupOf(key);
    return groupId === null ? null : groups.groups[groupId]!.name;
  };
  const stackNameOf = (key: string) => {
    const groupId = graphGroupOf(groups, key, standalone);
    return groupId === null ? null : (groups.groups[groupId]?.name ?? null);
  };
  const hueOfKey = (key: string) => {
    const groupId = groupOf(key);
    return groupId === null ? null : groups.groups[groupId]!.colorIndex;
  };
  // A topic of one is a single tinted card; a topic of two or more is a stack.
  const stackOf = (key: string) => {
    const groupId = groupOf(key);
    return groupId !== null && membersByGroup.get(groupId)!.length >= 2 ? groupId : null;
  };
  const hubSummaryOf = (key: string) =>
    standalone.has(key)
      ? graphHubSummary(key, linkIndex, groupOf, (neighbour) =>
          ASK_STATUSES.has(sessionByKey.get(neighbour)?.status ?? "ready"),
        )
      : null;
  const unitOf = (key: string) => {
    const groupId = stackOf(key);
    return groupId === null ? key : stackNodeId(groupId);
  };
  const projectNameByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project.title] as const),
  );
  const matches = graphSearchMatches(
    query,
    sessions.map((session) => ({
      key: session.key,
      title: session.thread.title,
      topic: topicNameOf(session.key) ?? stackNameOf(session.key),
      project:
        projectNameByKey.get(`${session.thread.environmentId}:${session.thread.projectId}`) ?? "",
      host: hostLabelById.get(session.thread.environmentId) ?? "",
    })),
  );
  const dimmed = (keys: readonly string[]) =>
    matches !== null && !keys.some((key) => matches.has(key));
  const unitIds: string[] = [];
  for (const session of sessions) {
    const unitId = unitOf(session.key);
    if (!unitIds.includes(unitId)) unitIds.push(unitId);
  }

  const unitNeighbours = new Map<string, Set<string>>();
  for (const link of links) {
    const a = unitOf(link.a);
    const b = unitOf(link.b);
    if (a === b) continue;
    unitNeighbours.set(a, new Set([...(unitNeighbours.get(a) ?? []), b]));
    unitNeighbours.set(b, new Set([...(unitNeighbours.get(b) ?? []), a]));
  }
  const unitLinks = {
    neighbours: unitNeighbours,
    hubs: unitIds.filter(
      (id) => !id.startsWith(STACK_PREFIX) && (unitNeighbours.get(id)?.size ?? 0) >= 2,
    ),
  };

  const unitCounts = new Map(
    [...membersByGroup].flatMap(([groupId, members]) =>
      members.length >= 2 ? [[stackNodeId(groupId), members.length] as const] : [],
    ),
  );

  const storedPins = graphHeldUnits(layout.pins, unitIds, "automatic");
  const liveUnits = new Set(unitIds);
  /** Held places of units on the board now: one of a session since stacked or gone holds nothing. */
  const liveRecords = (records: GraphFixedRecords) =>
    graphRecordsWithout(records, (id) => !liveUnits.has(id));
  const [linkStyle] = useGraphLinkStyle();
  const [hubLayout, , hubLayoutChoice] = useGraphHubLayout();
  const [linkVisibility, setLinkVisibility] = useGraphLinkVisibility();
  const topicOfUnit = (id: string) => (id.startsWith(STACK_PREFIX) ? id : groupOf(id));
  // Units in a hub's orbit sit where the orbit puts them; the grid fills in around the orbits.
  const geometry = layout.slotGeometry ?? GRAPH_LAYOUT_GEOMETRY;
  const [orbitSlots, setOrbitSlots] = useState<GraphOrbitSlots>(() => storedGraphOrbits(layout));
  /** The orbits' lanes when they were last laid out or settled; lanes leaving or joining since settle them again. */
  const settledLanes = useRef<string | null>(null);
  const orbitInput = {
    previous: orbitSlots,
    ids: unitIds,
    pinned: storedPins,
    links: unitLinks,
    topicOf: topicOfUnit,
  };
  const [slots, setSlots] = useState<GraphSlots>(() => storedGraphSlots(layout));
  const orbit = reconcileSavedGraphOrbits(geometry, {
    ...orbitInput,
    counts: unitCounts,
    view: layout.orbitView,
  });
  if (orbitSlots.size > 0 && !sameGraphOrbitSlots(orbit.slots, orbitSlots)) {
    setOrbitSlots(orbit.slots);
  }
  const pinned = orbit.frames.size > 0 ? new Map([...storedPins, ...orbit.frames]) : storedPins;
  const currentSlots = reconcileGraphSlots({
    previous: slots,
    ids: unitIds,
    pinned,
    links: unitLinks,
    counts: unitCounts,
    avoid: orbit.bounds,
    geometry,
  });
  if (currentSlots !== slots) setSlots(currentSlots);
  const frames = graphCardPositions({
    ids: unitIds,
    slots: currentSlots,
    pinned,
    geometry,
    counts: unitCounts,
  });
  // Orbits keep every spoke clear and straight; lattice links bow through gaps.
  const straightPair = (a: string, b: string) =>
    geometry === "compact" && (orbit.slots.get(a)?.hub === b || orbit.slots.get(b)?.hub === a);
  const bends = graphLinkBends({ frames, counts: unitCounts, neighbours: unitNeighbours });
  const unitOfEnd = (end: string) => (end.startsWith(STACK_PREFIX) ? end : unitOf(end));
  const sagOf = (source: string, target: string) => {
    const a = unitOfEnd(source);
    const b = unitOfEnd(target);
    if (straightPair(a, b)) return 0;
    const sag = bends.get(graphUnitPairKey(a, b)) ?? GRAPH_LINK_SAG;
    return a < b ? sag : -sag;
  };

  /**
   * Runs one of the board's own edits and records what it changed for undo. Edits inside it join
   * it. Only topics, memberships, pins and slots are recorded: never a session's own state.
   */
  const boardEdit = (run: () => void) => {
    const edit = editStart.current;
    if (edit.depth === 0) edit.before = readGraphBoardState();
    edit.depth++;
    run();
    edit.depth--;
    if (edit.depth > 0 || edit.before === null) return;
    const changed = diffGraphBoard(edit.before, readGraphBoardState());
    edit.before = null;
    if (changed !== null) setUndo((history) => recordGraphEdit(history, changed));
  };

  const stepUndo = (direction: "undo" | "redo") => {
    const step = stepGraphUndo(undo, direction);
    if (step === null) return;
    const next = applyGraphBoardEdit(readGraphBoardState(), step.edit, direction);
    writeGraphBoardState(next);
    setSlots(new Map(Object.entries(next.slots)));
    setOrbitSlots(new Map(Object.entries(next.orbits)));
    settledLanes.current = graphOrbitLanes(new Map(Object.entries(next.orbits)));
    setUndo(step.history);
  };

  const renameGroupEnd = useStableCallback((id: string, name: string | null) => {
    setRenamingGroupId(null);
    if (name !== null) {
      boardEdit(() =>
        updateGroups((current) => updateGraphGroup(current, id, { name, named: true })),
      );
    }
  });

  const renameSessionEnd = useStableCallback((key: string, title: string | null) => {
    setRenamingSessionKey(null);
    cardElement(key)?.focus({ preventScroll: true });
    const session = sessionByKey.get(key);
    if (title === null || !session || title === session.thread.title) return;
    const { environmentId, id: threadId } = session.thread;
    if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
    void (async () => {
      const result = await updateThreadMetadata({ environmentId, input: { threadId, title } });
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Failed to rename thread`,
            description:
              thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
          }),
        );
      }
    })();
  });
  const nodes: GraphNode[] = [];
  for (const unitId of unitIds) {
    const frame = frames.get(unitId)!;
    if (!unitId.startsWith(STACK_PREFIX)) {
      const session = sessionByKey.get(unitId)!;
      nodes.push({
        id: unitId,
        type: "session",
        position: plus(frame, GRAPH_LOOSE_CARD_OFFSET),
        width: GRAPH_CARD_WIDTH,
        draggable: true,
        selectable: true,
        selected: selected.has(unitId),
        ariaLabel: session.thread.title,
        className: cn(
          "group/graph-node rounded-xl outline-none transition-opacity duration-(--graph-motion)",
          dimmed([unitId]) && "opacity-35",
        ),
        data: {
          session,
          hue: hueOfKey(unitId),
          stack: null,
          dropTarget,
          nextCue,
          hub: hubSummaryOf(unitId),
          categorising: topicModel.categorising.has(unitId),
          windowPointer: windows.pointer,
          windowOpen: windows.state.open.includes(unitId),
          topicName: topicLabels ? topicNameOf(unitId) : null,
          topicLabel: topicNameOf(unitId),
          renaming: renamingSessionKey === unitId,
          onRenameEnd: renameSessionEnd,
          level: zoomLevel,
          pinned: layout.pins[unitId]?.pinned === true,
        },
      });
      continue;
    }
    const groupId = unitId.slice(STACK_PREFIX.length);
    const group = groups.groups[groupId]!;
    const members = membersByGroup.get(groupId)!;
    const size = graphStackSize(members.length);
    nodes.push({
      id: unitId,
      type: "stack",
      position: frame,
      width: size.width,
      height: size.height,
      zIndex: 0,
      dragHandle: "[data-graph-stack-tab], [data-graph-label]",
      draggable: true,
      selectable: true,
      selected: selected.has(unitId),
      ariaLabel: group.name,
      className: cn(
        "outline-none transition-opacity duration-(--graph-motion)",
        dimmed(members) && "opacity-35",
      ),
      data: {
        groupId,
        name: group.name,
        hue: group.colorIndex,
        count: members.length,
        needsYou: members.filter((key) => ASK_STATUSES.has(sessionByKey.get(key)!.status)).length,
        frontNeedsYou: graphNeedsYouStatus(sessionByKey.get(members[0]!)!.status),
        renaming: renamingGroupId === groupId,
        label: topicLabels,
        titles: members.map((key) => sessionByKey.get(key)!.thread.title),
        dropTarget,
        onRenameStart: setRenamingGroupId,
        onRenameEnd: renameGroupEnd,
        level: zoomLevel,
        pinned: layout.pins[unitId]?.pinned === true,
      },
    });
    for (const [index, key] of members.entries()) {
      const session = sessionByKey.get(key)!;
      nodes.push({
        id: key,
        type: "session",
        parentId: unitId,
        position: graphStackMemberOffset(index, false),
        hidden: graphStackMemberHidden(index, false),
        width: GRAPH_CARD_WIDTH,
        height: GRAPH_CARD_HEIGHT,
        zIndex: members.length - index,
        selected: selected.has(key),
        ariaLabel: session.thread.title,
        className: cn("group/graph-node rounded-xl outline-none", dimmed(members) && "opacity-35"),
        data: {
          session,
          hue: group.colorIndex,
          stack: { groupId, index, size: members.length, fanned },
          dropTarget,
          nextCue,
          hub: hubSummaryOf(key),
          categorising: topicModel.categorising.has(key),
          windowPointer: windows.pointer,
          windowOpen: windows.state.open.includes(key),
          topicName: null,
          topicLabel: null,
          renaming: renamingSessionKey === key,
          onRenameEnd: renameSessionEnd,
          level: zoomLevel,
          pinned: false,
        },
      });
    }
  }

  const attachOf = (key: string, fannedGroupId: string | null) => {
    const groupId = stackOf(key);
    if (groupId === null) return key;
    return fannedGroupId === groupId && !far ? key : stackNodeId(groupId);
  };
  const endRun = useStableCallback((linkId: string) =>
    setRuns((current) => endEdgeRun(current, linkId)),
  );
  const hueOfEnd = (end: string) =>
    end.startsWith(STACK_PREFIX)
      ? (groups.groups[end.slice(STACK_PREFIX.length)]?.colorIndex ?? null)
      : hueOfKey(end);
  const edgesFor = (fannedGroupId: string | null): GraphLinkEdgeType[] =>
    graphUnitEdges(
      links.filter((link) => unitOf(link.a) !== unitOf(link.b)),
      (key) => attachOf(key, fannedGroupId),
    ).map(({ ends: [source, target], links: shared }) => {
      const running = shared.find((link) => runs.has(graphLinkId(link.a, link.b)));
      const shown = running ?? shared[0]!;
      const linkId = graphLinkId(shown.a, shown.b);
      const run = runs.get(linkId);
      const hubLinkCounts = [source, target].flatMap((end) =>
        unitLinks.hubs.includes(unitOfEnd(end))
          ? [unitNeighbours.get(unitOfEnd(end))?.size ?? 0]
          : [],
      );
      return {
        id: graphLinkId(source, target),
        source,
        target,
        type: "link",
        selectable: false,
        focusable: false,
        data: {
          emphasised: shared.some((link) =>
            [link.a, link.b, source, target].some((end) => selected.has(end)),
          ),
          ends: [...new Set(shared.flatMap((link) => [link.a, link.b, source, target]))],
          hovered,
          linkId,
          sag: sagOf(source, target),
          run: run
            ? {
                id: run.id,
                reverse: attachOf(run.from, fannedGroupId) === target,
                hue: hueOfKey(run.from),
              }
            : null,
          animated: messageMotion && !far,
          far,
          onRunEnd: endRun,
          look: linkStyle,
          visibility: linkVisibility,
          hubLink: hubLinkCounts.length > 0,
          rest: graphQuietLinkRest({
            hubLink: hubLinkCounts.length > 0,
            hubLinks: Math.max(0, ...hubLinkCounts),
          }),
          hubEnd: unitLinks.hubs.includes(unitOfEnd(source))
            ? "source"
            : unitLinks.hubs.includes(unitOfEnd(target))
              ? "target"
              : null,
          hues: [hueOfEnd(source), hueOfEnd(target)],
          pointer: windows.pointer,
          merged: shared.length,
          lastActiveAt: shared.reduce<number | null>(
            (latest, link) =>
              link.lastActiveAt === undefined ? latest : Math.max(latest ?? 0, link.lastActiveAt),
            null,
          ),
          clock,
        },
      };
    });

  const readsRecency = linkStyle === "quiet";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- steps the recency clock a few times a minute while links read it; each link redraws only when its own step changes
  useEffect(() => {
    if (!readsRecency) return;
    const timer = setInterval(() => clock.set(Date.now()), RECENCY_TICK_MS);
    return () => clearInterval(timer);
  }, [readsRecency, clock]);

  const cycleLinks = () =>
    setLinkVisibility(
      LINK_VISIBILITY_ORDER[
        (LINK_VISIBILITY_ORDER.indexOf(linkVisibility) + 1) % LINK_VISIBILITY_ORDER.length
      ]!,
    );

  const handleMessage = (from: string, to: string) => {
    const at = messageTime();
    clock.set(at);
    const id = graphLinkId(from, to);
    setLearnedEdges((current) =>
      [...current.filter(([a, b]) => graphLinkId(a, b) !== id), [from, to, at] as const].slice(
        -MAX_GRAPH_LEARNED_EDGES,
      ),
    );
    if (!sessionByKey.has(from) || !sessionByKey.has(to) || unitOf(from) === unitOf(to)) return;
    setRuns((current) => addEdgeRun(current, graphLinkId(from, to), from));
    if (board && messageMotion) flashCard(board, to, MESSAGE_ARRIVAL_MS);
  };
  useGraphMessages(sessions, handleMessage);
  useGraphBackfill(sessions);

  const openWindow = (key: string) => {
    const session = sessionByKey.get(key);
    const node = board?.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${CSS.escape(key)}"]`,
    );
    if (!session || !board || !node) return;
    const area = board.getBoundingClientRect();
    const within = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return {
        x: rect.left - area.left,
        y: rect.top - area.top,
        width: rect.width,
        height: rect.height,
      };
    };
    const legend = board.querySelector("[data-graph-legend]");
    windows.open(key, session.thread.title, within(node), legend ? within(legend) : null);
  };

  const settleWithExit = (keys: readonly string[]) => {
    for (const key of keys) {
      const session = sessionByKey.get(key);
      if (!session) continue;
      const node = board?.querySelector<HTMLElement>(
        `.react-flow__node[data-id="${CSS.escape(key)}"]`,
      );
      if (!node || moveMs === 0) {
        void settleThread(threadRefOf(session));
        continue;
      }
      const exit = node.animate(
        [
          { opacity: 1, scale: "1" },
          { opacity: 0, scale: "0.85" },
        ],
        { duration: moveMs, easing: "ease-in", fill: "forwards" },
      );
      void exit.finished.then(async () => {
        const result = await settleThread(threadRefOf(session));
        if (result._tag === "Failure") exit.cancel();
      });
    }
  };

  const absoluteFrameOf = (nodeId: string): GraphPoint | null => {
    const groupId = stackOf(nodeId);
    if (groupId === null) return frames.get(nodeId) ?? null;
    const stackFrame = frames.get(stackNodeId(groupId));
    const index = membersByGroup.get(groupId)!.indexOf(nodeId);
    if (!stackFrame) return null;
    const offset = graphStackMemberOffset(index, fanned.get() === groupId);
    return minus(plus(stackFrame, offset), GRAPH_LOOSE_CARD_OFFSET);
  };

  const storeFrames = (moved: ReadonlyMap<string, GraphPoint>) => {
    setLayout((current) => ({
      ...current,
      pins: graphPinsRecord(graphPlaceUnits(liveRecords(current.pins), moved)),
      slots: graphSlotsRecord(currentSlots),
      orbits: graphOrbitsRecord(orbitSlots),
    }));
  };

  const togglePinned = (units: readonly string[]) => {
    setLayout((current) => ({
      ...current,
      pins: graphPinsRecord(graphTogglePinned(liveRecords(current.pins), units, frames)),
      slots: graphSlotsRecord(currentSlots),
      orbits: graphOrbitsRecord(orbitSlots),
    }));
  };

  const unpin = (ids: readonly string[]) => {
    setLayout((current) => ({
      ...current,
      pins: graphRecordsWithout(current.pins, (id) => ids.includes(id)),
    }));
  };

  const stackedRecords = Object.keys(layout.pins).filter(
    (id) => sessionByKey.has(id) && unitOf(id) !== id,
  );
  const dropStackedRecords = useStableCallback(() => unpin(stackedRecords));
  const hasStackedRecords = stackedRecords.length > 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- forgets the held place of a session that has joined a stack, on load or when the topic model stacks it, so it never blocks the board
  useEffect(() => {
    if (hasStackedRecords) dropStackedRecords();
  }, [hasStackedRecords, dropStackedRecords]);

  const groupSessions = (keys: readonly string[]) => {
    if (keys.length === 0) return;
    const existing = [...new Set(keys.map(groupOf).filter((id) => id !== null))];
    if (existing.length === 1) {
      updateGroups((current) => assignGraphGroup(current, keys, existing[0]!));
    } else {
      const titles = keys.map((key) => sessionByKey.get(key)?.thread.title ?? "");
      updateGroups((current) =>
        createGraphGroup(current, {
          id: randomUUID(),
          name: sharedTopicName(titles) ?? gt`New group`,
          keys,
          manual: true,
        }),
      );
    }
    unpin(keys);
  };

  const ungroupSessions = (keys: readonly string[]) => {
    const moved = new Map<string, GraphPoint>();
    for (const key of keys) {
      const frame = absoluteFrameOf(key);
      if (frame && stackOf(key) !== null) moved.set(key, frame);
    }
    updateGroups((current) => assignGraphGroup(current, keys, null));
    if (moved.size > 0) storeFrames(moved);
  };

  const unitsOf = (keys: Iterable<string>) => [
    ...new Set(
      [...keys].flatMap((key) =>
        key.startsWith(STACK_PREFIX) || sessionByKey.has(key) ? [unitOf(key)] : [],
      ),
    ),
  ];

  const selectedSessionKeys = () => {
    const keys = new Set<string>();
    for (const id of selected) {
      if (id.startsWith(STACK_PREFIX)) {
        for (const key of membersByGroup.get(id.slice(STACK_PREFIX.length)) ?? []) keys.add(key);
      } else if (sessionByKey.has(id)) {
        keys.add(id);
      }
    }
    return [...keys];
  };

  const resolveDropTarget = (
    point: GraphPoint,
    draggedIds: ReadonlySet<string>,
  ): DropTarget | null => {
    const draggedGroups = new Set(
      [...draggedIds].map((id) =>
        id.startsWith(STACK_PREFIX) ? id.slice(STACK_PREFIX.length) : groupOf(id),
      ),
    );
    // Hit-test the laid-out positions, not the drawn ones, which may still be moving; a loose card
    // sizes to its content, so its height is the one React Flow measured.
    const position = flow.screenToFlowPosition(point);
    const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
    const hits = nodes
      .filter((node) => {
        if (draggedIds.has(node.id)) return false;
        const parent = node.parentId === undefined ? undefined : nodeById.get(node.parentId);
        const x = node.position.x + (parent?.position.x ?? 0);
        const y = node.position.y + (parent?.position.y ?? 0);
        const width = node.width ?? GRAPH_CARD_WIDTH;
        const height =
          node.height ?? flow.getInternalNode(node.id)?.measured.height ?? GRAPH_CARD_HEIGHT;
        return (
          position.x >= x && position.x <= x + width && position.y >= y && position.y <= y + height
        );
      })
      .map((node) => ({ id: node.id, type: node.type }));
    for (const hit of hits.toSorted(
      (a, b) => (a.type === "session" ? -1 : 0) - (b.type === "session" ? -1 : 0),
    )) {
      const groupId = hit.type === "stack" ? hit.id.slice(STACK_PREFIX.length) : groupOf(hit.id);
      if (groupId !== null) {
        if (draggedGroups.has(groupId)) continue;
        const stacked = hit.type === "stack" || stackOf(hit.id) !== null;
        return { kind: "group", groupId, nodeId: stacked ? stackNodeId(groupId) : hit.id };
      }
      return { kind: "card", key: hit.id, nodeId: hit.id };
    }
    return null;
  };

  /** What a rubber band can select as the board draws it now: labels far out, cards otherwise. */
  const boxTargets = (): GraphBoxTarget[] => {
    if (!board) return [];
    if (zoomLevel === "labels") {
      return [
        ...board.querySelectorAll<HTMLElement>(".react-flow__node [data-graph-label]"),
      ].flatMap((label) => {
        const id = label.closest<HTMLElement>(".react-flow__node")?.dataset.id;
        return id === undefined ? [] : [{ ids: [id], rect: screenRect(label), covers: [] }];
      });
    }
    const cards = new Map(
      [...board.querySelectorAll<HTMLElement>(".react-flow__node [data-graph-card]")].map(
        (card) => [card.dataset.graphCard ?? "", screenRect(card)] as const,
      ),
    );
    return [...cards].map(([key, rect]) => {
      const groupId = stackOf(key);
      const members = groupId === null ? [] : (membersByGroup.get(groupId) ?? []);
      const ahead = members.slice(0, Math.max(0, members.indexOf(key)));
      return { ids: [key], rect, covers: ahead.flatMap((other) => cards.get(other) ?? []) };
    });
  };

  const handleNodesChange = (changes: readonly NodeChange<GraphNode>[]) => {
    const nudged = new Map<string, GraphPoint>();
    const nextSelected = new Set(selected);
    let selectionChanged = false;
    for (const change of changes) {
      if (change.type === "position" && change.position) {
        // A drag's places stay with the canvas until the release commits them, once.
        if (!nodeDrag.current && !change.dragging && stackOf(change.id) === null) {
          nudged.set(change.id, minus(change.position, frameOffset(change.id)));
        }
      } else if (change.type === "select") {
        selectionChanged = true;
        if (change.selected) nextSelected.add(change.id);
        else nextSelected.delete(change.id);
      }
    }
    if (selectionChanged) setSelected(nextSelected);
    if (nudged.size > 0) boardEdit(() => storeFrames(nudged));
  };

  const handleDrag = (
    event: globalThis.MouseEvent | TouchEvent,
    _node: GraphNode,
    dragged: GraphNode[],
  ) => {
    const target = resolveDropTarget(pointerOf(event), new Set(dragged.map((node) => node.id)));
    dropTarget.set(target?.nodeId ?? null);
  };

  const handleDragStop = (
    event: globalThis.MouseEvent | TouchEvent,
    _node: GraphNode,
    dragged: GraphNode[],
  ) => {
    nodeDrag.current = false;
    dropTarget.set(null);
    const draggedIds = new Set(dragged.map((node) => node.id));
    const target = resolveDropTarget(pointerOf(event), draggedIds);
    const draggedKeys = dragged.filter((node) => node.type === "session").map((node) => node.id);
    if (target && draggedKeys.length > 0 && !dragged.some((node) => node.type === "stack")) {
      if (target.kind === "group") {
        updateGroups((current) => assignGraphGroup(current, draggedKeys, target.groupId));
        unpin(draggedKeys);
      } else {
        groupSessions([target.key, ...draggedKeys]);
      }
      return;
    }
    const topLevel = new Map<string, GraphPoint>();
    const leaving: string[] = [];
    for (const node of dragged) {
      const groupId = node.type === "session" ? stackOf(node.id) : null;
      if (groupId === null) {
        topLevel.set(node.id, minus(node.position, frameOffset(node.id)));
        continue;
      }
      const index = membersByGroup.get(groupId)!.indexOf(node.id);
      const home = graphStackMemberOffset(index, fanned.get() === groupId);
      const pointer = flow.screenToFlowPosition(pointerOf(event));
      const start = flow.screenToFlowPosition(dragStartPointer.current);
      const moved = minus(pointer, start);
      const stackFrame = frames.get(stackNodeId(groupId));
      if (Math.hypot(moved.x, moved.y) > UNGROUP_DISTANCE && stackFrame) {
        leaving.push(node.id);
        topLevel.set(node.id, minus(plus(plus(stackFrame, home), moved), GRAPH_LOOSE_CARD_OFFSET));
      }
    }
    if (leaving.length > 0) {
      updateGroups((current) => assignGraphGroup(current, leaving, null));
    }
    if (topLevel.size > 0) storeFrames(topLevel);
  };

  const hubSignature = graphHubSignature(unitLinks.hubs);
  /** Units that need the user or are working come first, onto a new cluster's inner rings. */
  const unitPriority = (id: string) => {
    const members = id.startsWith(STACK_PREFIX)
      ? (membersByGroup.get(id.slice(STACK_PREFIX.length)) ?? [])
      : [id];
    const urgent = members.some((key) => {
      const session = sessionByKey.get(key);
      return session !== undefined && graphAttentionRank(session) <= 2;
    });
    return urgent ? 0 : 1;
  };
  const tidy = (pass: GraphLayoutPass): GraphTidySummary => {
    const keptPins = graphHeldUnits(layout.pins, unitIds, pass);
    const view = board ? graphVisibleAspect(board) : undefined;
    const freshInput = {
      previous: new Map(),
      ids: unitIds,
      pinned: keptPins,
      links: unitLinks,
      topicOf: topicOfUnit,
      counts: unitCounts,
      view,
      priorityOf: unitPriority,
    };
    const freshOrbit =
      hubLayout === "orbit"
        ? reconcileGraphHubOrbits(freshInput)
        : hubLayout === "lattice"
          ? reconcileGraphOrbits(freshInput)
          : GRAPH_NO_ORBITS;
    const freshGeometry = graphLayoutGeometry(hubLayout);
    const next = tidyGraphSlots({
      ids: unitIds,
      pinned: new Map([...keptPins, ...freshOrbit.frames]),
      links: unitLinks,
      counts: unitCounts,
      avoid: freshOrbit.bounds,
      geometry: freshGeometry,
    });
    setOrbitSlots(freshOrbit.slots);
    settledLanes.current = graphOrbitLanes(freshOrbit.slots);
    setSlots(next);
    setLayout((current) => ({
      ...current,
      pins:
        pass === "automatic" ? current.pins : graphRecordsAfter(liveRecords(current.pins), pass),
      slots: graphSlotsRecord(next),
      orbits: graphOrbitsRecord(freshOrbit.slots),
      hubs: hubSignature,
      hubLayout,
      slotGeometry: freshGeometry,
      ...(view === undefined ? {} : { orbitView: view }),
    }));
    const after = graphCardPositions({
      ids: unitIds,
      slots: next,
      pinned: new Map([...keptPins, ...freshOrbit.frames]),
      geometry: freshGeometry,
      counts: unitCounts,
    });
    return graphTidySummary({ before: frames, after, kept: keptPins });
  };

  const [tidyReport, setTidyReport] = useState<GraphTidyReport | null>(null);
  const tidyEdit = (clearPins: boolean) => {
    const summaries: GraphTidySummary[] = [];
    boardEdit(() => summaries.push(tidy(clearPins ? "tidyAll" : "tidy")));
    const [summary] = summaries;
    if (summary !== undefined) setTidyReport({ ...summary, id: (tidyReport?.id ?? 0) + 1 });
  };
  const clearTidyReport = useStableCallback(() => setTidyReport(null));
  const tidyReportId = tidyReport?.id ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- takes Tidy's status line away a few seconds after it appeared; a later Tidy restarts the wait
  useEffect(() => {
    if (tidyReportId === null) return;
    const timer = setTimeout(clearTidyReport, TIDY_REPORT_MS);
    return () => clearTimeout(timer);
  }, [tidyReportId, clearTidyReport]);
  const relayoutForHubs = useStableCallback(() => tidy("automatic"));
  const relayoutWaiting = useRef(false);
  // Choosing another hub layout lays the board out again, once; a new default alone never does.
  const hubsChanged =
    graphHubsChanged(layout.hubs, unitLinks.hubs) ||
    graphHubLayoutChanged(layout.hubLayout, hubLayoutChoice);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lays the board out again once when links change who is a hub, after the release if something is held; the canvas eases the cards to their new slots
  useEffect(() => {
    if (!hubsChanged) return;
    if (holding.current) {
      relayoutWaiting.current = true;
      return;
    }
    relayoutForHubs();
  }, [hubsChanged, relayoutForHubs]);

  /**
   * Settles the orbits again from where their lanes show, recorded for undo: in a new shape, in
   * the order the lanes show round each hub, when lanes have left enough slots empty. A board on
   * the lattice is laid out afresh instead.
   */
  const settleOrbits = useStableCallback(() => {
    settledLanes.current = graphOrbitLanes(orbit.slots);
    if (geometry !== "compact") {
      boardEdit(() => tidy("automatic"));
      return;
    }
    const view = board ? graphVisibleAspect(board) : undefined;
    const input = {
      ...orbitInput,
      previous: orbit.slots,
      counts: unitCounts,
      view,
      priorityOf: unitPriority,
      shown: frames,
    };
    const orbitGeometry = graphLayoutGeometry("orbit");
    const repack = graphOrbitRepackDue(input);
    const settled = reconcileGraphHubOrbits({ ...input, repack, relax: true });
    const gridSlots =
      repack && !graphOrbitsSettle(input)
        ? repackGraphSlots({
            previous: currentSlots,
            ids: unitIds,
            pinned: new Map([...storedPins, ...settled.frames]),
            links: unitLinks,
            counts: unitCounts,
            avoid: settled.bounds,
            geometry: orbitGeometry,
          })
        : currentSlots;
    if (sameGraphOrbitSlots(settled.slots, orbit.slots) && gridSlots === currentSlots) return;
    boardEdit(() => {
      setOrbitSlots(settled.slots);
      if (gridSlots !== currentSlots) setSlots(gridSlots);
      setLayout((current) => ({
        ...current,
        orbits: graphOrbitsRecord(settled.slots),
        ...(gridSlots === currentSlots ? {} : { slots: graphSlotsRecord(gridSlots) }),
        slotGeometry: orbitGeometry,
        ...(repack && view !== undefined ? { orbitView: view } : {}),
      }));
    });
  });
  const orbitLanes = graphOrbitLanes(orbit.slots);
  /** The settle waiting for lanes to stop leaving or joining, until it has run. */
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const settleUnlessHeld = useStableCallback(() => {
    if (holding.current) return;
    settleTimer.current = undefined;
    settleOrbits();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- settles the orbits once lanes have stopped leaving or joining for a moment and nothing is held, so several departures make one move; a board just loaded keeps its places
  useEffect(() => {
    if (settledLanes.current === null) {
      settledLanes.current = orbitLanes;
      return;
    }
    if (hubLayout !== "orbit" || orbitLanes === settledLanes.current) return;
    settleTimer.current = setTimeout(settleUnlessHeld, GRAPH_ORBIT_SETTLE_DELAY_MS);
    return () => {
      clearTimeout(settleTimer.current);
      settleTimer.current = undefined;
    };
  }, [hubLayout, orbitLanes, settledLanes, settleUnlessHeld]);

  /** A release runs a layout held back meanwhile: a settle after its usual wait, from now. */
  const holdBoard = (held: boolean) => {
    holding.current = held;
    if (held) return;
    if (settleTimer.current !== undefined) {
      clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(settleUnlessHeld, GRAPH_ORBIT_SETTLE_DELAY_MS);
    }
    if (relayoutWaiting.current) {
      relayoutWaiting.current = false;
      relayoutForHubs();
    }
  };

  /** Opens a stack at once, as focus does; hover asks through `requestFan` instead. */
  const fan = (groupId: string | null) => {
    clearTimeout(collapseTimer.current);
    pendingFan.current = undefined;
    fanned.set(groupId);
  };
  /**
   * Hover intent: a stack opens once the pointer has rested on it briefly and closes a little
   * later after it leaves, so passing over a stack or crossing a gap changes nothing.
   */
  const requestFan = (groupId: string | null) => {
    if (pendingFan.current === groupId) return;
    clearTimeout(collapseTimer.current);
    if (groupId === fanned.get()) {
      pendingFan.current = undefined;
      return;
    }
    pendingFan.current = groupId;
    collapseTimer.current = setTimeout(
      () => {
        pendingFan.current = undefined;
        fanned.set(groupId);
      },
      groupId === null ? FAN_CLOSE_DELAY_MS : FAN_OPEN_DELAY_MS,
    );
  };
  const scheduleCollapse = () => requestFan(null);
  /** Keeps an open stack open while the pointer is anywhere over it, gaps between cards included. */
  const holdFanUnderPointer = (event: PointerEvent<HTMLDivElement>) => {
    const groupId = fanned.get();
    if (groupId === null || event.buttons !== 0 || far) return;
    const frame = frames.get(stackNodeId(groupId));
    const count = membersByGroup.get(groupId)?.length ?? 0;
    if (!frame || count === 0) return;
    const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    if (graphPointNear(point, graphFannedStackBounds(frame, count), FAN_BOUNDS_SLACK)) {
      requestFan(groupId);
      return;
    }
    const over =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>(".react-flow__node")?.dataset.id
        : undefined;
    requestFan(groupOfNode(over));
  };
  const pointerAt = useRef<{ x: number; y: number } | null>(null);
  const hoverCard = (id: string | null) => {
    hovered.set(id);
    markLinkFocus(id);
    windows.pointer.set({ hoveredCard: id });
    if (id === null) return;
    nextCue.set(null);
    if (!far) requestFan(groupOfNode(id));
  };
  /** Once the view rests, hovers the card under a pointer that stayed still while it moved. */
  const hoverUnderPointer = () => {
    const at = pointerAt.current;
    const under = at && document.elementFromPoint(at.x, at.y);
    const node = under instanceof Element ? under.closest<HTMLElement>(".react-flow__node") : null;
    const id = node && board?.contains(node) ? (node.dataset.id ?? null) : null;
    if (id !== hovered.get()) hoverCard(id);
  };
  const groupOfNode = (nodeId: string | undefined) =>
    nodeId === undefined
      ? null
      : nodeId.startsWith(STACK_PREFIX)
        ? nodeId.slice(STACK_PREFIX.length)
        : stackOf(nodeId);

  const focusSession = (key: string) => {
    const frame = absoluteFrameOf(key);
    if (!frame || !board) return;
    const centre = plus(frame, {
      x: GRAPH_CARD_WIDTH / 2,
      y: GRAPH_LOOSE_CARD_OFFSET.y + GRAPH_CARD_HEIGHT / 2,
    });
    void flow
      .setCenter(centre.x, centre.y, {
        zoom: Math.max(flow.getZoom(), 0.9),
        duration,
        ease: graphViewEase,
      })
      .then(() => flashCard(board, key));
  };

  // Far out a click brings the session's topic back to a readable size instead of opening it.
  const fitTopicOf = (node: GraphNode) => {
    const groupId = node.type === "stack" ? node.data.groupId : stackOf(node.id);
    void flow.fitView({
      nodes: [{ id: groupId === null ? node.id : stackNodeId(groupId) }],
      duration,
      ease: graphViewEase,
      padding: 0.4,
      minZoom: 0.6,
      maxZoom: 1.2,
    });
  };

  /** Closes the board's menu, which a fallback menu outside the board would otherwise outlive. */
  const closeMenu = () => {
    if (openMenu.current === null) return;
    openMenu.current = null;
    void readLocalApi()?.contextMenu.close();
  };

  const fitGroup = (groupId: string) => {
    void flow.fitView({
      nodes: [{ id: stackNodeId(groupId) }],
      duration,
      ease: graphViewEase,
      padding: 0.4,
      maxZoom: 1.2,
    });
  };

  const showMenu = (event: MouseEvent, items: ContextMenuItem[], run: (id: string) => void) => {
    event.preventDefault();
    const api = readLocalApi();
    if (!api) return;
    const source = contextMenuSourceOf(event);
    const shown = Symbol("menu");
    openMenu.current = shown;
    void (async () => {
      const clicked = await settlePromise(() =>
        api.contextMenu.show(items, { x: event.clientX, y: event.clientY }, source),
      );
      if (openMenu.current === shown) openMenu.current = null;
      if (clicked._tag === "Failure" || clicked.value === null) return;
      run(clicked.value);
    })();
  };

  const moveToGroupItems = (keys: readonly string[]): ContextMenuItem[] => {
    const own = new Set(keys.map(groupOf));
    return [
      ...[...membersByGroup.keys()]
        .filter((id) => !(own.size === 1 && own.has(id)))
        .map((id) => ({ id: `move:${id}`, label: groups.groups[id]!.name })),
      { id: "new-group", label: gt`New group`, separatorBefore: membersByGroup.size > 0 },
    ];
  };

  const runSessionsAction = (keys: readonly string[], action: string) => {
    if (action === "open" && keys[0]) {
      openWindow(keys[0]);
    } else if (action === "open-full" && keys[0]) {
      const session = sessionByKey.get(keys[0]);
      if (session) void openThread(threadRefOf(session));
    } else if (action === "settle") {
      settleWithExit(keys);
    } else {
      boardEdit(() => runBoardSessionsAction(keys, action));
    }
  };

  const runBoardSessionsAction = (keys: readonly string[], action: string) => {
    if (action === "group" || action === "new-group") {
      if (action === "new-group") {
        const titles = keys.map((key) => sessionByKey.get(key)?.thread.title ?? "");
        updateGroups((current) =>
          createGraphGroup(current, {
            id: randomUUID(),
            name: sharedTopicName(titles) ?? gt`New group`,
            keys,
            manual: true,
          }),
        );
        unpin(keys);
      } else {
        groupSessions(keys);
      }
    } else if (action === "ungroup") {
      ungroupSessions(keys);
    } else if (action.startsWith("move:")) {
      updateGroups((current) => assignGraphGroup(current, keys, action.slice("move:".length)));
      unpin(keys);
    } else if (action === "pin" || action === "unpin") {
      togglePinned(unitsOf(keys));
    }
  };

  const pinItem = (units: readonly string[]): ContextMenuItem =>
    graphAllPinned(layout.pins, units)
      ? { id: "unpin", label: gt`Unpin position` }
      : { id: "pin", label: gt`Pin position` };

  const sessionMenuItems = (keys: readonly string[]): ContextMenuItem[] => {
    const single = keys.length === 1 ? keys[0]! : null;
    const anyGrouped = keys.some((key) => groupOf(key) !== null);
    return [
      ...(single
        ? [
            { id: "open", label: gt`Open thread` },
            { id: "open-full", label: gt`Open in full view` },
          ]
        : []),
      ...(keys.length > 1 ? [{ id: "group", label: gt`Group selection` }] : []),
      ...(anyGrouped ? [{ id: "ungroup", label: gt`Ungroup` }] : []),
      { id: "move", label: gt`Move to group`, children: moveToGroupItems(keys) },
      ...(single ? [{ id: "new-group", label: gt`New group` }] : []),
      { id: "settle", label: gt`Settle`, separatorBefore: true },
      pinItem(unitsOf(keys)),
    ];
  };

  const groupStyleItems = (groupId: string): ContextMenuItem[] => {
    const group = groups.groups[groupId]!;
    const usedHues = new Set([...membersByGroup.keys()].map((id) => groups.groups[id]!.colorIndex));
    return [
      { id: "rename", label: gt`Rename group` },
      {
        id: "colour",
        label: gt`Change colour`,
        children: Array.from({ length: GRAPH_GROUP_HUE_COUNT }, (_, hue) => ({
          id: `hue:${hue}`,
          label: m(HUE_NAMES[hue]!),
          checked: group.colorIndex === hue,
          ...(usedHues.has(hue) && group.colorIndex !== hue ? { detail: gt`In use` } : {}),
        })),
      },
    ];
  };

  /** Renames or recolours a group; false for any other action. */
  const runGroupStyleAction = (groupId: string, action: string) => {
    if (action === "rename") setRenamingGroupId(groupId);
    else if (action.startsWith("hue:")) {
      const colorIndex = Number(action.slice("hue:".length));
      boardEdit(() =>
        updateGroups((current) => updateGraphGroup(current, groupId, { colorIndex })),
      );
    } else return false;
    return true;
  };

  const stackMenu = (event: MouseEvent, groupId: string) => {
    const nodeId = stackNodeId(groupId);
    showMenu(
      event,
      [
        ...groupStyleItems(groupId),
        { id: "ungroup", label: gt`Ungroup`, separatorBefore: true },
        pinItem([nodeId]),
      ],
      (action) => {
        if (runGroupStyleAction(groupId, action)) return;
        boardEdit(() => {
          if (action === "ungroup") ungroupSessions(membersByGroup.get(groupId) ?? []);
          else if (action === "pin" || action === "unpin") togglePinned([nodeId]);
        });
      },
    );
  };

  const handleNodeContextMenu = (event: MouseEvent, node: GraphNode) => {
    if (node.type === "stack") {
      stackMenu(event, node.data.groupId);
      return;
    }
    const keys = selected.has(node.id) && selected.size > 1 ? selectedSessionKeys() : [node.id];
    const topic = keys.length === 1 ? groupOf(node.id) : null;
    showMenu(
      event,
      [
        ...sessionMenuItems(keys),
        ...(topic === null
          ? []
          : groupStyleItems(topic).map((item, index) => ({
              ...item,
              separatorBefore: index === 0,
            }))),
      ],
      (action) => {
        if (topic === null || !runGroupStyleAction(topic, action)) {
          runSessionsAction(keys, action);
        }
      },
    );
  };

  // Auto pans by default; a mouse wheel zooms about the cursor instead, before React Flow sees it.
  const handleAutoWheel = useStableCallback((event: WheelEvent) => {
    closeMenu();
    if (wheelMode !== "auto" || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (
      !(event.target instanceof Element) ||
      !event.target.closest(".react-flow__pane, .react-flow__node")
    )
      return;
    if (graphWheelAction("auto", event) !== "zoom" || !board) return;
    event.preventDefault();
    event.stopPropagation();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? board.clientHeight : 1;
    const viewport = flow.getViewport();
    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, viewport.zoom * Math.exp(-event.deltaY * unit * WHEEL_ZOOM_RATE)),
    );
    const rect = board.getBoundingClientRect();
    const cursor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const scale = zoom / viewport.zoom;
    void flow.setViewport({
      zoom,
      x: cursor.x - (cursor.x - viewport.x) * scale,
      y: cursor.y - (cursor.y - viewport.y) * scale,
    });
  });
  const attachBoard = (element: HTMLDivElement | null) => {
    setBoard(element);
    boardElement.current = element;
    if (!element) return;
    element.addEventListener("wheel", handleAutoWheel, { capture: true, passive: false });
    return () => element.removeEventListener("wheel", handleAutoWheel, { capture: true });
  };

  /** Tells the overview whether anything the board draws at this zoom is in view. */
  const checkView = (viewport: Viewport) => {
    const element = boardElement.current;
    if (!element) return;
    const view = graphViewRect(viewport, {
      width: element.clientWidth,
      height: element.clientHeight,
    });
    const level = zoomLevel;
    const drawn = unitIds.flatMap((id) => {
      const frame = frames.get(id);
      if (!frame) return [];
      const members = id.startsWith(STACK_PREFIX)
        ? (membersByGroup.get(id.slice(STACK_PREFIX.length))?.length ?? 0)
        : 0;
      const box = id.startsWith(STACK_PREFIX)
        ? { ...frame, ...graphStackSize(members) }
        : {
            ...plus(frame, GRAPH_LOOSE_CARD_OFFSET),
            width: GRAPH_CARD_WIDTH,
            height: GRAPH_CARD_HEIGHT,
          };
      return [graphDrawnRect(box, level, viewport.zoom)];
    });
    overview.setEmpty(!graphAnythingInView(view, drawn));
    offscreen.set({
      ...offscreen.get(),
      viewport,
      area: { width: element.clientWidth, height: element.clientHeight },
    });
  };

  /** The view that shows the units `ids`, or every unit, as large as fits, none under the legend. */
  const fitViewport = (ids: ReadonlySet<string> | null, maxZoom: number) => {
    if (!board) return null;
    const boxes = flow.getNodes().flatMap((node) =>
      node.hidden || (ids !== null && !ids.has(node.id))
        ? []
        : [
            {
              x: node.position.x,
              y: node.position.y,
              width: node.measured?.width ?? node.width ?? 0,
              height: node.measured?.height ?? node.height ?? 0,
            },
          ],
    );
    return graphFitViewport({
      boxes,
      view: { width: board.clientWidth, height: board.clientHeight },
      margin: FIT_MARGIN,
      overlay: legendBox(board),
      maxZoom,
    });
  };
  const fitAll = (ms = duration) => {
    const viewport = fitViewport(null, 1);
    if (viewport) void flow.setViewport(viewport, { duration: ms, ease: graphViewEase });
  };
  const { nodesStore } = useReactFlowStoreApi<GraphNode, GraphLinkEdgeType>();
  const openingFitted = useRef(layout.viewport !== null);
  const fitOpening = useStableCallback(() => {
    if (openingFitted.current) return true;
    const nodes = nodesStore.getState();
    if (nodes.nodes.length === 0 || !nodes.nodesInitialized) return false;
    openingFitted.current = true;
    fitAll(0);
    return true;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the opening view fits the board once its cards are measured, clear of the legend, which no fixed padding can know; it watches the flow's store without rendering
  useEffect(() => {
    if (fitOpening()) return;
    const stop = nodesStore.subscribe(() => {
      if (fitOpening()) stop();
    });
    return stop;
  }, [nodesStore, fitOpening]);

  // Steps compound on the zoom the view is gliding to, so quick presses add up.
  const zoomTarget = useRef<number | null>(null);
  const zoomStep = (factor: number) => {
    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, (zoomTarget.current ?? flow.getZoom()) * factor),
    );
    zoomTarget.current = zoom;
    void flow.zoomTo(zoom, { duration, ease: graphViewEase }).then(() => {
      if (zoomTarget.current === zoom) zoomTarget.current = null;
    });
  };

  /** The card the keys act on: the focused one, else the only selected one. */
  const targetNodeId = () => {
    const focused =
      document.activeElement instanceof HTMLElement && board?.contains(document.activeElement)
        ? document.activeElement.closest<HTMLElement>(".react-flow__node")?.dataset.id
        : undefined;
    if (focused !== undefined) return focused;
    return selected.size === 1 ? [...selected][0]! : null;
  };
  const targetSessionKey = () => {
    const id = targetNodeId();
    return id !== null && sessionByKey.has(id) ? id : null;
  };

  const cardFrame = (key: string) => {
    const frame = absoluteFrameOf(key);
    return frame && plus(frame, GRAPH_LOOSE_CARD_OFFSET);
  };

  /** Pans as little as keeps the card in view with a margin around it. */
  const panToCard = (key: string, reveal = false) => {
    const frame = cardFrame(key);
    if (!frame || !board) return;
    const view = board.getBoundingClientRect();
    const topLeft = flow.flowToScreenPosition(frame);
    const zoom = flow.getZoom();
    const move = graphPanIntoView(
      {
        x: topLeft.x,
        y: topLeft.y,
        width: GRAPH_CARD_WIDTH * zoom,
        height: GRAPH_CARD_HEIGHT * zoom,
      },
      { x: view.left, y: view.top, width: view.width, height: view.height },
      PAN_INTO_VIEW_MARGIN,
    );
    if (move.dx === 0 && move.dy === 0) return;
    revealing.current = reveal;
    const viewport = flow.getViewport();
    void flow.setViewport(
      { x: viewport.x + move.dx, y: viewport.y + move.dy, zoom: viewport.zoom },
      { duration, ease: graphViewEase },
    );
  };

  const selectCard = (key: string, reveal = false) => {
    nextCue.set(null);
    setSelected(new Set([key]));
    cardElement(key)?.focus({ preventScroll: true });
    panToCard(key, reveal);
  };

  const boardView = () => {
    const rect = board?.getBoundingClientRect();
    return rect ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height } : null;
  };

  /** Sessions nearest the centre of the board first, measured on what the board draws for them. */
  const centreRanking = () => {
    const view = boardView();
    if (view === null) return [];
    return graphCentreRanking(
      readingOrder().flatMap((key) => {
        const node = cardElement(key);
        const drawn =
          node?.querySelector("[data-graph-card-strip]") ??
          node?.querySelector("[data-graph-card]");
        if (!drawn) return [];
        const { left, top, width, height } = drawn.getBoundingClientRect();
        return [{ id: key, rect: { x: left, y: top, width, height } }];
      }),
      view,
    );
  };

  /** The view came to rest after the user moved it: Tab ranks afresh, and the cue says where. */
  const viewRested = () => {
    tabWalk.current = GRAPH_TAB_WALK_FRESH;
    const quiet =
      selected.size === 0 && hovered.get() === null && windows.pointer.get().focusedWindow === null;
    nextCue.set(quiet ? (centreRanking()[0] ?? null) : null);
  };

  const readingOrder = () =>
    graphReadingOrder(
      sessions.flatMap((session) => {
        const frame = cardFrame(session.key);
        const groupId = stackOf(session.key);
        const tie = groupId === null ? 0 : membersByGroup.get(groupId)!.indexOf(session.key);
        return frame && !far ? [{ id: session.key, ...frame, tie }] : [];
      }),
      GRAPH_CARD_HEIGHT / 2,
    );

  const stepNeedsYou = (direction: 1 | -1) => {
    const order = graphNeedsYouOrder(
      sessions.map((session) => ({
        key: session.key,
        status: session.status,
        activityAt: resolveThreadActivityTimestamp(session.thread),
      })),
    );
    const next = graphStepInOrder(order, targetSessionKey(), direction);
    if (next === null) return;
    setSelected(new Set([next]));
    cardElement(next)?.focus({ preventScroll: true });
    focusSession(next);
  };

  const nudgeSelection = (key: string, far: boolean) => {
    const direction = GRAPH_KEY_DIRECTIONS[key];
    if (!direction) return;
    const step = far ? NUDGE_FAR : NUDGE_STEP;
    const moved = new Map<string, GraphPoint>();
    for (const id of selected) {
      const frame = frames.get(id);
      if (frame)
        moved.set(id, { x: frame.x + direction.x * step, y: frame.y + direction.y * step });
    }
    if (moved.size > 0) boardEdit(() => storeFrames(moved));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const focus = target.closest(
      "input, textarea, select, [contenteditable='true'], [contenteditable='']",
    )
      ? "text"
      : target.closest("[data-graph-window-layer]")
        ? "window"
        : "board";
    const binding = graphBoardKeyBinding(event, focus, isMacPlatform(navigator.platform));
    if (binding === null || binding.command === "toggleChat") return;
    // A focused control keeps its own Enter and Space.
    if ((event.key === "Enter" || event.key === " ") && target.closest("button, a")) return;
    event.preventDefault();
    const key = graphKeyName(event);
    if (binding.command === "pan") {
      const direction = GRAPH_KEY_DIRECTIONS[key];
      if (direction) keyPan.press(key, direction, event.shiftKey);
      return;
    }
    if (binding.command === "fit") {
      space.current = graphSpaceKey(space.current, "down").state;
      return;
    }
    if (event.repeat && !REPEATING_COMMANDS.has(binding.command)) return;
    runCommand(binding.command, key, event.shiftKey);
  };

  const handleKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    const key = graphKeyName(event);
    keyPan.release(key, event.shiftKey);
    if (key !== " ") return;
    const released = graphSpaceKey(space.current, "up");
    space.current = released.state;
    if (released.fit) fitAll();
  };

  const runCommand = (command: GraphKeyCommand, key: string, shift: boolean) => {
    const frontWindow = windows.state.open.at(-1) ?? null;
    switch (command) {
      case "selectNext":
      case "selectPrevious": {
        const step = graphTabStep(
          tabWalk.current,
          targetSessionKey(),
          command === "selectNext" ? 1 : -1,
          centreRanking,
        );
        tabWalk.current = step.walk;
        if (step.next !== null) selectCard(step.next, true);
        return;
      }
      case "openWindow": {
        const session = targetSessionKey();
        if (session === null) return;
        if (windows.state.open.includes(session)) windows.controls.get(session)?.focus();
        else openWindow(session);
        return;
      }
      case "openFull": {
        const session = sessionByKey.get(targetSessionKey() ?? "");
        if (session) void openThread(threadRefOf(session));
        return;
      }
      case "dismissWindow":
        if (frontWindow !== null) windows.controls.get(frontWindow)?.dismiss();
        return;
      case "maximizeWindow":
        if (frontWindow !== null) windows.controls.get(frontWindow)?.toggleMaximized();
        return;
      case "rename": {
        const id = targetNodeId();
        if (id === null) return;
        if (id.startsWith(STACK_PREFIX)) setRenamingGroupId(id.slice(STACK_PREFIX.length));
        else if (sessionByKey.has(id)) setRenamingSessionKey(id);
        return;
      }
      case "nextNeedsYou":
      case "previousNeedsYou":
        stepNeedsYou(command === "nextNeedsYou" ? 1 : -1);
        return;
      case "zoomSelection":
        if (selected.size === 0) return;
        void flow.fitView({
          nodes: [...selected].map((id) => ({ id })),
          duration,
          ease: graphViewEase,
          padding: 0.3,
          maxZoom: 1.2,
        });
        return;
      case "zoomIn":
        zoomStep(ZOOM_STEP);
        return;
      case "zoomOut":
        zoomStep(1 / ZOOM_STEP);
        return;
      case "zoomReset":
        void flow.zoomTo(1, { duration, ease: graphViewEase });
        return;
      case "tidy":
        tidyEdit(shift);
        return;
      case "search":
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      case "toggleTopicLabels":
        setTopicLabels((shown) => !shown);
        return;
      case "undo":
      case "redo":
        stepUndo(command);
        return;
      case "group": {
        const keys = selectedSessionKeys();
        if (keys.length >= 2) boardEdit(() => groupSessions(keys));
        return;
      }
      case "ungroup":
        boardEdit(() => ungroupSessions(selectedSessionKeys()));
        return;
      case "selectAll":
        setSelected(new Set(sessions.map((session) => session.key)));
        return;
      case "nudge":
        nudgeSelection(key, shift);
        return;
      case "togglePin": {
        const units = unitsOf(selected);
        if (units.length > 0) boardEdit(() => togglePinned(units));
        return;
      }
      case "clearSelection":
        setSelected(NO_SELECTION);
        return;
      case "pointerTool":
        setTool("pointer");
        return;
      case "handTool":
        setTool("hand");
        return;
      case "shortcuts":
        setShortcutsOpen(true);
        return;
      case "toggleOverview":
        toggleOverview();
        return;
      case "cycleLinks":
        cycleLinks();
        return;
      case "pan":
      case "fit":
      case "toggleChat":
        return;
    }
  };

  const fitMatches = () => {
    if (matches === null || matches.size === 0) return;
    const ids = new Set([...matches].map((key) => attachOf(key, fanned.get())));
    const viewport = fitViewport(ids, 1.2);
    if (viewport) void flow.setViewport(viewport, { duration, ease: graphViewEase });
  };

  const nodeIdOfEvent = (event: FocusEvent<HTMLDivElement>) =>
    event.target instanceof HTMLElement
      ? event.target.closest<HTMLElement>(".react-flow__node")?.dataset.id
      : undefined;

  const legendGroups = [...membersByGroup].map(([id, members]) => ({
    id,
    name: groups.groups[id]!.name,
    hue: groups.groups[id]!.colorIndex,
    count: members.length,
  }));
  const offscreenTargets = sessions.flatMap((session) => {
    const status = graphNeedsYouStatus(session.status);
    const unitId = unitOf(session.key);
    const frame = frames.get(unitId);
    if (status === null || !frame) return [];
    const groupId = stackOf(session.key);
    const offset =
      groupId === null
        ? GRAPH_LOOSE_CARD_OFFSET
        : graphStackMemberOffset(membersByGroup.get(groupId)!.indexOf(session.key), false);
    return [
      {
        key: session.key,
        status,
        title: session.thread.title,
        rect: { ...plus(frame, offset), width: GRAPH_CARD_WIDTH, height: GRAPH_CARD_HEIGHT },
      },
    ];
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the laid-out waiting cards to the edge chips' own store, so panning moves the chips without drawing the board again
  useEffect(() => {
    const element = boardElement.current;
    offscreen.set({
      viewport: flow.getViewport(),
      area: element
        ? { width: element.clientWidth, height: element.clientHeight }
        : offscreen.get().area,
      targets: offscreenTargets,
    });
  });
  const jumpToNeedsYou = useStableCallback(() => stepNeedsYou(1));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the header's button sits outside the board, so it asks through a signal the board listens to
  useEffect(
    () => props.needsYouJump.subscribe(jumpToNeedsYou),
    [props.needsYouJump, jumpToNeedsYou],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a fallback menu sits outside the board, so leaving the board's route closes the menu it opened
  useEffect(() => closeMenuOnLeave(openMenu), []);
  const boardStyle = {
    "--graph-motion": `${moveMs}ms`,
    "--graph-move": `${moveMs}ms`,
    "--graph-ease": GRAPH_EASE_OUT,
    "--graph-fade": `${messageMotion ? GRAPH_MOTION_MS.fade : 0}ms`,
    "--graph-ping": `${GRAPH_MOTION_MS.ping}ms`,
    "--graph-overview-reserve": "13rem",
  } as CSSProperties;

  return (
    <GraphCanvas<GraphNode, GraphLinkEdgeType>
      ref={attachBoard}
      data-graph-view=""
      tabIndex={-1}
      className="outline-none"
      style={boardStyle}
      nodes={nodes}
      nodeTypes={NODE_TYPES}
      edgesFor={edgesFor}
      arrangement={fanned}
      arrangeNodes={fanGraphStack}
      animateLayout={messageMotion}
      edgeTypes={EDGE_TYPES}
      onNodesChange={handleNodesChange}
      onSelectionCommit={setSelected}
      onHoldChange={holdBoard}
      selectInBox={(box) => graphBoxHits(box, boxTargets())}
      carrierOf={(node) =>
        node.type === "session" &&
        node.data.stack !== null &&
        graphDragKind({ type: "session", stack: node.data.stack }) === "moveStack"
          ? stackNodeId(node.data.stack.groupId)
          : null
      }
      onPointerDownCapture={(event) => {
        dragStartPointer.current = { x: event.clientX, y: event.clientY };
      }}
      onNodeDragStart={() => {
        nodeDrag.current = true;
      }}
      onNodeDrag={handleDrag}
      onNodeDragStop={(event, node, dragged) =>
        boardEdit(() => handleDragStop(event, node, dragged))
      }
      onNodeClick={(event, node) => {
        if (far && !event.shiftKey) {
          fitTopicOf(node);
          return;
        }
        if (node.type !== "session" || event.shiftKey) return;
        const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
        if (mod) void openThread(threadRefOf(node.data.session));
        else openWindow(node.id);
      }}
      onNodeContextMenu={handleNodeContextMenu}
      onSelectionContextMenu={(event) => {
        const keys = selectedSessionKeys();
        showMenu(event, sessionMenuItems(keys), (action) => runSessionsAction(keys, action));
      }}
      onNodeMouseEnter={(event, node) => {
        // A pan, a rubber band or a drag crossing a card leaves it and its stack as they are, as
        // does a card the view slides under a pointer at rest; the view's rest looks again.
        if (event.buttons !== 0 || board?.hasAttribute("data-graph-moving")) return;
        hoverCard(node.id);
      }}
      onNodeMouseLeave={() => {
        if (board?.hasAttribute("data-graph-moving")) return;
        hoverCard(null);
      }}
      onPointerMove={(event) => {
        pointerAt.current = pointerOf(event);
        holdFanUnderPointer(event);
      }}
      onPointerLeave={(event) => {
        pointerAt.current = null;
        if (event.buttons === 0) requestFan(null);
      }}
      onInit={(instance) => {
        shownZoom.current = instance.getZoom();
        shownLevel.current = graphZoomLevel(instance.getZoom(), null);
        const element = boardElement.current;
        if (element) {
          writeChipScale(element, instance.getZoom());
          // From here on, cards that appear or change level animate; the first paint does not.
          requestAnimationFrame(() => element.setAttribute("data-graph-settled", ""));
        }
        setZoomLevel(shownLevel.current);
        checkView(instance.getViewport());
      }}
      onMove={(_event, viewport: Viewport) => {
        checkView(viewport);
        // A pan keeps the zoom; only a zoom picks the level again. Only chips and labels read the
        // scale, and writing it restyles every card, so a zoom among cards leaves it alone.
        if (shownZoom.current === viewport.zoom) return;
        shownZoom.current = viewport.zoom;
        const level = graphZoomLevel(viewport.zoom, shownLevel.current);
        shownLevel.current = level;
        if (board && level !== "cards") writeChipScale(board, viewport.zoom);
        setZoomLevel(level);
      }}
      onFocus={(event) => {
        const focusedId = nodeIdOfEvent(event);
        // A window dismissed from its composer hands the keyboard back to its card, selected.
        if (focusedId !== undefined && windows.returning.get() === focusedId) {
          windows.returning.set(null);
          nextCue.set(null);
          setSelected(new Set([focusedId]));
        }
        const groupId = groupOfNode(focusedId);
        if (groupId !== null) fan(groupId);
      }}
      onBlur={(event) => {
        const next =
          event.relatedTarget instanceof HTMLElement
            ? event.relatedTarget.closest<HTMLElement>(".react-flow__node")?.dataset.id
            : undefined;
        if (groupOfNode(next) === null) scheduleCollapse();
        if (!(event.relatedTarget instanceof Node && board?.contains(event.relatedTarget))) {
          keyPan.releaseAll();
        }
      }}
      onMoveStart={(event) => {
        closeMenu();
        // While the view moves, the viewport is its own layer and nothing over it blurs it.
        board?.setAttribute("data-graph-moving", "");
        if (event !== null) {
          revealing.current = false;
          tabWalk.current = GRAPH_TAB_WALK_FRESH;
          nextCue.set(null);
        }
        // A pan the pointer makes while Space is down makes that press a hold, not a tap.
        if (event !== null) space.current = graphSpaceKey(space.current, "pan").state;
      }}
      onMoveEnd={(_event, viewport: Viewport) => {
        board?.removeAttribute("data-graph-moving");
        hoverUnderPointer();
        if (revealing.current) revealing.current = false;
        else viewRested();
        if (hovered.get() === null) scheduleCollapse();
        setLayout((current) => ({
          ...current,
          viewport,
          slots: graphSlotsRecord(currentSlots),
          orbits: graphOrbitsRecord(orbitSlots),
        }));
      }}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onPaneClick={() => {
        setSelected(NO_SELECTION);
        board?.focus({ preventScroll: true });
      }}
      {...(layout.viewport ? { defaultViewport: layout.viewport } : {})}
      minZoom={MIN_ZOOM}
      maxZoom={MAX_ZOOM}
      selectionOnDrag={tool === "pointer"}
      panOnDrag={tool === "hand" ? true : [1]}
      panActivationKeyCode="Space"
      selectionKeyCode={null}
      multiSelectionKeyCode="Shift"
      deleteKeyCode={null}
      zoomOnScroll={wheelMode === "zoom"}
      panOnScroll={wheelMode !== "zoom"}
      zoomOnDoubleClick={false}
      nodesConnectable={false}
      disableKeyboardA11y
      autoPanOnNodeFocus={false}
      zIndexMode="manual"
      proOptions={{ hideAttribution: true }}
      ariaLabelConfig={{
        "node.a11yDescription.default": gt`Press E or Enter to open the session's window. Press Tab for the next card.`,
        "node.a11yDescription.keyboardDisabled": gt`Press E or Enter to open the session's window. Press Tab for the next card.`,
        "minimap.ariaLabel": gt`Board overview`,
      }}
    >
      <ViewportPortal>
        <div aria-hidden data-graph-dots="" />
      </ViewportPortal>
      <GraphOffscreenChips state={offscreen} onSelect={selectCard} />
      <GraphLegendPanel overview={overview}>
        <GraphLegend
          needsYou={sessions.filter((session) => ASK_STATUSES.has(session.status))}
          groups={legendGroups}
          renamingGroupId={renamingGroupId}
          regroup={topicModel}
          search={{ query, onQueryChange: setQuery, onSubmit: fitMatches }}
          searchInputRef={searchRef}
          ungrouped={sessions.filter(
            (session) => topicNameOf(session.key) === null && stackOf(session.key) === null,
          )}
          onFocusSession={focusSession}
          onFitGroup={fitGroup}
          onRenameStart={setRenamingGroupId}
          onRenameEnd={renameGroupEnd}
          topicLabels={topicLabels}
          onTopicLabelsChange={setTopicLabels}
        />
      </GraphLegendPanel>
      <GraphOverviewMap<GraphNode>
        overview={overview}
        onClick={(_event, position) =>
          void flow.setCenter(position.x, position.y, {
            zoom: flow.getZoom(),
            duration,
            ease: graphViewEase,
          })
        }
        nodeColor={(node) =>
          node.type === "stack"
            ? "transparent"
            : node.data.hue === null
              ? "color-mix(in srgb, var(--muted-foreground) 45%, transparent)"
              : `var(--graph-hue-${node.data.hue})`
        }
      />
      <Panel position="bottom-right" className="flex flex-col items-end gap-1.5">
        {tidyReport === null ? null : <GraphTidyStatus key={tidyReport.id} report={tidyReport} />}
        <GraphControls
          onTidy={tidyEdit}
          overviewPinned={overviewPinned}
          onToggleOverview={toggleOverview}
          onFit={() => fitAll()}
          onZoomStep={(direction) => zoomStep(direction === 1 ? ZOOM_STEP : 1 / ZOOM_STEP)}
          duration={duration}
          tool={tool}
          onToolChange={setTool}
          onShowShortcuts={() => setShortcutsOpen(true)}
          linkVisibility={linkVisibility}
          onCycleLinks={cycleLinks}
        />
      </Panel>
      <GraphShortcutsSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </GraphCanvas>
  );
}

function screenRect(element: Element): GraphRect {
  const rect = element.getBoundingClientRect();
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

function threadRefOf(session: GraphSession) {
  return { environmentId: session.thread.environmentId, threadId: session.thread.id };
}

function GraphControls({
  onTidy,
  onFit,
  onZoomStep,
  duration,
  tool,
  onToolChange,
  onShowShortcuts,
  overviewPinned,
  onToggleOverview,
  linkVisibility,
  onCycleLinks,
}: {
  onTidy: (clearPins: boolean) => void;
  onFit: () => void;
  onZoomStep: (direction: 1 | -1) => void;
  duration: number;
  tool: GraphTool;
  onToolChange: (tool: GraphTool) => void;
  onShowShortcuts: () => void;
  overviewPinned: boolean;
  onToggleOverview: () => void;
  linkVisibility: GraphLinkVisibility;
  onCycleLinks: () => void;
}) {
  const gt = useGT();
  const flow = useReactFlow();
  const linksShown: Record<GraphLinkVisibility, string> = {
    auto: gt({ context: "which links the graph view shows" })`Auto`,
    demand: gt({ context: "which links the graph view shows" })`On demand`,
    none: gt({ context: "which links the graph view shows" })`None`,
  };
  const zoomPercent = `${Math.round(useViewportStore((state) => state.transform[2]) * 100)}%`;
  return (
    <div className="flex items-center gap-0.5 rounded-lg border border-border bg-popover p-0.5 text-popover-foreground shadow-md/5">
      <GraphControlButton
        label={gt`Pointer: drag on the board selects (V)`}
        pressed={tool === "pointer"}
        onClick={() => onToolChange("pointer")}
      >
        <MousePointer2Icon />
      </GraphControlButton>
      <GraphControlButton
        label={gt`Hand: drag on the board pans (H)`}
        pressed={tool === "hand"}
        onClick={() => onToolChange("hand")}
      >
        <HandIcon />
      </GraphControlButton>
      <GraphControlButton label={gt`Zoom out`} onClick={() => onZoomStep(-1)}>
        <MinusIcon />
      </GraphControlButton>
      <SharedTooltipTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="min-w-14"
            aria-label={gt`Reset zoom to 100%`}
            onClick={() => void flow.zoomTo(1, { duration, ease: graphViewEase })}
          />
        }
        label={gt`Reset zoom to 100%`}
        side="top"
      >
        <span className="tabular-nums">{zoomPercent}</span>
      </SharedTooltipTrigger>
      <GraphControlButton label={gt`Zoom in`} onClick={() => onZoomStep(1)}>
        <PlusIcon />
      </GraphControlButton>
      <GraphControlButton label={gt`Fit all sessions (Space)`} onClick={onFit}>
        <MaximizeIcon />
      </GraphControlButton>
      <GraphControlButton
        label={gt`Tidy (T); Shift-click also unpins pinned cards`}
        onClick={(event) => onTidy(event.shiftKey)}
      >
        <LayoutGridIcon />
      </GraphControlButton>
      <GraphControlButton
        label={gt`Board overview (M)`}
        pressed={overviewPinned}
        onClick={onToggleOverview}
      >
        <MapIcon />
      </GraphControlButton>
      <SharedTooltipTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            data-graph-link-visibility={linkVisibility}
            aria-label={gt`Links shown: ${{ mode: linksShown[linkVisibility] }} (L)`}
            onClick={onCycleLinks}
          />
        }
        label={gt`Links shown: ${{ mode: linksShown[linkVisibility] }} (L)`}
        side="top"
      >
        <SplineIcon />
        <span className="text-xs">{linksShown[linkVisibility]}</span>
      </SharedTooltipTrigger>
      <GraphControlButton label={gt`Board controls (?)`} onClick={onShowShortcuts}>
        <CircleHelpIcon />
      </GraphControlButton>
    </div>
  );
}

function GraphTidyStatus({ report }: { report: GraphTidySummary }) {
  const gt = useGT();
  const { moved, keptPinned } = report;
  const text =
    moved > 0
      ? keptPinned > 0
        ? gt`Tidied ${{ moved }} · kept ${{ keptPinned }} pinned`
        : gt`Tidied ${{ moved }}`
      : keptPinned > 0
        ? gt`Nothing to tidy · ${{ keptPinned }} pinned; Shift+T unpins them`
        : gt`Nothing to tidy`;
  return (
    <div
      role="status"
      data-graph-tidy-status=""
      className="rounded-md border border-border bg-popover px-2 py-1 text-xs text-muted-foreground shadow-md/5"
    >
      {text}
    </div>
  );
}

function GraphControlButton({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          aria-pressed={pressed}
          data-pressed={pressed ? "" : undefined}
          onClick={onClick}
        />
      }
      label={label}
      side="top"
    >
      {children}
    </SharedTooltipTrigger>
  );
}
