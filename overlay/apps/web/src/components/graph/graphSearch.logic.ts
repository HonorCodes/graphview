/** What a board search reads about one session. */
export interface GraphSearchEntry {
  readonly key: string;
  readonly title: string;
  readonly topic: string | null;
  readonly project: string;
  readonly host: string;
}

/**
 * The sessions matching a search: every word of the query appears, in any case, in the session's
 * title, topic, project or host. Null for a blank query, which dims nothing.
 */
export function graphSearchMatches(
  query: string,
  entries: readonly GraphSearchEntry[],
): ReadonlySet<string> | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  return new Set(
    entries
      .filter((entry) => {
        const text = [entry.title, entry.topic ?? "", entry.project, entry.host]
          .join("\n")
          .toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .map((entry) => entry.key),
  );
}
