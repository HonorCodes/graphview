import "~/index.css";

import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { cdp, commands, page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { makeThreadFixture } from "../../test-fixtures";
import { GraphViewPage } from "./GraphViewPage";

const environmentId = EnvironmentId.make("environment-test");

function session(id: string, title: string) {
  return makeThreadFixture({
    id: ThreadId.make(id),
    environmentId,
    title,
    runtime: {
      providerName: "Codex",
      providerInstanceId: ProviderInstanceId.make("codex"),
      activeRunId: null,
      lastError: null,
      updatedAt: "2026-03-09T10:00:00.000Z",
      status: "idle",
    },
    lastVisitedAt: "2026-03-09T09:00:00.000Z",
  });
}

const TREES = ["t1", "t2", "t3"];
const LOOSE = ["l1", "l2"];
const mockThreads = [
  ...TREES.map((id, index) => session(id, `tree-task-${index}`)),
  ...LOOSE.map((id, index) => session(id, `loose-task-${index}`)),
];

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useQuietThreadShells: () => mockThreads,
  useDelegatedUnderParent: () => new Set<string>(),
  useServerConfigs: (() => new Map([[environmentId, {}]])) as never,
  useProject: () => null,
  readThreadTurnItems: (() => []) as never,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentsWithScope: (() => new Set()) as never,
  readPreparedConnection: (() => ({})) as never,
}));
vi.mock(import("./graphHistoryRead"), () => ({
  readGraphThreadHistory: (async () => null) as never,
}));

const GROUPS_KEY = "t3code:graph-view:groups";
const LAYOUT_KEY = "t3code:graph-view:layout";
// Each test scripts several drags, menus and key presses with real pointer moves.
const GESTURE_TEST_TIMEOUT_MS = 60_000;
const keyOf = (id: string) => `environment-test:${id}`;
const nodeOf = (key: string) =>
  document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(key)}"]`)!;
const stackNode = () => nodeOf("group:trees");
const menus = () => document.querySelectorAll('[role="menu"]');
const windowOf = (title: string) => page.getByRole("dialog", { name: title });

