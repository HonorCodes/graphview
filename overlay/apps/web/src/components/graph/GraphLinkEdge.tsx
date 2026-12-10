import { useInternalNode, type Edge, type EdgeProps, type InternalNode } from "@xyflow/react";
import type { CSSProperties } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { createGraphSignal, useGraphSignal, type GraphSignal } from "./graphSignal";
import { cn } from "~/lib/utils";
import { graphHueStyle } from "./graphHue";
import type { GraphSessionNodeType } from "./GraphSessionNode";
import type { GraphStackNodeType } from "./GraphStackNode";
import { graphLinkCurve, graphLinkPath } from "./graphCurve.logic";
import { graphLinkRecency, graphQuietLinkStrength } from "./graphLinks.logic";
import {
  createGraphWindowPointer,
  useGraphWindowPointer,
  type GraphWindowPointer,
} from "./graphWindowPointer";
import type { GraphLinkStyle, GraphLinkVisibility } from "./graphViewPreferences";
import { graphStackCardRects, type GraphRect } from "./GraphView.logic";

type GraphLinkEndNode = GraphSessionNodeType | GraphStackNodeType;

export interface GraphLinkEdgeData {
  readonly [key: string]: unknown;
  /** One of its sessions is selected. */
  readonly emphasised: boolean;
  /** Every session this edge stands for, and its two ends; hovering any of them lights it. */
  readonly ends: readonly string[];
  readonly hovered: GraphSignal<string | null>;
  readonly linkId: string;
  /** How far the curve bows to the left of source to target, to pass between the cards. */
  readonly sag: number;
  /** A message run on this edge, travelling from target to source when `reverse` is set. */
  readonly run: {
    readonly id: number;
    readonly reverse: boolean;
    readonly hue: number | null;
  } | null;
  /** Off under reduced motion and far out: a run then only lights the line briefly. */
  readonly animated: boolean;
  /** Far out, where the line is drawn heavier so it still reads between shapes. */
  readonly far: boolean;
  readonly onRunEnd: (linkId: string) => void;
  readonly look: GraphLinkStyle;
  /** Which links show: all at rest, only recently active and focused ones, or none. */
  readonly visibility: GraphLinkVisibility;
  /** One end is a hub. */
  readonly hubLink: boolean;
  /** How strongly the quiet line shows at rest in Auto. */
  readonly rest: number;
  /** Which end is the hub, where a quiet line fades towards neutral. */
  readonly hubEnd: "source" | "target" | null;
  /** The topic hue of the source end and of the target end. */
  readonly hues: readonly [number | null, number | null];
  /** Whose session window has the keyboard; that card's links light as if it were focused. */
  readonly pointer: GraphWindowPointer;
  /** How many session links this one line stands for. */
  readonly merged: number;
  /** When a message last crossed any link this line stands for, in epoch milliseconds. */
  readonly lastActiveAt: number | null;
  /** The time, stepped at a low rate, that recency is read against. */
  readonly clock: GraphSignal<number>;
}

export type GraphLinkEdgeType = Edge<GraphLinkEdgeData, "link">;

const DOT_COUNT = 3;
/** The mock's run: each dot crosses in 1.3 s, 120 ms behind the one before, fainter each. */
const DOT_TRAVEL_MS = 1300;
const DOT_STAGGER_MS = 120;
/** The line stays lit this long after the last dot arrives. */
const AFTERGLOW_MS = 800;
const DOT_FRAMES = 24;
const HIGHLIGHT_ONLY_MS = 400;
const NO_HOVER = createGraphSignal<string | null>(null);
const NO_CLOCK = createGraphSignal(0);
const NO_POINTER = createGraphWindowPointer();
/** A quiet line's colour at a lane's end: its topic hue lifted towards the text colour. */
function quietEndColour(hue: number | null): string {
  return hue === null
    ? "color-mix(in srgb, var(--foreground) 70%, transparent)"
    : `color-mix(in srgb, var(--graph-hue-${hue}) 80%, var(--foreground))`;
}
/** A quiet line's colour at its hub's end. */
const QUIET_HUB_END = "color-mix(in srgb, var(--foreground) 40%, transparent)";

/** The cards a node draws, on the board: a stack's cards without its tab, or the card itself. */
function drawnCards(node: InternalNode<GraphLinkEndNode>): GraphRect[] {
  const origin = node.internals.positionAbsolute;
  const own = node.internals.userNode;
  if (own.type === "stack") {
    return graphStackCardRects(own.data.count).map((rect) => ({
      ...rect,
      x: rect.x + origin.x,
      y: rect.y + origin.y,
    }));
  }
  return [
    {
      x: origin.x,
      y: origin.y,
      width: node.measured.width ?? 0,
      height: node.measured.height ?? 0,
    },
  ];
}

