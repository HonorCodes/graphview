import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  deriveTopicName,
  type GraphTopicLink,
  type GraphTopicSession,
} from "./graphAutoGroup.logic";
import {
  assignGraphGroup,
  createGraphGroup,
  EMPTY_GRAPH_GROUPS,
  applyGraphTopics,
  countGraphTopicChanges,
  firstFreeGraphHue,
  graphGroupMembers,
  graphGroupOf,
  graphTopicOutcome,
  graphTopicQueue,
  graphTopicRegroupKeys,
  isGraphTopicEstablished,
  recordUnseenSessions,
  updateGraphGroup,
  type GraphGroupsState,
} from "./graphGroups.logic";
import { GraphGroupsSchema } from "./graphViewPreferences";

const decodeGraphGroups = Schema.decodeSync(GraphGroupsSchema);

function session(title: string, links: readonly GraphTopicLink[] = []): GraphTopicSession {
  return { key: title, title, projectName: "sample-app", links };
}

function autoGroup(sessions: readonly GraphTopicSession[], state = EMPTY_GRAPH_GROUPS) {
  return recordUnseenSessions({
    state,
    sessions,
    autoGroup: true,
    newGroupId: (foundingKey) => `group:${foundingKey}`,
  });
}

/** Each group's name and its member titles, sorted, plus the titles left ungrouped. */
function grouping(state: GraphGroupsState, sessions: readonly GraphTopicSession[]) {
  const keys = sessions.map((entry) => entry.key);
  const groups = [...graphGroupMembers(state, keys)]
    .map(([id, members]) => ({ name: state.groups[id]!.name, members: members.toSorted() }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
  const ungrouped = keys.filter((key) => !state.members[key]?.groupId);
  return { groups, ungrouped };
}

describe("auto-grouping", () => {
  it("groups the ledger sessions under Ledger", () => {
    const sessions = [
      session("Ledger Export Idea Brainstorm"),
      session("Ledger Invoice PDF"),
      session("ledger-retry-queue"),
    ];
    expect(grouping(autoGroup(sessions), sessions)).toEqual({
      groups: [
        {
          name: "Ledger",
          members: ["Ledger Export Idea Brainstorm", "Ledger Invoice PDF", "ledger-retry-queue"],
        },
      ],
      ungrouped: [],
    });
  });

  it("groups the tree sessions under Tree", () => {
    const sessions = [
      session("Stage-AcmeDocs-tree-builder"),
      session("Tree Generation"),
      session("tree-bark-materials"),
    ];
    const result = grouping(autoGroup(sessions), sessions);
    expect(result.ungrouped).toEqual([]);
    expect(result.groups).toHaveLength(1);
    expect(["Tree", "Trees"]).toContain(result.groups[0]!.name);
  });

  it("does not group two sessions on a shared issue-key prefix", () => {
    const sessions = [
      session("ABC-120-dev-checkout-and-client"),
      session("ABC-121-staging-preview-hosted"),
    ];
    expect(grouping(autoGroup(sessions), sessions)).toEqual({
      groups: [
        { name: "Checkout Client", members: ["ABC-120-dev-checkout-and-client"] },
        { name: "Staging Preview", members: ["ABC-121-staging-preview-hosted"] },
      ],
      ungrouped: [],
    });
  });

  it("never groups on generic words alone", () => {
    const sessions = [
      session("Fix the new idea for a session"),
      session("add wip brainstorm in dev"),
      session("update test of the idea"),
    ];
    const result = grouping(autoGroup(sessions), sessions);
    expect(result.groups.map((group) => group.members.length)).toEqual([1, 1, 1]);
  });

  it("gives a session that matches nothing a topic of its own, which a later match joins", () => {
    const lone = [session("Netcode prediction")];
    const afterOne = autoGroup(lone);
    expect(grouping(afterOne, lone)).toEqual({
      groups: [{ name: "Netcode Prediction", members: ["Netcode prediction"] }],
      ungrouped: [],
    });

    const two = [...lone, session("netcode rollback")];
    expect(grouping(autoGroup(two, afterOne), two)).toEqual({
      groups: [{ name: "Netcode Prediction", members: ["Netcode prediction", "netcode rollback"] }],
      ungrouped: [],
    });
  });

  it("never groups numbered instances of a role by their title", () => {
    const sessions = [
      session("conductor-1"),
      session("conductor-2"),
      session("conductor handoff notes"),
    ];
    const result = grouping(autoGroup(sessions), sessions);
    expect(result.groups.map((group) => group.members.length)).toEqual([1, 1, 1]);
  });

  it("names topics of one from their titles, or their project when nothing is left", () => {
    const titles = [
      "ABC-120-dev-checkout-and-client",
      "ABC-121-staging-preview-hosted",
      "Stage-AcmeDocs-tree-builder",
      "Ledger Export Idea Brainstorm",
      "T3 Session DataTable",
      "conductor-1",
    ];
    expect(titles.map((title) => deriveTopicName({ title, projectName: "sample-app" }))).toEqual([
      "Checkout Client",
      "Staging Preview",
      "Stage Acme",
      "Ledger Export",
      "Data Table",
      "sample-app",
    ]);
  });

  it("gives ten topics ten hues and reuses the least used one for the eleventh", () => {
    const words = [
      "alpha",
      "bravo",
      "charlie",
      "delta",
      "echo",
      "foxtrot",
      "golf",
      "hotel",
      "india",
      "juliet",
      "kilo",
    ];
    const sessions = words.map((word) => session(word));
    const state = autoGroup(sessions);
    const hues = sessions.map(
      (entry) => state.groups[state.members[entry.key]!.groupId!]!.colorIndex,
    );
    expect(hues).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);
  });

  it("gives seen sessions that never got a topic one on the next load", () => {
    const sessions = [session("Launcher signing"), session("T3 Session DataTable")];
    const seen = {
      groups: {},
      members: Object.fromEntries(
        sessions.map((entry) => [entry.key, { groupId: null, manual: false }]),
      ),
    };
    expect(grouping(autoGroup(sessions, seen), sessions).ungrouped).toEqual([]);
  });

  it("does not regroup a session the user ungrouped by hand", () => {
    const sessions = [session("Ledger Invoice PDF"), session("ledger-retry-queue")];
    const grouped = autoGroup(sessions);
    const ungrouped = assignGraphGroup(grouped, ["ledger-retry-queue"], null);
    expect(grouping(autoGroup(sessions, ungrouped), sessions).ungrouped).toEqual([
      "ledger-retry-queue",
    ]);
    const later = [...sessions, session("Ledger Export Idea Brainstorm")];
    expect(grouping(autoGroup(later, ungrouped), later)).toEqual({
      groups: [
        { name: "Ledger", members: ["Ledger Export Idea Brainstorm", "Ledger Invoice PDF"] },
      ],
      ungrouped: ["ledger-retry-queue"],
    });
  });

  it("groups sessions that link the same issue, named from the issue's title", () => {
    const issue = {
      id: "https://example.test/issues/2500",
      label: "ABC-120",
      title: "Netcode release",
    };
    const sessions = [
      session("ABC-120-dev-checkout-and-client", [issue]),
      session("QA-7 validation", [issue]),
    ];
    expect(grouping(autoGroup(sessions), sessions).groups).toEqual([
      { name: "Netcode", members: ["ABC-120-dev-checkout-and-client", "QA-7 validation"] },
    ]);
  });

  it("records new sessions as seen without grouping them while auto-grouping is off", () => {
    const sessions = [session("Ledger Invoice PDF"), session("ledger-retry-queue")];
    const state = recordUnseenSessions({
      state: EMPTY_GRAPH_GROUPS,
      sessions,
      autoGroup: false,
      newGroupId: () => "unused",
    });
    expect(state.groups).toEqual({});
    expect(state.members["Ledger Invoice PDF"]).toEqual({ groupId: null, manual: false });
  });
});

describe("linked-to-many sessions", () => {
  it("never auto-groups a session linked into two other groups, and never founds one with it", () => {
    const sessions = [
      session("Ledger Invoice PDF"),
      session("ledger-retry-queue"),
      session("Ledger hub"),
    ];
    const state = recordUnseenSessions({
      state: EMPTY_GRAPH_GROUPS,
      sessions,
      autoGroup: true,
      newGroupId: (foundingKey) => `group:${foundingKey}`,
      standalone: new Set(["Ledger hub"]),
    });
    expect(grouping(state, sessions)).toEqual({
      groups: [{ name: "Ledger", members: ["Ledger Invoice PDF", "ledger-retry-queue"] }],
      ungrouped: ["Ledger hub"],
    });
  });

  it("takes an auto-grouped session out of its stack once it links into two groups, but keeps a manual one", () => {
    const auto = createGraphGroup(EMPTY_GRAPH_GROUPS, {
      id: "g",
      name: "G",
      keys: ["hub", "a"],
      manual: false,
    });
    expect(graphGroupOf(auto, "hub", new Set(["hub"]))).toBeNull();
    expect(graphGroupOf(auto, "a", new Set(["hub"]))).toBe("g");
    const manual = assignGraphGroup(auto, ["hub"], "g");
    expect(graphGroupOf(manual, "hub", new Set(["hub"]))).toBe("g");
  });
});

describe("group model", () => {
  it("gives a new group the first hue no group uses", () => {
    expect(firstFreeGraphHue({})).toBe(0);
    expect(
      firstFreeGraphHue({ a: { name: "A", colorIndex: 0 }, b: { name: "B", colorIndex: 2 } }),
    ).toBe(1);
  });

  it("removes a group once its last member leaves it", () => {
    const state = createGraphGroup(EMPTY_GRAPH_GROUPS, {
      id: "g",
      name: "Ledger",
      keys: ["a", "b"],
      manual: true,
    });
    const halfEmpty = assignGraphGroup(state, ["a"], null);
    expect(Object.keys(halfEmpty.groups)).toEqual(["g"]);
    expect(assignGraphGroup(halfEmpty, ["b"], null).groups).toEqual({});
  });

  it("marks a hand move as manual and keeps renames and recolours", () => {
    const state = createGraphGroup(EMPTY_GRAPH_GROUPS, {
      id: "g",
      name: "Ledger",
      keys: ["a"],
      manual: false,
    });
    const moved = assignGraphGroup(state, ["b"], "g");
    expect(moved.members.b).toEqual({ groupId: "g", manual: true });
    expect(updateGraphGroup(moved, "g", { name: "Lawn", colorIndex: 4 }).groups.g).toEqual({
      name: "Lawn",
      colorIndex: 4,
    });
  });

  it("frees a hue when its group empties, and the next group takes it", () => {
    const first = createGraphGroup(EMPTY_GRAPH_GROUPS, {
      id: "a",
      name: "A",
      keys: ["1"],
      manual: true,
    });
    const second = createGraphGroup(first, { id: "b", name: "B", keys: ["2"], manual: true });
    const emptied = assignGraphGroup(second, ["1"], null);
    const third = createGraphGroup(emptied, { id: "c", name: "C", keys: ["3"], manual: true });
    expect(third.groups.b?.colorIndex).toBe(1);
    expect(third.groups.c?.colorIndex).toBe(0);
  });
});

describe("topic model results", () => {
  const BOARD: GraphGroupsState = {
    groups: {
      wind: { name: "Wind", colorIndex: 3 },
      lod: { name: "Lod", colorIndex: 5 },
      ledger: { name: "Ledger", colorIndex: 1, modelNamed: true },
      mine: { name: "Wind Tunnel", colorIndex: 7, named: true },
      stack: { name: "Render", colorIndex: 2 },
    },
    members: {
      w: { groupId: "wind", manual: false },
      l: { groupId: "lod", manual: false },
      g: { groupId: "ledger", manual: false, reviewed: 2 },
      t: { groupId: "mine", manual: false },
      s1: { groupId: "stack", manual: false },
      s2: { groupId: "stack", manual: false },
      hand: { groupId: "ledger", manual: true },
    },
  };
  const apply = (
    topics: Record<string, string>,
    keys = Object.keys(topics),
    reason: string | null = null,
    state = BOARD,
  ) =>
    applyGraphTopics(state, {
      keys,
      topics: new Map(Object.entries(topics)),
      reason,
      newGroupId: (key) => `new:${key}`,
    });

  it("counts as established only topics the user or the model named, or with a hand placement", () => {
    expect(Object.keys(BOARD.groups).filter((id) => isGraphTopicEstablished(BOARD, id))).toEqual([
      "ledger",
      "mine",
    ]);
    const handPlaced = assignGraphGroup(BOARD, ["w"], "stack");
    expect(isGraphTopicEstablished(handPlaced, "stack")).toBe(true);
    expect(isGraphTopicEstablished(BOARD, "gone")).toBe(false);
  });

  it("moves a session into the topic it names, ignoring case, and drops its emptied topic", () => {
    const next = apply({ l: "ledger" });
    expect(next.members.l).toEqual({ groupId: "ledger", manual: false, reviewed: 2 });
    expect(next.groups.lod).toBeUndefined();
    expect(next.groups.ledger).toEqual({ name: "Ledger", colorIndex: 1, modelNamed: true });
  });

  it("renames a lone provisional topic in place, keeping its hue, and establishes it", () => {
    const next = apply({ w: "Foliage" });
    expect(next.groups.wind).toEqual({ name: "Foliage", colorIndex: 3, modelNamed: true });
    expect(next.members.w).toEqual({ groupId: "wind", manual: false, reviewed: 2 });
    expect(isGraphTopicEstablished(next, "wind")).toBe(true);
  });

  it("founds a new topic instead of renaming one the user named, or one shared outside the answer", () => {
    const next = apply({ t: "Foliage", s1: "Audio" });
    expect(next.groups.mine).toBeUndefined();
    expect(next.members.t).toEqual({ groupId: "new:t", manual: false, reviewed: 2 });
    expect(next.groups["new:t"]).toMatchObject({ name: "Foliage", modelNamed: true });
    expect(next.groups.stack).toEqual({ name: "Render", colorIndex: 2 });
    expect(next.members.s1).toEqual({ groupId: "new:s1", manual: false, reviewed: 2 });
  });

  it("renames a shared provisional topic in place when the batch gives all its members one name", () => {
    const next = apply({ s1: "Audio", s2: "audio" });
    expect(next.groups.stack).toEqual({ name: "Audio", colorIndex: 2, modelNamed: true });
    expect(next.members.s2).toEqual({ groupId: "stack", manual: false, reviewed: 2 });
  });

  it("puts batch sessions given one new name in one topic, from six provisional topics", () => {
    const six: GraphGroupsState = {
      groups: Object.fromEntries(
        ["a", "b", "c", "d", "e", "f"].map((id, index) => [
          `p-${id}`,
          { name: `Title ${id}`, colorIndex: index },
        ]),
      ),
      members: Object.fromEntries(
        ["a", "b", "c", "d", "e", "f"].map((id) => [id, { groupId: `p-${id}`, manual: false }]),
      ),
    };
    const next = apply(
      { a: "Netcode", b: "Launcher", c: "netcode", d: "Ledger", e: "Infra", f: "Docs" },
      undefined,
      null,
      six,
    );
    expect(next.groups).toEqual({
      "p-a": { name: "Netcode", colorIndex: 0, modelNamed: true },
      "p-b": { name: "Launcher", colorIndex: 1, modelNamed: true },
      "p-d": { name: "Ledger", colorIndex: 3, modelNamed: true },
      "p-e": { name: "Infra", colorIndex: 4, modelNamed: true },
      "p-f": { name: "Docs", colorIndex: 5, modelNamed: true },
    });
    expect(next.members.c).toEqual({ groupId: "p-a", manual: false, reviewed: 2 });
  });

  it("gives each topic founded in one batch its own hue", () => {
    const next = applyGraphTopics(BOARD, {
      keys: ["t", "s1"],
      topics: new Map([
        ["t", "Audio"],
        ["s1", "Physics"],
      ]),
      reason: null,
      newGroupId: (key) => `new:${key}`,
      liveGroupIds: new Set(["mine", "stack"]),
    });
    expect(next.groups["new:t"]?.colorIndex).toBe(0);
    expect(next.groups["new:s1"]?.colorIndex).toBe(1);
  });

  it("takes a session with no topic out of its stack without marking it manual", () => {
    const next = apply({ s1: "" });
    expect(next.members.s1).toEqual({ groupId: null, manual: false, reviewed: 2 });
    expect(graphGroupMembers(next, ["s1", "s2"]).get("stack")).toEqual(["s2"]);
    const regrouped = recordUnseenSessions({
      state: next,
      sessions: [session("s1")],
      autoGroup: true,
      newGroupId: (key) => `again:${key}`,
    });
    expect(regrouped.members.s1).toEqual({ groupId: null, manual: false, reviewed: 2 });
  });

  it("keeps the provisional topic of a session the answer left out, but marks it reviewed", () => {
    const next = apply({ w: "Foliage" }, ["w", "l"]);
    expect(next.members.l).toEqual({ groupId: "lod", manual: false, reviewed: 2 });
    expect(next.groups.lod).toEqual({ name: "Lod", colorIndex: 5 });
  });

  it("changes nothing and reviews nothing when the request failed", () => {
    expect(apply({}, ["w", "l"], "request-failed")).toBe(BOARD);
    expect(apply({}, ["w", "l"], "malformed-json")).toBe(BOARD);
  });

  it("never changes a session placed by hand", () => {
    expect(apply({ hand: "Audio" })).toBe(BOARD);
  });

  it("counts the sessions it moved or whose topic it renamed, zero included", () => {
    expect(
      countGraphTopicChanges(BOARD, apply({ w: "Foliage", l: "Ledger", s1: "" }), [
        "w",
        "l",
        "s1",
        "g",
      ]),
    ).toBe(3);
    expect(countGraphTopicChanges(BOARD, apply({ w: "Wind", g: "Ledger" }), ["w", "g"])).toBe(0);
  });

  it("reports a run as grouped with its count and time, or failed by kind of failure", () => {
    const at = "2026-12-08T16:00:00.000Z";
    expect(graphTopicOutcome({ reason: null, changed: 0, at })).toEqual({
      kind: "grouped",
      at,
      changed: 0,
    });
    expect(graphTopicOutcome({ reason: "request-failed", changed: 0, at })).toEqual({
      kind: "failed",
      failure: "request",
    });
    expect(graphTopicOutcome({ reason: "no-usable-entries", changed: 0, at })).toEqual({
      kind: "failed",
      failure: "answer",
    });
  });
});

describe("topic model queue", () => {
  const STATE: GraphGroupsState = {
    groups: { ledger: { name: "Ledger", colorIndex: 1 } },
    members: {
      fresh: { groupId: "ledger", manual: false },
      reviewed: { groupId: "ledger", manual: false, reviewed: 2 },
      hand: { groupId: "ledger", manual: true },
      failed: { groupId: null, manual: false },
    },
  };
  const LIVE = ["fresh", "reviewed", "hand", "failed", "unseen"];

  it("sends only placed, unreviewed sessions the user did not place, skipping earlier failures", () => {
    expect(graphTopicQueue(STATE, LIVE, new Set(["failed"]))).toEqual(["fresh"]);
  });

  it("regroups every session not placed by hand, reviewed or not", () => {
    expect(graphTopicRegroupKeys(STATE, LIVE)).toEqual(["fresh", "reviewed", "failed", "unseen"]);
  });

  it("loads boards saved before the model, as unreviewed with provisional topics", () => {
    const stored = decodeGraphGroups({
      groups: { ledger: { name: "Ledger", colorIndex: 1 } },
      members: { fresh: { groupId: "ledger", manual: false } },
    });
    expect(isGraphTopicEstablished(stored, "ledger")).toBe(false);
    expect(graphTopicQueue(stored, ["fresh"])).toEqual(["fresh"]);
  });

  it("sends sessions the first model version reviewed once more, but never hand placements", () => {
    const stored = decodeGraphGroups({
      groups: { ledger: { name: "Ledger", colorIndex: 1 } },
      members: {
        old: { groupId: "ledger", manual: false, reviewed: true },
        alone: { groupId: null, manual: false, reviewed: true },
        hand: { groupId: "ledger", manual: true, reviewed: true },
      },
    });
    const recorded = recordUnseenSessions({
      state: stored,
      sessions: [session("alone")],
      autoGroup: true,
      newGroupId: (key) => `group:${key}`,
    });
    expect(graphTopicQueue(recorded, ["old", "alone", "hand"])).toEqual(["old", "alone"]);
    const reviewed = applyTopics({ old: "Ledger", alone: "" }, recorded);
    expect(graphTopicQueue(reviewed, ["old", "alone", "hand"])).toEqual([]);
  });
});

function applyTopics(topics: Record<string, string>, state: GraphGroupsState) {
  return applyGraphTopics(state, {
    keys: Object.keys(topics),
    topics: new Map(Object.entries(topics)),
    reason: null,
    newGroupId: (key) => `new:${key}`,
  });
}
