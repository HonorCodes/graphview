import { useGT } from "gt-react";
import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { createGraphSignal, useGraphSignal, type GraphSignal } from "./graphSignal";
import {
  graphOffscreenLayout,
  type GraphEdgeSide,
  type GraphNeedsYouStatus,
} from "./graphNeedsYou.logic";
import { GRAPH_NEEDS_YOU_ICON, GRAPH_STATUS_COLOR } from "./GraphSessionNode";

export interface GraphOffscreenTarget {
  readonly key: string;
  readonly status: GraphNeedsYouStatus;
  readonly title: string;
  /** The card's place on the board. */
  readonly rect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface GraphOffscreenState {
  readonly viewport: { readonly x: number; readonly y: number; readonly zoom: number };
  readonly area: { readonly width: number; readonly height: number };
  /** The sessions that need the user, most urgent first. */
  readonly targets: readonly GraphOffscreenTarget[];
}

export function createGraphOffscreen(): GraphSignal<GraphOffscreenState> {
  return createGraphSignal<GraphOffscreenState>({
    viewport: { x: 0, y: 0, zoom: 1 },
    area: { width: 0, height: 0 },
    targets: [],
  });
}

const CHIP = { width: 176, height: 28 };
const MARGIN = 10;
const GAP = 6;
const MAX_PER_SIDE = 4;

function layoutOf(state: GraphOffscreenState) {
  const { viewport } = state;
  return graphOffscreenLayout({
    area: state.area,
    targets: state.targets.map((target) => ({
      key: target.key,
      rect: {
        x: target.rect.x * viewport.zoom + viewport.x,
        y: target.rect.y * viewport.zoom + viewport.y,
        width: target.rect.width * viewport.zoom,
        height: target.rect.height * viewport.zoom,
      },
    })),
    chip: CHIP,
    margin: MARGIN,
    gap: GAP,
    maxPerSide: MAX_PER_SIDE,
  });
}

const ARROW: Record<GraphEdgeSide, typeof ArrowUpIcon> = {
  top: ArrowUpIcon,
  right: ArrowRightIcon,
  bottom: ArrowDownIcon,
  left: ArrowLeftIcon,
};

/**
 * A chip on the board's edge for each session that needs the user while its card is out of
 * view, pointing the way to it; a click glides there and selects it.
 */
export function GraphOffscreenChips(props: {
  readonly state: GraphSignal<GraphOffscreenState>;
  readonly onSelect: (key: string) => void;
}) {
  const gt = useGT();
  // The view changes on every frame of a pan; the chips only when where they sit does.
  const shown = useGraphSignal(props.state, (state) =>
    JSON.stringify({ layout: layoutOf(state), targets: state.targets }),
  );
  const { layout, targets } = JSON.parse(shown) as {
    readonly layout: ReturnType<typeof layoutOf>;
    readonly targets: GraphOffscreenState["targets"];
  };
  const byKey = new Map(targets.map((target) => [target.key, target] as const));
  return (
    <div data-graph-offscreen="" className="pointer-events-none absolute inset-0 z-10">
      {layout.chips.map((chip) => {
        const target = byKey.get(chip.key);
        if (!target) return null;
        const Icon = GRAPH_NEEDS_YOU_ICON[target.status];
        const Arrow = ARROW[chip.side];
        return (
          <button
            key={chip.key}
            type="button"
            data-graph-offscreen-chip={chip.key}
            onClick={() => props.onSelect(chip.key)}
            style={
              {
                left: chip.x,
                top: chip.y,
                width: CHIP.width,
                height: CHIP.height,
                "--label": GRAPH_STATUS_COLOR[target.status],
              } as CSSProperties
            }
            className="pointer-events-auto absolute flex items-center gap-1.5 rounded-full border border-(--label)/60 bg-card px-2.5 text-xs font-medium text-foreground shadow-md/15 transition-colors hover:bg-accent"
          >
            <Icon aria-hidden className="size-3.5 shrink-0 text-(--label)" />
            <span className="min-w-0 flex-1 truncate text-start">{target.title}</span>
            <Arrow aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        );
      })}
      {layout.overflow.map((more) => (
        <button
          key={`more-${more.side}`}
          type="button"
          data-graph-offscreen-more={more.side}
          aria-label={gt`${{ count: more.keys.length }} more need you`}
          onClick={() => props.onSelect(more.keys[0]!)}
          style={{ left: more.x, top: more.y, height: CHIP.height }}
          className="pointer-events-auto absolute flex items-center rounded-full border border-border bg-card px-2.5 text-xs font-medium text-foreground tabular-nums shadow-md/15 hover:bg-accent"
        >
          {`+${more.keys.length}`}
        </button>
      ))}
    </div>
  );
}
