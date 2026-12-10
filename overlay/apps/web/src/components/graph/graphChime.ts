import { playNotificationSound } from "~/threadNotifications";
import type { GraphChimeVolume } from "./graphViewPreferences";

const GAIN: Record<GraphChimeVolume, number> = { quiet: 0.35, normal: 0.8 };

/**
 * The sound for a session that starts to wait on the user: the app's own input alert, at the
 * chosen volume. It plays only once audio is unlocked by a gesture, and fails silently before.
 */
export function playGraphNeedsYouChime(volume: GraphChimeVolume) {
  void playNotificationSound("input", () => true, GAIN[volume]);
}
