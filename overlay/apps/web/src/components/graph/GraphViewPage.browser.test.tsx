import "~/index.css";

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { makeThreadFixture, type ThreadFixtureOverrides } from "../../test-fixtures";
import { GraphViewPage } from "./GraphViewPage";
import { graphSlotPosition } from "./GraphView.logic";

const environmentId = EnvironmentId.make("environment-test");
const RUNTIME = {
  providerName: "Codex",
  providerInstanceId: ProviderInstanceId.make("codex"),
  activeRunId: null,
  lastError: null,
  updatedAt: "2026-03-09T10:00:00.000Z",
} as const;
const COMPLETED_RUN = {
  runId: "run-1" as never,
  status: "completed" as const,
  assistantMessageId: null,
  requestedAt: "2026-03-09T10:00:00.000Z",
  startedAt: "2026-03-09T10:00:00.000Z",
  completedAt: "2026-03-09T10:05:00.000Z",
};

function session(id: string, overrides: ThreadFixtureOverrides = {}) {
  return makeThreadFixture({
    id: ThreadId.make(id),
    environmentId,
    title: `Session ${id}`,
    runtime: null,
    lastVisitedAt: "2026-03-09T09:00:00.000Z",
    ...overrides,
  });
}

const LIVE = [
  session("input", { hasPendingUserInput: true }),
  session("approval", { hasPendingApprovals: true }),
  session("request", { pendingGuestMessageCount: 1 }),
  session("limited", {
    runtime: { ...RUNTIME, status: "failed", lastErrorClass: "usage_limit" },
  }),
  session("working-1", { runtime: { ...RUNTIME, status: "running" } }),
  session("working-2", { runtime: { ...RUNTIME, status: "running" } }),
  session("waiting", { runtime: { ...RUNTIME, status: "idle" } }),
  session("done", { latestRun: COMPLETED_RUN }),
  session("pinned", { pinnedAt: "2026-03-09T08:00:00.000Z" }),
  session("read-1"),
  session("read-2"),
  session("read-3"),
];
const HIDDEN = [
  session("settled", { settledOverride: "settled", settledAt: "2026-03-09T08:00:00.000Z" }),
  session("snoozed", {
    snoozedUntil: "2999-01-01T00:00:00.000Z",
    snoozedAt: "2026-03-09T08:00:00.000Z",
  }),
  session("archived", { archivedAt: "2026-03-09T08:00:00.000Z" }),
];
let mockThreads = [...LIVE, ...HIDDEN];
let mockTurnItems: unknown[] = [];
type MockHistory = {
  readonly items: readonly unknown[];
  readonly firstRunIds: ReadonlySet<string>;
};
let mockHistory = new Map<string, MockHistory>();

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useQuietThreadShells: () => mockThreads,
  useDelegatedUnderParent: () => new Set<string>(),
  useServerConfigs: (() => new Map([[environmentId, {}]])) as never,
  useProject: () => null,
  readThreadTurnItems: (() => mockTurnItems) as never,
}));

let mockOperable = false;
const classify = vi.hoisted(() =>
  vi.fn(async (input: { sessions: readonly { key: string }[] }) => ({
    topics: new Map(
      input.sessions.map((entry) => [entry.key, entry.key.endsWith(":late") ? "" : "Foliage"]),
    ),
    keys: input.sessions.map((entry) => entry.key),
    reason: null,
    detail: null,
  })),
);

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentsWithScope: (() => new Set(mockOperable ? [environmentId] : [])) as never,
  readPreparedConnection: (() => ({})) as never,
}));

vi.mock(import("./graphTopicClassifier"), () => ({
  classifyTopics: classify as never,
}));

vi.mock(import("./graphHistoryRead"), () => ({
  readGraphThreadHistory: (async (ref: { threadId: string }) =>
    mockHistory.get(ref.threadId) ?? null) as never,
}));

function keyOf(id: string) {
  return scopedThreadKey(scopeThreadRef(environmentId, ThreadId.make(id)));
}

function overlappingCards() {
  const rects = [...document.querySelectorAll<HTMLElement>(".react-flow__node")].map((node) =>
    node.getBoundingClientRect(),
  );
  let overlaps = 0;
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]!;
      const b = rects[j]!;
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (width > 0.5 && height > 0.5) overlaps++;
    }
  }
  return overlaps;
}

