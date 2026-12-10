import { useSyncExternalStore } from "react";

/**
 * One value the board changes often, such as the drop target under a drag or the hovered card,
 * kept outside React state so a change re-renders only the cards and edges that read it.
 */
export interface GraphSignal<T> {
  readonly get: () => T;
  readonly set: (value: T) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createGraphSignal<T>(initial: T): GraphSignal<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useGraphSignal<T, S extends string | number | boolean | null>(
  signal: GraphSignal<T>,
  select: (value: T) => S,
): S {
  return useSyncExternalStore(signal.subscribe, () => select(signal.get()));
}
