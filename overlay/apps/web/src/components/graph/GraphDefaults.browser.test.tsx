import "~/index.css";

import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The first transform of ChatView takes seconds; importing it here keeps that out of the test.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { fakeTimers, render } from "../../../test/render";

// The socket is the only fake layer.
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

const LAYOUT_KEY = "t3code:graph-view:layout";
const LANES = 5;
/** The board's clock while a test reads how long ago messages crossed. */
const MESSAGE_CLOCK = Date.UTC(2026, 11, 9, 12);

/**
 * A conductor and `lanes` lanes it messaged, five by default, loose, with no layout or link
 * preference saved, and `unlinked` sessions linked to nothing after them.
 */
async function renderHubBoard(
  savedLayout?: (keys: readonly string[]) => unknown,
  messageAges: readonly (number | null)[] = [],
  hubLayoutChoice?: "grid" | "orbit" | "lattice",
  lanes = LANES,
  unlinked = 0,
) {
  const threads = [
    "conductor",
    ...Array.from({ length: lanes }, (_, i) => `lane-${i}`),
    ...Array.from({ length: unlinked }, (_, i) => `unlinked-${i}`),
  ].map((name) => threadWithHistory(name, 1));
  const keys = threads.map((thread) => `${ENVIRONMENT_ID}:${thread.id}`);
  let environment = installFakeEnvironment(threads, { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  localStorage.clear();
  localStorage.setItem("t3code:graph-view:auto-group", "false");
  if (hubLayoutChoice !== undefined) {
    localStorage.setItem("t3code:graph-view:hub-layout", JSON.stringify(hubLayoutChoice));
  }
  localStorage.setItem(
    "t3code:graph-view:edges",
    JSON.stringify(
      keys.slice(1, 1 + lanes).map((lane, index) => {
        const age = messageAges[index] ?? null;
        return age === null ? [keys[0], lane] : [keys[0], lane, MESSAGE_CLOCK - age];
      }),
    ),
  );
  if (savedLayout) localStorage.setItem(LAYOUT_KEY, JSON.stringify(savedLayout(keys)));
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/graph"] }));
  await router.load();
  const app = await render(<AppRoot router={router} />, { router: false });
  await vi.waitFor(
    () => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(keys.length),
    { timeout: 10_000 },
  );
  await settled();
  return {
    keys,
    /**
     * Serves only the first `count` threads and those linked to nothing from now on, as if the
     * other lanes had been archived.
     */
    keepThreads: (count: number) => {
      environment = installFakeEnvironment(
        [...threads.slice(0, count), ...threads.slice(1 + lanes)],
        { acceptCommands: true },
      );
    },
    node: (key: string) =>
      document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(key)}"]`)!,
    [Symbol.asyncDispose]: async () => {
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
    },
  };
}

/** Waits until no card moves any more: the board's opening layout has eased in. */
async function settled() {
  let last = "";
  await vi.waitFor(
    () => {
      const now = [...document.querySelectorAll<HTMLElement>(".react-flow__node")]
        .map((node) => node.style.transform)
        .join("|");
      const same = now === last;
      last = now;
      expect(same).toBe(true);
    },
    { interval: 400, timeout: 6000 },
  );
}

function cardRects() {
  return [...document.querySelectorAll("[data-graph-card]")].map((card) =>
    card.getBoundingClientRect(),
  );
}

/** Where each drawn link starts and ends, on the screen. */
function linkEnds() {
  return [...document.querySelectorAll<SVGPathElement>('[data-graph-link="quiet"]')].flatMap(
    (path) => {
      const matrix = path.getScreenCTM()!;
      return [0, path.getTotalLength()].map((length) =>
        new DOMPoint(
          path.getPointAtLength(length).x,
          path.getPointAtLength(length).y,
        ).matrixTransform(matrix),
      );
    },
  );
}

const quietLinks = () => [
  ...document.querySelectorAll<SVGPathElement>('[data-graph-link="quiet"]'),
];
const restOf = (line: Element) =>
  Number.parseFloat(getComputedStyle(line).getPropertyValue("--graph-link-rest"));

function expectLinksEndOnCards() {
  for (const end of linkEnds()) {
    expect(
      cardRects().some(
        (rect) =>
          end.x >= rect.left - 2 &&
          end.x <= rect.right + 2 &&
          end.y >= rect.top - 2 &&
          end.y <= rect.bottom + 2,
      ),
    ).toBe(true);
  }
}

it("draws every link at rest, lights only a hovered lane's, and all of the hovered hub's", async () => {
  await using board = await renderHubBoard();
  await vi.waitFor(() =>
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!)).toMatchObject({
      hubLayout: "orbit",
      slotGeometry: "compact",
    }),
  );
  await settled();
  expect(quietLinks()).toHaveLength(LANES);
  expect(quietLinks().map(restOf)).toEqual(Array.from({ length: LANES }, () => 0.5));
  expect(document.querySelectorAll("[data-graph-link-lit]")).toHaveLength(0);
  const lane = board.keys[2]!;
  // The faint Tab cue gives way to the hovered card; its card may drop the cue, nothing more.
  const cued = document
    .querySelector("[data-graph-next]")
    ?.closest<HTMLElement>(".react-flow__node")?.dataset.id;
  const mutated = new Set<string>();
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      const id = target?.closest<HTMLElement>(".react-flow__node")?.dataset.id;
      if (id) mutated.add(id);
    }
  });
  observer.observe(document.querySelector(".react-flow__nodes")!, {
    subtree: true,
    attributes: true,
    childList: true,
    characterData: true,
  });
  await userEvent.hover(board.node(lane));
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-graph-link-lit]")).toHaveLength(1),
  );
  observer.disconnect();
  expect([...mutated].filter((id) => id !== lane && id !== cued)).toEqual([]);
  expect(quietLinks().map(restOf).toSorted()).toEqual([0.5, 0.5, 0.5, 0.5, 1]);

  await userEvent.hover(board.node(board.keys[0]!));
  await vi.waitFor(() =>
    expect(document.querySelectorAll("[data-graph-link-lit]")).toHaveLength(LANES),
  );
  expect(quietLinks().map(restOf)).toEqual(Array.from({ length: LANES }, () => 1));
  expectLinksEndOnCards();
});

