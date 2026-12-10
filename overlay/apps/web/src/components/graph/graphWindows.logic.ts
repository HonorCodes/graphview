/** A rectangle in the board area's own pixels, origin at its top-left corner. */
export interface GraphWindowRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface GraphWindowArea {
  readonly width: number;
  readonly height: number;
}

/** Where a session's window sits and how big it is. */
export interface GraphWindowFrame extends GraphWindowRect {
  /** The title when it was last open, for a session the board can no longer name. */
  readonly title: string;
  /** Filling the whole board area; the rectangle is kept for when it is restored. */
  readonly maximized?: boolean;
}

/** Open windows back to front, and the last frame of every session that had one. */
export interface GraphWindowsState {
  readonly open: readonly string[];
  readonly frames: Readonly<Record<string, GraphWindowFrame>>;
}

export const EMPTY_GRAPH_WINDOWS: GraphWindowsState = { open: [], frames: {} };

const GRAPH_WINDOW_DEFAULT_WIDTH = 680;
const GRAPH_WINDOW_WIDTH_SHARE = 0.46;
const GRAPH_WINDOW_MAX_WIDTH = 860;
const GRAPH_WINDOW_HEIGHT_SHARE = 0.82;
const GRAPH_WINDOW_MARGIN = 12;
const GRAPH_WINDOW_MIN_SIZE = { width: 300, height: 220 } as const;
const GRAPH_WINDOW_GAP = 12;
const GRAPH_WINDOW_CASCADE = 32;
const MAX_STORED_FRAMES = 100;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * The frame as drawn in `area`: no smaller than the minimum unless the area is, no larger than
 * the area, and inside it.
 */
export function clampGraphWindow(frame: GraphWindowRect, area: GraphWindowArea): GraphWindowRect {
  const width = Math.min(Math.max(frame.width, GRAPH_WINDOW_MIN_SIZE.width), area.width);
  const height = Math.min(Math.max(frame.height, GRAPH_WINDOW_MIN_SIZE.height), area.height);
  return {
    x: clamp(frame.x, 0, area.width - width),
    y: clamp(frame.y, 0, area.height - height),
    width,
    height,
  };
}

