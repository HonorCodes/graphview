import type { Node, NodeProps } from "@xyflow/react";
import { part, plural, useGT } from "gt-react";
import { MessageCircleQuestionIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { GraphGroupNameInput } from "./GraphNameInput";
import { graphHueStyle } from "./graphHue";
import type { GraphNeedsYouStatus } from "./graphNeedsYou.logic";
import { GRAPH_STATUS_COLOR, GraphNodeHandles, GraphPinMarker } from "./GraphSessionNode";
import { useGraphSignal, type GraphSignal } from "./graphSignal";
import { GraphTopicLabel } from "./GraphTopicLabel";
import { type GraphZoomLevel } from "./graphZoom.logic";

export interface GraphStackData {
  readonly [key: string]: unknown;
  readonly groupId: string;
  readonly name: string;
  readonly hue: number;
  readonly count: number;
  readonly needsYou: number;
  /** What the front card waits for, when it waits on the user: the stack then glows too. */
  readonly frontNeedsYou: GraphNeedsYouStatus | null;
  readonly renaming: boolean;
  /** Whether the tab names its topic; hidden, it is a slim handle in the topic's hue. */
  readonly label: boolean;
  readonly dropTarget: GraphSignal<string | null>;
  readonly onRenameStart: (groupId: string) => void;
  readonly onRenameEnd: (groupId: string, name: string | null) => void;
  readonly level: GraphZoomLevel;
  /** Its sessions' titles, listed when its label is hovered far out. */
  readonly titles: readonly string[];
  /** Pinned where it is: no layout, Tidy included, moves it. */
  readonly pinned: boolean;
}

export type GraphStackNodeType = Node<GraphStackData, "stack">;

export function GraphStackNode({ id, data, selected }: NodeProps<GraphStackNodeType>) {
  const gt = useGT();
  const dropTarget = useGraphSignal(data.dropTarget, (target) => target === id);
  const chip = data.level === "chips";
  const labels = data.level === "labels";
  return (
    <div
      style={{
        ...graphHueStyle(data.hue),
        ...(data.frontNeedsYou === null
          ? {}
          : { "--label": GRAPH_STATUS_COLOR[data.frontNeedsYou] }),
      }}
      data-graph-stack-needs-you={data.frontNeedsYou ?? undefined}
      className="relative size-full"
    >
      <GraphNodeHandles />
      {labels ? (
        <GraphTopicLabel
          name={data.name}
          hue={data.hue}
          count={data.count}
          needsYou={data.needsYou}
          hub={false}
          selected={selected}
          titles={data.titles}
          index={0}
        />
      ) : null}
      <div
        data-graph-stack-tab=""
        onDoubleClick={() => data.onRenameStart(data.groupId)}
        className={cn(
          "absolute top-0.5 left-0 flex transition-opacity duration-(--graph-move)",
          chip && "origin-bottom-left scale-(--graph-chip-scale)",
          labels && "pointer-events-none opacity-0",
        )}
      >
        {data.label || data.renaming ? (
          <div
            data-graph-stack-tab-body=""
            className="flex h-5.5 cursor-grab items-center gap-1.5 rounded-md border border-graph-hue/40 bg-card bg-linear-to-r from-graph-hue/14 to-graph-hue/14 px-2 text-xs font-medium text-foreground"
          >
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-(--graph-hue)" />
            {data.renaming ? (
              <GraphGroupNameInput
                name={data.name}
                onDone={(name) => data.onRenameEnd(data.groupId, name)}
              />
            ) : (
              <span className="max-w-40 truncate">{data.name}</span>
            )}
            <span className="text-muted-foreground tabular-nums">{data.count}</span>
            {data.needsYou > 0 ? (
              <span
                aria-label={gt`${plural(
                  { count: data.needsYou },
                  {
                    one: part`${{ count: data.needsYou }} session needs you`,
                    other: part`${{ count: data.needsYou }} sessions need you`,
                  },
                )}`}
                className="inline-flex items-center gap-0.5 rounded-sm bg-needs-you/18 px-1 font-semibold text-needs-you tabular-nums"
              >
                <MessageCircleQuestionIcon aria-hidden className="size-3" />
                {data.needsYou}
              </span>
            ) : null}
          </div>
        ) : (
          <div
            aria-label={data.name}
            data-graph-stack-tab-body=""
            className="mt-2.5 h-1.5 w-10 cursor-grab rounded-full bg-graph-hue/70"
          />
        )}
        {data.pinned ? <GraphPinMarker className="ml-1 self-center" /> : null}
      </div>
      <div
        data-graph-stack-body=""
        className={cn(
          "absolute inset-x-0 top-7.5 bottom-0 rounded-xl",
          dropTarget && "ring-2 ring-primary ring-inset",
        )}
      />
    </div>
  );
}
