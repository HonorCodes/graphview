export * from "../../src/state/session";

const NO_ENVIRONMENTS: ReadonlySet<string> = new Set();

/** The demo is never connected, so the topic model never runs and nothing is sent anywhere. */
export function useEnvironmentsWithScope() {
  return NO_ENVIRONMENTS;
}

export function readPreparedConnection() {
  return {};
}
