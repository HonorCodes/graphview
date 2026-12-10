import { msg } from "gt-react";

export type GraphKeyCommand =
  | "pan"
  | "nudge"
  | "fit"
  | "selectNext"
  | "selectPrevious"
  | "openWindow"
  | "openFull"
  | "dismissWindow"
  | "maximizeWindow"
  | "rename"
  | "nextNeedsYou"
  | "previousNeedsYou"
  | "zoomSelection"
  | "zoomIn"
  | "zoomOut"
  | "zoomReset"
  | "tidy"
  | "togglePin"
  | "search"
  | "toggleTopicLabels"
  | "undo"
  | "redo"
  | "group"
  | "ungroup"
  | "selectAll"
  | "clearSelection"
  | "pointerTool"
  | "cycleLinks"
  | "handTool"
  | "toggleOverview"
  | "shortcuts"
  | "toggleChat";

interface GraphKeyBinding {
  readonly command: GraphKeyCommand;
  /**
   * The keys, any of which runs the command: a letter or digit as typed or by its place on the
   * keyboard, so Option on a Mac still finds it, and any other key by its `event.key` name.
   */
  readonly keys: readonly string[];
  readonly mod: boolean;
  /** Undefined where Shift changes only how far or how fast, or where the layout decides it. */
  readonly shift?: boolean;
  readonly alt?: boolean;
  readonly label: string;
  /** Another way to the command of an earlier binding; it works but the sheet leaves it out. */
  readonly alias?: true;
}

