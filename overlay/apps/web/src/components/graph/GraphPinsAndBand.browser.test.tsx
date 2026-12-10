import "~/index.css";

import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { cdp, commands, page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { makeThreadFixture } from "../../test-fixtures";
import { graphHubSignature } from "./GraphView.logic";
import { GraphViewPage } from "./GraphViewPage";

const environmentId = EnvironmentId.make("environment-test");

function session(id: string) {
  return makeThreadFixture({
    id: ThreadId.make(id),
    environmentId,
    title: `task-${id}`,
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

const shown: { threads: ReturnType<typeof session>[] } = { threads: [] };

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useQuietThreadShells: () => shown.threads,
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
const EDGES_KEY = "t3code:graph-view:edges";
// Each test scripts several bands, key presses and layouts with real pointer moves.
const GESTURE_TEST_TIMEOUT_MS = 60_000;
const keyOf = (id: string) => `environment-test:${id}`;
const nodeOf = (key: string) =>
  document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(key)}"]`)!;
const cardOf = (key: string) =>
  document.querySelector<HTMLElement>(`[data-graph-card="${CSS.escape(key)}"]`)!;
const selectedIds = () =>
  [...document.querySelectorAll<HTMLElement>(".react-flow__node.selected")]
    .map((node) => node.dataset.id ?? "")
    .toSorted();
const tidyStatus = () => document.querySelector("[data-graph-tidy-status]")?.textContent ?? null;

interface StoredLayout {
  pins: Record<string, { x: number; y: number; pinned?: boolean }>;
}
const storedLayout = () => JSON.parse(localStorage.getItem(LAYOUT_KEY)!) as StoredLayout;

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

function focusBoard() {
  document.querySelector<HTMLElement>("[data-graph-view]")!.focus();
}

async function renderBoard(input: {
  readonly ids: readonly string[];
  readonly layout: unknown;
  readonly groups?: Readonly<Record<string, readonly string[]>>;
  readonly edges?: readonly (readonly [string, string])[];
}) {
  shown.threads = input.ids.map(session);
  localStorage.clear();
  localStorage.setItem("t3code:graph-view:auto-group", "false");
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(input.layout));
  const groupOf = (id: string) =>
    Object.entries(input.groups ?? {}).find(([, members]) => members.includes(id))?.[0] ?? null;
  localStorage.setItem(
    GROUPS_KEY,
    JSON.stringify({
      groups: Object.fromEntries(
        Object.keys(input.groups ?? {}).map((id, index) => [
          id,
          { name: id, colorIndex: index, named: true },
        ]),
      ),
      members: Object.fromEntries(
        input.ids.map((id) => [keyOf(id), { groupId: groupOf(id), manual: true }]),
      ),
    }),
  );
  localStorage.setItem(
    EDGES_KEY,
    JSON.stringify((input.edges ?? []).map(([a, b]) => [keyOf(a), keyOf(b)])),
  );
  await page.viewport(1280, 800);
  const screen = await render(
    <AppAtomRegistryProvider>
      <GraphViewPage />
    </AppAtomRegistryProvider>,
    { router: "/graph" },
  );
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-graph-card]").length).toBe(input.ids.length),
  );
  const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
  await commands.pointerMove(pane.left + 4, pane.bottom - 4);
  await settled();
  return screen;
}

const onPane = (point: { x: number; y: number }) =>
  document.elementFromPoint(point.x, point.y)?.classList.contains("react-flow__pane") === true;

/** Draws a rubber band from `from` to `to` in twelve steps, with Shift held when `add` is set. */
async function band(from: { x: number; y: number }, to: { x: number; y: number }, add = false) {
  expect(onPane(from)).toBe(true);
  if (add) await userEvent.keyboard("{Shift>}");
  await commands.pointerMove(from.x, from.y);
  await commands.pointerDown();
  for (let step = 1; step <= 12; step++) {
    await commands.pointerMove(
      from.x + ((to.x - from.x) * step) / 12,
      from.y + ((to.y - from.y) * step) / 12,
    );
  }
  await commands.pointerUp();
  if (add) await userEvent.keyboard("{/Shift}");
}

