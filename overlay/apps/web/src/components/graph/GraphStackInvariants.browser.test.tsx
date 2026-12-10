import "~/index.css";

import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { commands, page, userEvent } from "vite-plus/test/browser";

import { fakeTimers, render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { makeThreadFixture, type ThreadFixtureOverrides } from "../../test-fixtures";
import { GraphViewPage } from "./GraphViewPage";

const environmentId = EnvironmentId.make("environment-test");
const RUNNING = {
  providerName: "Codex",
  providerInstanceId: ProviderInstanceId.make("codex"),
  activeRunId: null,
  lastError: null,
  updatedAt: "2026-03-09T10:00:00.000Z",
  status: "running",
} as const;

function session(id: string, title: string, overrides: ThreadFixtureOverrides = {}) {
  return makeThreadFixture({
    id: ThreadId.make(id),
    environmentId,
    title,
    runtime: { ...RUNNING },
    lastVisitedAt: "2026-03-09T09:00:00.000Z",
    ...overrides,
  });
}

const TREES = ["t1", "t2", "t3", "t4"];
const LOOSE = ["l1", "l2", "l3", "l4"];
let mockThreads = [
  ...TREES.map((id, index) => session(id, `tree-task-${index}`)),
  ...LOOSE.map((id, index) => session(id, `loose-task-${index}`)),
];

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useQuietThreadShells: () => mockThreads,
  useDelegatedUnderParent: () => new Set<string>(),
  useServerConfigs: (() => new Map([[environmentId, {}]])) as never,
  useProject: () => null,
  readThreadTurnItems: (() => mockTurnItems) as never,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentsWithScope: (() => new Set()) as never,
  readPreparedConnection: (() => ({})) as never,
}));
vi.mock(import("./graphHistoryRead"), () => ({
  readGraphThreadHistory: (async () => null) as never,
}));

let mockTurnItems: unknown[] = [];
const GROUPS_KEY = "t3code:graph-view:groups";
const LAYOUT_KEY = "t3code:graph-view:layout";
/** How long the board waits, once lanes stop leaving or joining, before it settles the orbits. */
const SETTLE_DELAY_MS = 2000;
// Four scripted drags with a dozen real pointer moves each take a while on a loaded runner.
const INTERLEAVED_TEST_TIMEOUT_MS = 60_000;
const keyOf = (id: string) => `environment-test:${id}`;
const nodeOf = (id: string) =>
  document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(keyOf(id))}"]`);
const stackNode = () =>
  document.querySelector<HTMLElement>('.react-flow__node[data-id="group:trees"]')!;

function centreOf(element: Element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function board() {
  return (
    <AppAtomRegistryProvider>
      <GraphViewPage />
    </AppAtomRegistryProvider>
  );
}

async function settled() {
  let changes = 0;
  const observer = new MutationObserver((records) => {
    changes += records.length;
  });
  observer.observe(document.querySelector(".react-flow")!, {
    attributes: true,
    childList: true,
    subtree: true,
  });
  let seen = -1;
  await vi.waitFor(
    () => {
      const quiet = changes === seen;
      seen = changes;
      expect(quiet).toBe(true);
    },
    { interval: 150, timeout: 6000 },
  );
  observer.disconnect();
}

function treeMembers() {
  const stored = JSON.parse(localStorage.getItem(GROUPS_KEY)!) as {
    members: Record<string, { groupId: string | null }>;
  };
  const live = new Set(mockThreads.map((thread) => keyOf(thread.id)));
  return Object.entries(stored.members)
    .filter(([key, member]) => member.groupId === "trees" && live.has(key))
    .map(([key]) => key);
}

/** No alpha below one: the card covers whatever lies behind it. */
function opaque(color: string) {
  const alpha = /\/\s*([\d.]+)\s*\)$/u.exec(color) ?? /rgba\([^)]*,\s*([\d.]+)\)$/u.exec(color);
  return alpha === null || Number(alpha[1]) === 1;
}

function cardOpacity(card: HTMLElement) {
  let opacity = 1;
  for (let element: HTMLElement | null = card; element; element = element.parentElement) {
    opacity *= Number(getComputedStyle(element).opacity);
    if (element.classList.contains("react-flow__node")) break;
  }
  return opacity;
}

