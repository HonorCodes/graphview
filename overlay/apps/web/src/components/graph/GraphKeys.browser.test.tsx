import "~/index.css";

import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The first transform of ChatView takes seconds; importing it here keeps that out of the test.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  dispatchedCommands,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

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

const windowOf = (title: string) => page.getByRole("dialog", { name: title });
const cardOf = (threadId: string) =>
  document.querySelector<HTMLElement>(
    `.react-flow__node[data-id="${ENVIRONMENT_ID}:${threadId}"]`,
  )!;
const composerOf = (title: string) => windowOf(title).getByTestId("composer-editor");
const focusIsIn = (title: string) =>
  windowOf(title).element().contains(document.activeElement) &&
  document.activeElement?.closest('[data-testid="composer-editor"]') !== null;
// The composer takes the keyboard once the window has grown out of its card and the thread view
// has loaded, which a busy runner stretches past the default wait.
const waitForFocusIn = (title: string) =>
  vi.waitFor(() => expect(focusIsIn(title)).toBe(true), { timeout: 5000 });
const rectOf = (element: Element) => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
};

/** Focuses the board itself, as a click on its empty pane does. */
function focusBoard() {
  document.querySelector<HTMLElement>("[data-graph-view]")!.focus();
}

it("runs the board's keys on the board and never on a session window's composer", async () => {
  const alpha = threadWithHistory("alpha", 1);
  const beta = threadWithHistory("beta", 1);
  using _environment = installFakeEnvironment([alpha, beta], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  localStorage.removeItem("t3code:graph-view:windows");
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/graph"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(2), {
    timeout: 10_000,
  });
  const viewport = document.querySelector<HTMLElement>(".react-flow__viewport")!;

  cardOf(alpha.id).click();
  await waitForFocusIn("Thread alpha");
  const resting = viewport.style.transform;
  await userEvent.keyboard("w");
  await expect.element(composerOf("Thread alpha")).toHaveTextContent("w");
  expect(viewport.style.transform).toBe(resting);
  await userEvent.keyboard("{Backspace}");

  focusBoard();
  await userEvent.keyboard("{w>}");
  await vi.waitFor(() => expect(viewport.style.transform).not.toBe(resting));
  await userEvent.keyboard("{/w}");
  await expect.element(composerOf("Thread alpha")).toHaveTextContent("");

  const layer = document.querySelector("[data-graph-window-layer]")!;
  const floating = rectOf(windowOf("Thread alpha").element());
  await userEvent.keyboard("f");
  await vi.waitFor(() => expect(rectOf(windowOf("Thread alpha").element())).toEqual(rectOf(layer)));
  await expect
    .element(windowOf("Thread alpha").getByRole("button", { name: "Restore window" }))
    .toBeVisible();
  await userEvent.keyboard("f");
  await vi.waitFor(() => expect(rectOf(windowOf("Thread alpha").element())).toEqual(floating));

  await userEvent.keyboard("q");
  await expect.element(windowOf("Thread alpha")).not.toBeInTheDocument();

  focusBoard();
  await userEvent.keyboard("{Tab}");
  const tabbed = document.activeElement?.closest<HTMLElement>(".react-flow__node")?.dataset.id;
  expect([alpha.id, beta.id].map((id) => `${ENVIRONMENT_ID}:${id}`)).toContain(tabbed);
  expect(cardOf(tabbed!.split(":")[1]!).classList.contains("selected")).toBe(true);
  await userEvent.keyboard("{Tab}");
  const second = document.activeElement?.closest<HTMLElement>(".react-flow__node")?.dataset.id;
  expect(second).not.toBe(tabbed);
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  expect(document.activeElement?.closest<HTMLElement>(".react-flow__node")?.dataset.id).toBe(
    tabbed,
  );
  const tabbedTitle = tabbed === `${ENVIRONMENT_ID}:${alpha.id}` ? alpha.title : beta.title;
  await userEvent.keyboard("e");
  await waitForFocusIn(tabbedTitle);

  focusBoard();
  cardOf(beta.id).focus();
  await userEvent.keyboard("r");
  const rename = page.getByRole("textbox", { name: "Session name" });
  await expect.element(rename).toHaveFocus();
  await expect.element(rename).toHaveValue(beta.title);
  await userEvent.keyboard("{Control>}a{/Control}Beta renamed{Enter}");
  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter((command) => command.type === "thread.metadata.update"),
    ).toEqual([expect.objectContaining({ threadId: beta.id, title: "Beta renamed" })]),
  );
  await expect.element(rename).not.toBeInTheDocument();
});

