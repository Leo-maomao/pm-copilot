export function normalizeSearchQuery(query: string): string {
  return query.trim().toLowerCase();
}

/** Match with the index's rules, then map back to the unmodified source text. */
export function findSearchMatch(
  text: string,
  normalizedQuery: string,
  normalizedText = text.toLowerCase(),
): Readonly<{ start: number; end: number }> | undefined {
  if (!normalizedQuery) return undefined;
  const start = normalizedText.indexOf(normalizedQuery);
  if (start === -1) return undefined;
  const end = start + normalizedQuery.length;
  if (text.length === normalizedText.length) return { start, end };

  // Some characters (such as İ) occupy more code units when lowercased.
  let sourceStart: number | undefined;
  let sourceIndex = 0;
  let normalizedEnd = 0;
  for (const character of text) {
    normalizedEnd += character.toLowerCase().length;
    if (sourceStart === undefined && normalizedEnd > start) {
      sourceStart = sourceIndex;
    }
    sourceIndex += character.length;
    if (sourceStart !== undefined && normalizedEnd >= end) {
      return { start: sourceStart, end: sourceIndex };
    }
  }
  return undefined;
}