it("brightens a hub link a message crossed recently, and rests one whose fade has ended", async () => {
  vi.setSystemTime(MESSAGE_CLOCK);
  using _clock = { [Symbol.dispose]: () => vi.useRealTimers() };
  await using _board = await renderHubBoard(undefined, [45_000, 100_000, null, null, null]);
  await vi.waitFor(() => expect(quietLinks()).toHaveLength(LANES));
  const rests = quietLinks().map(restOf).toSorted();
  expect(rests.slice(0, 4)).toEqual([0.5, 0.5, 0.5, 0.5]);
  // Forty-five seconds on, the second step: 0.5 plus 0.55 of the way from it to full.
  expect(rests[4]).toBeCloseTo(0.775, 6);
});

it("cycles link visibility with L: auto, on demand, none, and auto again", async () => {
  await using _board = await renderHubBoard();
  const shown = () =>
    document
      .querySelector("[data-graph-link-visibility]")!
      .getAttribute("data-graph-link-visibility");
  expect(shown()).toBe("auto");
  await vi.waitFor(() => expect(quietLinks()).toHaveLength(LANES));
  document.querySelector<HTMLElement>("[data-graph-view]")!.focus();
  const seen: (string | null)[] = [];
  const drawn: number[] = [];
  for (let press = 0; press < 3; press++) {
    await userEvent.keyboard("l");
    seen.push(shown());
    await vi.waitFor(() => expect(quietLinks().length).toBe(press === 2 ? LANES : 0));
    drawn.push(quietLinks().length);
  }
  expect(seen).toEqual(["demand", "none", "auto"]);
  expect(drawn).toEqual([0, 0, LANES]);
});

