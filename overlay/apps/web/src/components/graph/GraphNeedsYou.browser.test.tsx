import "~/index.css";

import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { makeThreadFixture } from "../../test-fixtures";
import { playGraphNeedsYouChime } from "./graphChime";
import { GraphNeedsYouWatcher } from "./GraphNeedsYouWatcher";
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
const IDS = ["s1", "s2", "s3", "s4", "s5", "s6"];

function session(id: string, waiting = false) {
  return makeThreadFixture({
    id: ThreadId.make(id),
    environmentId,
    title: `lane-${id}`,
    runtime: { ...RUNNING },
    lastVisitedAt: "2026-03-09T09:00:00.000Z",
    ...(waiting ? { hasPendingUserInput: true } : {}),
  });
}

let mockThreads = IDS.map((id) => session(id));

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
vi.mock(import("./graphChime"), () => ({ playGraphNeedsYouChime: vi.fn() }));

const keyOf = (id: string) => `environment-test:${id}`;
const nodeOf = (id: string) =>
  document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(keyOf(id))}"]`);

function board() {
  return (
    <AppAtomRegistryProvider>
      <GraphNeedsYouWatcher shownThreadKey={null} />
      <GraphViewPage />
    </AppAtomRegistryProvider>
  );
}

function looseCards() {
  localStorage.setItem(
    "t3code:graph-view:groups",
    JSON.stringify({
      groups: {},
      members: Object.fromEntries(IDS.map((id) => [keyOf(id), { groupId: null, manual: true }])),
    }),
  );
}

function waitingNow(ids: readonly string[]) {
  mockThreads = IDS.map((id) => session(id, ids.includes(id)));
}

it("marks a session that starts to wait, rings once, and chimes once for a burst", async () => {
  localStorage.clear();
  looseCards();
  waitingNow([]);
  await page.viewport(1280, 800);
  await using screen = await render(board(), { router: "/graph" });
  await vi.waitFor(() => expect(nodeOf("s6")).not.toBeNull());

  waitingNow(["s1"]);
  await screen.rerender(board());
  await vi.waitFor(() => {
    const card = nodeOf("s1")!.querySelector("[data-graph-card]")!;
    expect(card.getAttribute("data-graph-needs-you")).toBe("input");
    expect(nodeOf("s1")!.querySelector("[data-graph-needs-you-badge]")?.textContent).toBe(
      "Needs input",
    );
    expect(nodeOf("s1")!.querySelectorAll("[data-graph-ping]")).toHaveLength(1);
  });
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-ping]")).toHaveLength(0));
  expect(
    nodeOf("s2")!.querySelector("[data-graph-card]")!.hasAttribute("data-graph-needs-you"),
  ).toBe(false);

  waitingNow(["s1", "s2"]);
  await screen.rerender(board());
  waitingNow(["s1", "s2", "s3"]);
  await screen.rerender(board());
  await vi.waitFor(() =>
    expect(nodeOf("s3")!.querySelector("[data-graph-needs-you-badge]")).not.toBeNull(),
  );
  expect(vi.mocked(playGraphNeedsYouChime)).toHaveBeenCalledTimes(1);
});

it("points to a waiting card out of view from the board's edge, and goes there on a click", async () => {
  localStorage.clear();
  localStorage.setItem(
    "t3code:graph-view:layout",
    JSON.stringify({
      slotGeometry: "compact",
      pins: {},
      slots: {},
      viewport: { x: -6000, y: 200, zoom: 1 },
    }),
  );
  looseCards();
  waitingNow(["s2"]);
  await page.viewport(1280, 800);
  await using _screen = await render(board(), { router: "/graph" });
  const chip = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(
      `[data-graph-offscreen-chip="${CSS.escape(keyOf("s2"))}"]`,
    );
    expect(found).not.toBeNull();
    return found!;
  });
  expect(chip.textContent).toContain("lane-s2");
  const area = document.querySelector(".react-flow")!.getBoundingClientRect();
  expect(chip.getBoundingClientRect().left - area.left).toBeLessThan(40);
  chip.click();
  await vi.waitFor(() => {
    const card = nodeOf("s2")!.getBoundingClientRect();
    expect(card.left).toBeGreaterThanOrEqual(area.left);
    expect(card.right).toBeLessThanOrEqual(area.right);
    expect(card.top).toBeGreaterThanOrEqual(area.top);
    expect(card.bottom).toBeLessThanOrEqual(area.bottom);
    expect(nodeOf("s2")!.classList.contains("selected")).toBe(true);
  });
  await vi.waitFor(() =>
    expect(
      document.querySelector(`[data-graph-offscreen-chip="${CSS.escape(keyOf("s2"))}"]`),
    ).toBeNull(),
  );
});