async function renderBoard() {
  await page.viewport(1280, 800);
  return render(
    <AppAtomRegistryProvider>
      <GraphViewPage />
    </AppAtomRegistryProvider>,
    { router: "/graph" },
  );
}

it("draws a card for each live session, opens one on click, and tidies cards apart", async () => {
  localStorage.clear();
  const slotZero = graphSlotPosition(0);
  localStorage.setItem(
    "t3code:graph-view:layout",
    JSON.stringify({
      pins: { [keyOf("read-3")]: { x: slotZero.x + 40, y: slotZero.y + 12, pinned: true } },
      slots: { [keyOf("input")]: 0 },
      viewport: null,
      slotGeometry: "compact",
    }),
  );
  await using screen = await renderBoard();

  await vi.waitFor(() =>
    expect(
      [...document.querySelectorAll("[data-graph-card]")]
        .map((card) => card.getAttribute("data-graph-card"))
        .toSorted(),
    ).toEqual(LIVE.map((thread) => keyOf(thread.id)).toSorted()),
  );
  expect(document.querySelectorAll(".react-flow__node")).toHaveLength(LIVE.length);
  expect(overlappingCards()).toBeGreaterThan(0);

  await screen
    .getByRole("button", { name: "Tidy (T); Shift-click also unpins pinned cards" })
    .click();
  await vi.waitFor(() => expect(overlappingCards()).toBe(0));
  const pinnedCard = document.querySelector<HTMLElement>(
    `.react-flow__node[data-id="${keyOf("read-3")}"]`,
  );
  expect(pinnedCard?.style.transform).toContain(`${slotZero.x + 40}px`);
  expect(pinnedCard?.querySelector("[data-graph-pin-marker]")).not.toBeNull();

  await page
    .elementLocator(document.querySelector(`[data-graph-card="${keyOf("working-1")}"]`)!)
    .click({ modifiers: ["Control"] });
  await vi.waitFor(() =>
    expect(screen.router?.state.location.pathname).toBe("/environment-test/working-1"),
  );
});

function storedMembership(id: string) {
  const stored = JSON.parse(localStorage.getItem("t3code:graph-view:groups") ?? "{}") as {
    members?: Record<string, { groupId: string | null; manual: boolean }>;
  };
  return stored.members?.[keyOf(id)];
}

/** A point on the pane, relative to it, clear of every card, stack and panel. */
function emptyPanePoint() {
  const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
  const taken = [...document.querySelectorAll(".react-flow__node, .react-flow__panel")].map(
    (element) => element.getBoundingClientRect(),
  );
  for (let y = pane.height - 40; y > 40; y -= 40) {
    for (let x = 40; x < pane.width - 40; x += 40) {
      const point = { x: pane.left + x, y: pane.top + y };
      const clear = taken.every(
        (rect) =>
          point.x < rect.left - 40 ||
          point.x > rect.right + 40 ||
          point.y < rect.top - 40 ||
          point.y > rect.bottom + 40,
      );
      if (clear) return { x, y };
    }
  }
  throw new Error("No empty point on the pane");
}

function stackTabText() {
  return document.querySelector("[data-graph-stack-tab]")?.textContent ?? null;
}

