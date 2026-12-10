export type { GraphTopicClassification } from "../../src/components/graph/graphTopicClassifier";

export async function classifyTopics(): Promise<never> {
  throw new Error("The demo board has no topic model.");
}
