import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import * as DateTime from "effect/DateTime";

import {
  EMPTY_GRAPH_GROUPS,
  firstFreeGraphHue,
} from "../../src/components/graph/graphGroups.logic";
import { GraphGroupsSchema } from "../../src/components/graph/graphViewPreferences";
import { writeLocalStorageValue } from "../../src/hooks/useLocalStorage";
import { makeThreadFixture, type ThreadFixtureOverrides } from "../../src/test-fixtures";

export const DEMO_ENVIRONMENT_ID = EnvironmentId.make("graphview-demo");

const RUNTIME = {
  providerName: "Codex",
  providerInstanceId: ProviderInstanceId.make("codex"),
  activeRunId: null,
  lastError: null,
  updatedAt: "2026-12-08T10:00:00.000Z",
} as const;

export type DemoStatus = "working" | "waiting" | "done" | "input" | "approval";

interface DemoSession {
  readonly id: string;
  readonly title: string;
  readonly status: DemoStatus;
  readonly topic: string | null;
  readonly parent: string | null;
}

/** The mock's scenario: two conductors, five topics, statuses across the board. */
const SEED: readonly DemoSession[] = [
  { id: "c1", title: "conductor-1", status: "working", topic: null, parent: null },
  { id: "c2", title: "conductor-2", status: "waiting", topic: null, parent: null },
  {
    id: "g1",
    title: "Ledger Export Idea Brainstorm",
    status: "done",
    topic: "ledger",
    parent: "c1",
  },
  { id: "g2", title: "Ledger Invoice PDF", status: "working", topic: "ledger", parent: "c1" },
  { id: "g3", title: "ledger-retry-queue", status: "input", topic: "ledger", parent: "c1" },
  {
    id: "t1",
    title: "Stage-AcmeDocs-tree-builder",
    status: "working",
    topic: "trees",
    parent: "c2",
  },
  { id: "t2", title: "Tree Generation", status: "working", topic: "trees", parent: "c2" },
  { id: "t3", title: "tree-bark-materials", status: "waiting", topic: "trees", parent: "c2" },
  {
    id: "n1",
    title: "ABC-120-dev-checkout-and-client-reconnect",
    status: "working",
    topic: "net",
    parent: "c1",
  },
  { id: "n2", title: "netcode QA-7 validation", status: "waiting", topic: "net", parent: "c1" },
  { id: "l1", title: "Launcher v1.2.0", status: "working", topic: "launch", parent: "c2" },
  { id: "l2", title: "launcher-auto-update", status: "waiting", topic: "launch", parent: "c2" },
  {
    id: "i1",
    title: "ABC-121-staging-preview-hosted-smoke-test",
    status: "approval",
    topic: "infra",
    parent: "c1",
  },
  { id: "i2", title: "infra-dns-cutover", status: "working", topic: "infra", parent: "c1" },
];

const DEMO_TOPICS = [
  { id: "ledger", name: "Ledger", hue: 2 },
  { id: "trees", name: "Trees", hue: 1 },
  { id: "net", name: "Netcode", hue: 3 },
  { id: "launch", name: "Launcher", hue: 0 },
  { id: "infra", name: "Infra", hue: 4 },
] as const;

const SPAWN_TITLES = [
  ["ledger", "meadow-density-pass"],
  ["trees", "leaf-card-atlas"],
  ["net", "snapshot-jitter-buffer"],
  ["launch", "installer-signing"],
  ["infra", "cron-backup-rotation"],
  [null, "font-kerning-pass"],
  [null, "telemetry-sampler"],
  ["trees", "forest-scatter-rules"],
] as const;

function statusOverrides(status: DemoStatus, at: string): ThreadFixtureOverrides {
  switch (status) {
    case "working":
      return { runtime: { ...RUNTIME, status: "running" } };
    case "waiting":
      return { runtime: { ...RUNTIME, status: "idle" } };
    case "done":
      return {
        latestRun: {
          runId: "run-1" as never,
          status: "completed",
          assistantMessageId: null,
          requestedAt: at,
          startedAt: at,
          completedAt: at,
        },
      };
    case "input":
      return { hasPendingUserInput: true };
    case "approval":
      return { hasPendingApprovals: true };
  }
}

interface DemoThread {
  readonly session: DemoSession;
  readonly lastMessageAt: string;
  readonly sender: string | null;
  readonly settled: boolean;
}

let clock = Date.parse("2026-12-08T10:00:00.000Z");
const tick = () => {
  clock += 1000;
  return new Date(clock).toISOString();
};

