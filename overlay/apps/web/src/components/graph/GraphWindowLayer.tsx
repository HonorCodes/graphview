import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { Maximize2Icon, Minimize2Icon, XIcon } from "lucide-react";
import {
  lazy,
  Suspense,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { flushSync } from "react-dom";

import { observeResize } from "~/lib/observeResize";
import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { TopStatusIcon, useThreadRowTopStatus } from "../sidebar/threadRowStatus";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { graphHueStyle } from "./graphHue";
import { GraphProjectBadge, useOpenGraphThread } from "./GraphSessionNode";
import {
  clampGraphWindow,
  graphWindowDrawnRect,
  graphWindowMotionTarget,
  graphWindowReveal,
  graphWindowShownRect,
  type GraphCardOnScreen,
  type GraphWindowFrame,
  type GraphWindowRect,
} from "./graphWindows.logic";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "../chat/composerFocusRedirect";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { flashCard, GRAPH_EASE_OUT, GRAPH_MOTION_MS, useGraphMotion } from "./graphMotion";
import { useGraphWindowPointer } from "./graphWindowPointer";
import type { GraphSession } from "./useGraphSessions";
import type { GraphWindows } from "./useGraphWindows";

const GraphWindowThread = lazy(() => import("./GraphWindowThread"));

const TABBABLE =
  'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

type ResizeEdge = "right" | "bottom" | "corner";

interface Gesture {
  readonly kind: "move" | ResizeEdge;
  readonly pointerX: number;
  readonly pointerY: number;
  readonly start: GraphWindowRect;
}

const TRAVEL_MS = GRAPH_MOTION_MS.window;
const FADE_MS = GRAPH_MOTION_MS.fade;
const TRAVEL_EASING = GRAPH_EASE_OUT;

function cardOf(root: HTMLElement | null, key: string): HTMLElement | null {
  return (
    root?.parentElement?.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${CSS.escape(key)}"]`,
    ) ?? null
  );
}

function rectOf(element: Element): GraphWindowRect {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
}

interface Travel {
  readonly from: GraphWindowRect;
  readonly to: GraphWindowRect;
  readonly animation: Animation;
}

/**
 * Moves a window laid out in `box` from being drawn over `from` to being drawn over `to`. It is
 * moved and cut, never scaled: the thread view inside measures itself while it opens, and a scaled
 * ancestor would make it read sizes it does not have.
 */
function travel(
  element: HTMLElement,
  box: GraphWindowRect,
  from: GraphWindowRect,
  to: GraphWindowRect,
  options: { readonly opacity?: readonly [number, number]; readonly fill?: FillMode },
): Travel {
  const radius = getComputedStyle(element).borderTopLeftRadius;
  const [fromOpacity, toOpacity] = options.opacity ?? [1, 1];
  const animation = element.animate(
    [
      { ...graphWindowReveal(box, from, radius), opacity: fromOpacity },
      { ...graphWindowReveal(box, to, radius), opacity: toOpacity },
    ],
    { duration: TRAVEL_MS, easing: TRAVEL_EASING, fill: options.fill ?? "auto" },
  );
  return { from, to, animation };
}

/** Where a window is drawn now: part way along its travel, or its own box at rest. */
function drawnRect(element: HTMLElement, moving: Travel | null): GraphWindowRect {
  const progress = moving?.animation.effect?.getComputedTiming().progress;
  return moving && moving.animation.playState === "running" && progress != null
    ? graphWindowDrawnRect(moving.from, moving.to, progress)
    : rectOf(element);
}

/** The card's on-screen place as the board draws it now, read from the board's own elements. */
function cardOnScreen(layer: HTMLElement, key: string): GraphCardOnScreen {
  const container = layer.parentElement;
  const card = cardOf(layer, key)?.querySelector("[data-graph-card]");
  if (!container || !card) return { kind: "none" };
  const strip = card.querySelector("[data-graph-card-strip]");
  if (!strip) return { kind: "card", rect: rectOf(card) };
  const stripRect = rectOf(strip);
  const centre = { x: stripRect.x + stripRect.width / 2, y: stripRect.y + stripRect.height / 2 };
  const topmost = document
    .elementsFromPoint(centre.x, centre.y)
    .find((element) => !layer.contains(element));
  const stack = [
    ...container.querySelectorAll<HTMLElement>('.react-flow__node[data-id^="group:"]'),
  ].find((element) => {
    const rect = rectOf(element);
    return (
      centre.x >= rect.x &&
      centre.x <= rect.x + rect.width &&
      centre.y >= rect.y &&
      centre.y <= rect.y + rect.height
    );
  });
  return {
    kind: "stacked",
    strip: topmost !== undefined && strip.contains(topmost) ? stripRect : null,
    stack: stack ? rectOf(stack) : rectOf(card),
  };
}

