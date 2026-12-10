import { MiniMap, Panel, type MiniMapProps, type Node } from "@xyflow/react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import type { GraphOverviewState } from "./graphOverview";
import { useGraphSignal } from "./graphSignal";

/**
 * The board overview at the bottom left, mounted only while it shows or fades out, so a pan or a
 * zoom re-renders nothing but this when the view empties or fills.
 */
export function GraphOverviewMap<N extends Node>(
  props: { readonly overview: GraphOverviewState } & Pick<MiniMapProps<N>, "onClick" | "nodeColor">,
) {
  const { overview, ...minimap } = props;
  const mounted = useGraphSignal(overview.mounted, (value) => value);
  const shown = useGraphSignal(overview.shown, (value) => value);
  if (!mounted) return null;
  return (
    <MiniMap<N>
      {...minimap}
      position="bottom-left"
      pannable
      zoomable
      className={cn(
        "transition-opacity duration-(--graph-fade) ease-(--graph-ease) starting:opacity-0 motion-reduce:transition-none",
        !shown && "pointer-events-none opacity-0",
      )}
    />
  );
}

/** The legend's corner, kept clear of the overview below it while the overview shows. */
export function GraphLegendPanel(props: {
  readonly overview: GraphOverviewState;
  readonly children: ReactNode;
}) {
  const shown = useGraphSignal(props.overview.shown, (value) => value);
  return (
    <Panel
      position="top-left"
      className={cn(
        "flex max-h-[calc(100%-2rem)] flex-col",
        shown && "max-h-[calc(100%-var(--graph-overview-reserve))]",
      )}
    >
      {props.children}
    </Panel>
  );
}