function expectSettledInvariants() {
  const members = treeMembers();
  expect(document.querySelector("[data-graph-stack-tab]")?.textContent).toMatch(
    new RegExp(`^Trees${members.length}`, "u"),
  );
  const shown = members.flatMap((key) => {
    const element = document.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${CSS.escape(key)}"]`,
    );
    return element ? [element] : [];
  });
  const fronts = shown.filter((element) => !element.querySelector("[data-graph-card-strip]"));
  const rects = shown.map((element) => element.getBoundingClientRect());
  if (fronts.length === shown.length) {
    // Fanned out: every card whole and none over another.
    expect(shown).toHaveLength(members.length);
    const byTop = rects.toSorted((a, b) => a.top - b.top);
    expect(byTop.every((rect, index) => index === 0 || rect.top >= byTop[index - 1]!.bottom)).toBe(
      true,
    );
  } else {
    expect(fronts).toHaveLength(1);
    expect(shown.length - 1).toBe(Math.min(members.length - 1, 3));
    expect(new Set(rects.map((rect) => Math.round(rect.top))).size).toBe(shown.length);
  }
  for (const card of document.querySelectorAll<HTMLElement>("[data-graph-card]")) {
    expect(cardOpacity(card)).toBe(1);
    expect(opaque(getComputedStyle(card).backgroundColor)).toBe(true);
  }
  expect(document.querySelectorAll(".ring-primary")).toHaveLength(0);
}

/** Where the pointer took hold of each card, from the top left of its node. */
const grabs = new Map<string, { x: number; y: number }>();

/**
 * The dragged card is the topmost thing under the pointer, still held at the point the pointer
 * took, and covers what it passes over.
 */
