import { requirementStatuses } from '@pm-copilot/core';
import type { DisplayRequirement } from './manager-types.js';
import type { LoadedRequirement } from './requirement-source.js';
import {
  getSectionDisplayTitle,
  readSectionTopics,
} from './requirement-topics.js';
import { findSearchMatch, normalizeSearchQuery } from './search-match.js';

export type SearchAnchor = Readonly<{
  sectionIndex: number;
  topicIndex?: number;
  bodyMatch?: Readonly<{ line: string; query: string }>;
}>;

export type SearchResult = Readonly<
  { item: DisplayRequirement } & (
    | { anchor?: undefined; context?: undefined }
    | { anchor: SearchAnchor; context: string }
  )
>;

type IndexedText = Readonly<{ text: string; normalized: string }>;
type IndexedAnchor = IndexedText & Readonly<{ anchor: SearchAnchor }>;
type SearchIndex = Readonly<{
  title: string;
  headings: readonly IndexedAnchor[];
  body: readonly IndexedAnchor[];
}>;

const requirementSearchIndex = new WeakMap<LoadedRequirement, SearchIndex>();
const statusLabels = new Map(
  requirementStatuses.map(({ id, label }) => [id, label]),
);

function indexText(text: string, anchor: SearchAnchor): IndexedAnchor {
  return { text, normalized: text.toLowerCase(), anchor };
}

function readSearchIndex(requirement: LoadedRequirement): SearchIndex {
  const previous = requirementSearchIndex.get(requirement);
  if (previous) return previous;
  const headings: IndexedAnchor[] = [];
  const body: IndexedAnchor[] = [];
  requirement.document.sections.forEach((section, sectionIndex) => {
    const label = getSectionDisplayTitle(section);
    if (label) headings.push(indexText(label, { sectionIndex }));
    readSectionTopics(section).forEach(({ label, content }, topicIndex) => {
      const anchor = { sectionIndex, topicIndex };
      if (label) headings.push(indexText(label, anchor));
      // Strip only common line-level markers; keep authored text (including
      // code) searchable and render snippets as text, never as HTML.
      for (const line of content.split('\n').slice(label ? 1 : 0)) {
        const text = line.trim().replace(/^(?:#{1,6}|[-*+]|\d+[.)]|>)\s+/u, '');
        if (text) body.push(indexText(text, anchor));
      }
    });
  });
  const index = {
    title: requirement.document.title.toLowerCase(),
    headings,
    body,
  };
  requirementSearchIndex.set(requirement, index);
  return index;
}

function contextLine({ text, normalized }: IndexedText, query: string): string {
  const match = findSearchMatch(text, query, normalized);
  if (!match) return text;
  const start = Math.max(0, match.start - 18);
  const end = Math.max(start + 72, match.end);
  return `${start ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

export function searchRequirements(
  items: readonly DisplayRequirement[],
  query: string,
): readonly SearchResult[] {
  const normalized = normalizeSearchQuery(query);
  if (!normalized) return [];
  const titles: SearchResult[] = [];
  const headings: SearchResult[] = [];
  const body: SearchResult[] = [];
  const metadata: SearchResult[] = [];
  for (const item of items) {
    const index = readSearchIndex(item.requirement);
    if (index.title.includes(normalized)) {
      titles.push({ item });
      continue;
    }
    const heading = index.headings.find((entry) =>
      entry.normalized.includes(normalized),
    );
    if (heading) {
      headings.push({
        item,
        anchor: heading.anchor,
        context: contextLine(heading, normalized),
      });
      continue;
    }
    const line = index.body.find((entry) =>
      entry.normalized.includes(normalized),
    );
    if (line) {
      body.push({
        item,
        anchor: {
          ...line.anchor,
          bodyMatch: { line: line.normalized, query: normalized },
        },
        context: contextLine(line, normalized),
      });
      continue;
    }
    if (
      item.projectName.toLowerCase().includes(normalized) ||
      statusLabels.get(item.status)?.toLowerCase().includes(normalized)
    ) {
      metadata.push({ item });
    }
  }
  return [...titles, ...headings, ...body, ...metadata];
}
