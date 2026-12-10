import { deriveTopicName, suggestGroup, type GraphTopicSession } from "./graphAutoGroup.logic";

export const GRAPH_GROUP_HUE_COUNT = 10;
const MAX_MEMBER_RECORDS = 2000;

export interface GraphGroup {
  readonly name: string;
  readonly colorIndex: number;
  /** The user named this group; the topic model never renames it. */
  readonly named?: boolean;
  /** The topic model named this group or placed a session in it by name. */
  readonly modelNamed?: boolean;
}

/**
 * A session the board has seen. `manual` marks a group the user set or cleared by hand;
 * `reviewed`, the topic model version that placed it. A session placed by an older version is
 * sent again once.
 */
export interface GraphMembership {
  readonly groupId: string | null;
  readonly manual: boolean;
  readonly reviewed?: boolean | number;
}

/** Version 1 offered title-word topics to the model as established ones; its reviews are redone. */
const GRAPH_TOPIC_REVIEW = 2;

function isGraphTopicReviewed(membership: GraphMembership | undefined): boolean {
  return membership?.reviewed === GRAPH_TOPIC_REVIEW;
}

/**
 * A topic the model may reuse: named by the user or the model, or holding a session placed by
 * hand. Any other topic is a provisional title-word guess.
 */
export function isGraphTopicEstablished(state: GraphGroupsState, groupId: string): boolean {
  const group = state.groups[groupId];
  if (!group) return false;
  return (
    group.named === true ||
    group.modelNamed === true ||
    Object.values(state.members).some((member) => member.groupId === groupId && member.manual)
  );
}

export interface GraphGroupsState {
  readonly groups: Readonly<Record<string, GraphGroup>>;
  readonly members: Readonly<Record<string, GraphMembership>>;
}

export const EMPTY_GRAPH_GROUPS: GraphGroupsState = { groups: {}, members: {} };

/** The first hue no live group uses; with all ten taken, the least used one. */
export function firstFreeGraphHue(
  groups: Readonly<Record<string, GraphGroup>>,
  liveGroupIds?: ReadonlySet<string>,
): number {
  const uses = Array.from({ length: GRAPH_GROUP_HUE_COUNT }, () => 0);
  for (const [id, group] of Object.entries(groups)) {
    if (liveGroupIds && !liveGroupIds.has(id)) continue;
    uses[group.colorIndex % GRAPH_GROUP_HUE_COUNT]!++;
  }
  return uses.indexOf(Math.min(...uses));
}

function withoutEmptyGroups(state: GraphGroupsState): GraphGroupsState {
  const used = new Set<string>();
  for (const membership of Object.values(state.members)) {
    if (membership.groupId !== null) used.add(membership.groupId);
  }
  const entries = Object.entries(state.groups);
  if (entries.every(([id]) => used.has(id))) return state;
  return { ...state, groups: Object.fromEntries(entries.filter(([id]) => used.has(id))) };
}

function withMembers(
  state: GraphGroupsState,
  changes: Readonly<Record<string, GraphMembership>>,
): GraphGroupsState {
  const members = Object.entries({ ...state.members, ...changes });
  return withoutEmptyGroups({
    ...state,
    members: Object.fromEntries(members.slice(-MAX_MEMBER_RECORDS)),
  });
}

/** Moves sessions into a group, or out of every group with `null`, by hand. */
export function assignGraphGroup(
  state: GraphGroupsState,
  keys: readonly string[],
  groupId: string | null,
): GraphGroupsState {
  return withMembers(
    state,
    Object.fromEntries(keys.map((key) => [key, { groupId, manual: true }] as const)),
  );
}

export function createGraphGroup(
  state: GraphGroupsState,
  input: {
    readonly id: string;
    readonly name: string;
    readonly keys: readonly string[];
    readonly manual: boolean;
    /** Groups on the board now; hues only count theirs. Every group counts when omitted. */
    readonly liveGroupIds?: ReadonlySet<string>;
  },
): GraphGroupsState {
  const moved = withMembers(
    state,
    Object.fromEntries(input.keys.map((key) => [key, { groupId: null, manual: false }] as const)),
  );
  const colorIndex = firstFreeGraphHue(moved.groups, input.liveGroupIds);
  return withMembers(
    { ...moved, groups: { ...moved.groups, [input.id]: { name: input.name, colorIndex } } },
    Object.fromEntries(
      input.keys.map((key) => [key, { groupId: input.id, manual: input.manual }] as const),
    ),
  );
}

