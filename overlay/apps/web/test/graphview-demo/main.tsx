import "./demoStorage";
import "~/index.css";

import { createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { getTranslationsSnapshot, GTProvider } from "gt-react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import { GraphNeedsYouWatcher } from "~/components/graph/GraphNeedsYouWatcher";
import { GraphViewPage } from "~/components/graph/GraphViewPage";
import { DEFAULT_LOCALE } from "~/i18n/locales";
import { initializeI18n } from "~/i18n/initializeI18n";
import { AppAtomRegistryProvider } from "~/rpc/atomRegistry";
import {
  finishDemoSession,
  flipDemoToInput,
  sendDemoMessage,
  setDemoStatus,
  settleDemoSession,
  spawnDemoBurst,
  spawnDemoSession,
  spawnNamedDemoSession,
} from "./demoStore";
import { runDemoTake } from "./demoTake";

/** The mock's loop, one step every couple of seconds, while the strip's play button is on. */
const LOOP: readonly (() => void)[] = [
  () => sendDemoMessage("c1", "g2"),
  () => sendDemoMessage("c2", "t2"),
  () => sendDemoMessage("t2", "g2"),
  () => sendDemoMessage("c1", "n2"),
  () => flipDemoToInput("n2"),
  () => spawnDemoSession(),
  () => finishDemoSession("g2"),
  () => finishDemoSession("l1"),
  () => settleDemoSession(),
  () => sendDemoMessage("c1", "c2"),
  () => setDemoStatus("i1", "working"),
  () => setDemoStatus("n2", "working"),
  () => setDemoStatus("g2", "working"),
  () => setDemoStatus("i1", "approval"),
];
const LOOP_STEP_MS = 2400;

function DemoControls() {
  const [playing, setPlaying] = useState(!new URLSearchParams(location.search).has("take"));
  useEffect(() => {
    if (!playing) return;
    let step = 0;
    const timer = setInterval(() => {
      LOOP[step % LOOP.length]!();
      step++;
    }, LOOP_STEP_MS);
    return () => clearInterval(timer);
  }, [playing]);
  const button =
    "whitespace-nowrap rounded-md border border-border bg-card px-2.5 py-1 text-xs hover:bg-accent";
  return (
    <div className="fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 gap-1.5 rounded-lg border border-border bg-popover p-1.5 shadow-lg">
      <button type="button" className={button} onClick={() => setPlaying((value) => !value)}>
        {playing ? "Pause loop" : "Play loop"}
      </button>
      <button type="button" className={button} onClick={() => sendDemoMessage()}>
        Send a message
      </button>
      <button type="button" className={button} onClick={() => spawnDemoSession()}>
        Spawn a session
      </button>
      <button type="button" className={button} onClick={() => flipDemoToInput()}>
        Flip one to Input
      </button>
      <button type="button" className={button} onClick={() => finishDemoSession()}>
        Finish one
      </button>
      <button type="button" className={button} onClick={() => settleDemoSession()}>
        Settle one
      </button>
      <button type="button" className={button} onClick={() => spawnDemoBurst()}>
        Spawn a burst of 8
      </button>
      <select
        aria-label="Variant"
        className={button}
        value={new URLSearchParams(location.search).get("variant") ?? "classic-grid"}
        onChange={(event) => {
          const params = new URLSearchParams(location.search);
          params.set("variant", event.target.value);
          location.search = params.toString();
        }}
      >
        <option value="classic-grid">Classic links, grid</option>
        <option value="quiet-grid">Quiet links, grid</option>
        <option value="quiet-orbit">Quiet links, orbit</option>
        <option value="quiet-lattice">Quiet links, lattice</option>
      </select>
    </div>
  );
}

/** `?capture` leaves the control strip out and hands its actions to a capture script instead. */
const CAPTURE = new URLSearchParams(location.search).has("capture");

declare global {
  interface Window {
    graphDemo?: {
      readonly send: typeof sendDemoMessage;
      readonly spawn: typeof spawnNamedDemoSession;
      readonly flipToInput: typeof flipDemoToInput;
      readonly setStatus: typeof setDemoStatus;
      readonly settle: typeof settleDemoSession;
    };
  }
}

if (CAPTURE) {
  window.graphDemo = {
    send: sendDemoMessage,
    spawn: spawnNamedDemoSession,
    flipToInput: flipDemoToInput,
    setStatus: setDemoStatus,
    settle: settleDemoSession,
  };
}

function DemoApp() {
  return (
    <div className="flex h-dvh">
      <GraphNeedsYouWatcher shownThreadKey={null} />
      <GraphViewPage />
      {CAPTURE ? null : <DemoControls />}
    </div>
  );
}

const router = createRouter({ routeTree: createRootRoute({ component: DemoApp }) });

await initializeI18n();
await getTranslationsSnapshot(DEFAULT_LOCALE);
createRoot(document.getElementById("root")!).render(
  <GTProvider locale={DEFAULT_LOCALE}>
    <AppAtomRegistryProvider>
      <RouterProvider router={router} />
    </AppAtomRegistryProvider>
  </GTProvider>,
);
if (new URLSearchParams(location.search).has("take")) runDemoTake();
