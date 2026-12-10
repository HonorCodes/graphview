import {
  ReactFlow,
  useReactFlow,
  type Edge,
  type Node,
  type NodeChange,
  type ReactFlowProps,
  type XYPosition,
} from "@xyflow/react";
import { useEffect, useRef, useState, type PointerEvent, type Ref } from "react";

import { graphBoxBetween, graphBoxSelection } from "./graphBoxSelect.logic";
import { graphHeldPositions } from "./graphDrag.logic";
import type { GraphRect } from "./GraphView.logic";
import {
  applyGraphFlowChanges,
  mergeGraphFlowEdges,
  mergeGraphFlowNodes,
} from "./graphFlowNodes.logic";
import {
  drawGraphLayout,
  GRAPH_LAYOUT_AT_REST,
  retargetGraphLayout,
  settleGraphEntering,
  stepGraphLayout,
} from "./graphLayoutMotion.logic";
import { GRAPH_STAGGER_MS } from "./graphMotion";
import { useGraphSignal, type GraphSignal } from "./graphSignal";

const ENTERING_MS = 600;
const ENTERING_CLASS_NAME =
  "animate-[graph-card-in_550ms_cubic-bezier(0.3,1.35,0.45,1)_both] motion-reduce:animate-[graph-fade-in_150ms_ease-out_both]";

function selectedIds(nodes: readonly Node[]): Set<string> {
  return new Set(nodes.filter((node) => node.selected === true).map((node) => node.id));
}

export function pointerOf(event: { clientX: number; clientY: number } | TouchEvent): XYPosition {
  if ("clientX" in event) return { x: event.clientX, y: event.clientY };
  const touch = event.changedTouches[0] ?? event.touches[0];
  return { x: touch?.clientX ?? 0, y: touch?.clientY ?? 0 };
}

/**
 * A drag under way. React Flow measures a drag from where it crossed the click threshold and
 * reports a move only when a held node's own place changes, so the canvas moves what is held from
 * the press, by pointer events, which unlike mouse events keep fractions of a pixel.
 */
interface GraphCarry {
  readonly from: XYPosition;
  at: XYPosition;
  pointer: XYPosition;
  readonly starts: ReadonlyMap<string, XYPosition>;
  readonly children: ReadonlySet<string>;
  readonly stop: AbortController;
}

/** A rubber band under way: where it began on the board, what was selected, whether Shift adds. */
interface GraphBand {
  readonly from: XYPosition;
  readonly before: ReadonlySet<string>;
  readonly additive: boolean;
  started: boolean;
}

/**
 * The release of a drag that moved what it held makes no click, which React Flow only prevents
 * when it placed the nodes itself.
 */
function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
}

