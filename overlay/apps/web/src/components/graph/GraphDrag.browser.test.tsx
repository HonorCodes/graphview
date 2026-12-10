import "~/index.css";

import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { Profiler } from "react";
import { cdp, commands, page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { makeThreadFixture } from "../../test-fixtures";
import { GraphViewPage } from "./GraphViewPage";

const environmentId = EnvironmentId.make("environment-test");
const counts = vi.hoisted(() => ({
  nodeRenders: new Map<string, number>(),
  layouts: 0,
  zoomLevels: 0,
  commits: 0,
}));

function countCommit() {
  counts.commits++;
}

function countRender(id: string) {
  counts.nodeRenders.set(id, (counts.nodeRenders.get(id) ?? 0) + 1);
}

vi.mock(import("./GraphSessionNode"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    GraphSessionNode: ((props: { id: string }) => {
      countRender(props.id);
      return actual.GraphSessionNode(props as never);
    }) as never,
  };
});
vi.mock(import("./GraphStackNode"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    GraphStackNode: ((props: { id: string }) => {
      countRender(props.id);
      return actual.GraphStackNode(props as never);
    }) as never,
  };
});
vi.mock(import("./GraphView.logic"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    reconcileGraphSlots: ((input: never) => {
      counts.layouts++;
      return actual.reconcileGraphSlots(input);
    }) as never,
  };
});
vi.mock(import("./graphZoom.logic"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    graphZoomLevel: ((zoom: number, previous: never) => {
      counts.zoomLevels++;
      return actual.graphZoomLevel(zoom, previous);
    }) as never,
  };
});

const TOPICS = ["Garden", "Forest", "Audio", "Netcode", "Shader", "Docs", "Login"];
const LOOSE = [
  "Kerning",
  "Billing",
  "Telemetry",
  "Crashpad",
  "Localise",
  "Pathing",
  "Weather",
  "Savegame",
  "Lobby",
  "Mounts",
  "Fishing",
];
const QUIET = { runtime: null, lastVisitedAt: "2026-03-09T09:00:00.000Z" } as const;

function fortySessions() {
  const conductor = { environmentId, threadId: ThreadId.make("conductor"), title: "c" };
  return [
    ...TOPICS.flatMap((topic, topicIndex) =>
      ["north", "south", "east", "west"].map((word, index) =>
        makeThreadFixture({
          ...QUIET,
          id: ThreadId.make(`${topic.toLowerCase()}-${index + 1}`),
          environmentId,
          title: `${topic} ${word}${topicIndex}`,
          ...(index === 0 && topicIndex < 4 ? { delegatedFrom: conductor } : {}),
        }),
      ),
    ),
    ...LOOSE.map((title) =>
      makeThreadFixture({ ...QUIET, id: ThreadId.make(title.toLowerCase()), environmentId, title }),
    ),
    makeThreadFixture({
      ...QUIET,
      id: ThreadId.make("conductor"),
      environmentId,
      title: "conductor-1",
    }),
  ];
}

const mockThreads = fortySessions();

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

const LAYOUT_KEY = "t3code:graph-view:layout";
// Forty cards and a few hundred real pointer moves take a while on a loaded runner.
const GESTURE_TEST_TIMEOUT_MS = 60_000;

function keyOf(id: string) {
  return `environment-test:${id}`;
}