function expectHeldOnTop(id: string, pointer: { x: number; y: number }) {
  const held = nodeOf(id)!;
  expect(held.contains(document.elementFromPoint(pointer.x, pointer.y))).toBe(true);
  const at = held.getBoundingClientRect();
  const grab = grabs.get(id)!;
  expect(Math.abs(at.left + grab.x - pointer.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(at.top + grab.y - pointer.y)).toBeLessThanOrEqual(1);
  const card = held.querySelector<HTMLElement>("[data-graph-card]")!;
  expect(cardOpacity(card)).toBe(1);
  expect(opaque(getComputedStyle(card).backgroundColor)).toBe(true);
}

/** The pointer leaves the board alone, so stacks close, and the board comes to rest. */
async function restPointer() {
  const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
  await commands.pointerMove(pane.left + 4, pane.bottom - 4);
  await settled();
}

async function dragTo(id: string, to: () => { x: number; y: number }, steps = 12) {
  const covered = () => {
    const centre = centreOf(nodeOf(id)!);
    return !nodeOf(id)!.contains(document.elementFromPoint(centre.x, centre.y));
  };
  if (covered()) {
    // The card sits under the legend or the overview: fit the board, clear of both, first.
    document.querySelector<HTMLElement>("[data-graph-view]")!.focus();
    await userEvent.keyboard(" ");
    await settled();
  }
  const from = centreOf(nodeOf(id)!);
  expect(
    nodeOf(id)!.contains(document.elementFromPoint(from.x, from.y)),
    `${id} under the pointer`,
  ).toBe(true);
  await commands.pointerMove(from.x, from.y);
  const rect = nodeOf(id)!.getBoundingClientRect();
  grabs.set(id, { x: from.x - rect.left, y: from.y - rect.top });
  await commands.pointerDown();
  const target = to();
  for (let step = 1; step <= steps; step++) {
    await commands.pointerMove(
      from.x + ((target.x - from.x) * step) / steps,
      from.y + ((target.y - from.y) * step) / steps,
    );
  }
  return target;
}

it(
  "keeps one front card, distinct strips, an opaque held card on top and a true count through drops, flips, undo and bursts",
  async () => {
    localStorage.clear();
    localStorage.setItem(
      "t3code:graph-view:layout",
      JSON.stringify({ pins: {}, slots: {}, viewport: { x: 500, y: 320, zoom: 0.8 } }),
    );
    localStorage.setItem(
      GROUPS_KEY,
      JSON.stringify({
        groups: { trees: { name: "Trees", colorIndex: 1, named: true } },
        members: Object.fromEntries([
          ...TREES.map((id) => [keyOf(id), { groupId: "trees", manual: true }]),
          ...LOOSE.map((id) => [keyOf(id), { groupId: null, manual: true }]),
        ]),
      }),
    );
    await page.viewport(1280, 800);
    await using screen = await render(board(), { router: "/graph" });
    await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]").length).toBe(8));
    await restPointer();
    expectSettledInvariants();

    // A drop on the stack in the same moment one of its cards starts waiting on the user.
    let pointer = await dragTo("l1", () => centreOf(stackNode()));
    expectHeldOnTop("l1", pointer);
    mockThreads = mockThreads.map((thread) =>
      thread.id === ThreadId.make("t3") ? { ...thread, hasPendingUserInput: true } : thread,
    );
    await screen.rerender(board());
    await commands.pointerUp();
    await vi.waitFor(() => expect(treeMembers()).toContain(keyOf("l1")));
    await restPointer();
    expectSettledInvariants();

    // A drop while the stack is still reordering after a status flip.
    mockThreads = mockThreads.map((thread) =>
      thread.id === ThreadId.make("t2") ? { ...thread, hasPendingApprovals: true } : thread,
    );
    await screen.rerender(board());
    pointer = await dragTo("l2", () => centreOf(stackNode()), 4);
    await commands.pointerUp();
    await vi.waitFor(() => expect(treeMembers()).toContain(keyOf("l2")));
    await restPointer();
    expectSettledInvariants();

    // A drop undone at once.
    pointer = await dragTo("l3", () => centreOf(stackNode()), 6);
    await commands.pointerUp();
    await vi.waitFor(() => expect(treeMembers()).toContain(keyOf("l3")));
    document.querySelector<HTMLElement>("[data-graph-view]")!.focus();
    await userEvent.keyboard("{Control>}z{/Control}");
    await vi.waitFor(() => expect(treeMembers()).not.toContain(keyOf("l3")));
    await restPointer();
    expectSettledInvariants();

    // A burst of new sessions while a card is held, then a drop on the stack.
    const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
    pointer = await dragTo("l4", () => ({ x: pane.left + pane.width / 2, y: pane.top + 120 }), 6);
    mockThreads = [
      ...mockThreads,
      ...Array.from({ length: 8 }, (_, index) => session(`b${index}`, `burst-${index}`)),
    ];
    await screen.rerender(board());
    expectHeldOnTop("l4", pointer);
    const stackCentre = centreOf(stackNode());
    for (let step = 1; step <= 6; step++) {
      await commands.pointerMove(
        pointer.x + ((stackCentre.x - pointer.x) * step) / 6,
        pointer.y + ((stackCentre.y - pointer.y) * step) / 6,
      );
    }
    expectHeldOnTop("l4", stackCentre);
    await commands.pointerUp();
    await vi.waitFor(() => expect(treeMembers()).toContain(keyOf("l4")));
    await restPointer();
    expectSettledInvariants();
    expect(treeMembers().length).toBeGreaterThan(5);
  },
  INTERLEAVED_TEST_TIMEOUT_MS,
);

