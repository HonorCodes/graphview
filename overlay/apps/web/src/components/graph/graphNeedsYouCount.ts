import { createGraphSignal } from "./graphSignal";

/** How many live sessions wait on the user, kept by the app shell's watcher for the sidebar. */
export const graphNeedsYouCount = createGraphSignal(0);
