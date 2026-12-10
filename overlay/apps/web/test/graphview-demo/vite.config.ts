import { defineConfig, mergeConfig, type Plugin, type UserConfig } from "vite-plus";

import webConfig from "../../vite.config";

const pathOf = (relative: string) => new URL(relative, import.meta.url).pathname;

/** Each module the board reads server state through, and the fixture that stands in for it. */
const FIXTURES: Readonly<Record<string, string>> = {
  [pathOf("../../src/state/entities.ts")]: pathOf("./entitiesFixture.ts"),
  [pathOf("../../src/state/session.ts")]: pathOf("./sessionFixture.ts"),
  [pathOf("../../src/components/graph/graphHistoryRead.ts")]: pathOf("./historyFixture.ts"),
  [pathOf("../../src/components/graph/graphTopicClassifier.ts")]: pathOf("./classifierFixture.ts"),
  [pathOf("../../src/components/graph/GraphWindowThread.tsx")]: pathOf("./windowThreadFixture.tsx"),
};

function graphDemoFixtures(): Plugin {
  const fixtures = new Set(Object.values(FIXTURES));
  return {
    name: "graphview-demo-fixtures",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (importer === undefined || fixtures.has(importer.split("?")[0]!)) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      const fixture = resolved && FIXTURES[resolved.id.split("?")[0]!];
      return fixture ?? null;
    },
  };
}

/** The web app's dev server, serving the demo board with fixture data and no backend. */
export default defineConfig(async (env) => {
  const base: UserConfig = typeof webConfig === "function" ? await webConfig(env) : await webConfig;
  return mergeConfig(base, {
    plugins: [graphDemoFixtures()],
    server: {
      host: "127.0.0.1",
      port: Number(process.env.GRAPHVIEW_DEMO_PORT ?? 5199),
      strictPort: true,
      open: false,
    },
  });
});