it("joins a stack by drag, leaves it by drag, fans it out, and keeps groups across a remount", async () => {
  localStorage.clear();
  mockThreads = [
    session("lod", { title: "Ledger Invoice PDF", runtime: { ...RUNTIME, status: "running" } }),
    session("wind", { title: "ledger-retry-queue" }),
    session("trees", { title: "Tree Generation" }),
    session("conductor", { title: "conductor-1" }),
  ];
  const first = await renderBoard();
  await vi.waitFor(() => expect(stackTabText()).toBe("Ledger2"));
  // Loose cards size to their content, and React Flow keeps them hidden until it has measured them.
  await vi.waitFor(() =>
    expect(
      [...document.querySelectorAll<HTMLElement>(".react-flow__node")].filter(
        (node) => getComputedStyle(node).visibility === "hidden",
      ),
    ).toEqual([]),
  );

  await userEvent.dragAndDrop(
    page.elementLocator(document.querySelector(`[data-graph-card="${keyOf("trees")}"]`)!),
    first.getByText("Ledger Invoice PDF"),
  );
  await vi.waitFor(() => expect(stackTabText()).toBe("Ledger3"));
  expect(storedMembership("trees")).toMatchObject({ manual: true });
  expect(storedMembership("trees")?.groupId).toBe(storedMembership("wind")?.groupId);

  // Closed, the stack draws only its front card whole; the cards behind it are strips.
  const cardOf = (id: string) => document.querySelector(`[data-graph-card="${keyOf(id)}"]`)!;
  await userEvent.hover(page.elementLocator(cardOf("conductor")));
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-graph-card-strip]")).toHaveLength(2),
  );
  const [leaving, ...behind] = ["lod", "wind", "trees"].filter(
    (id) => cardOf(id).querySelector("[data-graph-card-strip]") !== null,
  ) as [string, string];
  const staying = ["lod", "wind", "trees"].filter((id) => id !== leaving);
  expect(behind).toHaveLength(1);

  await userEvent.hover(first.getByText("Ledger Invoice PDF"));
  for (const id of ["lod", "wind", "trees"]) {
    await expect.element(page.elementLocator(cardOf(id))).toBeVisible();
  }
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-graph-card-strip]")).toHaveLength(0),
  );
  // The front card would carry the whole stack; a card behind it leaves.
  await userEvent.dragAndDrop(
    page.elementLocator(document.querySelector(`[data-graph-card="${keyOf(leaving)}"]`)!),
    page.elementLocator(document.querySelector(".react-flow__pane")!),
    { targetPosition: emptyPanePoint() },
  );
  await vi.waitFor(() => expect(stackTabText()).toBe("Ledger2"));
  expect(storedMembership(leaving)).toEqual({ groupId: null, manual: true });
  const windCard = () => document.querySelector(`[data-graph-card="${keyOf("wind")}"]`)!;
  await userEvent.hover(page.elementLocator(windCard()));
  await vi.waitFor(() => expect(windCard().querySelector("[data-graph-card-strip]")).toBeNull());
  await page.elementLocator(windCard()).click({ modifiers: ["Control"] });
  await vi.waitFor(() =>
    expect(first.router?.state.location.pathname).toBe("/environment-test/wind"),
  );

  await first[Symbol.asyncDispose]();
  await using second = await renderBoard();
  await vi.waitFor(() => expect(stackTabText()).toBe("Ledger2"));
  await expect.element(second.getByTestId(`rf__node-${keyOf(leaving)}`)).toBeVisible();
  expect(storedMembership(staying[0]!)?.groupId).toBe(storedMembership(staying[1]!)?.groupId);
  expect(storedMembership(leaving)).toEqual({ groupId: null, manual: true });
});

function delegatedBy(id: string) {
  return { environmentId, threadId: ThreadId.make(id), title: id };
}

