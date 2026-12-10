import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { isMacPlatform } from "~/lib/utils";
import {
  hasCommandForKeyDown,
  isInsideKeybindingCapture,
  registerCommands,
} from "~/shortcuts/dispatcher";
import { graphKeyBinding } from "./graphShortcuts";

function asksToToggle(event: KeyboardEvent): boolean {
  return (
    !event.isComposing &&
    event.keyCode !== 229 &&
    graphKeyBinding(event, isMacPlatform(navigator.platform))?.command === "toggleChat" &&
    !isTerminalFocused() &&
    !isInsideKeybindingCapture(event.target) &&
    !hasCommandForKeyDown(event)
  );
}

/**
 * Runs `toggle` on Ctrl+G (Cmd+G on macOS) while it is not null. A focused terminal, and a
 * keybinding of the user's own on the same keys, keep the keys.
 */
export function useGraphChatToggleKey(toggle: (() => void) | null): void {
  const enabled = toggle !== null;
  const run = useStableCallback(() => toggle?.());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds a keyboard dispatcher scope while mounted and enabled
  useEffect(() => {
    if (!enabled) return;
    return registerCommands(
      {},
      {
        onKeyDown: (event) => {
          if (!asksToToggle(event)) return false;
          event.preventDefault();
          if (!event.repeat) run();
        },
      },
    );
  }, [enabled, run]);
}

/** Ctrl+G from anywhere but the board goes to the board, whose camera is where it was left. */
export function GraphChatToggle() {
  const navigate = useNavigate();
  const onGraph = useLocation({ select: (location) => location.pathname === "/graph" });
  useGraphChatToggleKey(onGraph ? null : () => void navigate({ to: "/graph" }));
  return null;
}