/** A point on the empty board just outside `rect`, below it and `dx` in from its left edge. */
function below(rect: DOMRect, dx: number) {
  for (let dy = 6; dy < 80; dy += 4) {
    const point = { x: rect.left + dx, y: rect.bottom + dy };
    if (onPane(point)) return point;
  }
  const probe = document.elementFromPoint(rect.left + dx, rect.bottom + 10);
  throw new Error(
    `no empty board below the card: ${probe?.tagName}.${probe?.getAttribute("class")} ${JSON.stringify(rect)}`,
  );
}

const TREES = ["t1", "t2", "t3"];
const LOOSE = ["l1", "l2", "l3"];

/** The band corners that clip the facing bottom corners of two loose cards in a row. */
function cornersOf(a: DOMRect, b: DOMRect) {
  const [left, right] = a.left < b.left ? [a, b] : [b, a];
  const from = below(left, left.width - 24);
  return { from, to: { x: right.left + 24, y: Math.min(left.bottom, right.bottom) - 18 } };
}

/** The band that reaches only into the visible strip of the last card of the stack. */
function stripBand() {
  const last = cardOf(keyOf("t3")).getBoundingClientRect();
  const middle = cardOf(keyOf("t2")).getBoundingClientRect();
  expect(last.bottom - middle.bottom).toBeGreaterThan(6);
  const from = below(last, 60);
  return { from, to: { x: last.left + 90, y: last.bottom - 3 } };
}

async function selectionGestures() {
  const l1 = cardOf(keyOf("l1")).getBoundingClientRect();
  const l2 = cardOf(keyOf("l2")).getBoundingClientRect();
  const corners = cornersOf(l1, l2);
  await band(corners.from, corners.to);
  await vi.waitFor(() => expect(selectedIds()).toEqual([keyOf("l1"), keyOf("l2")].toSorted()));
  const strip = stripBand();
  await band(strip.from, strip.to);
  await vi.waitFor(() => expect(selectedIds()).toEqual([keyOf("t3")]));
  await band(corners.from, corners.to, true);
  await vi.waitFor(() =>
    expect(selectedIds()).toEqual([keyOf("l1"), keyOf("l2"), keyOf("t3")].toSorted()),
  );
}

it(
  "selects every card a band touches as drawn, strips alone, the same after a zoom and a Tidy",
  async () => {
    await using _screen = await renderBoard({
      ids: [...TREES, ...LOOSE],
      groups: { trees: TREES },
      layout: {
        pins: {},
        slots: { [keyOf("l1")]: 0, [keyOf("l2")]: 1, "group:trees": 2, [keyOf("l3")]: 3 },
        slotGeometry: "compact",
        viewport: { x: 640, y: 300, zoom: 0.8 },
      },
    });
    await selectionGestures();

    const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
    const viewport = document.querySelector<HTMLElement>(".react-flow__viewport")!;
    const before = viewport.style.transform;
    await cdp().send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: pane.left + pane.width / 2,
      y: pane.bottom - 60,
      deltaX: 0,
      deltaY: 120,
    });
    await vi.waitFor(() => expect(viewport.style.transform).not.toBe(before));
    await settled();
    await selectionGestures();

    focusBoard();
    await userEvent.keyboard("t");
    await settled();
    await selectionGestures();
  },
  GESTURE_TEST_TIMEOUT_MS,
);

