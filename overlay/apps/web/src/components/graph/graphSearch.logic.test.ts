import { describe, expect, it } from "vite-plus/test";

import { graphSearchMatches, type GraphSearchEntry } from "./graphSearch.logic";

const ENTRIES: readonly GraphSearchEntry[] = [
  {
    key: "release",
    title: "ABC-120-dev-checkout-and-client",
    topic: "Release",
    project: "sample-web",
    host: "laptop-1",
  },
  {
    key: "ledger",
    title: "Ledger Export Idea Brainstorm",
    topic: "Ledger",
    project: "sample-web",
    host: "build-server",
  },
  {
    key: "conductor",
    title: "conductor-1",
    topic: null,
    project: "sample-app",
    host: "laptop-1",
  },
];

describe("graphSearchMatches", () => {
  it("dims nothing for a blank query", () => {
    expect(graphSearchMatches("", ENTRIES)).toBeNull();
    expect(graphSearchMatches("   ", ENTRIES)).toBeNull();
  });

  it("matches title, topic, project and host in any case", () => {
    expect(graphSearchMatches("checkout", ENTRIES)).toEqual(new Set(["release"]));
    expect(graphSearchMatches("LEDGER", ENTRIES)).toEqual(new Set(["ledger"]));
    expect(graphSearchMatches("sample-app", ENTRIES)).toEqual(new Set(["conductor"]));
    expect(graphSearchMatches("laptop", ENTRIES)).toEqual(new Set(["release", "conductor"]));
  });

  it("needs every word, each anywhere in the session", () => {
    expect(graphSearchMatches("laptop release", ENTRIES)).toEqual(new Set(["release"]));
    expect(graphSearchMatches("ledger laptop", ENTRIES)).toEqual(new Set());
  });
});
