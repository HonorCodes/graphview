import { createGraphSignal, type GraphSignal } from "./graphSignal";

/**
 * When the board overview shows: always while pinned on, otherwise only once the view has shown
 * nothing for `emptyDelayMs`, so panning across a gap never flashes it. It leaves at once and
 * stays mounted for `fadeMs` while it fades out.
 */
export interface GraphOverviewState {
  readonly shown: GraphSignal<boolean>;
  readonly mounted: GraphSignal<boolean>;
  readonly setEmpty: (empty: boolean) => void;
  readonly setPinned: (pinned: boolean) => void;
}

export function createGraphOverview(options: {
  readonly emptyDelayMs: number;
  readonly fadeMs: () => number;
}): GraphOverviewState {
  const shown = createGraphSignal(false);
  const mounted = createGraphSignal(false);
  let empty = false;
  let pinned = false;
  let appear: ReturnType<typeof setTimeout> | undefined;
  let unmount: ReturnType<typeof setTimeout> | undefined;
  const show = (value: boolean) => {
    if (value) {
      clearTimeout(unmount);
      mounted.set(true);
      shown.set(true);
      return;
    }
    if (!shown.get()) return;
    shown.set(false);
    clearTimeout(unmount);
    unmount = setTimeout(() => mounted.set(false), options.fadeMs());
  };
  const update = () => {
    clearTimeout(appear);
    if (pinned) show(true);
    else if (!empty) show(false);
    else if (!shown.get()) appear = setTimeout(() => show(true), options.emptyDelayMs);
  };
  return {
    shown,
    mounted,
    setEmpty: (value) => {
      if (value === empty) return;
      empty = value;
      update();
    },
    setPinned: (value) => {
      if (value === pinned) return;
      pinned = value;
      update();
    },
  };
}