/** The board's keys. The handler and the shortcuts sheet both read this table. */
export const GRAPH_KEY_BINDINGS: readonly GraphKeyBinding[] = [
  {
    command: "pan",
    keys: ["w", "a", "s", "d", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"],
    mod: false,
    label: msg("Pan the board; hold Shift to pan faster"),
  },
  {
    command: "fit",
    keys: [" "],
    mod: false,
    label: msg("Tap to fit all sessions; hold and drag to pan"),
  },
  {
    command: "selectNext",
    keys: ["Tab"],
    mod: false,
    shift: false,
    label: msg("Select the session nearest the centre, then the next outward"),
  },
  {
    command: "selectPrevious",
    keys: ["Tab"],
    mod: false,
    shift: true,
    label: msg("Select the previous session, back toward the centre"),
  },
  {
    command: "openWindow",
    keys: ["e", "Enter"],
    mod: false,
    shift: false,
    label: msg("Open the selected session's window"),
  },
  {
    command: "openFull",
    keys: ["Enter"],
    mod: true,
    label: msg("Open the selected session in the full view"),
  },
  {
    command: "dismissWindow",
    keys: ["q"],
    mod: false,
    shift: false,
    label: msg("Put the front window back into its card"),
  },
  {
    command: "maximizeWindow",
    keys: ["f"],
    mod: false,
    shift: false,
    label: msg("Fill the board with the front window, or restore it"),
  },
  {
    command: "rename",
    keys: ["r"],
    mod: false,
    shift: false,
    label: msg("Rename the selected session or topic"),
  },
  {
    command: "nextNeedsYou",
    keys: ["n"],
    mod: false,
    shift: false,
    label: msg("Go to the next session that needs you"),
  },
  {
    command: "previousNeedsYou",
    keys: ["n"],
    mod: false,
    shift: true,
    label: msg("Go to the previous session that needs you"),
  },
  {
    command: "zoomSelection",
    keys: ["z"],
    mod: false,
    shift: false,
    label: msg("Zoom to the selection"),
  },
  { command: "zoomIn", keys: ["+", "="], mod: false, label: msg("Zoom in") },
  { command: "zoomOut", keys: ["-", "_"], mod: false, label: msg("Zoom out") },
  { command: "zoomReset", keys: ["0"], mod: true, label: msg("Reset zoom to 100%") },
  {
    command: "tidy",
    keys: ["t"],
    mod: false,
    label: msg("Tidy, keeping pinned cards; with Shift, unpin and tidy them too"),
  },
  {
    command: "togglePin",
    keys: ["p"],
    mod: false,
    shift: false,
    label: msg("Pin the selection where it is, or unpin it"),
  },
  { command: "search", keys: ["f"], mod: true, shift: false, label: msg("Search the board") },
  { command: "search", keys: ["/"], mod: false, label: msg("Search the board") },
  {
    command: "toggleTopicLabels",
    keys: ["f"],
    mod: false,
    shift: false,
    alt: true,
    label: msg("Show or hide topic labels"),
  },
  { command: "undo", keys: ["z"], mod: true, shift: false, label: msg("Undo a board edit") },
  { command: "redo", keys: ["z"], mod: true, shift: true, label: msg("Redo a board edit") },
  { command: "group", keys: ["g"], mod: false, shift: false, label: msg("Group the selection") },
  {
    command: "ungroup",
    keys: ["u"],
    mod: false,
    shift: false,
    label: msg("Ungroup the selection"),
  },
  {
    command: "ungroup",
    keys: ["g"],
    mod: true,
    shift: true,
    label: msg("Ungroup the selection"),
    alias: true,
  },
  { command: "selectAll", keys: ["a"], mod: true, shift: false, label: msg("Select every card") },
  {
    command: "nudge",
    keys: ["ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"],
    mod: false,
    alt: true,
    label: msg("Move the selection; hold Shift to move further"),
  },
  { command: "clearSelection", keys: ["Escape"], mod: false, label: msg("Clear the selection") },
  {
    command: "pointerTool",
    keys: ["v"],
    mod: false,
    shift: false,
    label: msg("Pointer: drag on the board selects"),
  },
  {
    command: "handTool",
    keys: ["h"],
    mod: false,
    shift: false,
    label: msg("Hand: drag on the board pans"),
  },
  {
    command: "toggleOverview",
    keys: ["m"],
    mod: false,
    shift: false,
    label: msg("Keep the board overview shown, or only when nothing is in view"),
  },
  {
    command: "cycleLinks",
    keys: ["l"],
    mod: false,
    shift: false,
    label: msg("Show links always, only on activity or focus, or never"),
  },
  {
    command: "toggleChat",
    keys: ["g"],
    mod: true,
    shift: false,
    label: msg("Switch to the chat view and back"),
  },
  { command: "shortcuts", keys: ["?"], mod: false, label: msg("Show these controls") },
];

/** The direction each pan or nudge key moves the board's content into view from. */
export const GRAPH_KEY_DIRECTIONS: Readonly<
  Record<string, { readonly x: -1 | 0 | 1; readonly y: -1 | 0 | 1 }>
> = {
  w: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  a: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  s: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  d: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

/** Pointer and trackpad controls, which React Flow handles; listed beside the keys. */
export const GRAPH_POINTER_CONTROLS: readonly {
  readonly gesture: string;
  readonly label: string;
}[] = [
  { gesture: msg("Click a card"), label: msg("Open its session's window") },
  { gesture: msg("Ctrl- or Cmd-click a card"), label: msg("Open it in the full view") },
  { gesture: msg("Shift-click a card"), label: msg("Add it to the selection") },
  { gesture: msg("Drag a card onto a card or stack"), label: msg("Group them") },
  { gesture: msg("Drag a stack's name or front card"), label: msg("Move the whole stack") },
  { gesture: msg("Drag on the board"), label: msg("Select with the pointer, pan with the hand") },
  { gesture: msg("Space and drag"), label: msg("Pan with either tool") },
  { gesture: msg("Mouse wheel"), label: msg("Zoom, or pan as set in Labs") },
  { gesture: msg("Two-finger scroll"), label: msg("Pan") },
  { gesture: msg("Pinch"), label: msg("Zoom") },
  { gesture: msg("Double-click a stack's name"), label: msg("Rename the topic") },
];

interface GraphKeyEvent {
  readonly key: string;
  readonly code: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/** The key as the table names it: a letter or digit by its place when Option changed what it types. */
export function graphKeyName(event: Pick<GraphKeyEvent, "key" | "code">): string {
  if (/^Key[A-Z]$/u.test(event.code)) return event.code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/u.test(event.code)) return event.code.slice(5);
  return event.key.length === 1 ? event.key.toLowerCase() : event.key;
}

/** Where the keyboard is: on the board, in a text field, or in a session window's content. */
export type GraphKeyFocus = "board" | "text" | "window";

/** The binding a key press runs, or null: the board's keys act only while the board has focus. */
export function graphBoardKeyBinding(
  event: GraphKeyEvent,
  focus: GraphKeyFocus,
  mac: boolean,
): GraphKeyBinding | null {
  return focus === "board" ? graphKeyBinding(event, mac) : null;
}

/** The binding a key press asks for on the board, or null. */
export function graphKeyBinding(event: GraphKeyEvent, mac: boolean): GraphKeyBinding | null {
  const mod = mac ? event.metaKey : event.ctrlKey;
  const other = mac ? event.ctrlKey : event.metaKey;
  if (other) return null;
  const named = graphKeyName(event);
  const typed = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  return (
    GRAPH_KEY_BINDINGS.find(
      (entry) =>
        (entry.keys.includes(named) || entry.keys.includes(typed)) &&
        entry.mod === mod &&
        (entry.alt ?? false) === event.altKey &&
        (entry.shift === undefined || entry.shift === event.shiftKey),
    ) ?? null
  );
}

const KEY_GLYPHS: Readonly<Record<string, string>> = {
  " ": "Space",
  Escape: "Esc",
  ArrowUp: "↑",
  ArrowLeft: "←",
  ArrowDown: "↓",
  ArrowRight: "→",
};

/** How a binding's keys read on this platform: one group of key caps per alternative key. */
export function graphKeyLabels(
  binding: Pick<GraphKeyBinding, "keys" | "mod" | "shift" | "alt">,
  mac: boolean,
): readonly (readonly string[])[] {
  const modifiers = [
    ...(binding.mod ? [mac ? "⌘" : "Ctrl"] : []),
    ...(binding.alt === true ? [mac ? "⌥" : "Alt"] : []),
    ...(binding.shift === true ? [mac ? "⇧" : "Shift"] : []),
  ];
  const shown = binding.keys.filter((key) => key !== "=" && key !== "_");
  return shown.map((key) => [
    ...modifiers,
    KEY_GLYPHS[key] ?? (key.length === 1 ? key.toUpperCase() : key),
  ]);
}