it("tidies into an orbit whose cards keep apart and whose spokes end on their cards", async () => {
  await using _board = await renderHubBoard();
  await page
    .getByRole("button", { name: "Tidy (T); Shift-click also unpins pinned cards" })
    .click();
  await settled();
  const rects = cardRects();
  for (const [index, a] of rects.entries()) {
    for (const b of rects.slice(index + 1)) {
      const apart =
        a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      expect(apart).toBe(true);
    }
  }
  expect(quietLinks()).toHaveLength(LANES);
  expectLinksEndOnCards();
});

/** The distinct values in `values`, to a pixel, in order. */
function levels(values: readonly number[]) {
  return [...new Set(values.map((value) => Math.round(value)))].toSorted((a, b) => a - b);
}

function viewportZoom() {
  const viewport = document.querySelector<HTMLElement>(".react-flow__viewport")!;
  return new DOMMatrix(getComputedStyle(viewport).transform).a;
}

/** A board on the grid: the hub and its lanes in slots 0 to 5 of the lattice. */
function gridBoard(keys: readonly string[]) {
  return {
    slotGeometry: "lattice",
    pins: {},
    slots: Object.fromEntries(keys.map((key, slot) => [key, slot])),
    viewport: { x: 700, y: 450, zoom: 0.5 },
    hubs: keys[0],
    hubLayout: "grid",
  };
}

it("discards a board saved without a known slot geometry and lays it out in an orbit", async () => {
  await using board = await renderHubBoard((keys) => ({
    ...gridBoard(keys),
    slotGeometry: undefined,
    geometry: 2,
  }));
  await vi.waitFor(() =>
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!)).toMatchObject({
      slotGeometry: "compact",
      hubLayout: "orbit",
    }),
  );
  expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!)).not.toHaveProperty("geometry");
  await settled();
  const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY)!) as {
    orbits: Record<string, { hub: string; shape: string }>;
  };
  expect(Object.keys(saved.orbits)).toHaveLength(LANES);
  for (const slot of Object.values(saved.orbits)) {
    expect(slot.hub).toBe(board.keys[0]);
    expect(slot.shape).toBe(`${LANES}:0`);
  }
});

it("lays a board saved on the grid out on the lattice once Lattice is chosen", async () => {
  await using board = await renderHubBoard(gridBoard, [], "lattice");
  await vi.waitFor(() =>
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!)).toMatchObject({
      slotGeometry: "lattice",
      hubLayout: "lattice",
    }),
  );
  await vi.waitFor(() =>
    expect(Object.keys(JSON.parse(localStorage.getItem(LAYOUT_KEY)!).orbits ?? {})).toHaveLength(
      board.keys.length,
    ),
  );
  await settled();
  const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY)!) as {
    orbits: Record<string, { shape: string }>;
  };
  expect(Object.keys(saved.orbits)).toHaveLength(board.keys.length);
  for (const slot of Object.values(saved.orbits)) expect(slot.shape).toMatch(/^lattice:/);
  // A hub and five single cards: columns a stack and a gap apart, rows a card and a gap apart.
  const zoom = viewportZoom();
  const lefts = levels(cardRects().map((rect) => rect.left));
  const tops = levels(cardRects().map((rect) => rect.top));
  expect(lefts.length * tops.length).toBeGreaterThanOrEqual(board.keys.length);
  expect(lefts.length * tops.length).toBeLessThan(
    board.keys.length + Math.min(lefts.length, tops.length),
  );
  for (const [index, left] of lefts.slice(1).entries()) {
    expect(Math.abs(left - lefts[index]! - 342 * zoom)).toBeLessThanOrEqual(1);
  }
  for (const [index, top] of tops.slice(1).entries()) {
    expect(Math.abs(top - tops[index]! - 162 * zoom)).toBeLessThanOrEqual(1);
  }
});

/** How long the board waits after lanes stop leaving before it settles their orbit. */
const ORBIT_SETTLE_DELAY_MS = 2000;