/** `?scenario=six`: conductor-1 and five sessions across four topics, all linked to it. */
const SIX = ["c1", "g2", "g3", "t2", "n2", "l1"];
/** `?scenario=hub13`: one conductor with thirteen lanes in twelve topics, two topics unlinked. */
const HUB13_TOPICS = [
  "ledger",
  "trees",
  "net",
  "launch",
  "infra",
  "release",
  "movement",
  "stats",
  "audio",
  "docs",
  "login",
  "shader",
  "lobby",
  "fishing",
] as const;
const HUB13: readonly DemoSession[] = [
  { id: "c1", title: "conductor-1", status: "working", topic: null, parent: null },
  ...HUB13_TOPICS.slice(0, 12).map((topic, index): DemoSession => ({
    id: `h${index}`,
    title: `${topic}-lane`,
    status: index % 4 === 0 ? "input" : "working",
    topic,
    parent: "c1",
  })),
  { id: "h12", title: "ledger-second-lane", status: "waiting", topic: "ledger", parent: "c1" },
  ...HUB13_TOPICS.slice(12).flatMap((topic) =>
    ["a", "b"].map((suffix): DemoSession => ({
      id: `${topic}-${suffix}`,
      title: `${topic}-${suffix}`,
      status: "waiting",
      topic,
      parent: null,
    })),
  ),
];
/** `?scenario=hub30`: one conductor with thirty lanes in fourteen topics. */
const HUB30_TOPICS = [
  "ledger",
  "trees",
  "net",
  "launch",
  "infra",
  "release",
  "movement",
  "stats",
  "audio",
  "docs",
  "login",
  "shader",
  "lobby",
  "fishing",
] as const;
const HUB30_TITLES = [
  "Ledger CSV export",
  "Ledger rounding audit",
  "Ledger import dedupe",
  "Bark normal maps",
  "Tree LOD impostors",
  "Rollback window tuning",
  "Packet loss replay",
  "Launcher update channel",
  "Installer signing",
  "DNS cutover plan",
  "Backup rotation",
  "Changelog for 1.4",
  "Release candidate smoke test",
  "Ledge grab timing",
  "Swim stroke blend",
  "Crit chance curve",
  "Stamina regen pass",
  "Damage falloff table",
  "Ambience mixer",
  "Footstep sound banks",
  "Modding guide draft",
  "API reference pass",
  "Login rate limits",
  "Session token refresh",
  "Grass wind shader",
  "Water caustics",
  "Matchmaking queue",
  "Lobby chat filter",
  "Fishing line physics",
  "Bite timing window",
] as const;
const HUB30: readonly DemoSession[] = [
  { id: "c1", title: "Sprint coordinator", status: "working", topic: null, parent: null },
  ...Array.from({ length: 30 }, (_, index): DemoSession => {
    const topic = HUB30_TOPICS[Math.floor((index * HUB30_TOPICS.length) / 30)]!;
    return {
      id: `l${index}`,
      title: HUB30_TITLES[index]!,
      status: index % 7 === 0 ? "input" : index % 5 === 0 ? "waiting" : "working",
      topic,
      parent: "c1",
    };
  }),
];
/** `?scenario=hub10`: one coordinator with ten lanes, two sharing a topic, and one unlinked session. */
const HUB10_LANES = [
  ["shaders", "Shaders", "Grass wind shader"],
  ["netcode", "Netcode", "Snapshot interpolation"],
  ["audio", "Audio", "Footstep sound banks"],
  ["ui", "Interface", "Inventory grid layout"],
  ["saves", "Saves", "Save file migration"],
  ["build", "Build", "Release build pipeline"],
  ["physics", "Physics", "Ragdoll joint limits"],
  ["docs", "Docs", "Modding guide draft"],
  ["tests", "Tests", "Flaky pathfinding test"],
  ["shaders", "Shaders", "Foliage LOD fade"],
] as const;
const HUB10_TOPICS = [
  ...new Map(HUB10_LANES.map(([id, name]) => [id, name] as const)),
  ["lobby", "Lobby"],
] as const;
const HUB10: readonly DemoSession[] = [
  { id: "c1", title: "Sprint coordinator", status: "working", topic: null, parent: null },
  ...HUB10_LANES.map(([topic, , title], index): DemoSession => ({
    id: `t${index}`,
    title,
    status: "working",
    topic,
    parent: "c1",
  })),
  { id: "solo", title: "Lobby chat notes", status: "waiting", topic: "lobby", parent: null },
];
/** `?scenario=hub20`: one conductor with twenty lanes in fourteen topics. */
const HUB20: readonly DemoSession[] = [
  { id: "c1", title: "conductor-1", status: "working", topic: null, parent: null },
  ...Array.from({ length: 20 }, (_, index): DemoSession => {
    const topic = HUB13_TOPICS[Math.floor((index * HUB13_TOPICS.length) / 20)]!;
    return {
      id: `m${index}`,
      title: `${topic}-lane-${index}`,
      status: index % 7 === 0 ? "input" : "working",
      topic,
      parent: "c1",
    };
  }),
];
/** `?scenario=hubs2`: two conductors with six lanes each, and one lane that works for both. */
const HUBS2: readonly DemoSession[] = [
  { id: "c1", title: "conductor-1", status: "working", topic: null, parent: null },
  { id: "c2", title: "conductor-2", status: "working", topic: null, parent: null },
  ...HUB13_TOPICS.slice(0, 12).map((topic, index): DemoSession => ({
    id: `d${index}`,
    title: `${topic}-lane`,
    status: index % 5 === 0 ? "input" : "working",
    topic,
    parent: index < 6 ? "c1" : "c2",
  })),
  { id: "both", title: "lobby-shared-lane", status: "working", topic: "lobby", parent: "c1" },
];
/** Sessions in the two-hub board that messaged each other directly, beside their parents. */
export const HUBS2_LINKS: readonly (readonly [string, string])[] = [["both", "c2"]];
/** Lanes in the thirty-lane hub that messaged each other directly. */
export const HUB30_LANE_LINKS: readonly (readonly [string, string])[] = [
  ["l0", "l9"],
  ["l3", "l17"],
  ["l11", "l12"],
  ["l20", "l28"],
  ["l6", "l24"],
];
const scenarioName =
  typeof location === "undefined" ? null : new URLSearchParams(location.search).get("scenario");
