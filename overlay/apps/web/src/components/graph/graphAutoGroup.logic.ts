/** An issue or pull request a session links, by a stable identity such as its URL. */
export interface GraphTopicLink {
  readonly id: string;
  readonly label: string;
  readonly title: string | null;
}

export interface GraphTopicSession {
  readonly key: string;
  readonly title: string;
  /** Names a topic whose title has no significant words. */
  readonly projectName: string;
  readonly links: readonly GraphTopicLink[];
}

export interface GraphTopicCandidate extends GraphTopicSession {
  readonly groupId: string | null;
  readonly manual: boolean;
}

export interface GraphTopicGroup {
  readonly id: string;
  readonly name: string;
  readonly memberKeys: readonly string[];
}

export type GraphGroupSuggestion =
  | { readonly kind: "join"; readonly groupId: string }
  | { readonly kind: "found"; readonly name: string; readonly with: readonly string[] }
  | null;

// Words that say what kind of work a session is, not what it is about.
const GENERIC_WORDS = new Set([
  "fix",
  "add",
  "update",
  "idea",
  "brainstorm",
  "session",
  "dev",
  "test",
  "new",
  "wip",
  "todo",
  "chore",
  "misc",
  "tmp",
  "the",
  "and",
  "for",
  "with",
  "from",
  "into",
  "onto",
  "via",
  "per",
  "not",
  "about",
  "over",
  "under",
  "after",
  "before",
]);

function stem(word: string): string {
  let base = word;
  if (base.endsWith("ies") && base.length > 4) base = `${base.slice(0, -3)}y`;
  else if (/(sses|xes|ches|shes)$/.test(base)) base = base.slice(0, -2);
  else if (base.endsWith("s") && !/(ss|us|is)$/.test(base) && base.length > 3) {
    base = base.slice(0, -1);
  }
  if (base.endsWith("ing") && base.length > 5) base = base.slice(0, -3);
  else if (base.endsWith("ed") && base.length > 4) base = base.slice(0, -2);
  return base;
}

/**
 * The significant words of a title, stemmed. A word followed by a bare number names an
 * instance (planner-1, ABC-123, QA-7), not a topic, so it is left out.
 */
function significantWords(title: string): readonly string[] {
  const words = title
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  return words.filter((word, index) => {
    const lower = word.toLowerCase();
    if (/\d/.test(lower) || /^\d+$/.test(words[index + 1] ?? "")) return false;
    const base = stem(lower);
    return (
      lower.length >= 3 && base.length >= 3 && !GENERIC_WORDS.has(lower) && !GENERIC_WORDS.has(base)
    );
  });
}

function graphTopicWords(title: string): readonly string[] {
  return [...new Set(significantWords(title).map((word) => stem(word.toLowerCase())))];
}

/**
 * A starting name for a topic of one: its title's first one or two significant words, without
 * issue keys, versions, numbers and generic words, title-cased; the project's name otherwise.
 */
export function deriveTopicName(session: Pick<GraphTopicSession, "title" | "projectName">) {
  const words = significantWords(session.title).slice(0, 2);
  return words.length > 0 ? words.map(titleCase).join(" ") : session.projectName || session.title;
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function groupName(
  shared: readonly string[],
  sharedLinks: readonly GraphTopicLink[],
  sessions: readonly GraphTopicSession[],
): string {
  if (shared.length > 0) {
    const frequency = (word: string) =>
      sessions.filter((session) => graphTopicWords(session.title).includes(word)).length;
    const best = shared.reduce((winner, word) =>
      frequency(word) > frequency(winner) ? word : winner,
    );
    return titleCase(best);
  }
  const link = sharedLinks[0]!;
  const titleWord = link.title === null ? undefined : graphTopicWords(link.title)[0];
  return titleWord ? titleCase(titleWord) : link.label;
}

/**
 * Where a session the board has not seen belongs: the group of the session it shares the most
 * with (a linked issue or pull request counts above any number of title words), a new group with
 * an ungrouped session it matches, or nowhere. Sessions the user ungrouped by hand never match.
 */
export function suggestGroup(
  session: GraphTopicSession,
  groups: readonly GraphTopicGroup[],
  sessions: readonly GraphTopicCandidate[],
): GraphGroupSuggestion {
  const words = graphTopicWords(session.title);
  const linkIds = new Set(session.links.map((link) => link.id));
  const knownGroups = new Set(groups.map((group) => group.id));
  let best: {
    candidate: GraphTopicCandidate;
    score: number;
    shared: readonly string[];
    links: readonly GraphTopicLink[];
  } | null = null;
  for (const candidate of sessions) {
    if (candidate.key === session.key) continue;
    if (candidate.manual && candidate.groupId === null) continue;
    const groupId = candidate.groupId !== null && knownGroups.has(candidate.groupId);
    const shared = graphTopicWords(candidate.title).filter((word) => words.includes(word));
    const links = candidate.links.filter((link) => linkIds.has(link.id));
    const score = links.length * 100 + shared.length;
    if (score === 0) continue;
    if (
      best === null ||
      score > best.score ||
      (score === best.score && groupId && best.candidate.groupId === null)
    ) {
      best = { candidate, score, shared, links };
    }
  }
  if (best === null) return null;
  if (best.candidate.groupId !== null && knownGroups.has(best.candidate.groupId)) {
    return { kind: "join", groupId: best.candidate.groupId };
  }
  return {
    kind: "found",
    name: groupName(best.shared, best.links, sessions),
    with: [best.candidate.key],
  };
}

/** A name for sessions grouped by hand: the topic word they all share, if any. */
export function sharedTopicName(titles: readonly string[]): string | null {
  const [first, ...rest] = titles.map(graphTopicWords);
  const shared = (first ?? []).filter((word) => rest.every((words) => words.includes(word)));
  return shared[0] ? titleCase(shared[0]) : null;
}