it(
  "lays nothing out while a card is held through a burst of new lanes, then settles once after the release",
  async () => {
    const lanes = Array.from({ length: 3 }, (_, index) => `lane-${index}`);
    const burst = Array.from({ length: 8 }, (_, index) => `b${index}`);
    mockThreads = [
      session("hub", "conductor"),
      ...lanes.map((id) => session(id, `lane-task-${id}`)),
      session("l1", "loose-task-0"),
    ];
    localStorage.clear();
    localStorage.setItem("t3code:graph-view:auto-group", "false");
    localStorage.setItem(
      "t3code:graph-view:edges",
      JSON.stringify([...lanes, ...burst].map((id) => [keyOf("hub"), keyOf(id)])),
    );
    await page.viewport(1280, 800);
    await using screen = await render(board(), { router: "/graph" });
    await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]").length).toBe(5));
    await restPointer();
    // Where each node lies on the board, whatever the view.
    const placesOf = () =>
      new Map(
        [...document.querySelectorAll<HTMLElement>(".react-flow__node")].map(
          (node) => [node.dataset.id!, node.style.transform] as const,
        ),
      );
    const before = placesOf();
    const clock = () => Number(vi.getMockedSystemTime() ?? 0);
    const orbitWrites: { at: number; orbits: string }[] = [];
    const setItem = Storage.prototype.setItem;
    using _writes = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === LAYOUT_KEY) {
        orbitWrites.push({ at: clock(), orbits: JSON.stringify(JSON.parse(value).orbits) });
      }
      setItem.call(this, key, value);
    });

    const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
    const pointer = await dragTo("l1", () => ({ x: pane.left + 160, y: pane.bottom - 160 }));
    const view = () =>
      document.querySelector<HTMLElement>(".react-flow__viewport")!.style.transform;
    const viewBefore = view();
    {
      using _timers = fakeTimers();
      mockThreads = [...mockThreads, ...burst.map((id) => session(id, `burst-${id}`))];
      await screen.rerender(board());
      await vi.waitFor(() =>
        expect(document.querySelectorAll("[data-graph-card]").length).toBe(13),
      );
      vi.advanceTimersByTime(SETTLE_DELAY_MS * 2);
    }
    // Anything laid out anew would now ease to its new place.
    await settled();
    expectHeldOnTop("l1", pointer);
    expect(view()).toBe(viewBefore);
    const during = placesOf();
    for (const [id, place] of before) {
      if (id !== keyOf("l1")) expect(during.get(id), id).toBe(place);
    }
    expect(orbitWrites).toEqual([]);

    // The release saves the drop; the settle held back runs once, its usual delay after.
    let released = 0;
    {
      using _timers = fakeTimers();
      await commands.pointerUp();
      released = clock();
      await vi.waitFor(() => expect(orbitWrites.length).toBeGreaterThan(0), { interval: 1 });
      vi.advanceTimersByTime(SETTLE_DELAY_MS * 3);
      await vi.waitFor(
        () => expect(new Set(orbitWrites.map((write) => write.orbits)).size).toBe(2),
        { interval: 1 },
      );
      vi.advanceTimersByTime(SETTLE_DELAY_MS * 3);
    }
    await restPointer();
    const [dropped, ...rest] = orbitWrites;
    const settles = rest.filter((write) => write.orbits !== dropped!.orbits);
    expect(new Set(settles.map((write) => write.orbits)).size).toBe(1);
    expect(settles.every((write) => write.at - released >= SETTLE_DELAY_MS)).toBe(true);
  },
  INTERLEAVED_TEST_TIMEOUT_MS,
);

/**
 * The points of the edge between `a` and `b` that fall inside `card`, at least four px in from its
 * edge, in screen pixels.
 */
function edgePointsUnder(a: string, b: string, card: string) {
  const edge = [...document.querySelectorAll<SVGGElement>(".react-flow__edge")].find((element) => {
    const id = element.dataset.id ?? "";
    return id.includes(keyOf(a)) && (id.includes(keyOf(b)) || id.includes("group:"));
  });
  const path = edge?.querySelector("path");
  const rect = nodeOf(card)!.getBoundingClientRect();
  if (!path) return [];
  const matrix = path.getScreenCTM()!;
  const length = path.getTotalLength();
  return Array.from({ length: 120 }, (_, index) => {
    const point = path.getPointAtLength((length * index) / 119);
    return new DOMPoint(point.x, point.y).matrixTransform(matrix);
  }).filter(
    (point) =>
      point.x > rect.left + 4 &&
      point.x < rect.right - 4 &&
      point.y > rect.top + 4 &&
      point.y < rect.bottom - 4,
  );
}