/**
 * Session windows floating above the board in screen space: the board's pan and zoom never move
 * them, and their pointer, wheel and key events never reach it.
 */
export function GraphWindowLayer(props: {
  readonly windows: GraphWindows;
  readonly sessionByKey: ReadonlyMap<string, GraphSession>;
  readonly hueOf: (key: string) => number | null;
}) {
  const { windows } = props;
  const { setArea } = windows;
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const motion = useGraphMotion();
  const attachLayer = (element: HTMLDivElement | null) => {
    setLayer(element);
    if (!element) return;
    return observeResize(element, (entries) => {
      const entry = entries.at(-1);
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setArea((current) =>
        current.width === width && current.height === height ? current : { width, height },
      );
    });
  };
  const measured = windows.area.width > 0 && windows.area.height > 0;
  return (
    <div
      ref={attachLayer}
      data-graph-window-layer=""
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
      style={
        { "--graph-window-motion": `${motion ? GRAPH_MOTION_MS.feedback : 0}ms` } as CSSProperties
      }
    >
      {measured
        ? // Stacking comes from z-index, not document order: moving a window's element while it is
          // pressed would swallow the click that follows.
          windows.state.open.toSorted().map((key) => {
            const frame = windows.state.frames[key];
            const threadRef = parseScopedThreadKey(key);
            if (!frame || !threadRef) return null;
            return (
              <GraphSessionWindow
                key={key}
                windowKey={key}
                threadRef={threadRef}
                frame={frame}
                rect={graphWindowShownRect(frame, windows.area)}
                zIndex={windows.state.open.indexOf(key) + 1}
                session={props.sessionByKey.get(key) ?? null}
                hue={props.hueOf(key)}
                windows={windows}
                layer={layer}
                motion={motion}
              />
            );
          })
        : null}
    </div>
  );
}

