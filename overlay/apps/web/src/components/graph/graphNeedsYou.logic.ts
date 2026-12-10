import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

/** The statuses in which a session waits on the user. */
export type GraphNeedsYouStatus = "input" | "approval" | "request";

export function graphNeedsYouStatus(status: ThreadListStatus): GraphNeedsYouStatus | null {
  return status === "input" || status === "approval" || status === "request" ? status : null;
}

/** Sessions that start to wait within this long of a chime share it. */
const GRAPH_CHIME_COALESCE_MS = 4_000;

export interface GraphChimeDetector {
  /** Whether each session seen so far was waiting when last seen; null before the first look. */
  readonly waiting: ReadonlyMap<string, boolean> | null;
  readonly lastChimeAt: number | null;
}

export const GRAPH_CHIME_START: GraphChimeDetector = { waiting: null, lastChimeAt: null };

/**
 * Takes the sessions as they are now and says whether to chime: when a session seen before, not
 * waiting, now waits on the user, unless it is the one being watched, and no chime sounded
 * in the last few seconds. A session first seen already waiting, at load or later, never chimes,
 * and neither does a move from one waiting status to another.
 */
export function observeGraphNeedsYou(
  detector: GraphChimeDetector,
  input: {
    readonly statuses: ReadonlyMap<string, ThreadListStatus>;
    /** The session shown in the focused window, whose own wait the user already sees. */
    readonly watched: string | null;
    readonly now: number;
  },
): { readonly detector: GraphChimeDetector; readonly chime: boolean } {
  const waiting = new Map<string, boolean>();
  let entered = false;
  for (const [key, status] of input.statuses) {
    const waits = graphNeedsYouStatus(status) !== null;
    waiting.set(key, waits);
    if (waits && detector.waiting?.get(key) === false && key !== input.watched) entered = true;
  }
  const chime =
    entered &&
    (detector.lastChimeAt === null || input.now - detector.lastChimeAt >= GRAPH_CHIME_COALESCE_MS);
  return { detector: { waiting, lastChimeAt: chime ? input.now : detector.lastChimeAt }, chime };
}

/** A card that waits unattended rings again this often. */
const GRAPH_PING_EVERY_MS = 12_000;

/** One stretch of a card waiting: since when, and whether the user has attended to it. */
export interface GraphPingEpisode {
  readonly since: number;
  readonly attended: boolean;
}

/**
 * The episode after a look at the card: none once it stops waiting; a new one when it starts;
 * otherwise the same one, attended for good once its window opens or the card is selected.
 */
export function nextGraphPingEpisode(
  episode: GraphPingEpisode | null,
  input: { readonly waiting: boolean; readonly attended: boolean; readonly now: number },
): GraphPingEpisode | null {
  if (!input.waiting) return null;
  if (episode === null) return { since: input.now, attended: input.attended };
  if (episode.attended || !input.attended) return episode;
  return { ...episode, attended: true };
}

/** When the card rings next: every twelve seconds from the start of its wait, until attended. */
export function graphNextPingAt(episode: GraphPingEpisode | null, now: number): number | null {
  if (episode === null || episode.attended) return null;
  const rung = Math.floor(Math.max(0, now - episode.since) / GRAPH_PING_EVERY_MS);
  return episode.since + (rung + 1) * GRAPH_PING_EVERY_MS;
}

export type GraphEdgeSide = "top" | "right" | "bottom" | "left";

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface GraphOffscreenChip {
  readonly side: GraphEdgeSide;
  /** Top-left corner, in the visible area's pixels. */
  readonly x: number;
  readonly y: number;
}

export interface GraphOffscreenLayout {
  readonly chips: readonly (GraphOffscreenChip & { readonly key: string })[];
  /** The cards past the limit on one edge, most urgent first, shown as one "+N" chip. */
  readonly overflow: readonly (GraphOffscreenChip & { readonly keys: readonly string[] })[];
}