export function updateGraphGroup(
  state: GraphGroupsState,
  id: string,
  change: Partial<GraphGroup>,
): GraphGroupsState {
  const group = state.groups[id];
  if (!group) return state;
  return { ...state, groups: { ...state.groups, [id]: { ...group, ...change } } };
}

/**
 * The group a session shows in. A session linked into two or more other groups stands on its own
 * unless the user put it in its group by hand.
 */
export function graphGroupOf(
  state: GraphGroupsState,
  key: string,
  standalone: ReadonlySet<string> = NO_KEYS,
): string | null {
  const membership = state.members[key];
  if (!membership?.groupId || !state.groups[membership.groupId]) return null;
  return standalone.has(key) && !membership.manual ? null : membership.groupId;
}

const NO_KEYS: ReadonlySet<string> = new Set();

/** Live members of each group, in `liveKeys` order. */
export function graphGroupMembers(
  state: GraphGroupsState,
  liveKeys: readonly string[],
  standalone: ReadonlySet<string> = NO_KEYS,
): ReadonlyMap<string, readonly string[]> {
  const members = new Map<string, string[]>();
  for (const key of liveKeys) {
    const groupId = graphGroupOf(state, key, standalone);
    if (groupId === null) continue;
    const list = members.get(groupId);
    if (list) list.push(key);
    else members.set(groupId, [key]);
  }
  return members;
}

/**
 * Gives every live session without a topic one, oldest first, when auto-grouping is on: the topic
 * `suggest` names, or a topic of its own. A session the user placed or ungrouped by hand, or one
 * linked into two or more other topics, is left as it is.
 */
export function recordUnseenSessions(input: {
  readonly state: GraphGroupsState;
  readonly sessions: readonly GraphTopicSession[];
  readonly autoGroup: boolean;
  readonly newGroupId: (foundingKey: string) => string;
  /** Sessions linked into two or more other groups: never grouped, never a match. */
  readonly standalone?: ReadonlySet<string>;
  readonly suggest?: typeof suggestGroup;
}): GraphGroupsState {
  const suggest = input.suggest ?? suggestGroup;
  const standalone = input.standalone ?? NO_KEYS;
  const keys = input.sessions.map((session) => session.key);
  let state = input.state;
  for (const session of input.sessions) {
    const membership = state.members[session.key];
    const groupId = membership?.groupId;
    const hasTopic = groupId != null && state.groups[groupId] !== undefined;
    if (
      membership !== undefined &&
      (hasTopic || membership.manual || isGraphTopicReviewed(membership))
    ) {
      continue;
    }
    if (!input.autoGroup || standalone.has(session.key)) {
      if (membership === undefined) {
        state = withMembers(state, { [session.key]: { groupId: null, manual: false } });
      }
      continue;
    }
    const current = state;
    const live = graphGroupMembers(current, keys);
    const suggestion = suggest(
      session,
      [...live].map(([id, memberKeys]) => ({ id, name: current.groups[id]!.name, memberKeys })),
      input.sessions
        .filter(
          (candidate) =>
            !standalone.has(candidate.key) && !isReviewedWithoutTopic(current, candidate.key),
        )
        .map((candidate) => ({
          ...candidate,
          groupId: current.members[candidate.key]?.groupId ?? null,
          manual: current.members[candidate.key]?.manual ?? false,
        })),
    );
    if (suggestion?.kind === "join") {
      state = withMembers(state, { [session.key]: { groupId: suggestion.groupId, manual: false } });
      continue;
    }
    state = createGraphGroup(state, {
      id: input.newGroupId(session.key),
      name: suggestion?.kind === "found" ? suggestion.name : deriveTopicName(session),
      keys: suggestion?.kind === "found" ? [session.key, ...suggestion.with] : [session.key],
      manual: false,
      liveGroupIds: new Set(live.keys()),
    });
  }
  return state;
}

function isReviewedWithoutTopic(state: GraphGroupsState, key: string): boolean {
  const membership = state.members[key];
  return isGraphTopicReviewed(membership) && membership?.groupId === null;
}

/** Sessions on the board that wait for the topic model: placed automatically and not reviewed. */
export function graphTopicQueue(
  state: GraphGroupsState,
  liveKeys: readonly string[],
  skip: ReadonlySet<string> = NO_KEYS,
): readonly string[] {
  return liveKeys.filter((key) => {
    const membership = state.members[key];
    return (
      membership !== undefined &&
      !membership.manual &&
      !isGraphTopicReviewed(membership) &&
      !skip.has(key)
    );
  });
}