function centreOf(element: Element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function topLeftOf(element: Element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left, y: rect.top };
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

function groupOfKey(key: string) {
  const stored = JSON.parse(localStorage.getItem(GROUPS_KEY)!) as {
    members: Record<string, { groupId: string | null }>;
  };
  return stored.members[key]?.groupId ?? null;
}

/** The stack's members, front card first, as it paints them. */
function treeOrder() {
  return TREES.map(keyOf)
    .filter((key) => groupOfKey(key) === "trees")
    .toSorted((a, b) => Number(nodeOf(b).style.zIndex) - Number(nodeOf(a).style.zIndex));
}

function frontOfTrees() {
  const fronts = treeOrder().filter(
    (key) => nodeOf(key).querySelector("[data-graph-card-strip]") === null,
  );
  expect(fronts).toHaveLength(1);
  return fronts[0]!;
}

function pins() {
  const stored = JSON.parse(localStorage.getItem(LAYOUT_KEY)!) as {
    pins: Record<string, unknown>;
  };
  return Object.keys(stored.pins);
}

/** The pointer leaves the board alone and the stack, closed once its delay has passed, rests. */
async function restPointer() {
  const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
  await commands.pointerMove(pane.left + 4, pane.bottom - 4);
  await vi.waitFor(() =>
    expect(
      treeOrder().filter((key) => nodeOf(key).querySelector("[data-graph-card-strip]") === null),
    ).toHaveLength(1),
  );
  await settled();
}

function focusBoard() {
  document.querySelector<HTMLElement>("[data-graph-view]")!.focus();
}

async function drag(from: { x: number; y: number }, by: { x: number; y: number }) {
  await commands.pointerMove(from.x, from.y);
  await commands.pointerDown();
  for (let step = 1; step <= 12; step++) {
    await commands.pointerMove(from.x + (by.x * step) / 12, from.y + (by.y * step) / 12);
  }
  await commands.pointerUp();
}

async function renderBoard() {
  localStorage.clear();
  localStorage.setItem(
    LAYOUT_KEY,
    JSON.stringify({
      slotGeometry: "lattice",
      pins: {},
      slots: {},
      viewport: { x: 500, y: 320, zoom: 0.8 },
    }),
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
  const screen = await render(
    <AppAtomRegistryProvider>
      <GraphViewPage />
    </AppAtomRegistryProvider>,
    { router: "/graph" },
  );
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]").length).toBe(5));
  await restPointer();
  return screen;
}

it(
  "drags a stack by its front card, pulls out the card behind it and opens the front on a click",
  async () => {
    await using _screen = await renderBoard();
    const order = treeOrder();
    expect(order).toHaveLength(3);
    const front = frontOfTrees();
    expect(front).toBe(order[0]);
    const before = new Map([stackNode(), ...order.map(nodeOf)].map((n) => [n, topLeftOf(n)]));

    // The drag begins once the pointer passes the click threshold, on the first of 12 steps.
    await drag(centreOf(nodeOf(front)), { x: 240, y: 120 });
    await restPointer();
    const moved = [...before].map(([element, at]) => {
      const now = topLeftOf(element);
      return { x: Math.round(now.x - at.x), y: Math.round(now.y - at.y) };
    });
    expect(moved).toEqual(moved.map(() => ({ x: 220, y: 110 })));
    expect(treeOrder()).toEqual(order);
    expect(frontOfTrees()).toBe(front);
    expect(pins()).toEqual(["group:trees"]);

    focusBoard();
    await userEvent.keyboard("{Control>}z{/Control}");
    await restPointer();
    for (const [element, at] of before) {
      expect(topLeftOf(element)).toEqual(at);
    }
    expect(pins()).toEqual([]);

    // Hovering the front card fans the stack, so the card behind it shows whole.
    await commands.pointerMove(centreOf(nodeOf(front)).x, centreOf(nodeOf(front)).y);
    await settled();
    const second = order[1]!;
    await drag(centreOf(nodeOf(second)), { x: -260, y: 0 });
    await vi.waitFor(() => expect(groupOfKey(second)).toBeNull());
    await restPointer();
    expect(treeOrder()).toEqual([order[0], order[2]]);
    expect(frontOfTrees()).toBe(front);

    // A selected front card carries its stack along with the rest of the selection.
    const l1 = keyOf(LOOSE[0]!);
    await page.elementLocator(nodeOf(l1)).click({ modifiers: ["Shift"] });
    await page.elementLocator(nodeOf(front)).click({ modifiers: ["Shift"] });
    await restPointer();
    const selection = [stackNode(), nodeOf(l1), nodeOf(order[2]!)];
    const selectionBefore = selection.map(topLeftOf);
    await drag(centreOf(nodeOf(front)), { x: 0, y: 120 });
    await restPointer();
    expect(
      selection.map((element, index) => ({
        x: Math.round(topLeftOf(element).x - selectionBefore[index]!.x),
        y: Math.round(topLeftOf(element).y - selectionBefore[index]!.y),
      })),
    ).toEqual(selection.map(() => ({ x: 0, y: 110 })));
    expect(treeOrder()).toEqual([order[0], order[2]]);

    const title = mockThreads.find((thread) => keyOf(thread.id) === front)!.title;
    await page.elementLocator(nodeOf(front)).click();
    await expect.element(windowOf(title)).toBeVisible();
  },
  GESTURE_TEST_TIMEOUT_MS,
);

it(
  "groups with G, ungroups with U and ungroups from a stacked card's menu",
  async () => {
    await using _screen = await renderBoard();
    const [l1, l2] = LOOSE.map(keyOf) as [string, string];
    await page.elementLocator(nodeOf(l1)).click({ modifiers: ["Shift"] });
    focusBoard();
    await userEvent.keyboard("g");
    await settled();
    expect(groupOfKey(l1)).toBeNull();

    await page.elementLocator(nodeOf(l2)).click({ modifiers: ["Shift"] });
    focusBoard();
    await userEvent.keyboard("g");
    await vi.waitFor(() => expect(groupOfKey(l1)).not.toBeNull());
    expect(groupOfKey(l2)).toBe(groupOfKey(l1));
    expect(groupOfKey(l1)).not.toBe("trees");
    focusBoard();
    await userEvent.keyboard("{Escape}");
    await restPointer();

    const order = treeOrder();
    await page.elementLocator(nodeOf(order[0]!)).click({ modifiers: ["Shift"] });
    focusBoard();
    await userEvent.keyboard("u");
    await vi.waitFor(() => expect(groupOfKey(order[0]!)).toBeNull());
    await restPointer();
    expect(treeOrder()).toEqual(order.slice(1));
    expect(frontOfTrees()).toBe(order[1]);

    focusBoard();
    await userEvent.keyboard("{Control>}z{/Control}");
    await vi.waitFor(() => expect(groupOfKey(order[0]!)).toBe("trees"));
    await restPointer();
    expect(treeOrder()).toEqual(order);

    await page.elementLocator(nodeOf(order[0]!)).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Ungroup", exact: true }).click();
    await vi.waitFor(() => expect(groupOfKey(order[0]!)).toBeNull());
    await restPointer();
    expect(treeOrder()).toEqual(order.slice(1));
    expect(frontOfTrees()).toBe(order[1]);
    expect(menus()).toHaveLength(0);
  },
  GESTURE_TEST_TIMEOUT_MS,
);

it(
  "closes the board's menu on a choice, Escape, a click or right-click elsewhere and a wheel zoom",
  async () => {
    await using _screen = await renderBoard();
    const [l1, l2] = LOOSE.map(keyOf) as [string, string];
    const openMenuOn = async (key: string) => {
      await page.elementLocator(nodeOf(key)).click({ button: "right" });
      await vi.waitFor(() => expect(menus()).toHaveLength(1));
    };

    await openMenuOn(l1);
    await page.getByRole("menuitem", { name: "Pin position" }).click();
    await vi.waitFor(() => expect(menus()).toHaveLength(0));
    expect(pins()).toContain(l1);

    await openMenuOn(frontOfTrees());
    await page.getByRole("menuitem", { name: "Change colour" }).click();
    await vi.waitFor(() => expect(menus()).toHaveLength(2));
    await page.getByRole("menuitemradio").first().click();
    await vi.waitFor(() => expect(menus()).toHaveLength(0));

    await openMenuOn(l1);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(menus()).toHaveLength(0));
    expect(nodeOf(l1).contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("e");
    const l1Title = mockThreads.find((thread) => keyOf(thread.id) === l1)!.title;
    await expect.element(windowOf(l1Title)).toBeVisible();
    await windowOf(l1Title).getByRole("button", { name: "Close window" }).click();
    await expect.element(windowOf(l1Title)).not.toBeInTheDocument();

    await openMenuOn(l1);
    const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
    await page.elementLocator(document.querySelector(".react-flow__pane")!).click({
      position: { x: 8, y: pane.height - 8 },
    });
    await vi.waitFor(() => expect(menus()).toHaveLength(0));

    await openMenuOn(l1);
    await page.elementLocator(nodeOf(l2)).click({ button: "right" });
    await vi.waitFor(() => expect(menus()).toHaveLength(1));
    expect(page.getByRole("menuitem", { name: "Pin position" }).elements()).toHaveLength(1);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(menus()).toHaveLength(0));

    await openMenuOn(l1);
    const viewport = document.querySelector<HTMLElement>(".react-flow__viewport")!;
    const zoomBefore = viewport.style.transform;
    await cdp().send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: pane.left + 40,
      y: pane.top + pane.height / 2,
      deltaX: 0,
      deltaY: -120,
    });
    await vi.waitFor(() => expect(viewport.style.transform).not.toBe(zoomBefore));
    await vi.waitFor(() => expect(menus()).toHaveLength(0));
    await settled();

    const l2Title = mockThreads.find((thread) => keyOf(thread.id) === l2)!.title;
    await page.elementLocator(nodeOf(l2)).click();
    await expect.element(windowOf(l2Title)).toBeVisible();
  },
  GESTURE_TEST_TIMEOUT_MS,
);
