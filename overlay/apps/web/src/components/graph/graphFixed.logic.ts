import type { GraphPoint } from "./GraphView.logic";

/**
 * Where a unit is held. Every unit the user drags or nudges is placed there: automatic layouts
 * leave it alone, an explicit Tidy lays it out again. A pinned unit stays through Tidy too.
 */
export interface GraphFixedRecord {
  readonly x: number;
  readonly y: number;
  readonly pinned?: boolean;
}

export type GraphFixedRecords = Readonly<Record<string, GraphFixedRecord>>;

/** What a layout keeps still: an automatic one every held unit, a Tidy pinned units, Shift+Tidy none. */
export type GraphLayoutPass = "automatic" | "tidy" | "tidyAll";

function heldBy(record: GraphFixedRecord, pass: GraphLayoutPass) {
  if (pass === "tidyAll") return false;
  return pass === "automatic" || record.pinned === true;
}

/** The places a layout pass keeps for the units on the board now; a record of any other id is ignored. */
export function graphHeldUnits(
  records: GraphFixedRecords,
  ids: readonly string[],
  pass: GraphLayoutPass,
): ReadonlyMap<string, GraphPoint> {
  const live = new Set(ids);
  return new Map(
    Object.entries(records).flatMap(([id, record]) =>
      live.has(id) && heldBy(record, pass) ? [[id, { x: record.x, y: record.y }] as const] : [],
    ),
  );
}

/** The records left once a layout pass has laid out everything it does not keep. */
export function graphRecordsAfter(
  records: GraphFixedRecords,
  pass: GraphLayoutPass,
): GraphFixedRecords {
  if (pass === "automatic") return records;
  return Object.fromEntries(Object.entries(records).filter(([, record]) => heldBy(record, pass)));
}

/** The records with each moved unit placed where it was put; a pinned unit stays pinned. */
export function graphPlaceUnits(
  records: GraphFixedRecords,
  moved: ReadonlyMap<string, GraphPoint>,
): GraphFixedRecords {
  const next: Record<string, GraphFixedRecord> = { ...records };
  for (const [id, point] of moved) {
    next[id] = records[id]?.pinned === true ? { ...point, pinned: true } : { ...point };
  }
  return next;
}

/** Whether every one of `ids` is pinned, so that toggling unpins them. */
export function graphAllPinned(records: GraphFixedRecords, ids: readonly string[]): boolean {
  return ids.length > 0 && ids.every((id) => records[id]?.pinned === true);
}

/**
 * Pins each of `ids` where it shows, or, when every one is pinned already, unpins them: an
 * unpinned unit stays placed where it is until the next Tidy.
 */
export function graphTogglePinned(
  records: GraphFixedRecords,
  ids: readonly string[],
  frames: ReadonlyMap<string, GraphPoint>,
): GraphFixedRecords {
  const unpin = graphAllPinned(records, ids);
  const next: Record<string, GraphFixedRecord> = { ...records };
  for (const id of ids) {
    const frame = frames.get(id);
    if (frame === undefined) continue;
    next[id] = unpin ? { x: frame.x, y: frame.y } : { x: frame.x, y: frame.y, pinned: true };
  }
  return next;
}

/** The records without those of `stale` ids, or the same records when none is stale. */
export function graphRecordsWithout(
  records: GraphFixedRecords,
  stale: (id: string) => boolean,
): GraphFixedRecords {
  const kept = Object.entries(records).filter(([id]) => !stale(id));
  return kept.length === Object.keys(records).length ? records : Object.fromEntries(kept);
}

export interface GraphTidySummary {
  readonly moved: number;
  readonly keptPinned: number;
}

/** A unit nearer its old place than this, in pixels, did not move. */
const MOVE_TOLERANCE = 0.5;

/** How many units a Tidy moved, and how many pinned units it kept where they were. */
export function graphTidySummary(input: {
  readonly before: ReadonlyMap<string, GraphPoint>;
  readonly after: ReadonlyMap<string, GraphPoint>;
  readonly kept: ReadonlyMap<string, GraphPoint>;
}): GraphTidySummary {
  let moved = 0;
  for (const [id, frame] of input.after) {
    const was = input.before.get(id);
    if (
      was === undefined ||
      Math.abs(was.x - frame.x) > MOVE_TOLERANCE ||
      Math.abs(was.y - frame.y) > MOVE_TOLERANCE
    ) {
      moved++;
    }
  }
  return { moved, keptPinned: input.kept.size };
}