it(
  "pins a placed card with P so Tidy keeps it, Shift+T moves it, and undo puts it back",
  async () => {
    await using _screen = await renderBoard({
      ids: LOOSE,
      layout: {
        pins: {},
        slots: { [keyOf("l1")]: 0, [keyOf("l2")]: 5, [keyOf("l3")]: 8 },
        slotGeometry: "compact",
        viewport: { x: 640, y: 300, zoom: 0.8 },
      },
    });
    const key = keyOf("l1");
    const l1 = cardOf(key).getBoundingClientRect();
    await band(below(l1, 20), { x: l1.left + 40, y: l1.bottom - 10 });
    await vi.waitFor(() => expect(selectedIds()).toEqual([key]));
    focusBoard();
    for (let press = 0; press < 3; press++) {
      await userEvent.keyboard("{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}");
    }
    await vi.waitFor(() => expect(storedLayout().pins[key]?.pinned).toBeUndefined());
    expect(nodeOf(key).querySelector("[data-graph-pin-marker]")).toBeNull();
    await userEvent.keyboard("p");
    await vi.waitFor(() => expect(storedLayout().pins[key]?.pinned).toBe(true));
    await vi.waitFor(() =>
      expect(nodeOf(key).querySelector("[data-graph-pin-marker]")).not.toBeNull(),
    );
    await settled();
    const pinnedAt = nodeOf(key).style.transform;

    await userEvent.keyboard("t");
    await vi.waitFor(() => expect(tidyStatus()).toMatch(/kept 1 pinned/));
    await settled();
    expect(nodeOf(key).style.transform).toBe(pinnedAt);

    await userEvent.keyboard("{Shift>}t{/Shift}");
    await vi.waitFor(() => expect(nodeOf(key).style.transform).not.toBe(pinnedAt));
    expect(tidyStatus()).toMatch(/^Tidied \d+$/);
    expect(storedLayout().pins).toEqual({});
    await settled();

    await userEvent.keyboard("{Control>}z{/Control}");
    await vi.waitFor(() => expect(storedLayout().pins[key]?.pinned).toBe(true));
    await settled();
    expect(nodeOf(key).style.transform).toBe(pinnedAt);
    expect(nodeOf(key).querySelector("[data-graph-pin-marker]")).not.toBeNull();
  },
  GESTURE_TEST_TIMEOUT_MS,
);

it(
  "tidies a board whose old drag pins kept every hub off its orbit, and reports it",
  async () => {
    const hubs = ["h1", "h2", "h3"];
    const ids = [...hubs, "a1", "a2", "a3", "b1", "b2", "c1", "c2", "u1"];
    const oldPins = ["a1", "a2", "b1", "c1", "h2", "u1"];
    const pins = Object.fromEntries(
      oldPins.map((id, index) => [keyOf(id), { x: 2600 + index * 320, y: -1400 }]),
    );
    await using _screen = await renderBoard({
      ids,
      edges: [
        ["h1", "a1"],
        ["h1", "a2"],
        ["h1", "a3"],
        ["h2", "b1"],
        ["h2", "b2"],
        ["h3", "c1"],
        ["h3", "c2"],
      ],
      layout: {
        pins,
        slots: {},
        viewport: { x: 400, y: 300, zoom: 0.3 },
        slotGeometry: "compact",
        hubLayout: "orbit",
        hubs: graphHubSignature(hubs.map(keyOf)),
      },
    });
    expect(storedLayout().pins).toEqual(pins);
    const before = new Map(oldPins.map((id) => [id, nodeOf(keyOf(id)).style.transform]));
    expect(document.querySelectorAll("[data-graph-pin-marker]")).toHaveLength(0);

    focusBoard();
    await userEvent.keyboard("t");
    await vi.waitFor(() => expect(storedLayout().pins).toEqual({}));
    await vi.waitFor(() => expect(tidyStatus()).toMatch(/^Tidied \d+$/));
    expect(Number(tidyStatus()!.match(/\d+/)![0])).toBeGreaterThanOrEqual(oldPins.length);
    await settled();
    for (const [id, transform] of before) {
      expect(nodeOf(keyOf(id)).style.transform).not.toBe(transform);
    }

    await userEvent.keyboard("{Control>}z{/Control}");
    await vi.waitFor(() => expect(storedLayout().pins).toEqual(pins));
  },
  GESTURE_TEST_TIMEOUT_MS,
);
