import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** What the classifier reads about one session. Callers map their own session shape onto it. */
export interface GraphTopicClassifierSession {
  readonly key: string;
  readonly title: string;
  readonly projectName: string;
  readonly issueRefs: readonly string[];
  readonly lastMessageExcerpt: string;
}

export interface GraphTopicRequest {
  readonly instructions: string;
  readonly transcript: string;
  /** The session keys this request carries, in order. Callers send the rest in another batch. */
  readonly keys: readonly string[];
}

export type GraphTopicParseFailure =
  | "empty-response"
  | "no-json-array"
  | "malformed-json"
  | "no-usable-entries";

export interface GraphTopicParseResult {
  /** Session key to topic name; an empty name means the session has no topic. */
  readonly topics: ReadonlyMap<string, string>;
  readonly reason: GraphTopicParseFailure | null;
  readonly dropped: number;
}

const GRAPH_TOPIC_BATCH_LIMIT = 40;
const GRAPH_TOPIC_NAME_MAX_LENGTH = 40;
const TRANSCRIPT_BUDGET = 90_000;
const TITLE_LIMIT = 160;
const PROJECT_LIMIT = 60;
const ISSUE_REF_COUNT = 6;
const ISSUE_REF_LIMIT = 24;
const EXCERPT_LIMIT = 280;
const EXISTING_TOPIC_COUNT = 100;
const ARRAY_CANDIDATES = 8;

const ISSUE_OR_ROLE_KEY = /^[a-z][a-z0-9]*-\d+$/i;

const GRAPH_TOPIC_INSTRUCTIONS = `This transcript is not speech. It is a machine-written list of coding sessions. Its first line lists the established topic names, which can be none. They are the only topics that exist; the sessions listed have no topic yet. After the line "Sessions:", each line is one session as a JSON object with its "key", "title", "project", referenced "issues" and an excerpt of its "lastMessage".

Clean this transcript by rewriting it as a JSON array that gives each session one topic, in this exact form: [{"key":"<session key>","topic":"<topic>"}]. Include every session key exactly once, copied character for character, in the order given. The cleaned transcript is that array and nothing else: no prose, no Markdown, no other fields.

Choose each topic with these rules:
1. When the session belongs to an established topic, use that topic name exactly as written.
2. Otherwise, write a new topic of one or two words in Title Case that names the feature area of the work, for example Billing, Search, Onboarding or Infra.
3. Sessions about the same feature area get the same topic, even when their titles share no words and even when it is a new topic you write for them. Judge from the title, project, issues and last message together.
4. An issue key such as ABC-123 and a role name such as planner-1 are never topics.
5. When a session coordinates, orchestrates or dispatches other sessions, or is too generic to place, its topic is "".

Example of a cleaned transcript: [{"key":"a1","topic":"Billing"},{"key":"b2","topic":"Billing"},{"key":"c3","topic":""}]`;

function clip(text: string, limit: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat;
}

// "</" would let session text close the server template's <transcript> tag.
function transcriptJson(value: unknown): string {
  return JSON.stringify(value).replaceAll("</", "<\\/");
}

function sessionLine(session: GraphTopicClassifierSession): string {
  return transcriptJson({
    key: session.key,
    title: clip(session.title, TITLE_LIMIT),
    project: clip(session.projectName, PROJECT_LIMIT),
    issues: session.issueRefs
      .slice(0, ISSUE_REF_COUNT)
      .map((ref) => clip(ref, ISSUE_REF_LIMIT))
      .filter(Boolean),
    lastMessage: clip(session.lastMessageExcerpt, EXCERPT_LIMIT),
  });
}

function collapse(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

/**
 * One request for at most `GRAPH_TOPIC_BATCH_LIMIT` sessions, within the post-processing
 * endpoint's limits. Sessions past the cap or the transcript budget are left for the next batch.
 */
export function buildTopicRequest(
  sessions: readonly GraphTopicClassifierSession[],
  existingTopics: readonly string[],
): GraphTopicRequest {
  const topics = [
    ...new Set(
      existingTopics
        .map(collapse)
        .filter((name) => name.length > 0 && name.length <= GRAPH_TOPIC_NAME_MAX_LENGTH),
    ),
  ].slice(0, EXISTING_TOPIC_COUNT);
  let transcript = `Established topics: ${transcriptJson(topics)}\nSessions:`;
  const keys: string[] = [];
  for (const session of sessions) {
    if (keys.length >= GRAPH_TOPIC_BATCH_LIMIT) break;
    if (keys.includes(session.key)) continue;
    const line = `\n${sessionLine(session)}`;
    if (transcript.length + line.length > TRANSCRIPT_BUDGET) continue;
    transcript += line;
    keys.push(session.key);
  }
  return { instructions: GRAPH_TOPIC_INSTRUCTIONS, transcript, keys };
}

const decodeJsonArray = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(Schema.Unknown)),
);
const decodeJsonString = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String));
const decodeTopicEntry = Schema.decodeUnknownOption(
  Schema.Struct({ key: Schema.String, topic: Schema.String }),
);

