export type GraphLinkKind = "delegation" | "fork" | "message";

/** A session and the board keys of the sessions it came from. */
export interface GraphLinkSource {
  readonly key: string;
  readonly delegatedBy: readonly string[];
  readonly forkedFrom: readonly string[];
}

/** An undirected link between two sessions on the board. `parent` is the delegating side. */
export interface GraphLink {
  readonly a: string;
  readonly b: string;
  readonly kind: GraphLinkKind;
  readonly parent: string | null;
  /** When a message last crossed it, in epoch milliseconds; absent when none has been seen. */
  readonly lastActiveAt?: number;
}

/** A learned message pair, with when a message last crossed it once the board kept that. */
export type GraphLearnedPair = readonly [string, string] | readonly [string, string, number];

const KIND_ORDER: Record<GraphLinkKind, number> = { delegation: 0, fork: 1, message: 2 };

export function graphLinkId(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

/**
 * Links among sessions that are both on the board: delegation and fork lineage, launches the
 * board learned as `[launcher, launched]`, then message edges it learned. Each pair links once,
 * by its strongest kind.
 */
export function graphLinks(
  sessions: readonly GraphLinkSource[],
  learned: ReadonlyArray<GraphLearnedPair>,
  learnedDelegations: ReadonlyArray<readonly [string, string]> = [],
): readonly GraphLink[] {
  const live = new Set(sessions.map((session) => session.key));
  const links = new Map<string, GraphLink>();
  const add = (a: string, b: string, kind: GraphLinkKind, parent: string | null) => {
    if (a === b || !live.has(a) || !live.has(b)) return;
    const id = graphLinkId(a, b);
    const existing = links.get(id);
    if (existing && KIND_ORDER[existing.kind] <= KIND_ORDER[kind]) return;
    links.set(id, { a: a < b ? a : b, b: a < b ? b : a, kind, parent });
  };
  for (const session of sessions) {
    for (const parent of session.delegatedBy) add(parent, session.key, "delegation", parent);
    for (const origin of session.forkedFrom) add(origin, session.key, "fork", null);
  }
  for (const [parent, child] of learnedDelegations) add(parent, child, "delegation", parent);
  const activeAt = new Map<string, number>();
  for (const pair of learned) {
    const [a, b] = pair;
    add(a, b, "message", null);
    const at = pair[2];
    if (at === undefined) continue;
    const id = graphLinkId(a, b);
    activeAt.set(id, Math.max(activeAt.get(id) ?? 0, at));
  }
  return [...links.values()].map((link) => {
    const at = activeAt.get(graphLinkId(link.a, link.b));
    return at === undefined ? link : { ...link, lastActiveAt: at };
  });
}

export interface GraphLinkIndex {
  readonly neighbours: ReadonlyMap<string, ReadonlySet<string>>;
  readonly delegatedChildren: ReadonlyMap<string, number>;
}

export function indexGraphLinks(links: readonly GraphLink[]): GraphLinkIndex {
  const neighbours = new Map<string, Set<string>>();
  const delegatedChildren = new Map<string, number>();
  const connect = (from: string, to: string) => {
    const set = neighbours.get(from);
    if (set) set.add(to);
    else neighbours.set(from, new Set([to]));
  };
  for (const link of links) {
    connect(link.a, link.b);
    connect(link.b, link.a);
    if (link.kind === "delegation" && link.parent !== null) {
      delegatedChildren.set(link.parent, (delegatedChildren.get(link.parent) ?? 0) + 1);
    }
  }
  return { neighbours, delegatedChildren };
}

/** The groups other than its own that a session's linked sessions belong to. */
export function linkedGroupsOf(
  key: string,
  index: GraphLinkIndex,
  groupOf: (key: string) => string | null,
): ReadonlySet<string> {
  const own = groupOf(key);
  const groups = new Set<string>();
  for (const neighbour of index.neighbours.get(key) ?? []) {
    const group = groupOf(neighbour);
    if (group !== null && group !== own) groups.add(group);
  }
  return groups;
}

/** A session linked into two or more other groups stands on its own instead of in a stack. */
export function isGraphLinkHub(
  key: string,
  index: GraphLinkIndex,
  groupOf: (key: string) => string | null,
): boolean {
  return linkedGroupsOf(key, index, groupOf).size >= 2;
}

/** What a hub's card says: its linked sessions on the board, and how many of them need the user. */
export interface GraphHubSummary {
  readonly linked: number;
  readonly needYou: number;
}

export function graphHubSummary(
  key: string,
  index: GraphLinkIndex,
  groupOf: (key: string) => string | null,
  needsYou: (key: string) => boolean,
): GraphHubSummary | null {
  if (!isGraphLinkHub(key, index, groupOf)) return null;
  const linked = [...(index.neighbours.get(key) ?? [])];
  return { linked: linked.length, needYou: linked.filter(needsYou).length };
}

/** How long ago a message crossed a link, in the steps a quiet line takes to fade after it. */
const RECENCY_STEPS_MS = [30_000, 60_000, 90_000] as const;

/**
 * How recently a message crossed a link, from 3 (within the last 30 seconds) down to 0 (a minute
 * and a half ago or more, or never).
 */
export function graphLinkRecency(now: number, lastActiveAt: number | null): 0 | 1 | 2 | 3 {
  if (lastActiveAt === null) return 0;
  const age = now - lastActiveAt;
  if (age < RECENCY_STEPS_MS[0]) return 3;
  if (age < RECENCY_STEPS_MS[1]) return 2;
  if (age < RECENCY_STEPS_MS[2]) return 1;
  return 0;
}

/**
 * Which links the board draws: every link at rest, brighter with activity and focus (Auto); only
 * links a message crossed lately or a focused card's (On demand); or none.
 */
export type GraphLinkMode = "auto" | "demand" | "none";

/** How far a quiet line stands from its resting strength towards full, by recency step. */
const QUIET_FADE = [0, 0.3, 0.55, 0.8] as const;
const LANE_LINK_REST = 0.6;
const HUB_LINK_REST = 0.5;
/** A hub's links rest at full resting strength up to this many, and fainter past it. */
const HUB_LINKS_AT_FULL_REST = 10;
const HUB_LINK_REST_FLOOR = 0.25;

/**
 * How strongly a quiet line shows at rest in Auto: a link between lanes at 0.6, a hub's at 0.5
 * while the hub has ten links or fewer, then by the square root of ten over its link count, so
 * thirty spokes rest at 0.29, and never below 0.25.
 */
export function graphQuietLinkRest(input: {
  readonly hubLink: boolean;
  readonly hubLinks: number;
}): number {
  if (!input.hubLink) return LANE_LINK_REST;
  const crowding = Math.sqrt(
    HUB_LINKS_AT_FULL_REST / Math.max(input.hubLinks, HUB_LINKS_AT_FULL_REST),
  );
  return Math.max(HUB_LINK_REST_FLOOR, HUB_LINK_REST * crowding);
}

/**
 * How strongly a quiet line shows, 0 when it is not drawn. A focused end or a message under way
 * lights it fully in every mode but None; after a message it steps back down to where it rests:
 * its resting strength in Auto, nothing On demand.
 */
export function graphQuietLinkStrength(input: {
  readonly mode: GraphLinkMode;
  readonly rest: number;
  readonly recency: 0 | 1 | 2 | 3;
  readonly focused: boolean;
  readonly running: boolean;
}): number {
  if (input.mode === "none") return 0;
  if (input.focused || input.running) return 1;
  const rest = input.mode === "auto" ? input.rest : 0;
  return rest + QUIET_FADE[input.recency] * (1 - rest);
}