/** The side of `area` that a line from its centre towards `point` leaves through. */
function graphEdgeSideTowards(
  area: { readonly width: number; readonly height: number },
  point: { readonly x: number; readonly y: number },
): { readonly side: GraphEdgeSide; readonly at: { readonly x: number; readonly y: number } } {
  const dx = point.x - area.width / 2;
  const dy = point.y - area.height / 2;
  const horizontal = Math.abs(dx) * area.height > Math.abs(dy) * area.width;
  const scale = horizontal
    ? area.width / 2 / Math.abs(dx)
    : dy === 0
      ? 0
      : area.height / 2 / Math.abs(dy);
  const at = { x: area.width / 2 + dx * scale, y: area.height / 2 + dy * scale };
  if (horizontal) return { side: dx > 0 ? "right" : "left", at };
  return { side: dy > 0 ? "bottom" : "top", at };
}

function outside(rect: Box, area: { readonly width: number; readonly height: number }) {
  return (
    rect.x + rect.width <= 0 ||
    rect.y + rect.height <= 0 ||
    rect.x >= area.width ||
    rect.y >= area.height
  );
}

/**
 * Chips for the cards in `targets`, most urgent first, that lie wholly outside the visible
 * `area`: each on the edge its card lies beyond, as near the line to it as fits. On one edge
 * they keep their order along it without overlapping, at most `maxPerSide`; the rest show as one
 * "+N" chip after them.
 */
export function graphOffscreenLayout(input: {
  readonly area: { readonly width: number; readonly height: number };
  readonly targets: readonly { readonly key: string; readonly rect: Box }[];
  readonly chip: { readonly width: number; readonly height: number };
  readonly margin: number;
  readonly gap: number;
  readonly maxPerSide: number;
}): GraphOffscreenLayout {
  const { area, chip, margin, gap } = input;
  const bySide = new Map<GraphEdgeSide, { key: string; along: number }[]>();
  for (const target of input.targets) {
    if (!outside(target.rect, area)) continue;
    const { side, at } = graphEdgeSideTowards(area, {
      x: target.rect.x + target.rect.width / 2,
      y: target.rect.y + target.rect.height / 2,
    });
    const vertical = side === "left" || side === "right";
    bySide.set(side, [
      ...(bySide.get(side) ?? []),
      { key: target.key, along: vertical ? at.y - chip.height / 2 : at.x - chip.width / 2 },
    ]);
  }
  const chips: (GraphOffscreenChip & { key: string })[] = [];
  const overflow: (GraphOffscreenChip & { keys: string[] })[] = [];
  for (const [side, entries] of bySide) {
    const vertical = side === "left" || side === "right";
    const size = vertical ? chip.height : chip.width;
    const low = margin;
    const high = (vertical ? area.height : area.width) - margin - size;
    const shown = entries.slice(0, input.maxPerSide).toSorted((a, b) => a.along - b.along);
    const extra = entries.slice(input.maxPerSide).map((entry) => entry.key);
    const items: { key: string | null; along: number }[] = [
      ...shown,
      ...(extra.length > 0 ? [{ key: null, along: shown.at(-1)!.along }] : []),
    ];
    const places = items.map((item) => Math.min(Math.max(item.along, low), high));
    for (let index = 1; index < places.length; index++) {
      places[index] = Math.max(places[index]!, places[index - 1]! + size + gap);
    }
    for (let index = places.length - 1; index >= 0; index--) {
      const limit = index === places.length - 1 ? high : places[index + 1]! - size - gap;
      places[index] = Math.max(Math.min(places[index]!, limit), low);
    }
    const across =
      side === "top"
        ? margin
        : side === "left"
          ? margin
          : side === "bottom"
            ? area.height - margin - chip.height
            : area.width - margin - chip.width;
    for (const [index, item] of items.entries()) {
      const place = vertical
        ? { side, x: across, y: places[index]! }
        : { side, x: places[index]!, y: across };
      if (item.key === null) overflow.push({ ...place, keys: extra });
      else chips.push({ ...place, key: item.key });
    }
  }
  return { chips, overflow };
}