export const DEMO_SCENARIO = scenarioName;
const scenario =
  scenarioName === "six"
    ? SEED.filter((session) => SIX.includes(session.id)).map((session) =>
        session.parent === null ? session : { ...session, parent: "c1" },
      )
    : scenarioName === "hub13"
      ? HUB13
      : scenarioName === "hub30"
        ? HUB30
        : scenarioName === "hub10"
          ? HUB10
          : scenarioName === "hub20"
            ? HUB20
            : scenarioName === "hubs2"
              ? HUBS2
              : SEED;
const SCENARIO_TOPICS =
  scenarioName === "hub10"
    ? HUB10_TOPICS.map(([id, name], index) => ({ id, name, hue: index % 10 }))
    : scenarioName === "hub13" ||
        scenarioName === "hub30" ||
        scenarioName === "hub20" ||
        scenarioName === "hubs2"
      ? HUB13_TOPICS.map((id, index) => ({
          id,
          name: id[0]!.toUpperCase() + id.slice(1),
          hue: index % 10,
        }))
      : DEMO_TOPICS;

let threads: DemoThread[] = scenario.map((session) => ({
  session,
  lastMessageAt: "2026-12-08T09:30:00.000Z",
  sender: null,
  settled: false,
}));
let shells: readonly EnvironmentThreadShell[] = [];
const listeners = new Set<() => void>();

function shellOf(thread: DemoThread): EnvironmentThreadShell {
  const { session } = thread;
  return makeThreadFixture({
    id: ThreadId.make(session.id),
    environmentId: DEMO_ENVIRONMENT_ID,
    title: session.title,
    runtime: null,
    lastVisitedAt: "2026-12-08T09:00:00.000Z",
    latestUserMessageAt: thread.lastMessageAt,
    latestUserAuthoredMessageAt: "2026-12-08T09:30:00.000Z",
    ...(session.parent === null
      ? {}
      : {
          delegatedFrom: {
            environmentId: DEMO_ENVIRONMENT_ID,
            threadId: ThreadId.make(session.parent),
            title: session.parent,
          },
        }),
    ...(thread.settled
      ? { settledOverride: "settled", settledAt: "2026-12-08T09:00:00.000Z" }
      : statusOverrides(session.status, thread.lastMessageAt)),
  });
}

function publish() {
  shells = threads.map(shellOf);
  for (const listener of listeners) listener();
}
publish();