it("walks Tab out from the centre of the view through pan, open, type, dismiss and pan again", async () => {
  const threads = ["alpha", "beta", "gamma"].map((name) => threadWithHistory(name, 1));
  using _environment = installFakeEnvironment(threads, { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  localStorage.removeItem("t3code:graph-view:windows");
  localStorage.removeItem("t3code:graph-view:layout");
  localStorage.removeItem("t3code:graph-view:groups");
  // Kept loose, the three cards sit in a row instead of one stack.
  localStorage.setItem("t3code:graph-view:auto-group", "false");
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/graph"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(3), {
    timeout: 10_000,
  });
  await vi.waitFor(() => expect(document.querySelector("[data-graph-card-strip]")).toBeNull());
  const board = document.querySelector<HTMLElement>("[data-graph-view]")!;
  const centreOf = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  };
  const cardCentre = (key: string) =>
    centreOf(document.querySelector(`[data-graph-card="${CSS.escape(key)}"]`)!);
  // Three sessions and no links take the centre slot and the slots either side of it.
  const [left, middle, right] = threads
    .map((thread) => `${ENVIRONMENT_ID}:${thread.id}`)
    .toSorted((a, b) => cardCentre(a).x - cardCentre(b).x);
  const titleOf = (key: string) => threads.find((thread) => key.endsWith(`:${thread.id}`))!.title;
  const selectedKey = () =>
    document.querySelector<HTMLElement>(".react-flow__node.selected")?.dataset.id ?? null;
  const cued = () =>
    document.querySelector("[data-graph-next]")?.closest<HTMLElement>(".react-flow__node")?.dataset
      .id ?? null;
  const tab = async (shift = false) => {
    await userEvent.keyboard(shift ? "{Shift>}{Tab}{/Shift}" : "{Tab}");
    return selectedKey();
  };

  // A drag with the hand brings the right-hand card under the centre of the board.
  await page.getByRole("button", { name: "Hand: drag on the board pans (H)" }).click();
  // The press lands on bare board below the row: the fitted row sits across the centre.
  const centre = centreOf(board);
  const from = { x: centre.x, y: centre.y + 160 };
  const to = { x: from.x + (centre.x - cardCentre(right!).x), y: from.y };
  await cdp().send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: from.x,
    y: from.y,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  for (let step = 1; step <= 10; step++) {
    await cdp().send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: from.x + ((to.x - from.x) * step) / 10,
      y: from.y,
      button: "left",
      buttons: 1,
    });
  }
  await cdp().send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: to.x,
    y: to.y,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  await vi.waitFor(() => expect(cued()).toBe(right));
  focusBoard();
  // Right covers the centre; the middle card is one slot away, the left one two.
  expect(await tab()).toBe(right);
  expect(cued()).toBeNull();
  expect(await tab()).toBe(middle);
  expect(await tab()).toBe(left);
  expect(await tab(true)).toBe(middle);

  await userEvent.keyboard("e");
  await waitForFocusIn(titleOf(middle!));
  await userEvent.keyboard("hello");
  await expect.element(composerOf(titleOf(middle!))).toHaveTextContent("hello");
  await userEvent.keyboard("{Escape}");
  await expect.element(windowOf(titleOf(middle!))).not.toBeInTheDocument();
  expect(document.activeElement?.closest<HTMLElement>(".react-flow__node")?.dataset.id).toBe(
    middle,
  );
  expect(selectedKey()).toBe(middle);

  // Holding A slides the board right until the left-hand card sits on the centre.
  await userEvent.keyboard("{a>}");
  await vi.waitFor(() =>
    expect(Math.abs(cardCentre(left!).x - centreOf(board).x)).toBeLessThan(100),
  );
  await userEvent.keyboard("{/a}");
  await vi.waitFor(() => expect(board.hasAttribute("data-graph-moving")).toBe(false));
  expect(await tab()).toBe(left);
  expect(await tab()).toBe(middle);
  localStorage.removeItem("t3code:graph-view:auto-group");
});

/** A point on a window's own body that no other window covers, away from its controls. */
function uncoveredBodyPoint(title: string) {
  const element = windowOf(title).element();
  const rect = element.getBoundingClientRect();
  for (let y = rect.height * 0.25; y < rect.height * 0.75; y += 12) {
    for (let x = rect.width - 14; x > 14; x -= 12) {
      const top = document.elementFromPoint(rect.left + x, rect.top + y);
      if (top && element.contains(top) && !top.closest("button, [contenteditable], a")) {
        return { x, y };
      }
    }
  }
  throw new Error(`No uncovered point in ${title}`);
}

