import { useSyncExternalStore } from "react";

/** Which window the pointer is over, which card it is over, and which window has the keyboard. */
export interface GraphWindowPointerState {
  readonly hoveredWindow: string | null;
  readonly hoveredCard: string | null;
  readonly focusedWindow: string | null;
}

/**
 * Hover and focus between cards and windows, kept outside React state so a pointer crossing a
 * window's edge re-renders only the card and the title bar that read it, never a thread view.
 */
export interface GraphWindowPointer {
  readonly get: () => GraphWindowPointerState;
  readonly set: (change: Partial<GraphWindowPointerState>) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createGraphWindowPointer(): GraphWindowPointer {
  let state: GraphWindowPointerState = {
    hoveredWindow: null,
    hoveredCard: null,
    focusedWindow: null,
  };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (change) => {
      const next = { ...state, ...change };
      if (
        next.hoveredWindow === state.hoveredWindow &&
        next.hoveredCard === state.hoveredCard &&
        next.focusedWindow === state.focusedWindow
      ) {
        return;
      }
      state = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useGraphWindowPointer<T extends string | boolean | null>(
  pointer: GraphWindowPointer,
  select: (state: GraphWindowPointerState) => T,
): T {
  return useSyncExternalStore(pointer.subscribe, () => select(pointer.get()));
}
