import * as Schema from "effect/Schema";

import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";
import { EMPTY_GRAPH_HISTORY, type GraphHistoryState } from "./graphBackfill.logic";
import { EMPTY_GRAPH_WINDOWS, type GraphWindowsState } from "./graphWindows.logic";
import { EMPTY_GRAPH_GROUPS, type GraphGroupsState } from "./graphGroups.logic";
import type { GraphBoardState } from "./graphUndo.logic";
import type { GraphLinkMode } from "./graphLinks.logic";
import type { GraphOrbitSlots } from "./graphOrbit.logic";
import {
  GRAPH_LAYOUT_GEOMETRY,
  GRAPH_SLOT_GEOMETRIES,
  graphHubLayoutInEffect,
  type GraphHubLayout,
  type GraphSlots,
} from "./GraphView.logic";
import type { GraphWheelMode } from "./graphWheel.logic";

const GRAPH_WHEEL_MODE_KEY = "t3code:graph-view:wheel";
const GRAPH_LAYOUT_KEY = "t3code:graph-view:layout";
const GRAPH_GROUPS_KEY = "t3code:graph-view:groups";
const GRAPH_AUTO_GROUP_KEY = "t3code:graph-view:auto-group";
const GRAPH_EDGES_KEY = "t3code:graph-view:edges";
const GRAPH_HISTORY_KEY = "t3code:graph-view:history";
const GRAPH_WINDOWS_KEY = "t3code:graph-view:windows";
const MAX_STORED_PINS = 256;

const GraphWheelModeSchema = Schema.Literals(["auto", "zoom", "pan"]);

const GraphFixedSchema = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  /** Absent means placed: held where a drag left it until the next Tidy. */
  pinned: Schema.optionalKey(Schema.Boolean),
});

const GraphLayoutSchema = Schema.Struct({
  /** Units held where the user put them: placed by a drag, or pinned. */
  pins: Schema.Record(Schema.String, GraphFixedSchema),
  slots: Schema.Record(Schema.String, Schema.Finite),
  viewport: Schema.NullOr(
    Schema.Struct({ x: Schema.Finite, y: Schema.Finite, zoom: Schema.Finite }),
  ),
  /** The hubs the slots were laid out around; absent until the board is first laid out. */
  hubs: Schema.optionalKey(Schema.String),
  /** Units in hub orbits, by hub, ring and angular slot; absent while hubs sit on the grid. */
  orbits: Schema.optionalKey(
    Schema.Record(
      Schema.String,
      Schema.Struct({
        hub: Schema.String,
        ring: Schema.Finite,
        index: Schema.Finite,
        shape: Schema.optionalKey(Schema.String),
        x: Schema.optionalKey(Schema.Finite),
        y: Schema.optionalKey(Schema.Finite),
      }),
    ),
  ),
  /** The hub layout the board was last laid out with; absent means the grid. */
  hubLayout: Schema.optionalKey(Schema.Literals(["grid", "orbit", "lattice"])),
  /** The slot geometry the slots and orbits were given in. A layout without one is discarded. */
  slotGeometry: Schema.optionalKey(Schema.Literals(GRAPH_SLOT_GEOMETRIES)),
  /** The visible board's width over its height when the board was last laid out. */
  orbitView: Schema.optionalKey(Schema.Finite),
});
export type GraphLayout = typeof GraphLayoutSchema.Type;

const EMPTY_LAYOUT: GraphLayout = {
  pins: {},
  slots: {},
  viewport: null,
  slotGeometry: GRAPH_LAYOUT_GEOMETRY,
};

/** A saved layout with no slot geometry this build knows is discarded, and the board laid out afresh. */
function currentGraphLayout(layout: GraphLayout): GraphLayout {
  return layout.slotGeometry === undefined ? EMPTY_LAYOUT : layout;
}

export function useGraphWheelMode() {
  return useLocalStorage<GraphWheelMode, GraphWheelMode>(
    GRAPH_WHEEL_MODE_KEY,
    "auto",
    GraphWheelModeSchema,
  );
}

export const GraphGroupsSchema = Schema.Struct({
  groups: Schema.Record(
    Schema.String,
    Schema.Struct({
      name: Schema.String,
      colorIndex: Schema.Finite,
      named: Schema.optionalKey(Schema.Boolean),
      modelNamed: Schema.optionalKey(Schema.Boolean),
    }),
  ),
  members: Schema.Record(
    Schema.String,
    Schema.Struct({
      groupId: Schema.NullOr(Schema.String),
      manual: Schema.Boolean,
      reviewed: Schema.optionalKey(Schema.Union([Schema.Boolean, Schema.Finite])),
    }),
  ),
});