function expectEdgeBeneath(a: string, b: string, card: string, state: string) {
  // Edges take no pointer events, so hit testing would look straight through them; for the check
  // they do, and the topmost thing painted at each point is what answers.
  const reveal = document.createElement("style");
  reveal.textContent =
    ".react-flow__edges svg, .react-flow__edge, .react-flow__edge * { pointer-events: auto !important; }";
  document.head.append(reveal);
  const points = edgePointsUnder(a, b, card);
  expect(points.length, `${state}: the edge crosses ${card}`).toBeGreaterThan(0);
  for (const point of points) {
    expect(
      nodeOf(card)!.contains(document.elementFromPoint(point.x, point.y)),
      `${state}: ${card} covers the edge at ${Math.round(point.x)},${Math.round(point.y)}`,
    ).toBe(true);
  }
  reveal.remove();
}

it("draws every edge beneath the cards it passes, whatever is selected, hovered, running or fanned", async () => {
  localStorage.clear();
  const pin = (x: number, y: number) => ({ x, y });
  localStorage.setItem(
    "t3code:graph-view:layout",
    JSON.stringify({
      pins: {
        [keyOf("h1")]: pin(0, 0),
        [keyOf("c1")]: pin(420, 0),
        [keyOf("x1")]: pin(840, 0),
        [keyOf("h2")]: pin(0, 420),
        [keyOf("c2")]: pin(420, 470),
        "group:trees": pin(840, 420),
        [keyOf("w1")]: pin(420, -96),
        [keyOf("w2")]: pin(420, 96),
        [keyOf("w3")]: pin(420, 374),
        [keyOf("w4")]: pin(420, 566),
      },
      slots: {},
      slotGeometry: "compact",
      viewport: { x: 300, y: 80, zoom: 0.75 },
      hubs: "",
    }),
  );
  localStorage.setItem(
    GROUPS_KEY,
    JSON.stringify({
      groups: { trees: { name: "Trees", colorIndex: 1, named: true } },
      members: Object.fromEntries([
        ...["t1", "t2", "t3"].map((id) => [keyOf(id), { groupId: "trees", manual: true }]),
        ...["h1", "c1", "x1", "h2", "c2", "w1", "w2", "w3", "w4"].map((id) => [
          keyOf(id),
          { groupId: null, manual: true },
        ]),
      ]),
    }),
  );
  const from = (id: string) => ({
    delegatedFrom: { environmentId, threadId: ThreadId.make(id), title: id },
  });
  const quiet = "2026-03-09T09:30:00.000Z";
  const calm = { latestUserMessageAt: quiet, latestUserAuthoredMessageAt: quiet };
  mockThreads = [
    session("h1", "hub-one", calm),
    session("c1", "crossed-one", calm),
    session("x1", "far-one", { ...from("h1"), ...calm }),
    session("h2", "hub-two", calm),
    session("c2", "crossed-two", calm),
    session("t1", "tree-one", { ...from("h2"), ...calm }),
    session("t2", "tree-two", calm),
    session("t3", "tree-three", calm),
    // Walls above and below each crossed card, so no bounded bend can take its edge around it.
    ...["w1", "w2", "w3", "w4"].map((id) => session(id, `wall-${id}`, calm)),
  ];
  await page.viewport(1280, 800);
  await using screen = await render(board(), { router: "/graph" });
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]").length).toBe(12));
  await settled();
  expectEdgeBeneath("h1", "x1", "c1", "at rest");
  expectEdgeBeneath("h2", "t1", "c2", "at rest, stacked end");

  await page.elementLocator(nodeOf("h1")!).click({ modifiers: ["Shift"] });
  await page.elementLocator(nodeOf("x1")!).click({ modifiers: ["Shift"] });
  await settled();
  expectEdgeBeneath("h1", "x1", "c1", "both ends selected");
  await page.elementLocator(nodeOf("c1")!).click({ modifiers: ["Shift"] });
  await settled();
  expectEdgeBeneath("h1", "x1", "c1", "crossed card selected");

  const hub = centreOf(nodeOf("h1")!);
  await commands.pointerMove(hub.x, hub.y);
  await settled();
  expectEdgeBeneath("h1", "x1", "c1", "end hovered");

  mockTurnItems = [
    {
      item: {
        type: "user_message",
        updatedAt: DateTime.makeUnsafe("2026-03-09T09:40:00.000Z"),
        senderThreadId: ThreadId.make("h1"),
      },
    },
  ];
  mockThreads = mockThreads.map((thread) =>
    thread.id === ThreadId.make("x1")
      ? { ...thread, latestUserMessageAt: "2026-03-09T09:40:00.000Z" }
      : thread,
  );
  await screen.rerender(board());
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-graph-message-run]").length).toBeGreaterThan(0),
  );
  expectEdgeBeneath("h1", "x1", "c1", "message running");

  const front = centreOf(nodeOf("t1")!);
  await commands.pointerMove(front.x, front.y);
  await vi.waitFor(() => expect(nodeOf("t2")!.querySelector("[data-graph-card-strip]")).toBeNull());
  await settled();
  await page.elementLocator(nodeOf("t1")!).click({ modifiers: ["Shift"] });
  await settled();
  expectEdgeBeneath("h2", "t1", "c2", "stack fanned, stacked end selected");
});