function nodeElement(id: string) {
  return document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`)!;
}

function centreOf(element: Element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** Resolves once the board has stopped changing between two looks at it. */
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
    { interval: 120, timeout: 5000 },
  );
  observer.disconnect();
}

/** Where a mutation happened: a card or stack, an edge, the minimap, or elsewhere. */
function ownerOf(target: Node) {
  const element = target instanceof Element ? target : target.parentElement;
  const node = element?.closest<HTMLElement>(".react-flow__node");
  if (node) return { kind: "node", id: node.dataset.id! } as const;
  const edge = element?.closest<SVGElement>(".react-flow__edge");
  if (edge) return { kind: "edge", id: edge.dataset.id! } as const;
  if (element?.closest(".react-flow__minimap")) return { kind: "minimap", id: "" } as const;
  if (element?.closest(".react-flow__viewport")) return { kind: "viewport", id: "" } as const;
  return { kind: "other", id: "" } as const;
}

interface Gesture {
  readonly mutatedNodes: ReadonlyMap<string, readonly string[]>;
  readonly mutatedEdges: readonly string[];
  readonly viewportChildChanges: number;
  readonly replacedNodes: readonly string[];
  readonly renderedNodes: ReadonlySet<string>;
  readonly layoutsBeforeRelease: number;
  readonly zoomLevelsBeforeRelease: number;
  readonly writesBeforeRelease: readonly string[];
  readonly writesAfterRelease: readonly string[];
  readonly frames: {
    readonly p50: number;
    readonly p90: number;
    readonly p99: number;
    readonly max: number;
  };
}

/** Holds the primary button from `from` along `path`, recording everything the board changes. */
async function measureGesture(
  from: { x: number; y: number },
  path: readonly { x: number; y: number }[],
  options: {
    readonly press?: boolean;
    readonly onStep?: () => void;
    /** Storage writes the release makes, waited for before the gesture's record closes. */
    readonly releaseWrites?: number;
  } = {},
): Promise<Gesture> {
  const press = options.press ?? true;
  // Hovering the start point fans a stack; that settles before the gesture is measured.
  await commands.pointerMove(from.x, from.y);
  await settled();
  const instances = new Map(
    [...document.querySelectorAll<HTMLElement>(".react-flow__node")].map(
      (node) => [node.dataset.id!, node] as const,
    ),
  );
  const mutatedNodes = new Map<string, string[]>();
  const mutatedEdges = new Set<string>();
  let viewportChildChanges = 0;
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const owner = ownerOf(record.target);
      if (owner.kind === "node") {
        const target = record.target instanceof Element ? record.target : null;
        const name = record.attributeName ?? "";
        const cue = [...record.addedNodes, ...record.removedNodes].some(
          (changed) => changed instanceof Element && changed.hasAttribute("data-graph-next"),
        );
        const change =
          record.type === "attributes"
            ? `${name}: ${record.oldValue ?? ""} => ${target?.getAttribute(name) ?? ""}`
            : cue
              ? NEXT_CUE
              : record.type;
        mutatedNodes.set(owner.id, [...(mutatedNodes.get(owner.id) ?? []), change]);
      } else if (owner.kind === "edge") {
        mutatedEdges.add(owner.id);
      } else if (owner.kind === "viewport" && record.type === "childList") {
        for (const changed of [...record.addedNodes, ...record.removedNodes]) {
          const edge =
            changed instanceof Element
              ? (changed.closest<SVGElement>(".react-flow__edge") ??
                changed.querySelector<SVGElement>(".react-flow__edge"))
              : null;
          if (edge?.dataset.id) mutatedEdges.add(edge.dataset.id);
          else viewportChildChanges++;
        }
      }
    }
  });
  observer.observe(document.querySelector(".react-flow")!, {
    attributes: true,
    attributeOldValue: true,
    childList: true,
    subtree: true,
    characterData: true,
  });
  const writes: string[] = [];
  const realSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key: string, value: string) {
    writes.push(key);
    realSetItem.call(this, key, value);
  };
  const frames: number[] = [];
  let measuring = true;
  let last: number | null = null;
  const tick = (now: number) => {
    if (last !== null) frames.push(now - last);
    last = now;
    // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- samples frame times for the report; no assertion waits on a frame
    if (measuring) requestAnimationFrame(tick);
  };

  counts.nodeRenders.clear();
  counts.layouts = 0;
  counts.zoomLevels = 0;
  if (press) await commands.pointerDown();
  // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- samples frame times for the report; no assertion waits on a frame
  requestAnimationFrame(tick);
  for (const point of path) {
    await commands.pointerMove(point.x, point.y);
    options.onStep?.();
  }
  const layoutsBeforeRelease = counts.layouts;
  const zoomLevelsBeforeRelease = counts.zoomLevels;
  const writesBeforeRelease = [...writes];
  measuring = false;
  if (press) await commands.pointerUp();
  await settled();
  await vi.waitFor(() =>
    expect(writes.length - writesBeforeRelease.length).toBeGreaterThanOrEqual(
      options.releaseWrites ?? 0,
    ),
  );
  observer.disconnect();
  Storage.prototype.setItem = realSetItem;

  const sorted = frames.toSorted((a, b) => a - b);
  const percentile = (p: number) =>
    Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]! * 10) / 10;
  return {
    mutatedNodes,
    mutatedEdges: [...mutatedEdges],
    viewportChildChanges,
    replacedNodes: [...instances]
      .filter(([id, node]) => nodeElement(id) !== node)
      .map(([id]) => id),
    renderedNodes: new Set(counts.nodeRenders.keys()),
    layoutsBeforeRelease,
    zoomLevelsBeforeRelease,
    writesBeforeRelease,
    writesAfterRelease: writes.slice(writesBeforeRelease.length),
    frames: {
      p50: percentile(0.5),
      p90: percentile(0.9),
      p99: percentile(0.99),
      max: percentile(1),
    },
  };
}

/** A loop out from `from` and back, kept clear of the pane's edges so the board never auto-pans. */
function loopFrom(from: { x: number; y: number }, steps = 32) {
  const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
  const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
  return Array.from({ length: steps }, (_, index) => {
    const turn = ((index + 1) / steps) * Math.PI * 2;
    return {
      x: clamp(from.x - 240 + Math.cos(turn) * 240, pane.left + 120, pane.right - 120),
      y: clamp(from.y + Math.sin(turn) * 180, pane.top + 120, pane.bottom - 120),
    };
  });
}

/** A loose card far enough inside the pane that a loop from it comes back to where it began. */
function looseCardInsidePane() {
  const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
  return LOOSE.map((title) => keyOf(title.toLowerCase())).find((key) => {
    const centre = centreOf(nodeElement(key));
    return (
      centre.x >= pane.left + 120 &&
      centre.x <= pane.right - 120 &&
      centre.y >= pane.top + 120 &&
      centre.y <= pane.bottom - 120
    );
  })!;
}

/** The faint outline on the card Tab would pick, which a pan moves once the view rests. */
const NEXT_CUE = "next-cue";

function onlyNextCue(changes: readonly string[]) {
  return changes.every((change) => change === NEXT_CUE);
}

/** Only class changes that switch a drop target's ring on or off. */
function onlyDropTargetRing(changes: readonly string[]) {
  return changes.every((change) => change.startsWith("class:") && change.includes("ring-primary"));
}

function expectStill(gesture: Gesture, moved: readonly string[]) {
  const movedSet = new Set(moved);
  const otherNodeChanges = [...gesture.mutatedNodes].filter(
    ([id, changes]) => !movedSet.has(id) && !onlyDropTargetRing(changes) && !onlyNextCue(changes),
  );
  const cued = new Set(
    [...gesture.mutatedNodes].filter(([, changes]) => onlyNextCue(changes)).map(([id]) => id),
  );
  expect(otherNodeChanges).toEqual([]);
  expect(gesture.replacedNodes).toEqual([]);
  expect(gesture.viewportChildChanges).toBe(0);
  expect(
    gesture.mutatedEdges.filter((edge) => !edge.split("\u0000").some((end) => movedSet.has(end))),
  ).toEqual([]);
  const dropTargets = new Set(
    [...gesture.mutatedNodes]
      .filter(([, changes]) => onlyDropTargetRing(changes))
      .map(([id]) => id),
  );
  expect(
    [...gesture.renderedNodes].filter(
      (id) => !movedSet.has(id) && !dropTargets.has(id) && !cued.has(id),
    ),
  ).toEqual([]);
  expect(gesture.layoutsBeforeRelease).toBe(0);
  expect(gesture.zoomLevelsBeforeRelease).toBe(0);
  expect(gesture.writesBeforeRelease).toEqual([]);
}

async function renderFortySessionBoard() {
  localStorage.clear();
  localStorage.setItem(
    LAYOUT_KEY,
    JSON.stringify({
      slotGeometry: "compact",
      pins: {},
      slots: {},
      viewport: { x: 640, y: 400, zoom: 0.6 },
    }),
  );
  await page.viewport(1280, 800);
  const screen = await render(
    <AppAtomRegistryProvider>
      <Profiler id="graph-board" onRender={countCommit}>
        <GraphViewPage />
      </Profiler>
    </AppAtomRegistryProvider>,
    { router: "/graph" },
  );
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(40));
  await vi.waitFor(() =>
    expect(
      [...document.querySelectorAll<HTMLElement>(".react-flow__node")].filter(
        (node) => getComputedStyle(node).visibility === "hidden",
      ),
    ).toEqual([]),
  );
  // The first layout settles: hubs placed, groups recorded, the viewport stored.
  await vi.waitFor(() =>
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!)).toHaveProperty("hubs"),
  );
  await settled();
  return screen;
}

/** A point on the pane clear of every card, stack and panel. */
function emptyPanePoint() {
  const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
  const taken = [...document.querySelectorAll(".react-flow__node, .react-flow__panel")].map(
    (element) => element.getBoundingClientRect(),
  );
  for (let y = pane.bottom - 40; y > pane.top + 40; y -= 20) {
    for (let x = pane.left + 40; x < pane.right - 40; x += 20) {
      if (
        taken.every(
          (rect) =>
            x < rect.left - 20 || x > rect.right + 20 || y < rect.top - 20 || y > rect.bottom + 20,
        )
      ) {
        return { x, y };
      }
    }
  }
  throw new Error("No empty point on the pane");
}

it(
  "drags a loose card across the board with nothing else on the board changing",
  async () => {
    expect(mockThreads).toHaveLength(40);
    await using _screen = await renderFortySessionBoard();
    const dragged = looseCardInsidePane();
    const from = centreOf(nodeElement(dragged));
    const gesture = await measureGesture(from, loopFrom(from), { releaseWrites: 1 });
    expectStill(gesture, [dragged]);
    expect(gesture.mutatedNodes.get(dragged)?.some((change) => change.startsWith("style:"))).toBe(
      true,
    );
    expect(gesture.writesAfterRelease).toEqual([LAYOUT_KEY]);
    const stored = JSON.parse(localStorage.getItem(LAYOUT_KEY)!) as {
      pins: Record<string, unknown>;
    };
    expect(Object.keys(stored.pins)).toEqual([dragged]);
  },
  GESTURE_TEST_TIMEOUT_MS,
);

it(
  "drags a stack by its front card and then by its tab, moving only the stack",
  async () => {
    /** The Audio stack's tab, node id and members, on a freshly rendered board. */
    const audioStack = () => {
      const tab = [...document.querySelectorAll<HTMLElement>("[data-graph-stack-tab]")].find(
        (element) => element.textContent?.startsWith("Audio"),
      )!;
      const stack = tab.closest<HTMLElement>(".react-flow__node")!.dataset.id!;
      const groups = JSON.parse(localStorage.getItem("t3code:graph-view:groups")!) as {
        members: Record<string, { groupId: string | null }>;
      };
      const members = Object.entries(groups.members)
        .filter(([, member]) => `group:${member.groupId}` === stack)
        .map(([key]) => key);
      expect(members.toSorted()).toEqual(["audio-1", "audio-2", "audio-3", "audio-4"].map(keyOf));
      return { tab, stack, members };
    };

    // Each drag pins the stack and re-settles the orbits a moment later, so each gets its own board.
    {
      await using _screen = await renderFortySessionBoard();
      const { stack, members } = audioStack();
      const front = members.find(
        (key) => nodeElement(key).querySelector("[data-graph-card-strip]") === null,
      )!;
      const frontFrom = centreOf(nodeElement(front));
      const frontGesture = await measureGesture(frontFrom, loopFrom(frontFrom), {
        releaseWrites: 1,
      });
      expectStill(frontGesture, [stack, ...members]);
      expect(
        frontGesture.mutatedNodes.get(stack)?.some((change) => change.startsWith("style:")),
      ).toBe(true);
      expect(frontGesture.writesAfterRelease).toEqual([LAYOUT_KEY]);
      const stored = JSON.parse(localStorage.getItem(LAYOUT_KEY)!) as {
        pins: Record<string, unknown>;
      };
      expect(Object.keys(stored.pins)).toEqual([stack]);
    }

    await using _screen = await renderFortySessionBoard();
    const { tab, stack, members } = audioStack();
    const tabCentre = centreOf(tab);
    expect(tab.contains(document.elementFromPoint(tabCentre.x, tabCentre.y))).toBe(true);
    const stackGesture = await measureGesture(tabCentre, loopFrom(tabCentre), {
      releaseWrites: 1,
    });
    expectStill(stackGesture, [stack, ...members]);
    expect(stackGesture.writesAfterRelease).toEqual([LAYOUT_KEY]);
  },
  GESTURE_TEST_TIMEOUT_MS,
);

it(
  "pans with the hand and rubber-bands a selection without redrawing other cards",
  async () => {
    await using screen = await renderFortySessionBoard();
    const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
    const viewport = document.querySelector<HTMLElement>(".react-flow__viewport")!;

    await screen.getByRole("button", { name: "Hand: drag on the board pans (H)" }).click();
    const before = viewport.style.transform;
    const panFrom = emptyPanePoint();
    const pan = await measureGesture(
      panFrom,
      Array.from({ length: 40 }, (_, index) => ({
        x: panFrom.x + ((index + 1) / 40) * 500,
        y: panFrom.y - Math.sin(((index + 1) / 40) * Math.PI) * 200,
      })),
      { releaseWrites: 1 },
    );
    expectStill(pan, []);
    expect([...pan.mutatedNodes.values()].every(onlyNextCue)).toBe(true);
    expect(viewport.style.transform).not.toBe(before);
    expect(pan.writesAfterRelease).toEqual([LAYOUT_KEY]);

    await screen.getByRole("button", { name: "Pointer: drag on the board selects (V)" }).click();
    const first = [...document.querySelectorAll<HTMLElement>(".react-flow__node")]
      .map((node) => node.getBoundingClientRect())
      .filter(
        (rect) =>
          rect.left > pane.left + 300 &&
          rect.top > pane.top + 100 &&
          rect.right < pane.right - 40 &&
          rect.bottom < pane.bottom - 40,
      )
      .toSorted((a, b) => a.top - b.top || a.left - b.left)[0]!;
    // Cards sit a narrow gap apart and links cross the board, so the band starts at the first
    // point above-left of a card that is on neither.
    const bandFrom = [-40, -30, -20, -10, 0, 20]
      .flatMap((dy) =>
        [-30, -20, -10, 10, 30].map((dx) => ({ x: first.left + dx, y: first.top + dy })),
      )
      .find(
        (point) =>
          !document
            .elementFromPoint(point.x, point.y)
            ?.closest(".react-flow__node, .react-flow__edge"),
      )!;
    const band = await measureGesture(
      bandFrom,
      Array.from({ length: 30 }, (_, index) => ({
        x: bandFrom.x + ((index + 1) / 30) * Math.min(520, pane.right - 10 - bandFrom.x),
        y: bandFrom.y + ((index + 1) / 30) * Math.min(300, pane.bottom - 10 - bandFrom.y),
      })),
    );
    expect(band.mutatedNodes.size).toBeGreaterThan(1);
    expect(band.replacedNodes).toEqual([]);
    expect(band.layoutsBeforeRelease).toBe(0);
    expect(band.writesBeforeRelease).toEqual([]);
    await vi.waitFor(() =>
      expect(document.querySelector("[data-graph-selection-hint]")?.textContent).toMatch(
        /selected/,
      ),
    );
  },
  GESTURE_TEST_TIMEOUT_MS,
);

it(
  "hovers across cards, stacks, tabs and edges changing only what the pointer is on",
  async () => {
    await using _screen = await renderFortySessionBoard();
    const groups = JSON.parse(localStorage.getItem("t3code:graph-view:groups")!) as {
      members: Record<string, { groupId: string | null }>;
    };
    const unitOf = (id: string) => {
      const groupId = id.startsWith("group:")
        ? id.slice("group:".length)
        : groups.members[id]?.groupId;
      const stack = groupId ? `group:${groupId}` : null;
      const members = Object.entries(groups.members)
        .filter(([, member]) => member.groupId !== null && member.groupId === groupId)
        .map(([key]) => key);
      return stack !== null && document.querySelector(`[data-id="${CSS.escape(stack)}"]`)
        ? [stack, ...members]
        : [id];
    };
    const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
    const path = Array.from({ length: 90 }, (_, index) => {
      const row = Math.floor(index / 30);
      const along = (index % 30) / 29;
      return {
        x: pane.left + 80 + (row % 2 === 0 ? along : 1 - along) * (pane.width - 160),
        y: pane.top + pane.height * (0.3 + row * 0.2) + Math.sin(along * Math.PI * 4) * 40,
      };
    });
    const under = new Set<string>();
    const sweep = await measureGesture(path[0]!, path, {
      press: false,
      onStep: () => {
        const node = [...document.querySelectorAll(":hover")].findLast((element) =>
          element.matches(".react-flow__node"),
        );
        if (node instanceof HTMLElement) for (const id of unitOf(node.dataset.id!)) under.add(id);
      },
    });
    expect(under.size).toBeGreaterThan(3);
    expect([...under].some((id) => id.startsWith("group:"))).toBe(true);
    expectStill(sweep, [...under]);
    expect(sweep.writesAfterRelease).toEqual([]);
  },
  GESTURE_TEST_TIMEOUT_MS,
);

it(
  "keeps a stack open while the pointer moves card to card across the gaps, and closes it after",
  async () => {
    await using _screen = await renderFortySessionBoard();
    const members = ["audio-1", "audio-2", "audio-3", "audio-4"].map(keyOf);
    const strips = () =>
      members.filter((key) => nodeElement(key).querySelector("[data-graph-card-strip]") !== null);
    const instances = members.map(nodeElement);
    expect(strips().length).toBe(3);

    const front = centreOf(nodeElement(members[0]!));
    await commands.pointerMove(front.x, front.y, 4);
    await vi.waitFor(() => expect(strips()).toEqual([]));
    await settled();
    const fannedCentres = members.map((key) => centreOf(nodeElement(key)));
    for (const [index, centre] of fannedCentres.entries()) {
      const from = index === 0 ? front : fannedCentres[index - 1]!;
      for (let step = 1; step <= 8; step++) {
        await commands.pointerMove(from.x, from.y + ((centre.y - from.y) * step) / 8);
        expect(strips()).toEqual([]);
      }
    }
    for (let step = 0; step < 4; step++) {
      await commands.pointerMove(fannedCentres[3]!.x, fannedCentres[3]!.y - step * 2);
      expect(strips()).toEqual([]);
    }
    expect(members.map(nodeElement)).toEqual(instances);

    const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
    await commands.pointerMove(pane.left + 4, pane.bottom - 4, 4);
    await vi.waitFor(() => expect(strips().length).toBe(3));
    expect(members.map(nodeElement)).toEqual(instances);
  },
  GESTURE_TEST_TIMEOUT_MS,
);

/** Redraws of the controls on cards a pan's pointer crosses, which belong to those cards. */
const CARD_CONTROL_REDRAWS = 3;
/** What one rest of the view commits: the saved viewport, the rest mark and the Tab cue's move. */
const REST_COMMITS = 3;
/** Cards one rest redraws: the one the Tab cue leaves and the one it lands on. */
const REST_CARD_REDRAWS = 2;

/** How many times the view came to rest inside a gesture's window, each a pair of mark changes. */
function restsWithin(move: ViewMove) {
  const marks = move.underWay.mutations.filter((change) =>
    change.startsWith("other:attributes:data-graph-moving:"),
  );
  return Math.ceil(marks.length / 2);
}
const RESTING_CHANGES =
  /^(other:attributes:data-graph-(moving|link-focus):|node:childList::|other:attributes:(name|type):INPUT)/;

interface ViewMove {
  readonly frames: number;
  readonly commits: number;
  /** Commits and changes between the gesture's second step and its last, when it is under way. */
  readonly underWay: {
    readonly commits: number;
    readonly mutations: readonly string[];
    readonly nodeRenders: number;
  };
  readonly mutations: Readonly<Record<string, number>>;
  readonly perFrameMs: { readonly style: number; readonly layout: number; readonly script: number };
  readonly styleRecalcs: number;
  readonly frameMs: { readonly p50: number; readonly p90: number; readonly p99: number };
}

/** Moves the view with `move`, recording every commit, mutation and frame until it rests. */
async function measureViewMove(
  move: (underWay: { readonly begin: () => void; readonly end: () => void }) => Promise<void>,
): Promise<ViewMove> {
  await settled();
  const viewport = document.querySelector<HTMLElement>(".react-flow__viewport")!;
  const mutations: Record<string, number> = {};
  let window: { commits: number; mutations: string[] } | null = null;
  let windowStart = 0;
  let windowEnd: { commits: number; mutations: string[]; nodeRenders: number } | null = null;
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.target === viewport && record.attributeName === "style") continue;
      const element =
        record.target instanceof Element ? record.target : record.target.parentElement;
      const where =
        element?.closest("[data-graph-offscreen]") !== null && element !== null
          ? "offscreen"
          : ownerOf(record.target).kind;
      const name = `${where}:${record.type}:${record.attributeName ?? ""}:${element?.tagName ?? ""}.${element?.getAttribute("class")?.split(" ")[0] ?? ""}`;
      mutations[name] = (mutations[name] ?? 0) + 1;
      window?.mutations.push(name);
    }
  });
  observer.observe(document.body, {
    attributes: true,
    childList: true,
    subtree: true,
    characterData: true,
  });
  await cdp().send("Performance.enable", { timeDomain: "threadTicks" });
  const metrics = async () => {
    const { metrics } = (await cdp().send("Performance.getMetrics")) as {
      metrics: { name: string; value: number }[];
    };
    return new Map(metrics.map((metric) => [metric.name, metric.value]));
  };
  const before = await metrics();
  const frames: number[] = [];
  let measuring = true;
  let last: number | null = null;
  const tick = (now: number) => {
    if (last !== null) frames.push(now - last);
    last = now;
    // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- samples frame times for the report; no assertion waits on a frame
    if (measuring) requestAnimationFrame(tick);
  };
  counts.commits = 0;
  counts.nodeRenders.clear();
  // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- samples frame times for the report; no assertion waits on a frame
  requestAnimationFrame(tick);
  await move({
    begin: () => {
      counts.nodeRenders.clear();
      windowStart = counts.commits;
      window = { commits: 0, mutations: [] };
    },
    end: () => {
      observer.takeRecords();
      if (window) {
        windowEnd = {
          ...window,
          commits: counts.commits - windowStart,
          nodeRenders: counts.nodeRenders.size,
        };
      }
      window = null;
    },
  });
  measuring = false;
  const after = await metrics();
  const commits = counts.commits;
  observer.disconnect();
  const delta = (name: string) => (after.get(name) ?? 0) - (before.get(name) ?? 0);
  const perFrame = (name: string) =>
    Math.round((delta(name) * 1000 * 100) / Math.max(frames.length, 1)) / 100;
  const sorted = frames.toSorted((a, b) => a - b);
  const percentile = (p: number) =>
    Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]! * 10) / 10;
  return {
    frames: frames.length,
    commits,
    underWay: windowEnd ?? { commits: -1, mutations: ["never under way"], nodeRenders: -1 },
    mutations,
    perFrameMs: {
      style: perFrame("RecalcStyleDuration"),
      layout: perFrame("LayoutDuration"),
      script: perFrame("ScriptDuration"),
    },
    styleRecalcs: delta("RecalcStyleCount"),
    frameMs: { p50: percentile(0.5), p90: percentile(0.9), p99: percentile(0.99) },
  };
}

it(
  "pans by drag, wheel and keys and zooms by wheel changing only the view",
  async () => {
    await using screen = await renderFortySessionBoard();
    const viewport = document.querySelector<HTMLElement>(".react-flow__viewport")!;
    const pane = document.querySelector(".react-flow__pane")!.getBoundingClientRect();
    const centre = { x: pane.left + pane.width / 2, y: pane.top + pane.height / 2 };
    const wheel = (deltaX: number, deltaY: number) =>
      cdp().send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: centre.x,
        y: centre.y,
        deltaX,
        deltaY,
      });
    const results: Record<string, ViewMove> = {};

    await screen.getByRole("button", { name: "Hand: drag on the board pans (H)" }).click();
    const from = emptyPanePoint();
    results.drag = await measureViewMove(async (underWay) => {
      await commands.pointerMove(from.x, from.y);
      await commands.pointerDown();
      for (let step = 1; step <= 40; step++) {
        if (step === 3) underWay.begin();
        await commands.pointerMove(from.x + step * 8, from.y - Math.sin(step / 12) * 120);
      }
      underWay.end();
      await commands.pointerUp();
    });
    results.wheelPan = await measureViewMove(async (underWay) => {
      for (let step = 0; step < 40; step++) {
        if (step === 3) underWay.begin();
        await wheel(6.5, 4.5);
      }
      underWay.end();
    });
    const restingTransform = viewport.style.transform;
    document.querySelector<HTMLElement>("[data-graph-view]")!.focus();
    let keyFrames = 0;
    const keyObserver = new MutationObserver(() => keyFrames++);
    keyObserver.observe(viewport, { attributes: true, attributeFilter: ["style"] });
    results.keys = await measureViewMove(async (underWay) => {
      await userEvent.keyboard("{d>}");
      await vi.waitFor(() => expect(keyFrames).toBeGreaterThan(3));
      underWay.begin();
      await vi.waitFor(() => expect(keyFrames).toBeGreaterThan(40), { timeout: 5000 });
      underWay.end();
      await userEvent.keyboard("{/d}");
      await vi.waitFor(() => {
        const seen = keyFrames;
        expect(viewport.style.transform).not.toBe(restingTransform);
        return seen;
      });
    });
    keyObserver.disconnect();
    results.wheelZoom = await measureViewMove(async (underWay) => {
      for (let step = 0; step < 12; step++) {
        if (step === 2) underWay.begin();
        await wheel(0, step < 6 ? -60 : 60);
      }
      underWay.end();
    });
    for (const pan of [results.drag!, results.wheelPan!, results.keys!]) {
      // A slow runner can leave a pause long enough for the view to rest mid-gesture, which
      // marks the rest, looks again under the pointer and moves the Tab cue; nothing else changes.
      expect(pan.underWay.mutations.filter((change) => !RESTING_CHANGES.test(change))).toEqual([]);
      // A card the pointer crosses may redraw its own controls, and each rest does its own work;
      // nothing redraws once per frame.
      const rests = restsWithin(pan);
      expect(pan.underWay.commits).toBeLessThanOrEqual(CARD_CONTROL_REDRAWS + rests * REST_COMMITS);
      expect(pan.underWay.nodeRenders).toBeLessThanOrEqual(rests * REST_CARD_REDRAWS);
    }
    expect(viewport.style.transform).not.toBe(restingTransform);
    expect(
      results.wheelZoom!.underWay.mutations.filter(
        (change) =>
          !change.startsWith("other:characterData::SPAN") && !RESTING_CHANGES.test(change),
      ),
    ).toEqual([]);
    expect(results.wheelZoom!.mutations).toHaveProperty(["other:characterData::SPAN.tabular-nums"]);
    await vi.waitFor(() => expect(document.querySelector("[data-graph-moving]")).toBeNull());
  },
  GESTURE_TEST_TIMEOUT_MS,
);

it(
  "changes no hover while the view moves under a resting pointer, and looks again once it rests",
  async () => {
    await using _screen = await renderFortySessionBoard();
    const board = document.querySelector<HTMLElement>("[data-graph-view]")!;
    const at = centreOf(nodeElement(keyOf("telemetry")));
    await commands.pointerMove(at.x, at.y);
    await vi.waitFor(() => expect(board.hasAttribute("data-graph-link-focus")).toBe(true));
    const move = await measureViewMove(async (underWay) => {
      for (let step = 0; step < 10; step++) {
        if (step === 1) underWay.begin();
        await cdp().send("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          x: at.x,
          y: at.y,
          deltaX: 45,
          deltaY: 0,
        });
        // The browser looks again at what is under a still pointer as the cards slide past it.
        await cdp().send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
      }
      underWay.end();
    });
    // Hover may change only where the view came to rest, which a slow runner can make mid-gesture.
    expect(
      move.underWay.mutations.filter((change) => change.includes("data-graph-link-focus")).length,
    ).toBeLessThanOrEqual(restsWithin(move));
    await vi.waitFor(() => expect(document.querySelector("[data-graph-moving]")).toBeNull());
    const under = document.elementFromPoint(at.x, at.y)?.closest(".react-flow__node") ?? null;
    expect(under?.getAttribute("data-id")).not.toBe(keyOf("telemetry"));
    await vi.waitFor(() =>
      expect(board.hasAttribute("data-graph-link-focus")).toBe(under !== null),
    );
  },
  GESTURE_TEST_TIMEOUT_MS,
);
