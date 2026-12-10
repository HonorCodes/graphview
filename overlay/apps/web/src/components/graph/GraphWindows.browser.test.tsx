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
import { RunId } from "@t3tools/contracts";
import {
  assistantItem,
  emitThreadEvent,
  ENVIRONMENT_ID,
  hasThreadSubscription,
  holdThreadSnapshots,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
  type FakeThread,
} from "../../../test/fakeEnvironment";
import { act, render } from "../../../test/render";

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
const rectOf = (title: string) => {
  const { x, y, width, height } = windowOf(title).element().getBoundingClientRect();
  return { x, y, width, height };
};

/** A point inside the window's body that no other window covers, relative to the window. */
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

const composerOf = (title: string) => windowOf(title).getByTestId("composer-editor");
const focusIsIn = (title: string) =>
  windowOf(title).element().contains(document.activeElement) &&
  document.activeElement?.closest('[data-testid="composer-editor"]') !== null;
// The composer takes the keyboard once the window has grown out of its card and the thread view
// has loaded, which a busy runner stretches past the default wait.
const waitForFocusIn = (title: string) =>
  vi.waitFor(() => expect(focusIsIn(title)).toBe(true), { timeout: 5000 });

it("opens session windows that take the keyboard, go back into their cards, and never steal focus", async () => {
  const alpha = threadWithHistory("alpha", 1);
  const beta = threadWithHistory("beta", 1);
  using _environment = installFakeEnvironment([alpha, beta]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  localStorage.removeItem("t3code:graph-view:windows");
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/graph"] }));
  await router.load();
  const app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  // The first board waits on the app's first load, which a busy runner stretches.
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(2), {
    timeout: 10_000,
  });
  const viewport = document.querySelector<HTMLElement>(".react-flow__viewport")!;

  // The fitted board can tuck a card under the app's top bar, so the click goes to the card itself.
  cardOf(alpha.id).click();
  await waitForFocusIn("Thread alpha");
  expect(router.state.location.pathname).toBe("/graph");
  await cdp().send("Input.insertText", { text: "keep this draft" });
  await expect.element(composerOf("Thread alpha")).toHaveTextContent("keep this draft");
  expect(hasThreadSubscription(alpha.id)).toBe(true);

  const resting = viewport.style.transform;
  await userEvent.keyboard("F");
  await expect.element(composerOf("Thread alpha")).toHaveTextContent("keep this draftF");
  expect(viewport.style.transform).toBe(resting);
  await userEvent.keyboard("{Backspace}");

  cardOf(beta.id).click();
  await waitForFocusIn("Thread beta");
  expect(windowOf("Thread beta").element().hasAttribute("data-active")).toBe(true);
  await windowOf("Thread alpha").click({ position: uncoveredBodyPoint("Thread alpha") });
  expect(windowOf("Thread alpha").element().hasAttribute("data-active")).toBe(true);
  expect(windowOf("Thread beta").element().hasAttribute("data-active")).toBe(false);
  await windowOf("Thread beta").click({ position: uncoveredBodyPoint("Thread beta") });
  expect(windowOf("Thread beta").element().hasAttribute("data-active")).toBe(true);
  expect(windowOf("Thread alpha").element().hasAttribute("data-active")).toBe(false);

  await windowOf("Thread alpha").click({ position: uncoveredBodyPoint("Thread alpha") });
  await composerOf("Thread alpha").click();
  const typing = document.activeElement;
  const update = assistantItem(beta.id, RunId.make("beta-run-0"), "beta-late", 9, "Late answer.");
  await act(() => emitThreadEvent(beta.id, { type: "turn-item.updated", payload: update }));
  await expect.element(windowOf("Thread beta").getByText("Late answer.")).toBeVisible();
  expect(document.activeElement).toBe(typing);

  const placed = rectOf("Thread alpha");
  await userEvent.keyboard("{End} /");
  const menu = page.getByRole("listbox");
  await expect.element(menu).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(menu).not.toBeInTheDocument();
  await expect.element(windowOf("Thread alpha")).toBeVisible();
  await userEvent.keyboard("{Backspace}{Backspace}");
  await userEvent.keyboard("{Escape}");
  await expect.element(windowOf("Thread alpha")).not.toBeInTheDocument();
  expect(document.activeElement).toBe(cardOf(alpha.id));
  await vi.waitFor(() => expect(hasThreadSubscription(alpha.id)).toBe(false));

  await userEvent.keyboard("{Enter}");
  await waitForFocusIn("Thread alpha");
  await expect.element(composerOf("Thread alpha")).toHaveTextContent("keep this draft");
  await vi.waitFor(() => expect(rectOf("Thread alpha")).toEqual(placed));

  const before = { alpha: rectOf("Thread alpha"), beta: rectOf("Thread beta") };
  document
    .querySelector(".react-flow__pane")!
    .dispatchEvent(
      new WheelEvent("wheel", { deltaX: 120, deltaY: 40, bubbles: true, cancelable: true }),
    );
  await vi.waitFor(() => expect(viewport.style.transform).not.toBe(resting));
  expect({ alpha: rectOf("Thread alpha"), beta: rectOf("Thread beta") }).toEqual(before);

  await windowOf("Thread beta").click({ position: uncoveredBodyPoint("Thread beta") });
  await windowOf("Thread beta").getByRole("button", { name: "Close window" }).click();
  await expect.element(windowOf("Thread beta")).not.toBeInTheDocument();
  expect(document.activeElement).toBe(cardOf(beta.id));

  await app[Symbol.asyncDispose]();
  await using _reopened = await render(
    <AppRoot router={getRouter(createMemoryHistory({ initialEntries: ["/graph"] }))} />,
    { router: false },
  );
  await expect.element(windowOf("Thread alpha")).toBeVisible();
  await expect.element(composerOf("Thread alpha")).toBeVisible();
  expect(document.activeElement?.closest("[data-graph-window]") ?? null).toBeNull();
});