function within(inner: DOMRect, outer: DOMRect) {
  return (
    inner.left >= outer.left - 1 &&
    inner.right <= outer.right + 1 &&
    inner.top >= outer.top - 1 &&
    inner.bottom <= outer.bottom + 1
  );
}

/** The cards drawn for node `id`: its own card, or the cards a stack shows, never the stack's tab. */
function drawnCardRects(id: string) {
  const element = document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
  if (!element) return [];
  const frame = element.getBoundingClientRect();
  return [...document.querySelectorAll("[data-graph-card]")]
    .map((card) => card.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && within(rect, frame));
}

/** Every edge leaves and reaches the border of a card it joins, within `tolerance` px. */
function expectEdgesAttached(tolerance: number, state: string) {
  const edges = [...document.querySelectorAll<SVGGElement>(".react-flow__edge")];
  expect(edges.length, state).toBeGreaterThan(0);
  for (const edge of edges) {
    const ids = (edge.dataset.id ?? "").split("\u0000");
    const rects = ids.flatMap(drawnCardRects);
    const path = edge.querySelector("path")!;
    const matrix = path.getScreenCTM()!;
    const length = path.getTotalLength();
    for (const at of [0, length]) {
      const local = path.getPointAtLength(at);
      const point = new DOMPoint(local.x, local.y).matrixTransform(matrix);
      const onBorder = rects.some(
        (rect) =>
          point.x >= rect.left - tolerance &&
          point.x <= rect.right + tolerance &&
          point.y >= rect.top - tolerance &&
          point.y <= rect.bottom + tolerance &&
          Math.min(
            Math.abs(point.x - rect.left),
            Math.abs(point.x - rect.right),
            Math.abs(point.y - rect.top),
            Math.abs(point.y - rect.bottom),
          ) <= tolerance,
      );
      expect(
        onBorder,
        `${state}: an end of ${ids.join(" - ")} is on the border of a card it joins`,
      ).toBe(true);
    }
  }
}