/** A dotted curve between the nearest points of two cards or stacks, under the cards. */
export function GraphLinkEdge({ id, source, target, data }: EdgeProps<GraphLinkEdgeType>) {
  const sourceNode = useInternalNode<GraphLinkEndNode>(source);
  const targetNode = useInternalNode<GraphLinkEndNode>(target);
  const hovered = useGraphSignal(
    data?.hovered ?? NO_HOVER,
    (key) => key !== null && data?.ends.includes(key) === true,
  );
  const recency = useGraphSignal(data?.clock ?? NO_CLOCK, (now) =>
    graphLinkRecency(now, data?.lastActiveAt ?? null),
  );
  const windowFocused = useGraphWindowPointer(
    data?.pointer ?? NO_POINTER,
    (state) => state.focusedWindow !== null && data?.ends.includes(state.focusedWindow) === true,
  );
  if (!sourceNode || !targetNode || !data) return null;
  const curve = graphLinkCurve(drawnCards(sourceNode), drawnCards(targetNode), data.sag);
  const path = graphLinkPath(curve);
  const focused = data.emphasised || hovered || windowFocused;
  const lit = focused || data.run !== null;
  const strength = graphQuietLinkStrength({
    mode: data.visibility,
    rest: data.rest,
    recency,
    focused,
    running: data.run !== null,
  });
  const shown = data.look === "quiet" ? strength > 0 : lit || data.visibility === "auto";
  const run = data.run ? (
    <GraphEdgeRun
      key={data.run.id}
      path={path}
      reverse={data.run.reverse}
      hue={data.run.hue}
      animated={data.animated}
      onEnd={() => data.onRunEnd(data.linkId)}
    />
  ) : null;
  if (!shown) return <g>{run}</g>;
  if (data.look === "quiet") {
    const gradient = `graph-link-${id.replace(/[^\w-]/g, "_")}`;
    const [sourceHue, targetHue] = data.hues;
    const from = data.hubEnd === "source" ? QUIET_HUB_END : quietEndColour(sourceHue);
    const to = data.hubEnd === "target" ? QUIET_HUB_END : quietEndColour(targetHue);
    return (
      <g>
        <defs>
          <linearGradient
            id={gradient}
            gradientUnits="userSpaceOnUse"
            x1={curve.from.x}
            y1={curve.from.y}
            x2={curve.to.x}
            y2={curve.to.y}
          >
            <stop offset="0" style={{ stopColor: from }} />
            <stop offset="1" style={{ stopColor: to }} />
          </linearGradient>
        </defs>
        <path
          d={path}
          fill="none"
          stroke={`url(#${gradient})`}
          data-graph-link="quiet"
          data-graph-link-hub={data.hubLink ? "" : undefined}
          data-graph-link-lit={lit ? "" : undefined}
          vectorEffect="non-scaling-stroke"
          strokeLinecap="round"
          strokeWidth={data.merged > 1 ? 2 : 1.5}
          style={{ "--graph-link-rest": `${strength}` } as CSSProperties}
        />
        {run}
      </g>
    );
  }
  return (
    <g>
      <path
        d={path}
        fill="none"
        strokeLinecap="round"
        strokeDasharray={data.far ? "2 5" : "1 5"}
        vectorEffect="non-scaling-stroke"
        strokeWidth={(lit ? 2.25 : 1.75) + (data.far ? 0.75 : 0)}
        style={graphHueStyle(data.run?.hue ?? null)}
        className={cn(
          "transition-[stroke,stroke-width] duration-500 ease-(--graph-ease)",
          data.run !== null && data.run.hue !== null
            ? "stroke-graph-hue"
            : lit
              ? "stroke-foreground/80"
              : data.far
                ? "stroke-muted-foreground"
                : "stroke-muted-foreground/60",
        )}
      />
      {run}
    </g>
  );
}

function GraphEdgeRun(props: {
  readonly path: string;
  readonly reverse: boolean;
  readonly hue: number | null;
  readonly animated: boolean;
  readonly onEnd: () => void;
}) {
  const end = useStableCallback(props.onEnd);
  // Stable, so a board render never restarts the run; it starts once, when the run mounts.
  const start = useStableCallback((group: SVGGElement | null) => {
    if (!group) return;
    if (!props.animated) {
      const timer = setTimeout(end, HIGHLIGHT_ONLY_MS);
      return () => clearTimeout(timer);
    }
    const track = group.querySelector("path");
    if (!track) return;
    const length = track.getTotalLength();
    const frames = Array.from({ length: DOT_FRAMES + 1 }, (_, index) => {
      const progress = index / DOT_FRAMES;
      const point = track.getPointAtLength((props.reverse ? 1 - progress : progress) * length);
      return {
        offset: progress,
        transform: `translate(${point.x}px, ${point.y}px)`,
        opacity: Math.min(1, progress / 0.14, (1 - progress) / 0.14),
      };
    });
    const runs = [...group.querySelectorAll("circle")].map((dot, index) =>
      dot.animate(
        frames.map((frame) => ({ ...frame, opacity: frame.opacity * (1 - index * 0.2) })),
        {
          duration: DOT_TRAVEL_MS,
          delay: index * DOT_STAGGER_MS,
          easing: "cubic-bezier(0.45, 0, 0.55, 1)",
          fill: "both",
        },
      ),
    );
    let cancelled = false;
    let afterglow: ReturnType<typeof setTimeout> | undefined;
    void Promise.all(runs.map((run) => run.finished)).then(
      () => {
        if (!cancelled) afterglow = setTimeout(end, AFTERGLOW_MS);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      clearTimeout(afterglow);
      for (const run of runs) run.cancel();
    };
  });
  return (
    <g ref={start} data-graph-message-run="" style={graphHueStyle(props.hue)}>
      {props.animated ? (
        <>
          <path d={props.path} fill="none" stroke="none" />
          {Array.from({ length: DOT_COUNT }, (_, index) => (
            <circle
              key={index}
              r={3.3}
              opacity={0}
              className={props.hue === null ? "fill-foreground" : "fill-graph-hue"}
            />
          ))}
        </>
      ) : null}
    </g>
  );
}