it("draws edges between linked sessions, runs a message once, and turns cards into chips when zoomed out", async () => {
  localStorage.clear();
  const quiet = "2026-03-09T09:30:00.000Z";
  const base = { latestUserMessageAt: quiet, latestUserAuthoredMessageAt: quiet };
  mockThreads = [
    session("hub", { title: "conductor-1", ...base }),
    session("lod", { title: "Ledger Invoice PDF", delegatedFrom: delegatedBy("hub"), ...base }),
    session("wind", { title: "ledger-retry-queue", ...base }),
    session("trees", { title: "Tree Generation", delegatedFrom: delegatedBy("hub"), ...base }),
    session("solo", { title: "font-kerning-pass", ...base }),
  ];
  const board = (
    <AppAtomRegistryProvider>
      <GraphViewPage />
    </AppAtomRegistryProvider>
  );
  await using screen = await renderBoard();
  await vi.waitFor(() => expect(stackTabText()).toBe("Ledger2"));
  const ledgerStack = document
    .querySelector("[data-graph-stack-tab]")!
    .closest<HTMLElement>(".react-flow__node")!.dataset.id!;
  const edgeEnds = () =>
    [...document.querySelectorAll<SVGGElement>(".react-flow__edge")]
      .map((edge) => edge.dataset.id!.split("\u0000").toSorted().join(" "))
      .toSorted();
  await vi.waitFor(() =>
    expect(edgeEnds()).toEqual(
      [
        [keyOf("hub"), ledgerStack].toSorted().join(" "),
        [keyOf("hub"), keyOf("trees")].toSorted().join(" "),
      ].toSorted(),
    ),
  );
  await expect.element(screen.getByText("2 linked")).toBeVisible();

  mockTurnItems = [
    {
      item: {
        type: "user_message",
        updatedAt: DateTime.makeUnsafe("2026-03-09T09:40:00.000Z"),
        senderThreadId: ThreadId.make("solo"),
      },
    },
  ];
  mockThreads = mockThreads.map((thread) =>
    thread.id === ThreadId.make("trees")
      ? { ...thread, latestUserMessageAt: "2026-03-09T09:40:00.000Z" }
      : thread,
  );
  await screen.rerender(board);
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-graph-message-run]")).toHaveLength(1),
  );
  expect(edgeEnds()).toContain([keyOf("solo"), keyOf("trees")].toSorted().join(" "));
  await vi.waitFor(
    () => expect(document.querySelectorAll("[data-graph-message-run]")).toHaveLength(0),
    { timeout: 4000 },
  );

  expect(document.querySelectorAll("[data-graph-chip]")).toHaveLength(0);
  for (let step = 0; step < 6; step++) {
    await screen.getByRole("button", { name: "Zoom out" }).click();
  }
  await vi.waitFor(
    () => expect(document.querySelectorAll("[data-graph-chip]").length).toBeGreaterThan(0),
    { timeout: 3000 },
  );
});

it("backfills a hub's launches from history once, without running a message", async () => {
  localStorage.clear();
  const quiet = "2026-03-09T09:30:00.000Z";
  const base = { latestUserMessageAt: quiet, latestUserAuthoredMessageAt: quiet };
  const lanes = {
    alpha: "Alpha Render",
    bravo: "Bravo Netcode",
    charlie: "Charlie Audio",
    delta: "Delta Interface",
    echo: "Echo Docs",
  };
  mockThreads = [
    session("hub", { title: "conductor-1", ...base }),
    ...Object.entries(lanes).map(([id, title]) => session(id, { title, ...base })),
  ];
  mockHistory = new Map<string, MockHistory>([
    [
      "hub",
      {
        items: Object.keys(lanes).map((id) => ({
          type: "thread_created",
          runId: null,
          targetThreadId: ThreadId.make(id),
        })),
        firstRunIds: new Set<string>(),
      },
    ],
    ...Object.keys(lanes).map((id): [string, MockHistory] => [
      id,
      {
        items: [{ type: "user_message", runId: "run-1", senderThreadId: ThreadId.make("hub") }],
        firstRunIds: new Set(["run-1"]),
      },
    ]),
  ]);
  let messageRuns = 0;
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (
          node instanceof Element &&
          (node.matches("[data-graph-message-run]") ||
            node.querySelector("[data-graph-message-run]") !== null)
        ) {
          messageRuns++;
        }
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  await using screen = await renderBoard();
  const edgeEnds = () =>
    [...document.querySelectorAll<SVGGElement>(".react-flow__edge")]
      .map((edge) => edge.dataset.id!.split("\u0000").toSorted().join(" "))
      .toSorted();
  await vi.waitFor(() =>
    expect(edgeEnds()).toEqual(
      Object.keys(lanes)
        .map((id) => [keyOf("hub"), keyOf(id)].toSorted().join(" "))
        .toSorted(),
    ),
  );
  await expect.element(screen.getByText("5 linked")).toBeVisible();
  expect(
    document
      .querySelector(`[data-graph-card="${keyOf("hub")}"]`)
      ?.classList.contains("border-dashed"),
  ).toBe(true);
  const stored = JSON.parse(localStorage.getItem("t3code:graph-view:history") ?? "{}") as {
    scanned?: Record<string, string>;
  };
  expect(Object.keys(stored.scanned ?? {}).toSorted()).toEqual(
    ["hub", ...Object.keys(lanes)].map(keyOf).toSorted(),
  );
  observer.disconnect();
  expect(messageRuns).toBe(0);
});