function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>) {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

/**
 * React Flow with the board's nodes held here: a drag or a rubber band changes its cards without
 * the board rendering again, and a board render hands over only the nodes it changed, measured
 * sizes kept. What a gesture selects reaches the board once, when the pointer is released.
 */
export function GraphCanvas<N extends Node, E extends Edge>(
  props: Omit<ReactFlowProps<N, E>, "onNodesChange" | "edges"> & {
    readonly nodes: N[];
    /**
     * A change the canvas draws without the board: which stack is fanned out, say. The nodes and
     * edges for each value come from the board's layout.
     */
    readonly arrangement: GraphSignal<string | null>;
    readonly arrangeNodes: (nodes: N[], value: string | null) => N[];
    readonly edgesFor: (value: string | null) => E[];
    /** Cards ease to new places instead of jumping; off under reduced motion. */
    readonly animateLayout: boolean;
    readonly ref?: Ref<HTMLDivElement>;
    /** Every change but a gesture's selection, which arrives through `onSelectionCommit`. */
    readonly onNodesChange: (changes: readonly NodeChange<N>[]) => void;
    readonly onSelectionCommit: (selected: ReadonlySet<string>) => void;
    /** A card, a stack, a selection or a rubber band is held from the press until the release. */
    readonly onHoldChange?: (holding: boolean) => void;
    /**
     * The parent a drag that picks this node up moves instead, or null: a stack's front card
     * carries its stack. The drag handlers then see the parent in place of its children.
     */
    readonly carrierOf?: (node: N) => string | null;
    /** What a rubber band over `box`, in screen pixels, selects: what it touches as drawn. */
    readonly selectInBox?: (box: GraphRect) => ReadonlySet<string>;
  },
) {
  const {
    nodes,
    arrangement,
    arrangeNodes,
    edgesFor,
    animateLayout,
    onNodesChange,
    onSelectionCommit,
    onHoldChange,
    carrierOf,
    onSelectionStart,
    onSelectionEnd,
    onNodeDragStart,
    onNodeDrag,
    onNodeDragStop,
    onPointerDownCapture,
    selectInBox,
    ...rest
  } = props;
  const [shown, setShown] = useState(nodes);
  const [holding, setHolding] = useState(false);
  const held = useRef<{ readonly from: ReadonlySet<string>; readonly now: Set<string> } | null>(
    null,
  );
  const nodeDrag = useRef(false);
  const carry = useRef<GraphCarry | null>(null);
  const press = useRef<XYPosition>({ x: 0, y: 0 });
  const band = useRef<GraphBand | null>(null);
  const flow = useReactFlow<N, E>();
  const arranged = useGraphSignal(arrangement, (value) => value);
  const merged = mergeGraphFlowNodes(shown, arrangeNodes(nodes, arranged), {
    keepSelection: holding,
    keepPlaces: holding,
  });
  if (merged !== shown) setShown(merged);
  const [layout, setLayout] = useState(GRAPH_LAYOUT_AT_REST);
  const nextLayout = retargetGraphLayout(layout, merged, {
    animate: animateLayout,
    stagger: GRAPH_STAGGER_MS,
  });
  if (nextLayout !== layout) setLayout(nextLayout);
  const drawn = drawGraphLayout(nextLayout, merged, ENTERING_CLASS_NAME);
  const moving = nextLayout.moving.size > 0;
  const entering = nextLayout.entering.size > 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops the pop-in class once the cards that appeared have finished popping in, so later renders leave them alone
  useEffect(() => {
    if (!entering) return;
    const timer = setTimeout(() => setLayout(settleGraphEntering), ENTERING_MS);
    return () => clearTimeout(timer);
  }, [entering]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- steps cards still on their way to a new place once per frame, and stops when every card has arrived
  useEffect(() => {
    if (!moving) return;
    let frame = 0;
    let last: number | null = null;
    const tick = (now: number) => {
      const elapsed = last === null ? 16 : now - last;
      last = now;
      setLayout((current) => stepGraphLayout(current, elapsed));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [moving]);
  const [shownEdges, setShownEdges] = useState<E[]>([]);
  const edges = mergeGraphFlowEdges(shownEdges, edgesFor(arranged));
  if (edges !== shownEdges) setShownEdges(edges);

  const hold = () => {
    const from = selectedIds(nodes);
    held.current = { from, now: new Set(from) };
    setHolding(true);
    onHoldChange?.(true);
  };
  const release = () => {
    const gesture = held.current;
    held.current = null;
    nodeDrag.current = false;
    setHolding(false);
    onHoldChange?.(false);
    if (gesture !== null && !sameIds(gesture.from, gesture.now)) onSelectionCommit(gesture.now);
  };

  const moveBand = (pointer: XYPosition) => {
    const state = band.current;
    const gesture = held.current;
    if (state === null || gesture === null || selectInBox === undefined) return;
    const box = graphBoxBetween(flow.flowToScreenPosition(state.from), pointer);
    const next = graphBoxSelection(state.before, selectInBox(box), state.additive);
    if (sameIds(next, gesture.now)) return;
    gesture.now.clear();
    for (const id of next) gesture.now.add(id);
    setShown((current) =>
      applyGraphFlowChanges(
        current,
        current.flatMap((node): NodeChange<N>[] =>
          (node.selected === true) === next.has(node.id)
            ? []
            : [{ id: node.id, type: "select", selected: next.has(node.id) }],
        ),
        { select: true },
      ),
    );
  };

  const startBand = (event: PointerEvent<HTMLDivElement>) => {
    const stop = new AbortController();
    band.current = {
      from: flow.screenToFlowPosition(pointerOf(event)),
      before: selectedIds(nodes),
      additive: event.shiftKey,
      started: false,
    };
    hold();
    window.addEventListener(
      "pointermove",
      (move) => {
        if (band.current?.started === true) moveBand(pointerOf(move));
      },
      { signal: stop.signal },
    );
    window.addEventListener(
      "pointerup",
      () => {
        stop.abort();
        if (band.current === null) return;
        band.current = null;
        release();
      },
      { once: true },
    );
  };

  const applyChanges = (given: NodeChange<N>[]) => {
    const changes =
      band.current?.started === true ? given.filter((change) => change.type !== "select") : given;
    const gesture = held.current;
    setShown((current) => applyGraphFlowChanges(current, changes, { select: gesture !== null }));
    if (gesture === null) {
      onNodesChange(changes);
      return;
    }
    for (const change of changes) {
      if (change.type !== "select") continue;
      if (change.selected) gesture.now.add(change.id);
      else gesture.now.delete(change.id);
    }
    onNodesChange(changes.filter((change) => change.type !== "select"));
  };

  /** Moves what the drag holds to follow the pointer, in screen pixels, at `pointer` when given. */
  const follow = (pointer: XYPosition | null, dragging: boolean) => {
    const state = carry.current;
    if (state === null) return;
    if (pointer !== null) state.pointer = pointer;
    const at = flow.screenToFlowPosition(state.pointer);
    if (dragging && at.x === state.at.x && at.y === state.at.y) return;
    state.at = at;
    applyChanges(
      [...graphHeldPositions(state.starts, state.from, at)].map(([id, position]) => ({
        id,
        type: "position",
        position,
        dragging,
      })),
    );
  };

  /** The nodes the drag holds, each carried parent in place of its children, where they are now. */
  const heldNodes = (dragged: N[], dragging: boolean) => {
    const state = carry.current;
    if (state === null) return dragged;
    const placed = graphHeldPositions(state.starts, state.from, state.at);
    return [...placed].flatMap(([id, position]) => {
      const node =
        dragged.find((candidate) => candidate.id === id) ??
        shown.find((candidate) => candidate.id === id);
      return node ? [{ ...node, position, dragging }] : [];
    });
  };

  return (
    <ReactFlow<N, E>
      {...rest}
      nodes={drawn}
      edges={edges}
      onPointerDownCapture={(event) => {
        press.current = pointerOf(event);
        onPointerDownCapture?.(event);
        if (
          selectInBox !== undefined &&
          rest.selectionOnDrag === true &&
          event.button === 0 &&
          event.target instanceof Element &&
          event.target.classList.contains("react-flow__pane")
        ) {
          startBand(event);
          return;
        }
        if (
          event.button !== 0 ||
          !(event.target instanceof Element) ||
          event.target.closest(".react-flow__node") === null
        ) {
          return;
        }
        hold();
        // A press that never becomes a drag ends here; a click then selects as usual.
        window.addEventListener(
          "pointerup",
          () => {
            if (!nodeDrag.current) release();
          },
          { once: true },
        );
      }}
      onNodesChange={(changeset) => {
        const state = carry.current;
        const changes = [...changeset];
        applyChanges(
          state === null
            ? changes
            : changes.filter(
                (change) =>
                  change.type !== "position" ||
                  (!state.starts.has(change.id) && !state.children.has(change.id)),
              ),
        );
      }}
      onNodeDragStart={(event, node, dragged) => {
        nodeDrag.current = true;
        const starts = new Map<string, XYPosition>();
        for (const picked of dragged) {
          const carrier = carrierOf?.(picked) ?? null;
          const parent = shown.find((candidate) => candidate.id === carrier);
          starts.set(parent?.id ?? picked.id, parent?.position ?? picked.position);
        }
        const from = flow.screenToFlowPosition(press.current);
        const stop = new AbortController();
        carry.current = {
          from,
          at: from,
          pointer: pointerOf(event),
          starts,
          children: new Set(
            shown
              .filter((child) => child.parentId !== undefined && starts.has(child.parentId))
              .map((child) => child.id),
          ),
          stop,
        };
        window.addEventListener("pointermove", (move) => follow(pointerOf(move), true), {
          signal: stop.signal,
        });
        follow(null, true);
        onNodeDragStart?.(event, node, heldNodes(dragged, true));
      }}
      onNodeDrag={(event, node, dragged) => {
        follow(null, true);
        onNodeDrag?.(event, node, heldNodes(dragged, true));
      }}
      onNodeDragStop={(event, node, dragged) => {
        follow(null, false);
        const nodes = heldNodes(dragged, false);
        const state = carry.current;
        if (state !== null && (state.at.x !== state.from.x || state.at.y !== state.from.y)) {
          swallowNextClick();
        }
        carry.current?.stop.abort();
        carry.current = null;
        release();
        onNodeDragStop?.(event, node, nodes);
      }}
      onSelectionStart={(event) => {
        if (band.current === null) hold();
        else band.current.started = true;
        onSelectionStart?.(event);
      }}
      onSelectionEnd={(event) => {
        band.current = null;
        release();
        onSelectionEnd?.(event);
      }}
    />
  );
}