function textForms(text: string): readonly string[] {
  const whole = Option.getOrUndefined(decodeJsonString(text));
  if (whole !== undefined) return [text, whole];
  if (!text.includes('\\"')) return [text];
  return [text, text.replaceAll('\\"', '"').replaceAll("\\\\", "\\")];
}

function arrayIn(text: string): readonly unknown[] | undefined {
  const starts = [...text.matchAll(/\[\s*[{\]]/g)]
    .map((match) => match.index)
    .slice(0, ARRAY_CANDIDATES);
  const ends: number[] = [];
  for (let index = text.length - 1; index >= 0 && ends.length < ARRAY_CANDIDATES; index -= 1) {
    if (text[index] === "]") ends.push(index);
  }
  for (const start of starts) {
    for (const end of ends) {
      if (end <= start) continue;
      const decoded = decodeJsonArray(text.slice(start, end + 1));
      if (Option.isSome(decoded)) return decoded.value;
    }
  }
  return undefined;
}

function capitalised(word: string): string {
  return word === word.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

/**
 * A model-written topic name with whitespace collapsed and lowercase words capitalised; "" for
 * no topic, null when it is too long or is only an issue key or role name.
 */
function normaliseTopicName(raw: string): string | null {
  const name = collapse(raw);
  if (name.length > GRAPH_TOPIC_NAME_MAX_LENGTH || ISSUE_OR_ROLE_KEY.test(name)) return null;
  return name.split(" ").map(capitalised).join(" ");
}

/** Reads the model's answer. Never throws: anything unusable is dropped or named in `reason`. */
export function parseTopicResponse(
  text: string,
  requestedKeys: readonly string[],
  existingTopics: readonly string[] = [],
): GraphTopicParseResult {
  const empty = (reason: GraphTopicParseFailure): GraphTopicParseResult => ({
    topics: new Map(),
    reason,
    dropped: 0,
  });
  const trimmed = text.trim();
  if (trimmed.length === 0) return empty("empty-response");
  const forms = textForms(trimmed);
  if (!forms.some((form) => form.includes("["))) return empty("no-json-array");
  let entries: readonly unknown[] | undefined;
  for (const form of forms) {
    entries = arrayIn(form);
    if (entries) break;
  }
  if (!entries) return empty("malformed-json");

  const requested = new Set(requestedKeys);
  const spellings = new Map<string, string>();
  for (const name of existingTopics) {
    const spelling = collapse(name);
    if (spelling && !spellings.has(spelling.toLowerCase())) {
      spellings.set(spelling.toLowerCase(), spelling);
    }
  }
  const seen = new Set<string>();
  const topics = new Map<string, string>();
  let dropped = 0;
  for (const raw of entries) {
    const entry = Option.getOrUndefined(decodeTopicEntry(raw));
    if (!entry || !requested.has(entry.key) || seen.has(entry.key)) {
      dropped += 1;
      continue;
    }
    seen.add(entry.key);
    const name = normaliseTopicName(entry.topic);
    if (name === null) {
      dropped += 1;
      continue;
    }
    const known = spellings.get(name.toLowerCase());
    if (name && known === undefined) spellings.set(name.toLowerCase(), name);
    topics.set(entry.key, known ?? name);
  }
  return { topics, reason: topics.size === 0 ? "no-usable-entries" : null, dropped };
}

/**
 * The environment whose text-generation model classifies a batch: of those that can, the one
 * hosting the most queued sessions; null when none can.
 */
export function pickTopicEnvironment<Id extends string>(
  queuedEnvironmentIds: readonly Id[],
  usableEnvironmentIds: readonly Id[],
): Id | null {
  const hosted = (id: Id) => queuedEnvironmentIds.filter((queued) => queued === id).length;
  return usableEnvironmentIds.toSorted((a, b) => hosted(b) - hosted(a))[0] ?? null;
}