it("groups sessions the model puts in one topic, tags them until then, and asks once each", async () => {
  localStorage.clear();
  mockHistory = new Map();
  mockOperable = true;
  mockThreads = [
    session("blade", { title: "Blade Sway" }),
    session("meadow", { title: "Meadow LOD" }),
  ];
  const board = (
    <AppAtomRegistryProvider>
      <GraphViewPage />
    </AppAtomRegistryProvider>
  );
  await using screen = await renderBoard();
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-graph-categorising]")).toHaveLength(2),
  );
  expect(stackTabText()).toBeNull();
  await vi.waitFor(() => expect(stackTabText()).toBe("Foliage2"), { timeout: 4000 });
  expect(document.querySelectorAll("[data-graph-categorising]")).toHaveLength(0);
  await expect
    .element(screen.getByText("Grouped by model: 2 sessions moved or renamed"))
    .toBeVisible();
  expect(classify).toHaveBeenCalledTimes(1);
  expect(classify.mock.calls[0]![0].sessions.map((entry) => entry.key).toSorted()).toEqual(
    [keyOf("blade"), keyOf("meadow")].toSorted(),
  );

  mockThreads = [...mockThreads, session("late", { title: "Kerning Pass" })];
  await screen.rerender(board);
  await vi.waitFor(() => expect(classify).toHaveBeenCalledTimes(2), { timeout: 4000 });
  expect(classify.mock.calls[1]![0].sessions.map((entry) => entry.key)).toEqual([keyOf("late")]);
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-graph-categorising]")).toHaveLength(0),
  );
  expect(stackTabText()).toBe("Foliage2");
  mockOperable = false;
});

it("searches the board, switches tools by key, and lists its controls", async () => {
  localStorage.clear();
  mockThreads = [
    session("lod", { title: "Ledger Invoice PDF" }),
    session("wind", { title: "ledger-retry-queue" }),
    session("trees", { title: "Tree Generation" }),
  ];
  await using screen = await renderBoard();
  const nodeOf = (id: string) =>
    document.querySelector<HTMLElement>(`.react-flow__node[data-id="${keyOf(id)}"]`)!;
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(3));

  nodeOf("trees").focus();
  await userEvent.keyboard("/");
  const search = screen.getByRole("searchbox", { name: "Search the board" });
  await expect.element(search).toHaveFocus();
  await userEvent.keyboard("tree");
  await vi.waitFor(() => expect(nodeOf("lod").classList.contains("opacity-35")).toBe(true));
  expect(nodeOf("trees").classList.contains("opacity-35")).toBe(false);
  await userEvent.clear(search);
  await vi.waitFor(() =>
    expect(document.querySelectorAll(".react-flow__node.opacity-35")).toHaveLength(0),
  );

  const hand = screen.getByRole("button", { name: "Hand: drag on the board pans (H)" });
  const pointer = screen.getByRole("button", { name: "Pointer: drag on the board selects (V)" });
  await expect.element(pointer).toHaveAttribute("aria-pressed", "true");
  nodeOf("trees").focus();
  await userEvent.keyboard("h");
  await expect.element(hand).toHaveAttribute("aria-pressed", "true");
  await expect.element(pointer).toHaveAttribute("aria-pressed", "false");
  await userEvent.keyboard("v");
  await expect.element(pointer).toHaveAttribute("aria-pressed", "true");

  await userEvent.keyboard("?");
  await expect.element(screen.getByText("Board controls", { exact: true })).toBeVisible();
  const keys = [...document.querySelectorAll("[data-graph-shortcuts='keys'] > div")].map((row) => [
    row.querySelector("dt")?.textContent,
    [...row.querySelectorAll("dd > *")]
      .map((group) => [...group.children].map((key) => key.textContent).join("+"))
      .join(" "),
  ]);
  expect(keys).toContainEqual(["Hand: drag on the board pans", "H"]);
  expect(keys).toContainEqual(["Pan the board; hold Shift to pan faster", "W A S D ↑ ← ↓ →"]);
  expect(keys).toContainEqual(["Show or hide topic labels", "Alt+F"]);
  expect(keys).toContainEqual(["Redo a board edit", "Ctrl+Shift+Z"]);
});