function GraphSessionWindow(props: {
  readonly windowKey: string;
  readonly threadRef: ScopedThreadRef;
  readonly frame: GraphWindowFrame;
  readonly rect: GraphWindowRect;
  readonly zIndex: number;
  readonly session: GraphSession | null;
  readonly hue: number | null;
  readonly windows: GraphWindows;
  readonly layer: HTMLElement | null;
  /** Off for reduced motion: windows only fade. */
  readonly motion: boolean;
}) {
  const { windowKey: key, frame, rect, windows, threadRef } = props;
  const gt = useGT();
  const openThread = useOpenGraphThread();
  const shell = useQuietThreadShell(threadRef);
  const title = shell?.title ?? frame.title;
  const status = props.session?.status ?? (shell ? resolveThreadListRowStatus(shell) : null);
  const topStatus = useThreadRowTopStatus({
    status: status ?? "ready",
    isUnread: props.session?.isUnread ?? false,
    isWoke: props.session?.isWoke ?? false,
    goalActive: shell?.goal?.status === "active",
  });
  const gesture = useRef<Gesture | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const wantsFocus = windows.focusRequest === key;
  const { pointer } = windows;
  const active = useGraphWindowPointer(pointer, (state) => state.focusedWindow === key);
  const emphasised = useGraphWindowPointer(pointer, (state) => state.hoveredCard === key);
  const { setFocusRequest } = windows;
  const { layer, motion } = props;
  const card = () => cardOf(layer, key);
  const composerRef = useRef<ChatComposerHandle | null>(null);
  const mounted = useRef(false);
  const opened = useRef<Promise<void>>(Promise.resolve());
  const travelling = useRef<Travel | null>(null);
  // Only a window its card just opened grows out of it; a window restored with the board appears.
  const attachRoot = (element: HTMLDivElement | null) => {
    rootRef.current = element;
    if (!element) return;
    windows.controls.set(key, {
      dismiss: onDismiss,
      toggleMaximized: onToggleMaximized,
      focus: onFocusWindow,
    });
    const unregister = () => {
      windows.controls.delete(key);
    };
    if (mounted.current) return unregister;
    mounted.current = true;
    if (!wantsFocus || !layer) return;
    const target = graphWindowMotionTarget(cardOnScreen(layer, key), rectOf(layer));
    const box = rectOf(element);
    travelling.current =
      motion && target.kind === "travel"
        ? travel(element, box, target.rect, box, { opacity: [0, 1] })
        : null;
    const animation =
      travelling.current?.animation ??
      element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: "ease-out" });
    opened.current = animation.finished.then(
      () => undefined,
      () => undefined,
    );
    return unregister;
  };
  const focusComposer = () => {
    setFocusRequest(null);
    const composer = composerRef.current;
    if (composer) composer.focusAtEnd();
    else rootRef.current?.focus();
  };
  const [live, setLive] = useState<GraphWindowRect | null>(null);
  // A window going back to a smaller rectangle keeps its larger box until it has travelled there.
  const [holding, setHolding] = useState<GraphWindowRect | null>(null);
  const shown = live ?? holding ?? rect;

  const dismissing = useRef(false);
  const nextUsedWindow = useStableCallback(() => {
    const next = windows.state.open.findLast((entry) => entry !== key);
    return next === undefined ? undefined : windows.controls.get(next);
  });
  // The window shrinks into its card as the board draws it now; a later pan does not move the target.
  const close = () => {
    const root = rootRef.current;
    if (dismissing.current) return;
    dismissing.current = true;
    const hadKeyboard = root?.contains(document.activeElement) ?? false;
    const finish = () => {
      const next = hadKeyboard ? nextUsedWindow() : undefined;
      windows.close(key);
      if (pointer.get().hoveredWindow === key) pointer.set({ hoveredWindow: null });
      if (next) {
        next.focus();
      } else {
        windows.returning.set(key);
        card()?.focus();
        windows.returning.set(null);
      }
      if (motion && layer?.parentElement) flashCard(layer.parentElement, key);
    };
    if (!root || !layer) {
      finish();
      return;
    }
    root.style.pointerEvents = "none";
    const target = graphWindowMotionTarget(cardOnScreen(layer, key), rectOf(layer));
    const from = drawnRect(root, travelling.current);
    for (const animation of root.getAnimations()) animation.cancel();
    const animation =
      motion && target.kind === "travel"
        ? travel(root, rectOf(root), from, target.rect, { opacity: [1, 0], fill: "forwards" })
            .animation
        : root.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: FADE_MS,
            easing: "ease-out",
            fill: "forwards",
          });
    void animation.finished.then(finish, finish);
  };
  const openFull = () => void openThread(threadRef);
  const maximized = frame.maximized === true;
  // The window travels in the larger of its two boxes, so the thread view inside is laid out at a
  // real size throughout; a toggle mid-way starts from wherever it is drawn.
  const toggleMaximized = () => {
    const root = rootRef.current;
    if (!root || !layer || !motion) {
      flushSync(() => windows.toggleMaximized(key));
      root?.animate([{ opacity: 0.6 }, { opacity: 1 }], {
        duration: FADE_MS,
        easing: TRAVEL_EASING,
      });
      return;
    }
    const from = drawnRect(root, travelling.current);
    for (const animation of root.getAnimations()) animation.cancel();
    const next = graphWindowShownRect({ ...frame, maximized: !maximized }, windows.area);
    const origin = rectOf(layer);
    const to = { ...next, x: origin.x + next.x, y: origin.y + next.y };
    if (to.width >= from.width && to.height >= from.height) {
      flushSync(() => {
        setHolding(null);
        windows.toggleMaximized(key);
      });
      travelling.current = travel(root, rectOf(root), from, to, {});
      return;
    }
    const box = rectOf(root);
    flushSync(() => {
      setHolding(shown);
      windows.toggleMaximized(key);
    });
    const shrinking = travel(root, box, from, to, { fill: "forwards" });
    travelling.current = shrinking;
    void shrinking.animation.finished.then(
      () => {
        flushSync(() => setHolding(null));
        shrinking.animation.cancel();
      },
      () => undefined,
    );
  };
  const focusWindow = () => {
    windows.focus(key);
    focusComposer();
  };
  // Stable, so the thread view below never re-renders for the window's own hover or focus.
  const whenOpened = useStableCallback(() => opened.current);
  const onReady = useStableCallback(focusComposer);
  const onOpenFull = useStableCallback(openFull);
  const onMissing = useStableCallback(close);
  const onDismiss = useStableCallback(close);
  const onToggleMaximized = useStableCallback(toggleMaximized);
  const onFocusWindow = useStableCallback(focusWindow);

  const startGesture = (kind: Gesture["kind"]) => (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || maximized) return;
    if (kind === "move" && event.target instanceof Element && event.target.closest("button"))
      return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { kind, pointerX: event.clientX, pointerY: event.clientY, start: shown };
    windows.focus(key);
  };
  const moveGesture = (event: PointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (!current) return;
    const dx = event.clientX - current.pointerX;
    const dy = event.clientY - current.pointerY;
    const { start } = current;
    const next =
      current.kind === "move"
        ? { ...start, x: start.x + dx, y: start.y + dy }
        : {
            ...start,
            width: current.kind === "bottom" ? start.width : start.width + dx,
            height: current.kind === "right" ? start.height : start.height + dy,
          };
    setLive(clampGraphWindow(next, windows.area));
  };
  const endGesture = () => {
    if (!gesture.current) return;
    gesture.current = null;
    if (live) windows.update(key, live);
    setLive(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const root = rootRef.current;
    if (!root) return;
    // Escape goes first to whatever in the window has its own use for it: the composer's menus,
    // suggestion and held send stop it before it gets here, a composition is still being typed, or
    // a popup it opened is open. ProseMirror's base keymap marks every other Escape in the composer
    // handled (it selects the parent node), so there that mark does not count.
    if (event.key === "Escape") {
      const inComposer =
        event.target instanceof Element &&
        event.target.closest('[data-testid="composer-editor"]') !== null;
      if (
        (event.defaultPrevented && !inComposer) ||
        event.nativeEvent.isComposing ||
        event.keyCode === 229 ||
        !(event.target instanceof Node && root.contains(event.target)) ||
        document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null
      ) {
        return;
      }
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const tabbable = [...root.querySelectorAll<HTMLElement>(TABBABLE)];
    const edge = event.shiftKey ? tabbable[0] : tabbable.at(-1);
    if (edge !== event.target) return;
    const cardElement = card();
    if (!cardElement) return;
    event.preventDefault();
    cardElement.focus();
  };

  return (
    <div
      ref={attachRoot}
      tabIndex={-1}
      role="dialog"
      aria-modal="false"
      aria-label={title}
      data-graph-window={key}
      data-active={active ? "" : undefined}
      className={cn(
        "pointer-events-auto absolute flex origin-top-left flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground outline-none transition-[opacity,box-shadow,border-color] duration-(--graph-window-motion) ease-out starting:opacity-0",
        active ? "border-ring/50 shadow-xl/25" : "border-border shadow-md/10",
      )}
      style={{
        left: shown.x,
        top: shown.y,
        width: shown.width,
        height: shown.height,
        zIndex: props.zIndex,
      }}
      onFocusCapture={() => {
        windows.focus(key);
        pointer.set({ focusedWindow: key });
      }}
      onBlurCapture={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
          if (pointer.get().focusedWindow === key) pointer.set({ focusedWindow: null });
        }
      }}
      onClick={(event) => {
        // A press on the window's text or background makes it the active window; a press on a
        // control has already focused that control.
        if (!event.currentTarget.contains(document.activeElement)) {
          event.currentTarget.focus({ preventScroll: true });
        }
      }}
      onPointerEnter={() => pointer.set({ hoveredWindow: key })}
      onPointerLeave={() => {
        if (pointer.get().hoveredWindow === key) pointer.set({ hoveredWindow: null });
      }}
      onPointerDown={() => windows.focus(key)}
      onKeyDown={handleKeyDown}
    >
      <div
        data-graph-window-title=""
        style={graphHueStyle(props.hue)}
        className={cn(
          "relative flex h-9 shrink-0 cursor-grab touch-none items-center gap-2 border-b border-border pr-1 pl-3 select-none active:cursor-grabbing",
          active || emphasised ? "bg-accent" : "bg-muted/40",
        )}
        onPointerDown={startGesture("move")}
        onPointerMove={moveGesture}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
      >
        {props.hue !== null ? (
          <span aria-hidden className="absolute inset-y-0 left-0 w-0.75 bg-graph-hue" />
        ) : null}
        {shell ? <GraphProjectBadge thread={shell} /> : null}
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-sm font-medium",
            active ? "text-foreground" : "text-muted-foreground",
          )}
          dir={textDirection(title)}
        >
          {title}
        </span>
        {status !== null && topStatus ? (
          <Badge variant="label" className="shrink-0">
            <TopStatusIcon icon={topStatus.icon} className="size-3" />
            {topStatus.label}
          </Badge>
        ) : null}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={maximized ? gt`Restore window` : gt`Maximize window`}
          aria-pressed={maximized}
          onClick={toggleMaximized}
        >
          {maximized ? <Minimize2Icon /> : <Maximize2Icon />}
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label={gt`Close window`} onClick={close}>
          <XIcon />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        <Suspense
          fallback={
            <p className="p-3 text-xs text-muted-foreground" role="status">
              {gt`Loading the thread…`}
            </p>
          }
        >
          <GraphWindowThread
            threadKey={key}
            composerRef={composerRef}
            focusWhenReady={wantsFocus}
            whenOpened={whenOpened}
            onReady={onReady}
            onOpenFull={onOpenFull}
            onMissing={onMissing}
          />
        </Suspense>
      </div>
      {(["right", "bottom", "corner"] as const).map((edge) => (
        <div
          key={edge}
          aria-hidden
          data-graph-window-resize={edge}
          className={cn(
            "absolute touch-none",
            edge === "right" && "inset-y-0 right-0 w-1.5 cursor-ew-resize",
            edge === "bottom" && "inset-x-0 bottom-0 h-1.5 cursor-ns-resize",
            edge === "corner" && "right-0 bottom-0 size-3 cursor-nwse-resize",
          )}
          onPointerDown={startGesture(edge)}
          onPointerMove={moveGesture}
          onPointerUp={endGesture}
          onPointerCancel={endGesture}
        />
      ))}
    </div>
  );
}
