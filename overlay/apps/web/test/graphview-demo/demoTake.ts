import {
  DEMO_ENVIRONMENT_ID,
  flipDemoToInput,
  sendDemoMessage,
  setDemoStatus,
  spawnDemoSession,
} from "./demoStore";

declare global {
  interface Window {
    __takeReady?: boolean;
    __startTake?: () => Promise<void>;
    __takeStartEpoch?: number;
    __takeDuration?: number;
  }
}

/** How long the storyboard below runs, for the recorder. */
const TAKE_SECONDS = 24;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const keyOf = (id: string) => `${DEMO_ENVIRONMENT_ID}:${id}`;

function board() {
  return document.querySelector<HTMLElement>("[data-graph-view]")!;
}

function node(id: string) {
  return document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
}

function stackOf(topic: string) {
  return [...document.querySelectorAll<HTMLElement>("[data-graph-stack-tab]")]
    .find((tab) => tab.textContent?.startsWith(topic))
    ?.closest<HTMLElement>(".react-flow__node");
}

function centre(element: Element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** A key pressed on the board, as the board's own handler reads it. */
async function press(key: string, init: KeyboardEventInit = {}, holdMs = 60) {
  board().focus({ preventScroll: true });
  const code = key.length === 1 && /[a-z]/u.test(key) ? `Key${key.toUpperCase()}` : key;
  const options = { key, code, bubbles: true, cancelable: true, ...init };
  board().dispatchEvent(new KeyboardEvent("keydown", options));
  await wait(holdMs);
  board().dispatchEvent(new KeyboardEvent("keyup", options));
}

/** Moves the pointer onto an element, as hover does, without pressing. */
function hover(element: Element) {
  const point = centre(element);
  const init = { bubbles: true, clientX: point.x, clientY: point.y };
  element.dispatchEvent(new MouseEvent("mouseover", init));
  element.dispatchEvent(new PointerEvent("pointerover", init));
  element.dispatchEvent(new PointerEvent("pointermove", init));
}

function leave(element: Element) {
  const pane = document.querySelector(".react-flow__pane")!;
  const rect = pane.getBoundingClientRect();
  const init = { bubbles: true, clientX: rect.left + 20, clientY: rect.bottom - 20 };
  element.dispatchEvent(new MouseEvent("mouseout", { ...init, relatedTarget: pane }));
  pane.dispatchEvent(new PointerEvent("pointermove", init));
}

/** Drags an element to a point with the mouse, one move a frame. */
async function drag(element: Element, to: { x: number; y: number }, frames = 36) {
  const from = centre(element);
  element.dispatchEvent(
    new MouseEvent("mousedown", {
      bubbles: true,
      button: 0,
      buttons: 1,
      clientX: from.x,
      clientY: from.y,
      view: window,
    }),
  );
  for (let step = 1; step <= frames; step++) {
    const t = step / frames;
    const eased = 1 - (1 - t) ** 2;
    window.dispatchEvent(
      new MouseEvent("mousemove", {
        bubbles: true,
        buttons: 1,
        clientX: from.x + (to.x - from.x) * eased,
        clientY: from.y + (to.y - from.y) * eased,
        view: window,
      }),
    );
    await nextFrame();
  }
  window.dispatchEvent(
    new MouseEvent("mouseup", {
      bubbles: true,
      button: 0,
      clientX: to.x,
      clientY: to.y,
      view: window,
    }),
  );
}

/**
 * The storyboard of the mock's recording on the real board: messages in flight, a session joining
 * a stack, a stack fanning out, a window opening and going back, two cards dropped on a stack, a
 * stack reordering on a status flip, and the board zooming out to labels and back.
 */
export function runDemoTake() {
  window.__takeDuration = TAKE_SECONDS;
  window.__startTake = async () => {
    window.__takeStartEpoch = Date.now();
    await press(" ", { code: "Space" });
    await wait(900);
    sendDemoMessage("c1", "g2");
    await wait(500);
    sendDemoMessage("c2", "t2");
    await wait(900);
    sendDemoMessage("t2", "g2");
    await wait(1400);

    spawnDemoSession();
    await wait(1300);

    const ledger = stackOf("Ledger");
    if (ledger) {
      ledger.querySelector<HTMLElement>("[data-graph-stack-tab]")?.click();
      await press("z");
      await wait(700);
      const front = node(keyOf("g3")) ?? ledger;
      hover(front);
      await wait(1300);
      leave(front);
      await wait(700);
    }

    node(keyOf("t2"))?.click();
    await wait(1300);
    await press("q");
    await wait(900);
    await press(" ", { code: "Space" });
    await wait(700);

    spawnDemoSession();
    spawnDemoSession();
    spawnDemoSession();
    spawnDemoSession();
    spawnDemoSession();
    spawnDemoSession();
    await wait(1200);
    await press(" ", { code: "Space" });
    await wait(700);
    const loose = [node(keyOf("s6")), node(keyOf("s7"))];
    const trees = stackOf("Trees");
    if (loose[0] && loose[1] && trees) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));
      for (const card of loose) {
        card?.dispatchEvent(
          new MouseEvent("click", { bubbles: true, shiftKey: true, view: window }),
        );
      }
      document.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift", bubbles: true }));
      await wait(300);
      await drag(loose[0], centre(trees));
      await wait(1100);
    }

    flipDemoToInput("t3");
    await wait(1300);
    setDemoStatus("t3", "waiting");
    await wait(600);

    for (let step = 0; step < 6; step++) {
      await press("-", { code: "Minus" });
      await wait(160);
    }
    await wait(1200);
    sendDemoMessage("c1", "i1");
    await wait(1300);
    for (let step = 0; step < 6; step++) {
      await press("+", { code: "Equal" });
      await wait(160);
    }
    await wait(1200);
  };
  const ready = () => {
    if (document.querySelectorAll("[data-graph-card]").length > 0) window.__takeReady = true;
    else requestAnimationFrame(ready);
  };
  ready();
}
