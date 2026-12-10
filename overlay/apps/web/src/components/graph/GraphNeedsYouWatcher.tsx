import { useEffect, useRef } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { hasNotificationSound, unlockNotificationAudio } from "~/threadNotifications";
import { playGraphNeedsYouChime } from "./graphChime";
import {
  GRAPH_CHIME_START,
  graphNeedsYouStatus,
  observeGraphNeedsYou,
} from "./graphNeedsYou.logic";
import { graphNeedsYouCount } from "./graphNeedsYouCount";
import { useGraphChimeEnabled, useGraphChimeVolume } from "./graphViewPreferences";
import { useGraphSessions } from "./useGraphSessions";

/** The session in the focused board window, if the board has focus there. */
function focusedWindowSession(): string | null {
  return (
    document.activeElement?.closest<HTMLElement>("[data-graph-window]")?.dataset.graphWindow ?? null
  );
}

/**
 * Watches every live session from the app's shell, in any view: counts those that need the
 * user, and chimes when one starts to. The app's own notification sound, when chosen in
 * settings, already sounds for these, so this one then stays silent.
 */
export function GraphNeedsYouWatcher(props: { readonly shownThreadKey: string | null }) {
  const sessions = useGraphSessions();
  const [chimeEnabled] = useGraphChimeEnabled();
  const [volume] = useGraphChimeVolume();
  const appSound = useClientSettings((settings) => hasNotificationSound(settings.notificationMode));
  const detector = useRef(GRAPH_CHIME_START);
  const statuses = new Map(sessions.map((session) => [session.key, session.status] as const));
  const waiting = sessions.filter((session) => graphNeedsYouStatus(session.status) !== null).length;
  const sounding = chimeEnabled && !appSound;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- compares each new list of sessions with the last one the shell saw, outside render, and plays the chime as that side effect
  useEffect(() => {
    graphNeedsYouCount.set(waiting);
    const focused = document.visibilityState === "visible" && document.hasFocus();
    const result = observeGraphNeedsYou(detector.current, {
      statuses,
      watched: focused ? (focusedWindowSession() ?? props.shownThreadKey) : null,
      now: Date.now(),
    });
    detector.current = result.detector;
    if (result.chime && sounding) playGraphNeedsYouChime(volume);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- browsers start audio only from a gesture, so the first pointer press or key press after the chime is turned on opens it
  useEffect(() => {
    if (!sounding) return;
    document.addEventListener("pointerdown", unlockNotificationAudio);
    document.addEventListener("keydown", unlockNotificationAudio);
    return () => {
      document.removeEventListener("pointerdown", unlockNotificationAudio);
      document.removeEventListener("keydown", unlockNotificationAudio);
    };
  }, [sounding]);
  return null;
}
