import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import { postProcessEnvironmentTranscript } from "@t3tools/client-runtime/voice-input";
import { EnvironmentInternalError } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { runEnvironmentSpeech } from "../../speech/runEnvironmentSpeech";
import {
  buildTopicRequest,
  parseTopicResponse,
  type GraphTopicClassifierSession,
  type GraphTopicParseFailure,
  type GraphTopicRequest,
} from "./graphTopicClassifier.logic";

export interface GraphTopicClassification {
  readonly topics: ReadonlyMap<string, string>;
  /** The session keys this call classified; the caller sends the others in another call. */
  readonly keys: readonly string[];
  readonly reason: GraphTopicParseFailure | "no-sessions" | "request-failed" | null;
  readonly detail: string | null;
}

const isEnvironmentInternalError = Schema.is(EnvironmentInternalError);

const EMPTY_DRAFT = { text: "", selection: { start: 0, end: 0 } };

/**
 * Sends the topic request through the server's speech post-processing endpoint, which runs the
 * environment's text-generation model on a transcript with custom instructions. The stock server
 * exposes no general text-generation route to the web client, so this endpoint carries it.
 */
function requestTopicTextViaSpeechPostProcessing(
  prepared: PreparedConnection,
  request: GraphTopicRequest,
) {
  return runEnvironmentSpeech(
    postProcessEnvironmentTranscript(
      prepared,
      request.transcript,
      EMPTY_DRAFT,
      {
        speechCustomWords: [],
        speechPostProcessingPrompt: { mode: "custom", customInstructions: request.instructions },
      },
      () => true,
    ),
  ).then((result) => result.text);
}

/**
 * Asks the environment's text-generation model for each session's topic, in one call for the
 * first batch of `sessions`. Never rejects: a failure resolves with no topics and a reason.
 */
export async function classifyTopics(input: {
  readonly prepared: PreparedConnection;
  readonly sessions: readonly GraphTopicClassifierSession[];
  readonly existingTopics: readonly string[];
}): Promise<GraphTopicClassification> {
  const request = buildTopicRequest(input.sessions, input.existingTopics);
  const none = (reason: GraphTopicClassification["reason"], detail: string | null = null) => ({
    topics: new Map<string, string>(),
    keys: request.keys,
    reason,
    detail,
  });
  if (request.keys.length === 0) return none("no-sessions");
  let text: string;
  try {
    text = await requestTopicTextViaSpeechPostProcessing(input.prepared, request);
  } catch (error) {
    const detail = isEnvironmentInternalError(error)
      ? (error.detail ?? error.reason)
      : error instanceof Error
        ? error.message
        : null;
    return none("request-failed", detail);
  }
  // The server answers with the transcript itself when the model returns nothing.
  if (text.trim() === request.transcript.trim()) return none("empty-response");
  const parsed = parseTopicResponse(text, request.keys, input.existingTopics);
  return { topics: parsed.topics, keys: request.keys, reason: parsed.reason, detail: null };
}
