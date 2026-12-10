import { useState } from "react";

import {
  closeGraphWindow,
  focusGraphWindow,
  openGraphWindow,
  toggleGraphWindowMaximized,
  updateGraphWindow,
  type GraphWindowArea,
  type GraphWindowFrame,
  type GraphWindowRect,
} from "./graphWindows.logic";
import { createGraphSignal } from "./graphSignal";
import { useGraphWindowsState } from "./graphViewPreferences";
import { createGraphWindowPointer } from "./graphWindowPointer";

/** What the board's keys can ask of an open window, which runs it with its own motion. */
export interface GraphWindowControls {
  /**
   * Shrinks the window back into its card. When the keyboard was in it, the keyboard goes on to the
   * next most recently used window, or to the card when none is left.
   */
  readonly dismiss: () => void;
  readonly toggleMaximized: () => void;
  /** Brings it to the front and gives its composer the keyboard. */
  readonly focus: () => void;
}

/** The board's session windows, the area they float in, and the hover and focus between them. */
export function useGraphWindows() {
  const [state, setState] = useGraphWindowsState();
  const [area, setArea] = useState<GraphWindowArea>({ width: 0, height: 0 });
  const [pointer] = useState(createGraphWindowPointer);
  const [focusRequest, setFocusRequest] = useState<string | null>(null);
  const [controls] = useState(() => new Map<string, GraphWindowControls>());
  const [returning] = useState(() => createGraphSignal<string | null>(null));
  return {
    state,
    area,
    setArea,
    pointer,
    /** Each open window's controls, registered by the window while it is mounted. */
    controls,
    /** The card a dismissed window is handing the keyboard back to, until the card has it. */
    returning,
    /** The window that takes the keyboard once it is ready, after its card asked for it. */
    focusRequest,
    setFocusRequest,
    open: (
      key: string,
      title: string,
      card: GraphWindowRect | null,
      legend: GraphWindowRect | null,
    ) => {
      setState((current) => openGraphWindow(current, { key, title, card, legend, area }));
      setFocusRequest(key);
    },
    close: (key: string) => setState((current) => closeGraphWindow(current, key)),
    focus: (key: string) => {
      if (state.open.at(-1) !== key) setState((current) => focusGraphWindow(current, key));
    },
    toggleMaximized: (key: string) =>
      setState((current) => toggleGraphWindowMaximized(current, key)),
    update: (key: string, change: Partial<GraphWindowFrame>) =>
      setState((current) => updateGraphWindow(current, key, change)),
  };
}

export type GraphWindows = ReturnType<typeof useGraphWindows>;
