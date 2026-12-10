/** How much of a session the board draws, by zoom: full cards, title chips, then topic labels. */
export type GraphZoomLevel = "cards" | "chips" | "labels";

const LEVELS: readonly GraphZoomLevel[] = ["cards", "chips", "labels"];
/** The zoom below which each level gives way to the next. */
const GRAPH_ZOOM_BOUNDARIES = [0.5, 0.3] as const;
/** A level holds until the zoom is this fraction past its boundary, so it never chatters there. */
const HYSTERESIS = 0.08;

/** The level for `zoom`, holding `previous` until the zoom is clearly past a boundary. */
export function graphZoomLevel(zoom: number, previous: GraphZoomLevel | null): GraphZoomLevel {
  if (previous === null) {
    let index = 0;
    while (index < GRAPH_ZOOM_BOUNDARIES.length && zoom < GRAPH_ZOOM_BOUNDARIES[index]!) index++;
    return LEVELS[index]!;
  }
  let index = LEVELS.indexOf(previous);
  while (
    index < GRAPH_ZOOM_BOUNDARIES.length &&
    zoom < GRAPH_ZOOM_BOUNDARIES[index]! * (1 - HYSTERESIS)
  ) {
    index++;
  }
  while (index > 0 && zoom > GRAPH_ZOOM_BOUNDARIES[index - 1]! * (1 + HYSTERESIS)) index--;
  return LEVELS[index]!;
}

/**
 * The zoom below which topic labels shrink with the board: there a label at its widest, 112 screen
 * pixels, spans 414 board pixels, a stack's width with a wide gap.
 */
export const GRAPH_LABEL_FLOOR_ZOOM = 0.27;

/** How much a topic label is scaled up on the board so it keeps its screen size, to the floor. */
export function graphLabelScale(zoom: number): number {
  return 1 / Math.max(zoom, GRAPH_LABEL_FLOOR_ZOOM);
}

/**
 * One edge per pair of drawn ends that any of their sessions link: far out, every link between
 * two topics becomes one line between their labels. Each edge keeps the links it stands for.
 */
export function graphUnitEdges<Link extends { readonly a: string; readonly b: string }>(
  links: readonly Link[],
  endOf: (key: string) => string,
): readonly { readonly ends: readonly [string, string]; readonly links: readonly Link[] }[] {
  const edges = new Map<string, { ends: readonly [string, string]; links: Link[] }>();
  for (const link of links) {
    const a = endOf(link.a);
    const b = endOf(link.b);
    if (a === b) continue;
    const ends = a < b ? ([a, b] as const) : ([b, a] as const);
    const id = `${ends[0]}\u0000${ends[1]}`;
    const edge = edges.get(id);
    if (edge) edge.links.push(link);
    else edges.set(id, { ends, links: [link] });
  }
  return [...edges.values()];
}

export interface GraphBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How far, in screen pixels, a fitted card keeps from an overlay such as the open legend. */
const OVERLAY_GAP = 16;
const FIT_STEPS = 24;

function boxesMeet(a: GraphBox, b: GraphBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * The viewport that shows every box in `boxes`, on the board, as large as it can up to
 * `maxZoom`, inside a view of `view` less `margin`, with none under `overlay`, a box on the
 * screen such as the open legend: centred when that keeps clear of it, or else pushed to the
 * side or corner away from it, so the board leaves only the overlay's own corner empty.
 */
export function graphFitViewport(input: {
  readonly boxes: readonly GraphBox[];
  readonly view: { readonly width: number; readonly height: number };
  readonly margin: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly overlay: GraphBox | null;
  readonly maxZoom: number;
}): { readonly x: number; readonly y: number; readonly zoom: number } | null {
  if (input.boxes.length === 0) return null;
  const left = Math.min(...input.boxes.map((box) => box.x));
  const top = Math.min(...input.boxes.map((box) => box.y));
  const width = Math.max(...input.boxes.map((box) => box.x + box.width)) - left;
  const height = Math.max(...input.boxes.map((box) => box.y + box.height)) - top;
  const area = {
    x: input.margin.left,
    y: input.margin.top,
    width: input.view.width - input.margin.left - input.margin.right,
    height: input.view.height - input.margin.top - input.margin.bottom,
  };
  const overlay = input.overlay && {
    x: input.overlay.x - OVERLAY_GAP,
    y: input.overlay.y - OVERLAY_GAP,
    width: input.overlay.width + 2 * OVERLAY_GAP,
    height: input.overlay.height + 2 * OVERLAY_GAP,
  };
  const placeAt = (zoom: number) => {
    const slackX = area.width - width * zoom;
    const slackY = area.height - height * zoom;
    const starts = [
      { x: area.x + slackX / 2, y: area.y + slackY / 2 },
      { x: area.x + slackX, y: area.y + slackY / 2 },
      { x: area.x + slackX / 2, y: area.y + slackY },
      { x: area.x + slackX, y: area.y + slackY },
    ];
    for (const start of starts) {
      const viewport = { x: start.x - left * zoom, y: start.y - top * zoom, zoom };
      const clear =
        overlay === null ||
        input.boxes.every(
          (box) =>
            !boxesMeet(overlay, {
              x: box.x * zoom + viewport.x,
              y: box.y * zoom + viewport.y,
              width: box.width * zoom,
              height: box.height * zoom,
            }),
        );
      if (clear) return viewport;
    }
    return null;
  };
  const largest = Math.min(
    input.maxZoom,
    area.width / Math.max(width, 1),
    area.height / Math.max(height, 1),
  );
  const whole = placeAt(largest);
  if (whole) return whole;
  let low = 0;
  let high = largest;
  let found: ReturnType<typeof placeAt> = null;
  for (let step = 0; step < FIT_STEPS; step++) {
    const zoom = (low + high) / 2;
    const placed = placeAt(zoom);
    if (placed) {
      found = placed;
      low = zoom;
    } else {
      high = zoom;
    }
  }
  return found ?? { x: area.x - left * largest, y: area.y - top * largest, zoom: largest };
}
