import type { ScopedThreadRef } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

import { DEMO_ENVIRONMENT_ID, demoShells, demoTurnItems, subscribeDemo } from "./demoStore";

export * from "../../src/state/entities";

const NO_DELEGATIONS: ReadonlySet<string> = new Set();
const SERVER_CONFIGS = new Map([[DEMO_ENVIRONMENT_ID, {}]]);

export function useQuietThreadShells() {
  return useSyncExternalStore(subscribeDemo, demoShells);
}

export function useQuietThreadShell(ref: ScopedThreadRef | null) {
  const shells = useQuietThreadShells();
  return ref === null ? null : (shells.find((shell) => shell.id === ref.threadId) ?? null);
}

export function useDelegatedUnderParent() {
  return NO_DELEGATIONS;
}

export function useServerConfigs() {
  return SERVER_CONFIGS;
}

export function useProject() {
  return null;
}

export function readThreadTurnItems(ref: ScopedThreadRef) {
  return demoTurnItems(ref.threadId);
}