/** Sessions the user has not placed by hand, for a regroup that ignores earlier reviews. */
export function graphTopicRegroupKeys(
  state: GraphGroupsState,
  liveKeys: readonly string[],
): readonly string[] {
  return liveKeys.filter((key) => state.members[key]?.manual !== true);
}

/**
 * Places a batch as the topic model answered: a topic name (any case) joins that topic; a new name
 * renames the session's provisional topic in place when no one outside the batch's same answer
 * shares it, else founds one. "" stands alone; no answer stays put. Hand placements never change.
 */
export function applyGraphTopics(
  state: GraphGroupsState,
  input: {
    readonly keys: readonly string[];
    readonly topics: ReadonlyMap<string, string>;
    readonly reason: string | null;
    readonly newGroupId: (key: string) => string;
    readonly liveGroupIds?: ReadonlySet<string>;
  },
): GraphGroupsState {
  if (input.reason !== null) return state;
  const live = input.liveGroupIds === undefined ? undefined : new Set(input.liveGroupIds);
  const answerOf = (key: string) =>
    input.keys.includes(key) ? input.topics.get(key)?.toLowerCase() : undefined;
  let next = state;
  for (const key of input.keys) {
    const membership = next.members[key];
    if (membership?.manual) continue;
    const reviewed = (groupId: string | null) =>
      withMembers(next, { [key]: { groupId, manual: false, reviewed: GRAPH_TOPIC_REVIEW } });
    const ownGroupId =
      membership?.groupId != null && next.groups[membership.groupId] ? membership.groupId : null;
    const topic = input.topics.get(key);
    if (topic === undefined) {
      next = reviewed(ownGroupId);
      continue;
    }
    if (topic === "") {
      next = reviewed(null);
      continue;
    }
    const wanted = topic.toLowerCase();
    const match =
      ownGroupId !== null && next.groups[ownGroupId]!.name.toLowerCase() === wanted
        ? ownGroupId
        : Object.keys(next.groups).find((id) => next.groups[id]!.name.toLowerCase() === wanted);
    if (match !== undefined) {
      live?.add(match);
      next = updateGraphGroup(reviewed(match), match, { modelNamed: true });
      continue;
    }
    const renameInPlace =
      ownGroupId !== null &&
      !isGraphTopicEstablished(next, ownGroupId) &&
      Object.entries(next.members).every(
        ([member, entry]) =>
          member === key || entry.groupId !== ownGroupId || answerOf(member) === wanted,
      );
    if (renameInPlace) {
      next = updateGraphGroup(reviewed(ownGroupId), ownGroupId, { name: topic, modelNamed: true });
      continue;
    }
    const id = input.newGroupId(key);
    const founded = createGraphGroup(next, {
      id,
      name: topic,
      keys: [key],
      manual: false,
      ...(live === undefined ? {} : { liveGroupIds: live }),
    });
    live?.add(id);
    next = withMembers(updateGraphGroup(founded, id, { modelNamed: true }), {
      [key]: { groupId: id, manual: false, reviewed: GRAPH_TOPIC_REVIEW },
    });
  }
  return next;
}

/** How many sessions of a batch the model moved, or whose topic it renamed. */
export function countGraphTopicChanges(
  before: GraphGroupsState,
  after: GraphGroupsState,
  keys: readonly string[],
): number {
  return keys.filter((key) => {
    const was = before.members[key]?.groupId ?? null;
    const now = after.members[key]?.groupId ?? null;
    if (was !== now) return true;
    return now !== null && before.groups[now]?.name !== after.groups[now]?.name;
  }).length;
}

export type GraphTopicStatus =
  | { readonly kind: "running" }
  | { readonly kind: "grouped"; readonly at: string; readonly changed: number }
  | { readonly kind: "failed"; readonly failure: "request" | "answer" };

/** What the legend says after a model run: the sessions it changed, or why it failed. */
export function graphTopicOutcome(input: {
  readonly reason: string | null;
  readonly changed: number;
  readonly at: string;
}): GraphTopicStatus {
  if (input.reason === null) return { kind: "grouped", at: input.at, changed: input.changed };
  return { kind: "failed", failure: input.reason === "request-failed" ? "request" : "answer" };
}