it("keeps every edge's ends on the cards they join through Tidy, undo, redo, reorders and relayouts", async () => {
  localStorage.clear();
  // Every link drawn, hub links too, which the default draws only on demand.
  localStorage.setItem("t3code:graph-view:link-visibility", JSON.stringify("all"));
  const topics = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n"];
  const lanes = [...topics.slice(0, 12).map((topic) => `${topic}1`), "a2"];
  const unlinked = ["m1", "m2", "n1", "n2"];
  const shuffled = [...lanes, ...unlinked, "hub"];
  localStorage.setItem(
    "t3code:graph-view:layout",
    JSON.stringify({
      pins: {},
      slots: Object.fromEntries(
        shuffled.map((id, index) => [
          ["a1", "a2"].includes(id)
            ? "group:a"
            : ["m1", "m2"].includes(id)
              ? "group:m"
              : ["n1", "n2"].includes(id)
                ? "group:n"
                : keyOf(id),
          (index * 7) % 23,
        ]),
      ),
      slotGeometry: "compact",
      viewport: { x: 700, y: 420, zoom: 0.3 },
      hubs: "",
    }),
  );
  localStorage.setItem(
    GROUPS_KEY,
    JSON.stringify({
      groups: Object.fromEntries(
        topics.map((topic, index) => [
          topic,
          { name: topic.toUpperCase(), colorIndex: index % 10 },
        ]),
      ),
      members: Object.fromEntries(
        [...lanes, ...unlinked].map((id) => [keyOf(id), { groupId: id[0], manual: true }]),
      ),
    }),
  );
  const fromHub = {
    delegatedFrom: { environmentId, threadId: ThreadId.make("hub"), title: "hub" },
  };
  mockThreads = [
    session("hub", "conductor-1"),
    ...lanes.map((id) => session(id, `lane-${id}`, fromHub)),
    ...unlinked.map((id) => session(id, `quiet-${id}`)),
  ];
  await page.viewport(1400, 900);
  await using screen = await render(board(), { router: "/graph" });
  await vi.waitFor(() => expect(document.querySelectorAll(".react-flow__edge").length).toBe(12));
  await settled();
  expectEdgesAttached(3, "after the hub relayout");
  const keys = async (text: string) => {
    document.querySelector<HTMLElement>("[data-graph-view]")!.focus();
    await userEvent.keyboard(text);
  };
  const midway = async (state: string) => {
    for (let frame = 0; frame < 3; frame++) {
      // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- samples the board mid-move on purpose; no assertion waits for a milestone
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expectEdgesAttached(12, `${state}, mid-move`);
    }
    await settled();
    expectEdgesAttached(3, state);
  };

  await keys("{Shift>}t{/Shift}");
  await midway("after Shift+Tidy");
  const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
  const lane = nodeOf("b1")!;
  const from = centreOf(lane);
  await commands.pointerMove(from.x, from.y);
  await commands.pointerDown();
  await commands.pointerMove(from.x + 60, from.y + 40);
  await commands.pointerMove(pane.left + pane.width - 220, pane.top + 160);
  await commands.pointerUp();
  await settled();
  expectEdgesAttached(3, "after a move");
  await keys("{Control>}z{/Control}");
  await midway("after undo");
  await keys("{Control>}{Shift>}z{/Shift}{/Control}");
  await midway("after redo");
  await keys("t");
  await midway("after Tidy");

  mockThreads = mockThreads.map((thread) =>
    thread.id === ThreadId.make("a2") ? { ...thread, hasPendingUserInput: true } : thread,
  );
  await screen.rerender(board());
  await midway("after a status reorder");

  mockThreads = [...mockThreads, session("hub2", "conductor-2")].map((thread) =>
    ["m1", "n1"].includes(thread.id)
      ? {
          ...thread,
          delegatedFrom: { environmentId, threadId: ThreadId.make("hub2"), title: "hub2" },
        }
      : thread,
  );
  await screen.rerender(board());
  await midway("after a new hub's relayout");
});

/** The front card of stack `groupId` shows its own rows, and every strip behind it shows too. */
function expectStackPaintOrder(groupId: string, state: string, members: readonly string[]) {
  const shown = members.flatMap((id) => {
    const element = nodeOf(id);
    return element ? [element] : [];
  });
  const fronts = shown.filter((element) => !element.querySelector("[data-graph-card-strip]"));
  expect(
    document.querySelector(`[data-id="group:${groupId}"] [data-graph-stack-tab]`)?.textContent,
  ).toMatch(new RegExp(`${members.length}`, "u"));
  if (fronts.length === shown.length && shown.length > 1) {
    for (const element of shown) {
      const centre = centreOf(element);
      expect(element.contains(document.elementFromPoint(centre.x, centre.y)), state).toBe(true);
    }
    return;
  }
  expect(fronts, `${state}: one front card`).toHaveLength(1);
  const front = fronts[0]!;
  const rect = front.getBoundingClientRect();
  for (const share of [0.2, 0.55, 0.85]) {
    const point = { x: rect.left + rect.width * 0.4, y: rect.top + rect.height * share };
    expect(
      front.contains(document.elementFromPoint(point.x, point.y)),
      `${state}: the front card's own row at ${share} of its height`,
    ).toBe(true);
  }
  for (const element of shown) {
    if (element === front) continue;
    const strip = element.querySelector("[data-graph-card-strip]")!.getBoundingClientRect();
    const point = { x: strip.left + strip.width * 0.5, y: strip.top + strip.height / 2 };
    expect(element.contains(document.elementFromPoint(point.x, point.y)), `${state}: a strip`).toBe(
      true,
    );
  }
}