export function useGraphGroupsState() {
  return useLocalStorage<GraphGroupsState, typeof GraphGroupsSchema.Encoded>(
    GRAPH_GROUPS_KEY,
    EMPTY_GRAPH_GROUPS,
    GraphGroupsSchema,
  );
}

const GraphLearnedEdgesSchema = Schema.Array(Schema.Tuple([Schema.String, Schema.String]));
const GraphLearnedMessagesSchema = Schema.Array(
  Schema.Union([
    Schema.Tuple([Schema.String, Schema.String]),
    Schema.Tuple([Schema.String, Schema.String, Schema.Finite]),
  ]),
);

/**
 * Sessions the board saw message each other, as pairs of board keys, with when a message last
 * crossed between them; pairs saved before that was kept have no time and count as long ago.
 */
export function useGraphLearnedEdges() {
  return useLocalStorage(GRAPH_EDGES_KEY, [], GraphLearnedMessagesSchema);
}

/** Live-learned pairs past this many lose their oldest, like history pairs. */
export const MAX_GRAPH_LEARNED_EDGES = 2_000;

const GraphHistorySchema = Schema.Struct({
  delegations: GraphLearnedEdgesSchema,
  messages: GraphLearnedEdgesSchema,
  scanned: Schema.Record(Schema.String, Schema.String),
});

/** Links the board read out of session histories, and which sessions it has read. */
export function useGraphHistory() {
  return useLocalStorage<GraphHistoryState, typeof GraphHistorySchema.Encoded>(
    GRAPH_HISTORY_KEY,
    EMPTY_GRAPH_HISTORY,
    GraphHistorySchema,
  );
}

const GRAPH_TOPIC_LABELS_KEY = "t3code:graph-view:topic-labels";

/** Whether stacks and single-card topics show their topic's name; hues show either way. */
export function useGraphTopicLabels() {
  return useLocalStorage(GRAPH_TOPIC_LABELS_KEY, true, Schema.Boolean);
}

const GRAPH_OVERVIEW_KEY = "t3code:graph-view:overview";

/** The board overview kept shown; off, it shows only while nothing on the board is in view. */
export function useGraphOverviewPinned() {
  return useLocalStorage(GRAPH_OVERVIEW_KEY, false, Schema.Boolean);
}

const GRAPH_CHIME_KEY = "t3code:graph-view:needs-you-sound";
const GRAPH_CHIME_VOLUME_KEY = "t3code:graph-view:needs-you-volume";
const GraphChimeVolumeSchema = Schema.Literals(["quiet", "normal"]);
export type GraphChimeVolume = typeof GraphChimeVolumeSchema.Type;

/** On in this build; a version for everyone would start it off, as the app's own sound starts. */
export function useGraphChimeEnabled() {
  return useLocalStorage(GRAPH_CHIME_KEY, true, Schema.Boolean);
}

export function useGraphChimeVolume() {
  return useLocalStorage<GraphChimeVolume, GraphChimeVolume>(
    GRAPH_CHIME_VOLUME_KEY,
    "quiet",
    GraphChimeVolumeSchema,
  );
}

const GRAPH_LINK_STYLE_KEY = "t3code:graph-view:link-style";
const GraphLinkStyleSchema = Schema.Literals(["classic", "quiet"]);
export type GraphLinkStyle = typeof GraphLinkStyleSchema.Type;

/** Classic dotted links, or quiet hairlines that brighten with focus and recent messages. */
export function useGraphLinkStyle() {
  return useLocalStorage<GraphLinkStyle, GraphLinkStyle>(
    GRAPH_LINK_STYLE_KEY,
    "quiet",
    GraphLinkStyleSchema,
  );
}

const GRAPH_HUB_LAYOUT_KEY = "t3code:graph-view:hub-layout";
const GraphHubLayoutChoiceSchema = Schema.NullOr(Schema.Literals(["grid", "orbit", "lattice"]));

/**
 * Hubs on the slot grid, each hub at the centre of an orbit of the units it links to, or at the
 * centre of a lattice block of them: the layout in effect, how to choose one, and the one chosen,
 * null while the default is in effect.
 */
export function useGraphHubLayout() {
  const [choice, setChoice] = useLocalStorage<GraphHubLayout | null, GraphHubLayout | null>(
    GRAPH_HUB_LAYOUT_KEY,
    null,
    GraphHubLayoutChoiceSchema,
  );
  const choose = (layout: GraphHubLayout) => setChoice(layout);
  return [graphHubLayoutInEffect(choice), choose, choice] as const;
}

const GRAPH_LINK_VISIBILITY_KEY = "t3code:graph-view:link-visibility";
const GraphLinkVisibilitySchema = Schema.Literals(["auto", "demand", "none"]);
export type GraphLinkVisibility = GraphLinkMode;

