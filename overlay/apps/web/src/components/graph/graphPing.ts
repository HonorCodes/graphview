import { useEffect, useRef, useState } from "react";

import {
  graphNextPingAt,
  nextGraphPingEpisode,
  type GraphPingEpisode,
} from "./graphNeedsYou.logic";

/**
 * The ring a waiting card shows now, as the time it started, or null: one when the session starts
 * to wait while the card is drawn, then one every twelve seconds until the user selects the
 * card or opens its window, or the wait ends. Nothing rings without motion. The second value
 * clears a ring once it has played.
 */
export function useGraphPing(waiting: boolean, attended: boolean, motion: boolean) {
  const [ring, setRing] = useState<number | null>(null);
  const episode = useRef<GraphPingEpisode | null>(null);
  const looked = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts a ring when the session starts to wait and keeps the re-ping timer; both run on the clock, outside render
  useEffect(() => {
    const now = Date.now();
    const before = episode.current;
    episode.current = nextGraphPingEpisode(before, { waiting, attended, now });
    const first = !looked.current;
    looked.current = true;
    if (!motion) return;
    if (!first && before === null && episode.current?.attended === false) setRing(now);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      const at = graphNextPingAt(episode.current, Date.now());
      if (at === null) return;
      timer = setTimeout(() => {
        setRing(Date.now());
        schedule();
      }, at - Date.now());
    };
    schedule();
    return () => clearTimeout(timer);
  }, [waiting, attended, motion]);
  const clear = (shown: number) => setRing((current) => (current === shown ? null : current));
  return [waiting && !attended && motion ? ring : null, clear] as const;
}