it("paints a reordered stack in its order: the front card on top, each strip above those behind", async () => {
  localStorage.clear();
  const stacks = { two: 2, three: 3, six: 6 } as const;
  const ids = Object.fromEntries(
    Object.entries(stacks).map(([name, count]) => [
      name,
      Array.from({ length: count }, (_, index) => `${name}${index}`),
    ]),
  ) as Record<keyof typeof stacks, string[]>;
  localStorage.setItem(
    GROUPS_KEY,
    JSON.stringify({
      groups: Object.fromEntries(
        Object.keys(stacks).map((name, index) => [
          name,
          { name: name.toUpperCase(), colorIndex: index },
        ]),
      ),
      members: Object.fromEntries(
        Object.entries(ids).flatMap(([name, members]) =>
          members.map((id) => [keyOf(id), { groupId: name, manual: true }]),
        ),
      ),
    }),
  );
  localStorage.setItem(
    "t3code:graph-view:layout",
    JSON.stringify({
      slotGeometry: "compact",
      pins: {},
      slots: {},
      viewport: { x: 640, y: 380, zoom: 0.85 },
    }),
  );
  const idle = { runtime: { ...RUNNING, status: "idle" as const } };
  mockThreads = Object.values(ids)
    .flat()
    .map((id, index) =>
      session(id, `task-${id}`, {
        ...(index % 2 === 0 ? {} : idle),
        latestUserMessageAt: `2026-03-09T09:${String(10 + index).padStart(2, "0")}:00.000Z`,
      }),
    );
  await page.viewport(1400, 900);
  await using screen = await render(board(), { router: "/graph" });
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-graph-stack-tab]").length).toBe(3),
  );
  await restPointer();
  const flip = async (id: string, change: ThreadFixtureOverrides) => {
    mockThreads = mockThreads.map((thread) =>
      thread.id === ThreadId.make(id) ? { ...thread, ...change } : thread,
    );
    await screen.rerender(board());
  };
  const check = (state: string) => {
    for (const [name, members] of Object.entries(ids)) {
      expectStackPaintOrder(name, `${state} (${name})`, members);
    }
  };
  check("at rest");
  for (const [name, members] of Object.entries(ids)) {
    const back = members.at(-1)!;
    // The card at the front is selected, as a click leaves it, before it moves back.
    const selectedFront = members
      .flatMap((id) => (nodeOf(id) ? [nodeOf(id)!] : []))
      .find((element) => !element.querySelector("[data-graph-card-strip]"))!;
    await page.elementLocator(selectedFront).click({ modifiers: ["Shift"] });
    await flip(back, { hasPendingUserInput: true });
    // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- samples the board mid-move on purpose; no assertion waits for a milestone
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const front = nodeOf(back)!;
    const rect = front.getBoundingClientRect();
    expect(
      front.contains(document.elementFromPoint(rect.left + rect.width * 0.4, rect.top + 14)),
      `${name}: the card coming to the front shows its title from the first frame`,
    ).toBe(true);
    await restPointer();
    check(`${name}: back card now needs you`);
    await flip(back, { hasPendingUserInput: false, ...idle });
    await flip(members[0]!, {
      latestRun: {
        runId: "run-1" as never,
        status: "completed",
        assistantMessageId: null,
        requestedAt: "2026-03-09T09:00:00.000Z",
        startedAt: "2026-03-09T09:00:00.000Z",
        completedAt: "2026-03-09T09:01:00.000Z",
      },
      runtime: null,
    });
    await restPointer();
    check(`${name}: two flips in a row`);
  }
  const six = ids.six
    .flatMap((id) => (nodeOf(id) ? [nodeOf(id)!] : []))
    .find((element) => !element.querySelector("[data-graph-card-strip]"))!;
  const centre = centreOf(six);
  await commands.pointerMove(centre.x, centre.y);
  await vi.waitFor(() =>
    expect(nodeOf("six1")!.querySelector("[data-graph-card-strip]")).toBeNull(),
  );
  await flip("six3", { hasPendingApprovals: true });
  await settled();
  expectStackPaintOrder("six", "fanned, after a flip", ids.six);
});
