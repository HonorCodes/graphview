import type { CSSProperties } from "react";

/** A group's hue as the `--graph-hue` the board's classes read. */
export function graphHueStyle(hue: number | null): CSSProperties | undefined {
  return hue === null ? undefined : ({ "--graph-hue": `var(--graph-hue-${hue})` } as CSSProperties);
}