it("keeps a window and the board at rest while the pointer crosses between them", async () => {
  const alpha = threadWithHistory("alpha", 1);
  const other = { ...threadWithHistory("kerning", 1), title: "Font kerning pass" };
  using _environment = installFakeEnvironment([alpha, other]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  localStorage.removeItem("t3code:graph-view:windows");
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/graph"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  // The first board waits on the app's first load, which a busy runner stretches.
  await vi.waitFor(() => expect(document.querySelectorAll("[data-graph-card]")).toHaveLength(2), {
    timeout: 10_000,
  });
  cardOf(alpha.id).click();
  await waitForFocusIn("Thread alpha");
  const window = windowOf("Thread alpha").element() as HTMLElement;
  const chatRoot = window.querySelector("[data-side-chat-pane]");
  await vi.waitFor(() => expect(window.getAnimations({ subtree: true })).toEqual([]));

  // The fake environment answers the topic model with a failure; its status line lands in the
  // legend once, which is not the pointer's doing.
  await vi.waitFor(
    () => expect(document.querySelector("[data-graph-topic-status]")).not.toBeNull(),
    { timeout: 10_000 },
  );
  const changed: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : null;
      // The thread view's own hover affordances (a message's header and actions) are its business;
      // the window around it and the board's legend must not change at all.
      if (target?.closest("[data-side-chat-pane]")) continue;
      if (target?.closest("[data-graph-window]") || target?.closest("[data-graph-legend]")) {
        changed.push(
          `${record.type} ${record.attributeName ?? ""} ${target.tagName} ${target.className.toString().slice(0, 40)} ${target.getAttribute("aria-label") ?? ""} +${[...record.addedNodes].map((node) => node.textContent?.slice(0, 30)).join("|")} -${[...record.removedNodes].map((node) => node.textContent?.slice(0, 30)).join("|")}`,
        );
      }
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  const box = window.getBoundingClientRect();
  const card = cardOf(other.id).getBoundingClientRect();
  const points = [
    { x: box.left + box.width / 2, y: box.top + box.height / 3 },
    { x: box.left - 4, y: box.top + box.height / 3 },
    { x: box.left + 2, y: box.top + box.height / 3 },
    { x: card.left + card.width / 2, y: card.top + card.height / 2 },
  ];
  for (let round = 0; round < 3; round++) {
    for (const point of points) {
      await cdp().send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
    }
  }
  await cdp().send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: points[0]!.x,
    y: points[0]!.y,
  });
  observer.disconnect();

  expect(window.querySelector("[data-side-chat-pane]")).toBe(chatRoot);
  expect(changed).toEqual([]);
  expect(getComputedStyle(window).opacity).toBe("1");
  expect(getComputedStyle(window).transform).toBe("none");
  expect(
    window
      .getAnimations({ subtree: true })
      .map((animation) => (animation.effect as KeyframeEffect | null)?.target)
      .filter((target) => !target?.closest("[data-side-chat-pane]")),
  ).toEqual([]);
});

// Opens, streams, scrolls, resizes and reopens one window, each step waiting on its motion.
const WHOLE_SCENARIO_TIMEOUT_MS = 60_000;

/** A thread whose answers run from one paragraph to a dozen, some with a code block. */
function threadOfVariedLengths(name: string, turns: number): FakeThread {
  const thread = threadWithHistory(name, turns);
  return {
    ...thread,
    items: thread.items.map((item, index) =>
      item.type === "assistant_message" ? { ...item, text: answerOfLength(index) } : item,
    ),
  };
}

function answerOfLength(seed: number) {
  const paragraphs = Array.from(
    { length: ((seed * 7) % 13) + 1 },
    (_, line) =>
      `Paragraph ${line} of answer ${seed}: the layout no longer jumps when the panel resizes.`,
  );
  const code =
    seed % 3 === 0
      ? [
          "```ts",
          ...Array.from({ length: (seed % 9) + 2 }, (_, line) => `const step${line} = ${line};`),
          "```",
        ]
      : [];
  return [...paragraphs, ...code].join("\n\n");
}