export function useGraphLinkVisibility() {
  return useLocalStorage<GraphLinkMode, GraphLinkMode>(
    GRAPH_LINK_VISIBILITY_KEY,
    "auto",
    GraphLinkVisibilitySchema,
  );
}

export function useGraphAutoGroup() {
  return useLocalStorage(GRAPH_AUTO_GROUP_KEY, true, Schema.Boolean);
}

export function useGraphLayout() {
  const [stored, setStored] = useLocalStorage(GRAPH_LAYOUT_KEY, EMPTY_LAYOUT, GraphLayoutSchema);
  const setLayout = (next: GraphLayout | ((current: GraphLayout) => GraphLayout)) =>
    setStored(
      typeof next === "function"
        ? (current: GraphLayout) => next(currentGraphLayout(current))
        : next,
    );
  return [currentGraphLayout(stored), setLayout] as const;
}

/** The topics, pins, slots, orbits and layout geometry the board's own edits change, as stored now. */
export function readGraphBoardState(): GraphBoardState {
  const groups = readLocalStorageValue(GRAPH_GROUPS_KEY, EMPTY_GRAPH_GROUPS, GraphGroupsSchema);
  const layout = currentGraphLayout(
    readLocalStorageValue(GRAPH_LAYOUT_KEY, EMPTY_LAYOUT, GraphLayoutSchema),
  );
  const arrangement: Record<string, string | number> = {};
  if (layout.slotGeometry !== undefined) arrangement.slotGeometry = layout.slotGeometry;
  if (layout.orbitView !== undefined) arrangement.orbitView = layout.orbitView;
  if (layout.hubLayout !== undefined) arrangement.hubLayout = layout.hubLayout;
  if (layout.hubs !== undefined) arrangement.hubs = layout.hubs;
  return {
    groups,
    pins: layout.pins,
    slots: layout.slots,
    orbits: layout.orbits ?? {},
    arrangement,
  };
}

function arrangementOf(state: GraphBoardState) {
  const { slotGeometry, orbitView, hubLayout, hubs } = state.arrangement;
  const knownGeometry = GRAPH_SLOT_GEOMETRIES.find((name) => name === slotGeometry);
  return {
    ...(knownGeometry === undefined ? {} : { slotGeometry: knownGeometry }),
    ...(typeof orbitView === "number" ? { orbitView } : {}),
    ...(hubLayout === "grid" || hubLayout === "orbit" || hubLayout === "lattice"
      ? { hubLayout }
      : {}),
    ...(typeof hubs === "string" ? { hubs } : {}),
  };
}

export function writeGraphBoardState(state: GraphBoardState) {
  writeLocalStorageValue(GRAPH_GROUPS_KEY, state.groups, EMPTY_GRAPH_GROUPS, GraphGroupsSchema);
  writeLocalStorageValue(
    GRAPH_LAYOUT_KEY,
    (layout: GraphLayout): GraphLayout => ({
      viewport: layout.viewport,
      ...arrangementOf(state),
      pins: state.pins,
      slots: state.slots,
      orbits: state.orbits,
    }),
    EMPTY_LAYOUT,
    GraphLayoutSchema,
  );
}

export function storedGraphSlots(layout: GraphLayout): GraphSlots {
  return new Map(Object.entries(layout.slots));
}

export function storedGraphOrbits(layout: GraphLayout): GraphOrbitSlots {
  return new Map(Object.entries(layout.orbits ?? {}));
}

export function graphOrbitsRecord(slots: GraphOrbitSlots): NonNullable<GraphLayout["orbits"]> {
  return Object.fromEntries(slots);
}

/** Held places outlive a session's absence from the board, so only the newest are kept. */
export function graphPinsRecord(pins: GraphLayout["pins"]): GraphLayout["pins"] {
  return Object.fromEntries(Object.entries(pins).slice(-MAX_STORED_PINS));
}

export function graphSlotsRecord(slots: GraphSlots): GraphLayout["slots"] {
  return Object.fromEntries(slots);
}

export const GraphWindowsSchema = Schema.Struct({
  open: Schema.Array(Schema.String),
  frames: Schema.Record(
    Schema.String,
    Schema.Struct({
      x: Schema.Finite,
      y: Schema.Finite,
      width: Schema.Finite,
      height: Schema.Finite,
      title: Schema.String,
      maximized: Schema.optionalKey(Schema.Boolean),
    }),
  ),
});

/** The board's session windows: which are open, and where each session's last one was. */
export function useGraphWindowsState() {
  return useLocalStorage<GraphWindowsState, typeof GraphWindowsSchema.Encoded>(
    GRAPH_WINDOWS_KEY,
    EMPTY_GRAPH_WINDOWS,
    GraphWindowsSchema,
  );
}