it("hides topic labels but not hues with Alt+F, and undoes an ungroup", async () => {
  localStorage.clear();
  mockThreads = [
    session("lod", { title: "Ledger Invoice PDF" }),
    session("wind", { title: "ledger-retry-queue" }),
    session("trees", { title: "Tree Generation" }),
  ];
  await using _screen = await renderBoard();
  const nodeOf = (id: string) =>
    document.querySelector<HTMLElement>(`.react-flow__node[data-id="${keyOf(id)}"]`)!;
  const hueStripes = () =>
    document.querySelectorAll("[data-graph-card] > span.bg-graph-hue").length;
  await vi.waitFor(() => expect(stackTabText()).toBe("Ledger2"));
  const stripes = hueStripes();
  expect(stripes).toBeGreaterThanOrEqual(2);

  nodeOf("trees").focus();
  await userEvent.keyboard("{Alt>}f{/Alt}");
  await vi.waitFor(() => expect(stackTabText()).toBe(""));
  expect(document.querySelector("[data-graph-stack-tab]")).not.toBeNull();
  expect(hueStripes()).toBe(stripes);
  expect(localStorage.getItem("t3code:graph-view:topic-labels")).toBe("false");
  await userEvent.keyboard("{Alt>}f{/Alt}");
  await vi.waitFor(() => expect(stackTabText()).toBe("Ledger2"));

  await userEvent.keyboard("{Control>}a{/Control}");
  await userEvent.keyboard("{Control>}{Shift>}g{/Shift}{/Control}");
  await vi.waitFor(() => expect(stackTabText()).toBeNull());
  expect(storedMembership("lod")).toEqual({ groupId: null, manual: true });
  await userEvent.keyboard("{Control>}z{/Control}");
  await vi.waitFor(() => expect(stackTabText()).toBe("Ledger2"));
  expect(storedMembership("lod")?.groupId).toBe(storedMembership("wind")?.groupId);
  await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
  await vi.waitFor(() => expect(stackTabText()).toBeNull());
});

it("draws cards, then chips, then one label per topic and per topic-less session far out", async () => {
  localStorage.clear();
  localStorage.setItem(
    "t3code:graph-view:layout",
    JSON.stringify({
      slotGeometry: "compact",
      pins: {},
      slots: {},
      viewport: { x: 400, y: 300, zoom: 1 },
    }),
  );
  const topics = { ledger: "Ledger", trees: "Trees", net: "Netcode", launch: "Launcher" };
  const topicOf = { lod: "ledger", wind: "ledger", trees: "trees", net: "net", launch: "launch" };
  localStorage.setItem(
    "t3code:graph-view:groups",
    JSON.stringify({
      groups: Object.fromEntries(
        Object.entries(topics).map(([id, name], index) => [id, { name, colorIndex: index }]),
      ),
      members: Object.fromEntries(
        Object.entries(topicOf).map(([id, groupId]) => [keyOf(id), { groupId, manual: true }]),
      ),
    }),
  );
  const fromHub = { delegatedFrom: delegatedBy("hub") };
  mockThreads = [
    session("hub", { title: "conductor-1" }),
    session("lod", { title: "Ledger Invoice PDF", ...fromHub }),
    session("wind", { title: "ledger-retry-queue", hasPendingUserInput: true }),
    session("trees", { title: "Tree Generation", ...fromHub }),
    session("net", { title: "netcode QA-7 validation", ...fromHub }),
    session("launch", { title: "Launcher v0.9.4", ...fromHub }),
  ];
  await using screen = await renderBoard();
  const count = (selector: string) => document.querySelectorAll(selector).length;
  const zoomUntil = async (button: string, done: () => boolean) => {
    for (let step = 0; step < 30 && !done(); step++) {
      await screen.getByRole("button", { name: button }).click();
    }
    await vi.waitFor(() => expect(done()).toBe(true), { timeout: 3000 });
  };
  await vi.waitFor(() => expect(count("[data-graph-card]")).toBe(6));
  expect(count("[data-graph-label]")).toBe(0);

  await zoomUntil("Zoom out", () => count("[data-graph-chip]") > 0);
  expect(count("[data-graph-label]")).toBe(0);

  await zoomUntil("Zoom out", () => count("[data-graph-label]") > 0);
  await vi.waitFor(() => expect(count("[data-graph-card], [data-graph-chip]")).toBe(0));
  expect(
    [...document.querySelectorAll("[data-graph-label]")]
      .map((label) => label.textContent)
      .toSorted(),
  ).toEqual(["Launcher1", "Ledger21", "Netcode1", "Trees1", "conductor-1"]);
  expect(count("[data-graph-label][data-graph-hub]")).toBe(1);
  expect(count("[data-graph-stack-tab]:not(.opacity-0)")).toBe(0);

  await zoomUntil("Zoom in", () => count("[data-graph-card]") > 0);
  await vi.waitFor(() => expect(count("[data-graph-card]")).toBe(6));
  await vi.waitFor(() => expect(count("[data-graph-label]")).toBe(0));
});