it(
  "opens a session window at the latest message and keeps it there while it is at the end",
  async () => {
    const long = threadOfVariedLengths("long", 60);
    const other = threadWithHistory("other", 1);
    const lastRun = long.runs.at(-1)!.id;
    using _environment = installFakeEnvironment([long, other]);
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
    const window = () => windowOf("Thread long").element();
    const scroller = () => window().querySelector<HTMLElement>(".messages-timeline-scroll")!;
    const gap = () => {
      const element = scroller();
      return element.scrollHeight - element.scrollTop - element.clientHeight;
    };
    // The composer floats over the bottom of the timeline; the newest message ends above it.
    const newestBelowComposer = () => {
      const composer = window().querySelector('[data-chat-composer-overlay="true"]');
      const rows = [...scroller().querySelectorAll("[data-timeline-row-id]")];
      if (!composer || rows.length === 0) return Number.POSITIVE_INFINITY;
      const newest = Math.max(...rows.map((row) => row.getBoundingClientRect().bottom));
      return newest - composer.getBoundingClientRect().top;
    };
    const scrollToEndShown = () => window().querySelector("[data-scroll-to-end]") !== null;
    const settled = () =>
      vi.waitFor(() => expect(window().getAnimations()).toEqual([]), { timeout: 5000 });
    const atLatest = async () => {
      await settled();
      await vi.waitFor(
        () => {
          expect(gap()).toBeLessThanOrEqual(2);
          expect(newestBelowComposer()).toBeLessThanOrEqual(2);
          expect(scrollToEndShown()).toBe(false);
        },
        { timeout: 5000 },
      );
    };
    let ordinal = 1000;
    const append = (id: string) =>
      act(() =>
        emitThreadEvent(long.id, {
          type: "turn-item.updated",
          payload: assistantItem(long.id, lastRun, id, ordinal++, answerOfLength(ordinal)),
        }),
      );
    const closeAndWait = async (title: string) => {
      await windowOf(title).getByRole("button", { name: "Close window" }).click();
      await expect.element(windowOf(title)).not.toBeInTheDocument();
    };

    // The thread view is loaded once, so the next window mounts it while it grows out of its card.
    cardOf(other.id).click();
    await waitForFocusIn("Thread other");
    await closeAndWait("Thread other");

    cardOf(long.id).click();
    await waitForFocusIn("Thread long");
    expect(scroller().scrollHeight).toBeGreaterThan(scroller().clientHeight * 3);
    await atLatest();

    for (const id of ["late-0", "late-1", "late-2"]) await append(id);
    await vi.waitFor(() =>
      expect(scroller().querySelector('[data-timeline-row-id="late-2"]')).not.toBeNull(),
    );
    await atLatest();

    const box = scroller().getBoundingClientRect();
    for (let step = 0; step < 6; step++) {
      await cdp().send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
        deltaX: 0,
        deltaY: -1200,
      });
    }
    await vi.waitFor(() => expect(gap()).toBeGreaterThan(scroller().clientHeight));
    await vi.waitFor(() => expect(scrollToEndShown()).toBe(true));
    // The wheel scrolls on after the first event lands; read the place once it holds still.
    let lastRead = Number.NaN;
    const reading = await vi.waitFor(
      () => {
        const now = scroller().scrollTop;
        const still = now === lastRead;
        lastRead = now;
        expect(still).toBe(true);
        return now;
      },
      { interval: 150 },
    );
    await append("late-3");
    await vi.waitFor(() =>
      expect(scroller().scrollHeight - scroller().clientHeight).toBeGreaterThan(reading + 100),
    );
    expect(Math.abs(scroller().scrollTop - reading)).toBeLessThanOrEqual(2);
    expect(scrollToEndShown()).toBe(true);
    await windowOf("Thread long")
      .getByRole("button", { name: /Scroll to end/ })
      .click();
    await atLatest();

    await windowOf("Thread long").getByRole("button", { name: "Maximize window" }).click();
    await atLatest();
    await windowOf("Thread long").getByRole("button", { name: "Restore window" }).click();
    await atLatest();

    await closeAndWait("Thread long");
    cardOf(long.id).click();
    await waitForFocusIn("Thread long");
    await atLatest();

    // The thread's items arrive after the window has finished opening, then while it is opening.
    await closeAndWait("Thread long");
    await vi.waitFor(() => expect(hasThreadSubscription(long.id)).toBe(false));
    const afterOpening = holdThreadSnapshots();
    cardOf(long.id).click();
    await settled();
    afterOpening.release();
    await waitForFocusIn("Thread long");
    await atLatest();

    await closeAndWait("Thread long");
    await vi.waitFor(() => expect(hasThreadSubscription(long.id)).toBe(false));
    const whileOpening = holdThreadSnapshots();
    cardOf(long.id).click();
    await vi.waitFor(() =>
      expect(windowOf("Thread long").element().getAnimations()).not.toEqual([]),
    );
    whileOpening.release();
    await waitForFocusIn("Thread long");
    await atLatest();
  },
  WHOLE_SCENARIO_TIMEOUT_MS,
);
