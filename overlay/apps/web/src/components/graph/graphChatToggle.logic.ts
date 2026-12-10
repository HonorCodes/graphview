/** Where the keyboard was on the board when Ctrl+G asked for the chat view. */
export interface GraphChatToggleFrom {
  /** The session window that has the keyboard. */
  readonly focusedWindow: string | null;
  /** The session card that has the keyboard. */
  readonly focusedCard: string | null;
  /** The open session windows, the most recently used last. */
  readonly open: readonly string[];
}

/**
 * The session the chat view opens on: the one that has the keyboard, else the most recently used
 * session window, else none.
 */
export function graphChatTarget(from: GraphChatToggleFrom): string | null {
  return from.focusedWindow ?? from.focusedCard ?? from.open.at(-1) ?? null;
}