it("draws every session as a titled chip with a status dot, and leaves no label blank far out", async () => {
  localStorage.clear();
  localStorage.setItem(
    "t3code:graph-view:layout",
    JSON.stringify({
      slotGeometry: "compact",
      pins: {},
      slots: {},
      viewport: { x: 400, y: 300, zoom: 1 },
    }),
  );
  const topics = { ledger: "Ledger", trees: "Trees", launch: "Launcher" };
  const topicOf = { lod: "ledger", wind: "ledger", trees: "trees", launch: "launch" };
  localStorage.setItem(
    "t3code:graph-view:groups",
    JSON.stringify({
      groups: Object.fromEntries(
        Object.entries(topics).map(([id, name], index) => [id, { name, colorIndex: index }]),
      ),
      members: Object.fromEntries([
        ...Object.entries(topicOf).map(([id, groupId]) => [keyOf(id), { groupId, manual: true }]),
        [keyOf("loose"), { groupId: null, manual: true }],
      ]),
    }),
  );
  const fromHub = { delegatedFrom: delegatedBy("hub") };
  const titles = {
    hub: "conductor-1",
    lod: "Ledger Invoice PDF",
    wind: "ledger-retry-queue",
    trees: "Tree Generation",
    launch: "Launcher v0.9.4",
    loose: "Scratch notes",
  };
  mockThreads = [
    session("hub", { title: titles.hub }),
    session("lod", { title: titles.lod, ...fromHub }),
    session("wind", { title: titles.wind }),
    session("trees", { title: titles.trees, ...fromHub }),
    session("launch", { title: titles.launch, hasPendingUserInput: true, ...fromHub }),
    session("loose", { title: titles.loose }),
  ];
  await using screen = await renderBoard();
  const count = (selector: string) => document.querySelectorAll(selector).length;
  const zoomUntil = async (button: string, done: () => boolean) => {
    for (let step = 0; step < 30 && !done(); step++) {
      await screen.getByRole("button", { name: button }).click();
    }
    await vi.waitFor(() => expect(done()).toBe(true), { timeout: 3000 });
  };
  await vi.waitFor(() => expect(count("[data-graph-card]")).toBe(6));
  await zoomUntil("Zoom out", () => count("[data-graph-chip]") > 0);
  const chipOf = (id: string) =>
    document.querySelector<HTMLElement>(`[data-graph-card="${CSS.escape(keyOf(id))}"]`)!;
  const inside = (inner: DOMRect, outer: DOMRect) =>
    inner.width > 0 &&
    inner.height > 0 &&
    inner.left >= outer.left - 1 &&
    inner.right <= outer.right + 1 &&
    inner.top >= outer.top - 1 &&
    inner.bottom <= outer.bottom + 1;
  // The stack's front chip, and every session not stacked, shows whole and on top.
  const shown = ["hub", "lod", "trees", "launch", "loose"] as const;
  await vi.waitFor(() => {
    for (const id of shown) {
      const chip = chipOf(id);
      expect(chip.hasAttribute("data-graph-chip"), id).toBe(true);
      const box = chip.getBoundingClientRect();
      const [dot, title] = chip.querySelectorAll<HTMLElement>(":scope > div > span");
      expect(title?.textContent, id).toBe(titles[id]);
      const titleBox = title!.getBoundingClientRect();
      expect(inside(titleBox, box), `${id} title inside its chip`).toBe(true);
      const centre = { x: titleBox.left + 8, y: titleBox.top + titleBox.height / 2 };
      expect(chip.contains(document.elementFromPoint(centre.x, centre.y)), id).toBe(true);
      expect(dot?.getAttribute("aria-hidden"), id).toBe("true");
      expect(inside(dot!.getBoundingClientRect(), box), `${id} dot inside its chip`).toBe(true);
      expect(getComputedStyle(dot!).backgroundColor, id).not.toBe("rgba(0, 0, 0, 0)");
    }
  });
  const hueBar = (id: string) => chipOf(id).querySelector(":scope > span.bg-graph-hue");
  expect(["lod", "trees", "launch"].map((id) => hueBar(id) !== null)).toEqual([true, true, true]);
  expect(["hub", "loose"].map((id) => hueBar(id) !== null)).toEqual([false, false]);
  const hubBorder = getComputedStyle(chipOf("hub"));
  expect(hubBorder.borderTopStyle).toBe("dashed");
  expect(Number.parseFloat(hubBorder.borderTopWidth)).toBeGreaterThan(2);
  expect(chipOf("launch").hasAttribute("data-graph-needs-you")).toBe(true);
  expect(document.querySelector("[data-graph-stack-tab]")?.textContent).toBe("Ledger2");

  await zoomUntil("Zoom out", () => count("[data-graph-label]") > 0);
  await vi.waitFor(() => expect(count("[data-graph-card], [data-graph-chip]")).toBe(0));
  const labels = [...document.querySelectorAll<HTMLElement>("[data-graph-label]")];
  expect(labels).toHaveLength(5);
  for (const label of labels) {
    expect(label.textContent?.trim()).not.toBe("");
    expect(label.getBoundingClientRect().width).toBeGreaterThan(0);
  }
  const names = ["Launcher", "Ledger", "Trees", titles.hub, titles.loose];
  expect(
    names.map((name) => labels.filter((label) => label.textContent!.startsWith(name)).length),
  ).toEqual([1, 1, 1, 1, 1]);
});

