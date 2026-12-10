import { part, plural, useGT } from "gt-react";
import { MessageCircleQuestionIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { graphHueStyle } from "./graphHue";

/**
 * What the board draws for a topic, or for a session with none, once it is zoomed out too far to
 * read cards: the topic's tab alone, centred where its stack or card sits and kept at a readable
 * size by `--graph-label-scale`. Hovering it lists the sessions it stands for.
 */
export function GraphTopicLabel(props: {
  readonly name: string;
  /** The topic's hue; null for a session with no topic, drawn neutral. */
  readonly hue: number | null;
  /** Sessions in the topic; null for a session with no topic. */
  readonly count: number | null;
  readonly needsYou: number;
  /** A session linked into several topics, drawn dashed. */
  readonly hub: boolean;
  readonly selected: boolean;
  readonly titles: readonly string[];
  readonly index: number;
}) {
  const gt = useGT();
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <SharedTooltipTrigger
        render={
          <div
            data-graph-label=""
            data-graph-hub={props.hub ? "" : undefined}
            style={{ ...graphHueStyle(props.hue), animationDelay: `${props.index * 24}ms` }}
            className={cn(
              "pointer-events-auto flex h-6 max-w-28 shrink-0 cursor-grab items-center gap-1 rounded-md border bg-card px-1.5 text-xs font-medium whitespace-nowrap text-foreground shadow-md/10",
              "scale-(--graph-label-scale) transition-[box-shadow,border-color] duration-150",
              props.hue === null
                ? "border-muted-foreground/40 text-muted-foreground"
                : "border-graph-hue/45 bg-linear-to-r from-graph-hue/16 to-graph-hue/16",
              props.hub && "border-dashed border-muted-foreground/70",
              props.selected && "ring-2 ring-ring",
            )}
          />
        }
        label={props.titles.join("\n")}
      >
        {props.hue !== null ? (
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-(--graph-hue)" />
        ) : null}
        <span className="min-w-0 truncate">{props.name}</span>
        {props.count !== null ? (
          <span className="text-muted-foreground tabular-nums">{props.count}</span>
        ) : null}
        {props.needsYou > 0 ? (
          <span
            aria-label={gt`${plural(
              { count: props.needsYou },
              {
                one: part`${{ count: props.needsYou }} session needs you`,
                other: part`${{ count: props.needsYou }} sessions need you`,
              },
            )}`}
            className={cn(
              "inline-flex shrink-0 items-center rounded-sm px-0.5 font-semibold text-needs-you tabular-nums",
              "bg-needs-you/18",
            )}
          >
            <MessageCircleQuestionIcon aria-hidden className="size-2.5" />
            {props.needsYou}
          </span>
        ) : null}
      </SharedTooltipTrigger>
    </div>
  );
}
