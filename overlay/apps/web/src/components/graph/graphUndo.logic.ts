import type { GraphFixedRecords } from "./graphFixed.logic";
import type { GraphGroupsState } from "./graphGroups.logic";

interface GraphOrbitSlotRecord {
  readonly hub: string;
  readonly ring: number;
  readonly index: number;
  readonly shape?: string;
}

/**
 * What the board's own edits change: topics, memberships, pinned places, slots, places in hub
 * orbits, and how the board was last laid out (its geometry, view, hub layout and hubs).
 */
export interface GraphBoardState {
  readonly groups: GraphGroupsState;
  readonly pins: GraphFixedRecords;
  readonly slots: Readonly<Record<string, number>>;
  readonly orbits: Readonly<Record<string, GraphOrbitSlotRecord>>;
  readonly arrangement: Readonly<Record<string, string | number>>;
}

type Entries<T> = ReadonlyMap<string, readonly [before: T | undefined, after: T | undefined]>;

/** One edit as the entries it changed, each with its value before and after. */
export interface GraphBoardEdit {
  readonly groups: Entries<GraphGroupsState["groups"][string]>;
  readonly members: Entries<GraphGroupsState["members"][string]>;
  readonly pins: Entries<GraphBoardState["pins"][string]>;
  readonly slots: Entries<number>;
  readonly orbits: Entries<GraphOrbitSlotRecord>;
  readonly arrangement: Entries<string | number>;
}

function sameJson(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function diffRecord<T>(
  before: Readonly<Record<string, T>>,
  after: Readonly<Record<string, T>>,
): Entries<T> {
  const changed = new Map<string, readonly [T | undefined, T | undefined]>();
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const was = Object.hasOwn(before, key) ? before[key] : undefined;
    const now = Object.hasOwn(after, key) ? after[key] : undefined;
    if (!sameJson(was, now)) changed.set(key, [was, now]);
  }
  return changed;
}

/** The edit that took `before` to `after`, or null when it changed nothing. */
export function diffGraphBoard(
  before: GraphBoardState,
  after: GraphBoardState,
): GraphBoardEdit | null {
  const edit: GraphBoardEdit = {
    groups: diffRecord(before.groups.groups, after.groups.groups),
    members: diffRecord(before.groups.members, after.groups.members),
    pins: diffRecord(before.pins, after.pins),
    slots: diffRecord(before.slots, after.slots),
    orbits: diffRecord(before.orbits, after.orbits),
    arrangement: diffRecord(before.arrangement, after.arrangement),
  };
  return Object.values(edit).every((entries) => entries.size === 0) ? null : edit;
}

function applyEntries<T>(
  record: Readonly<Record<string, T>>,
  entries: Entries<T>,
  side: 0 | 1,
): Readonly<Record<string, T>> {
  if (entries.size === 0) return record;
  const next: Record<string, T> = { ...record };
  for (const [key, values] of entries) {
    const value = values[side];
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next;
}

/**
 * Puts back what an edit changed, or makes it again: only its own entries, so whatever else
 * changed since, such as a session the topic model placed, stays.
 */
export function applyGraphBoardEdit(
  state: GraphBoardState,
  edit: GraphBoardEdit,
  direction: "undo" | "redo",
): GraphBoardState {
  const side = direction === "undo" ? 0 : 1;
  return {
    groups: {
      groups: applyEntries(state.groups.groups, edit.groups, side),
      members: applyEntries(state.groups.members, edit.members, side),
    },
    pins: applyEntries(state.pins, edit.pins, side),
    slots: applyEntries(state.slots, edit.slots, side),
    orbits: applyEntries(state.orbits, edit.orbits, side),
    arrangement: applyEntries(state.arrangement, edit.arrangement, side),
  };
}

export interface GraphUndoHistory {
  readonly past: readonly GraphBoardEdit[];
  readonly future: readonly GraphBoardEdit[];
}

export const EMPTY_GRAPH_UNDO: GraphUndoHistory = { past: [], future: [] };
export const GRAPH_UNDO_LIMIT = 50;

/** A new edit: the oldest past the limit is forgotten, and nothing undone can be redone. */
export function recordGraphEdit(history: GraphUndoHistory, edit: GraphBoardEdit): GraphUndoHistory {
  return { past: [...history.past, edit].slice(-GRAPH_UNDO_LIMIT), future: [] };
}

/** The edit to undo or redo and the history after it, or null when there is none. */
export function stepGraphUndo(
  history: GraphUndoHistory,
  direction: "undo" | "redo",
): { readonly edit: GraphBoardEdit; readonly history: GraphUndoHistory } | null {
  if (direction === "undo") {
    const edit = history.past.at(-1);
    if (!edit) return null;
    return {
      edit,
      history: { past: history.past.slice(0, -1), future: [edit, ...history.future] },
    };
  }
  const edit = history.future[0];
  if (!edit) return null;
  return { edit, history: { past: [...history.past, edit], future: history.future.slice(1) } };
}