it("shows the board overview only when nothing is in view, unless M keeps it shown", async () => {
  localStorage.clear();
  localStorage.setItem(
    "t3code:graph-view:layout",
    JSON.stringify({
      slotGeometry: "compact",
      pins: {},
      slots: {},
      viewport: { x: 500, y: 300, zoom: 1 },
    }),
  );
  mockThreads = [
    session("lod", { title: "Ledger Invoice PDF" }),
    session("trees", { title: "Tree" }),
  ];
  const view = (
    <AppAtomRegistryProvider>
      <GraphViewPage />
    </AppAtomRegistryProvider>
  );
  const first = await renderBoard();
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(2));
  const overview = () => document.querySelector(".react-flow__minimap");
  const pane = () => document.querySelector(".react-flow__pane")!;
  const pan = (dx: number) =>
    pane().dispatchEvent(new WheelEvent("wheel", { deltaX: dx, bubbles: true, cancelable: true }));
  expect(overview()).toBeNull();

  let seen = false;
  const watch = new MutationObserver(() => {
    if (overview()) seen = true;
  });
  watch.observe(document.body, { childList: true, subtree: true });
  pan(6000);
  pan(-6000);
  await expect
    .poll(() => seen, { timeout: 700, interval: 100 })
    .toBe(false)
    .catch(() => undefined);
  watch.disconnect();
  expect(seen).toBe(false);

  pan(6000);
  expect(overview()).toBeNull();
  await vi.waitFor(() => expect(overview()).not.toBeNull());
  await page.elementLocator(overview()!.querySelector(".react-flow__minimap-node")!).click();
  await vi.waitFor(() => expect(overview()).toBeNull(), { timeout: 3000 });

  document.querySelector<HTMLElement>("[data-graph-view]")!.focus();
  await userEvent.keyboard("m");
  await vi.waitFor(() => expect(overview()).not.toBeNull());
  await expect
    .element(first.getByRole("button", { name: "Board overview (M)" }))
    .toHaveAttribute("aria-pressed", "true");
  expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(2);
  await first.rerender(view);
  expect(overview()).not.toBeNull();

  await first[Symbol.asyncDispose]();
  await using _second = await renderBoard();
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(2));
  await vi.waitFor(() => expect(overview()).not.toBeNull());
});