function overlapsRect(a: GraphWindowRect, b: GraphWindowRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * A window's default size on a board area: wide, wider on a wider board, and a little short of the
 * board's height so the board shows below it.
 */
function graphWindowDefaultSize(area: GraphWindowArea) {
  const width = Math.min(
    Math.max(GRAPH_WINDOW_DEFAULT_WIDTH, Math.round(area.width * GRAPH_WINDOW_WIDTH_SHARE)),
    GRAPH_WINDOW_MAX_WIDTH,
    area.width - 2 * GRAPH_WINDOW_MARGIN,
  );
  const height = Math.min(
    Math.max(Math.round(area.height * GRAPH_WINDOW_HEIGHT_SHARE), GRAPH_WINDOW_MIN_SIZE.height),
    area.height - 2 * GRAPH_WINDOW_MARGIN,
  );
  return {
    width: Math.max(Math.min(width, area.width), 0),
    height: Math.max(height, 0),
  };
}

/**
 * Where a window with no remembered place opens: a wide panel at the top right of the board,
 * the next one to its left while a whole window fits, then cascading down and left from the top
 * right. A place that covers the window's own card, the legend or another window is passed over
 * while any other place is left.
 */
export function placeGraphWindow(input: {
  readonly area: GraphWindowArea;
  /** The window's card, in the area's pixels; null when the board does not show it. */
  readonly card: GraphWindowRect | null;
  /** The legend, which a default place leaves uncovered. */
  readonly legend: GraphWindowRect | null;
  readonly taken: readonly GraphWindowRect[];
}): GraphWindowRect {
  const { area } = input;
  const size = graphWindowDefaultSize(area);
  const left = input.legend
    ? Math.max(input.legend.x + input.legend.width + GRAPH_WINDOW_MARGIN, GRAPH_WINDOW_MARGIN)
    : GRAPH_WINDOW_MARGIN;
  const topRight = {
    x: Math.max(area.width - GRAPH_WINDOW_MARGIN - size.width, 0),
    y: Math.min(GRAPH_WINDOW_MARGIN, area.height),
    ...size,
  };
  const sideBySide: GraphWindowRect[] = [];
  for (let x = topRight.x; x >= left; x -= size.width + GRAPH_WINDOW_GAP) {
    sideBySide.push({ ...topRight, x });
  }
  const cascade: GraphWindowRect[] = [];
  for (let step = 1; step < 40; step++) {
    const offset = step * GRAPH_WINDOW_CASCADE;
    cascade.push(
      clampGraphWindow({ ...topRight, x: topRight.x - offset, y: topRight.y + offset }, area),
    );
  }
  const coversCard = (rect: GraphWindowRect) =>
    input.card !== null && overlapsRect(rect, input.card);
  const sharesOrigin = (rect: GraphWindowRect) =>
    input.taken.some((other) => other.x === rect.x && other.y === rect.y);
  const coversWindow = (rect: GraphWindowRect) =>
    input.taken.some((other) => overlapsRect(rect, other));
  const coversLegend = (rect: GraphWindowRect) =>
    input.legend !== null && overlapsRect(rect, input.legend);
  const candidates = [...sideBySide, ...cascade];
  return (
    sideBySide.find((rect) => !coversCard(rect) && !coversWindow(rect)) ??
    cascade.find((rect) => !coversCard(rect) && !sharesOrigin(rect) && !coversLegend(rect)) ??
    candidates.find((rect) => !sharesOrigin(rect) && !coversLegend(rect)) ??
    candidates.find((rect) => !sharesOrigin(rect)) ??
    topRight
  );
}

function withFrame(
  state: GraphWindowsState,
  key: string,
  frame: GraphWindowFrame,
): GraphWindowsState["frames"] {
  const rest = Object.entries(state.frames).filter(([entry]) => entry !== key);
  return Object.fromEntries([...rest, [key, frame]].slice(-MAX_STORED_FRAMES));
}

/** Brings an open window to the front; anything else is left as it is. */
export function focusGraphWindow(state: GraphWindowsState, key: string): GraphWindowsState {
  if (!state.open.includes(key) || state.open.at(-1) === key) return state;
  return { ...state, open: [...state.open.filter((entry) => entry !== key), key] };
}

/**
 * Opens a session's window in front. An open one keeps its place; one opened before
 * returns where it was; a new one takes the next default place.
 */
export function openGraphWindow(
  state: GraphWindowsState,
  input: {
    readonly key: string;
    readonly title: string;
    readonly card: GraphWindowRect | null;
    readonly legend: GraphWindowRect | null;
    readonly area: GraphWindowArea;
  },
): GraphWindowsState {
  const known = state.frames[input.key];
  const frame: GraphWindowFrame = known
    ? { ...known, title: input.title }
    : {
        ...placeGraphWindow({
          card: input.card,
          legend: input.legend,
          area: input.area,
          taken: state.open.flatMap((key) => {
            const open = state.frames[key];
            return open && key !== input.key ? [clampGraphWindow(open, input.area)] : [];
          }),
        }),
        title: input.title,
      };
  return {
    open: [...state.open.filter((key) => key !== input.key), input.key],
    frames: withFrame(state, input.key, frame),
  };
}

/** Closes a window; its frame is kept for the next time the session's window opens. */
export function closeGraphWindow(state: GraphWindowsState, key: string): GraphWindowsState {
  if (!state.open.includes(key)) return state;
  return { ...state, open: state.open.filter((entry) => entry !== key) };
}

export function updateGraphWindow(
  state: GraphWindowsState,
  key: string,
  change: Partial<GraphWindowFrame>,
): GraphWindowsState {
  const frame = state.frames[key];
  if (!frame) return state;
  return { ...state, frames: { ...state.frames, [key]: { ...frame, ...change } } };
}

/** Where a session's card is on screen, as the board found it when a window opens or closes. */
export type GraphCardOnScreen =
  | { readonly kind: "card"; readonly rect: GraphWindowRect }
  | {
      readonly kind: "stacked";
      /** The member's strip under the front card; null when another card covers it. */
      readonly strip: GraphWindowRect | null;
      readonly stack: GraphWindowRect;
    }
  | { readonly kind: "none" };

export type GraphWindowMotionTarget =
  | { readonly kind: "travel"; readonly rect: GraphWindowRect }
  | { readonly kind: "fade" };

const OFF_BOARD_TARGET_SIZE = 24;

function overlaps(a: GraphWindowRect, b: GraphWindowRect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Where a window shrinks into, or grows out of: its card, a stacked member's strip or else its
 * stack, or, for a card outside the visible board, a small square on the board's edge towards
 * it. With no card on the board the window only fades.
 */
export function graphWindowMotionTarget(
  card: GraphCardOnScreen,
  board: GraphWindowRect,
): GraphWindowMotionTarget {
  if (card.kind === "none") return { kind: "fade" };
  const rect = card.kind === "card" ? card.rect : (card.strip ?? card.stack);
  if (overlaps(rect, board)) return { kind: "travel", rect };
  const half = OFF_BOARD_TARGET_SIZE / 2;
  const centre = {
    x: clamp(rect.x + rect.width / 2, board.x + half, board.x + board.width - half),
    y: clamp(rect.y + rect.height / 2, board.y + half, board.y + board.height - half),
  };
  return {
    kind: "travel",
    rect: {
      x: centre.x - half,
      y: centre.y - half,
      width: OFF_BOARD_TARGET_SIZE,
      height: OFF_BOARD_TARGET_SIZE,
    },
  };
}

/**
 * How a window whose box is `box` is drawn over `shown` without scaling its content: moved so its
 * top-left corner sits on `shown`'s, and cut to `shown`'s size. The content keeps its laid-out size,
 * so anything inside that measures itself while the window moves reads its real size.
 */
export function graphWindowReveal(
  box: GraphWindowRect,
  shown: GraphWindowRect,
  radius: string,
): { readonly transform: string; readonly clipPath: string } {
  const right = Math.max(box.width - shown.width, 0);
  const bottom = Math.max(box.height - shown.height, 0);
  return {
    transform: `translate(${shown.x - box.x}px, ${shown.y - box.y}px)`,
    clipPath: `inset(0px ${right}px ${bottom}px 0px round ${radius})`,
  };
}

/** The rectangle a window moving from `from` to `to` is drawn over at `progress` (0 to 1). */
export function graphWindowDrawnRect(
  from: GraphWindowRect,
  to: GraphWindowRect,
  progress: number,
): GraphWindowRect {
  const at = (start: number, end: number) => start + (end - start) * progress;
  return {
    x: at(from.x, to.x),
    y: at(from.y, to.y),
    width: at(from.width, to.width),
    height: at(from.height, to.height),
  };
}

/** Where a window is drawn in `area`: the whole area while maximized, else its own rectangle. */
export function graphWindowShownRect(
  frame: GraphWindowFrame,
  area: GraphWindowArea,
): GraphWindowRect {
  return frame.maximized === true
    ? { x: 0, y: 0, width: area.width, height: area.height }
    : clampGraphWindow(frame, area);
}

/** Maximizes a window, or restores it to the rectangle it had. */
export function toggleGraphWindowMaximized(
  state: GraphWindowsState,
  key: string,
): GraphWindowsState {
  const frame = state.frames[key];
  if (!frame) return state;
  const { maximized, ...rest } = frame;
  return {
    ...state,
    frames: { ...state.frames, [key]: maximized === true ? rest : { ...rest, maximized: true } },
  };
}