export function subscribeDemo(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function demoShells(): readonly EnvironmentThreadShell[] {
  return shells;
}

/** The newest message a session received, as its timeline would hold it. */
export function demoTurnItems(threadId: string) {
  const thread = threads.find((entry) => entry.session.id === threadId);
  if (!thread || thread.sender === null) return [];
  return [
    {
      item: {
        type: "user_message",
        updatedAt: DateTime.makeUnsafe(thread.lastMessageAt),
        senderThreadId: ThreadId.make(thread.sender),
      },
    },
  ];
}

function update(id: string, change: (thread: DemoThread) => DemoThread) {
  threads = threads.map((thread) => (thread.session.id === id ? change(thread) : thread));
  publish();
}

const live = () => threads.filter((thread) => !thread.settled);
const pick = <T>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)];

export function sendDemoMessage(from?: string, to?: string) {
  const sender = from ?? pick(live())?.session.id;
  const receiver = to ?? pick(live().filter((thread) => thread.session.id !== sender))?.session.id;
  if (!sender || !receiver) return;
  update(receiver, (thread) => ({ ...thread, lastMessageAt: tick(), sender }));
}

export function setDemoStatus(id: string, status: DemoStatus) {
  update(id, (thread) => ({ ...thread, session: { ...thread.session, status } }));
}

/** The next live session not already waiting on the user, or a given one. */
export function flipDemoToInput(id?: string) {
  const target =
    id ??
    pick(live().filter((thread) => !["input", "approval"].includes(thread.session.status)))?.session
      .id;
  if (target) setDemoStatus(target, "input");
}

export function finishDemoSession(id?: string) {
  const target =
    id ?? pick(live().filter((thread) => thread.session.status === "working"))?.session.id;
  if (target) setDemoStatus(target, "done");
}

export function settleDemoSession(id?: string) {
  const target =
    id ??
    live().find((thread) => thread.session.status === "done" && thread.session.parent !== null)
      ?.session.id;
  if (target) update(target, (thread) => ({ ...thread, settled: true }));
}

let spawned = 0;
export function spawnDemoSession(): string {
  const [topic, title] = SPAWN_TITLES[spawned % SPAWN_TITLES.length]!;
  spawned++;
  const id = `s${spawned}`;
  const parent = topic === "ledger" || topic === "net" || topic === "infra" ? "c1" : "c2";
  threads = [
    ...threads,
    {
      session: { id, title: `${title}-${spawned}`, status: "working", topic, parent },
      lastMessageAt: tick(),
      sender: null,
      settled: false,
    },
  ];
  publish();
  return id;
}

/** Adds a session under a chosen id, title and topic; the topic is made if the board has none by that name. */
export function spawnNamedDemoSession(session: {
  readonly id: string;
  readonly title: string;
  readonly topic: string;
  readonly parent?: string | null;
  readonly status?: DemoStatus;
}) {
  writeLocalStorageValue(
    "t3code:graph-view:groups",
    (state) => {
      const existing = Object.entries(state.groups).find(
        ([id, group]) => id === session.topic || group.name === session.topic,
      )?.[0];
      const groupId = existing ?? session.topic;
      return {
        groups: existing
          ? state.groups
          : {
              ...state.groups,
              [groupId]: {
                name: session.topic,
                colorIndex: firstFreeGraphHue(state.groups),
                named: true,
              },
            },
        members: {
          ...state.members,
          [`${DEMO_ENVIRONMENT_ID}:${session.id}`]: { groupId, manual: true },
        },
      };
    },
    EMPTY_GRAPH_GROUPS,
    GraphGroupsSchema,
  );
  threads = [
    ...threads,
    {
      session: {
        id: session.id,
        title: session.title,
        status: session.status ?? "working",
        topic: session.topic,
        parent: session.parent === undefined ? "c1" : session.parent,
      },
      lastMessageAt: tick(),
      sender: null,
      settled: false,
    },
  ];
  publish();
}

export function spawnDemoBurst(count = 8) {
  for (let index = 0; index < count; index++) spawnDemoSession();
}

/** Topic memberships to seed the board with, as the board stores them. */
export function demoGroupsState() {
  const keyOf = (id: string) => `${DEMO_ENVIRONMENT_ID}:${id}`;
  return {
    groups: Object.fromEntries(
      SCENARIO_TOPICS.map((topic) => [
        topic.id,
        { name: topic.name, colorIndex: topic.hue, named: true },
      ]),
    ),
    members: Object.fromEntries(
      [
        ...scenario,
        ...SPAWN_TITLES.map(([topic, title], index) => ({
          id: `s${index + 1}`,
          title,
          topic,
        })),
      ].map((session) => [keyOf(session.id), { groupId: session.topic, manual: true }]),
    ),
  };
}