it("holds thirteen lanes still as seven leave, then re-packs the six round the hub once", async () => {
  const unlinked = 2;
  await using board = await renderHubBoard(undefined, [], undefined, 13, unlinked);
  await vi.waitFor(() =>
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!)).toMatchObject({
      slotGeometry: "compact",
    }),
  );
  await settled();
  const transforms = () =>
    new Map(
      [...document.querySelectorAll<HTMLElement>(".react-flow__node")].map(
        (node) => [node.dataset.id!, node.style.transform] as const,
      ),
    );
  const before = transforms();
  const orbitWrites: string[] = [];
  const setItem = Storage.prototype.setItem;
  using _writes = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    if (key === LAYOUT_KEY) orbitWrites.push(JSON.stringify(JSON.parse(value).orbits));
    setItem.call(this, key, value);
  });
  using _timers = fakeTimers();
  const clock = () => Number(vi.getMockedSystemTime());
  let lastLeft = 0;
  for (let threads = 13; threads >= 7; threads--) {
    lastLeft = clock();
    board.keepThreads(threads);
    await vi.waitFor(() =>
      expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(threads + unlinked),
    );
    for (const [id, transform] of transforms()) expect(transform).toBe(before.get(id));
  }
  vi.advanceTimersByTime(ORBIT_SETTLE_DELAY_MS - (clock() - lastLeft) - 1);
  for (const [id, transform] of transforms()) expect(transform).toBe(before.get(id));
  const shapes = (orbits: string) =>
    new Set(
      Object.values(JSON.parse(orbits) as Record<string, { shape: string }>).map(
        (slot) => slot.shape,
      ),
    );
  expect(orbitWrites.filter((orbits) => shapes(orbits).has("6:0"))).toEqual([]);
  vi.advanceTimersByTime(2 + ORBIT_SETTLE_DELAY_MS * 3);
  vi.useRealTimers();
  await settled();
  const repacks = new Set(orbitWrites.filter((orbits) => shapes(orbits).has("6:0")));
  expect(repacks.size).toBe(1);
  expect(shapes([...repacks][0]!)).toEqual(new Set(["6:0"]));

  const rects = cardRects();
  for (const [index, a] of rects.entries()) {
    for (const b of rects.slice(index + 1)) {
      const apart =
        a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      expect(apart).toBe(true);
    }
  }
  expect(quietLinks()).toHaveLength(6);
  expectLinksEndOnCards();
  const middle = (rect: DOMRect) => ({
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  });
  const hub = middle(
    board.node(board.keys[0]!).querySelector("[data-graph-card]")!.getBoundingClientRect(),
  );
  const lanes = board.keys
    .slice(1, 7)
    .map((key) =>
      middle(board.node(key).querySelector("[data-graph-card]")!.getBoundingClientRect()),
    );
  const offset = Math.hypot(
    lanes.reduce((sum, lane) => sum + lane.x, 0) / lanes.length - hub.x,
    lanes.reduce((sum, lane) => sum + lane.y, 0) / lanes.length - hub.y,
  );
  expect(offset / viewportZoom()).toBeLessThanOrEqual(60);

  const nodeRects = new Map(
    [...document.querySelectorAll<HTMLElement>(".react-flow__node")].map(
      (node) => [node.dataset.id!, node.getBoundingClientRect()] as const,
    ),
  );
  for (const key of board.keys.slice(-unlinked)) {
    const own = nodeRects.get(key)!;
    const gaps = [...nodeRects]
      .filter(([id]) => id !== key)
      .map(([, rect]) =>
        Math.hypot(
          Math.max(0, rect.left - own.right, own.left - rect.right),
          Math.max(0, rect.top - own.bottom, own.top - rect.bottom),
        ),
      );
    expect(Math.min(...gaps) / viewportZoom()).toBeLessThanOrEqual(80);
    expect(Math.min(...gaps) / viewportZoom()).toBeGreaterThanOrEqual(30);
  }
});