async function renderLooseBoard(names: readonly string[]) {
  const threads = names.map((name) => threadWithHistory(name, 1));
  const environment = installFakeEnvironment(threads, { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  localStorage.removeItem("t3code:graph-view:windows");
  localStorage.removeItem("t3code:graph-view:layout");
  localStorage.removeItem("t3code:graph-view:groups");
  localStorage.setItem("t3code:graph-view:auto-group", "false");
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/graph"] }));
  await router.load();
  const app = await render(<AppRoot router={router} />, { router: false });
  await vi.waitFor(
    () => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(names.length),
    { timeout: 10_000 },
  );
  return {
    threads,
    router,
    async [Symbol.asyncDispose]() {
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
      localStorage.removeItem("t3code:graph-view:auto-group");
    },
  };
}

/** Clicks a window's body, which brings it to the front, then replaces its composer's draft. */
async function typeIn(title: string, text: string) {
  await windowOf(title).click({ position: uncoveredBodyPoint(title) });
  await composerOf(title).click();
  await userEvent.keyboard(`{Control>}a{/Control}{Backspace}${text}`);
  await expect.element(composerOf(title)).toHaveTextContent(text);
}

it("closes one session window per Escape, the most recently used first, until none is left", async () => {
  await using board = await renderLooseBoard(["alpha", "beta", "gamma"]);
  const [alpha, beta, gamma] = board.threads;
  for (const thread of [alpha!, beta!, gamma!]) {
    cardOf(thread.id).click();
    await waitForFocusIn(thread.title);
  }
  await typeIn(beta!.title, "b");
  await typeIn(alpha!.title, "a");

  await userEvent.keyboard("{Escape}");
  await expect.element(windowOf(alpha!.title)).not.toBeInTheDocument();
  await waitForFocusIn(beta!.title);
  await expect.element(windowOf(gamma!.title)).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(windowOf(beta!.title)).not.toBeInTheDocument();
  await waitForFocusIn(gamma!.title);

  await userEvent.keyboard("{Escape}");
  await expect.element(windowOf(gamma!.title)).not.toBeInTheDocument();
  await vi.waitFor(() => expect(document.activeElement).toBe(cardOf(gamma!.id)));
  expect(document.querySelectorAll("[data-graph-window]")).toHaveLength(0);
});

it("switches with Ctrl+G from the board to the chat view of the session in use and back", async () => {
  await using board = await renderLooseBoard(["alpha", "beta"]);
  const [alpha, beta] = board.threads;
  const { router } = board;
  const transform = () => document.querySelector<HTMLElement>(".react-flow__viewport")!.style;
  const boardAtRest = () =>
    vi.waitFor(() =>
      expect(document.querySelector("[data-graph-view]")!.hasAttribute("data-graph-moving")).toBe(
        false,
      ),
    );

  focusBoard();
  const fitted = transform().transform;
  await userEvent.keyboard("{d>}");
  await vi.waitFor(() => expect(transform().transform).not.toBe(fitted));
  await userEvent.keyboard("{/d}");
  await boardAtRest();

  cardOf(alpha!.id).click();
  await waitForFocusIn(alpha!.title);
  cardOf(beta!.id).click();
  await waitForFocusIn(beta!.title);
  await boardAtRest();
  const camera = transform().transform;

  await userEvent.keyboard("{Control>}g{/Control}");
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${beta!.id}`),
  );
  expect(document.querySelector("[data-graph-view]")).toBeNull();

  await userEvent.keyboard("{Control>}g{/Control}");
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/graph"));
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(2));
  expect(transform().transform).toBe(camera);
  await expect.element(windowOf(alpha!.title)).toBeVisible();
  await expect.element(windowOf(beta!.title)).toBeVisible();

  focusBoard();
  await userEvent.keyboard("{Control>}a{/Control}");
  await vi.waitFor(() =>
    expect(document.querySelectorAll(".react-flow__node.selected")).toHaveLength(2),
  );
  const groups = localStorage.getItem("t3code:graph-view:groups");
  await userEvent.keyboard("{Control>}g{/Control}");
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${beta!.id}`),
  );
  expect(localStorage.getItem("t3code:graph-view:groups")).toBe(groups);
});
