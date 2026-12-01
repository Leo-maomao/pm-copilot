import {
  maskMarkdownCodeFences,
  normalizeRequirementDescription,
  type RequirementSection,
} from '@pm-copilot/core';

export type RequirementTopic = Readonly<{
  content: string;
  label: string;
}>;

const sectionTopicsCache = new WeakMap<
  RequirementSection,
  readonly RequirementTopic[]
>();

export function readSectionTopics(
  section: RequirementSection,
): readonly RequirementTopic[] {
  const cached = sectionTopicsCache.get(section);
  if (cached) return cached;
  const topics = splitRequirementTopics(section.description);
  sectionTopicsCache.set(section, topics);
  return topics;
}

export function splitRequirementTopics(
  description: string,
): readonly RequirementTopic[] {
  const lines = normalizeRequirementDescription(description).split('\n');
  const groups: string[][] = [];
  let current: string[] = [];
  const proseLines = maskMarkdownCodeFences(lines.join('\n')).split('\n');
  for (const [lineIndex, line] of lines.entries()) {
    if (/^###\s+/u.test(proseLines[lineIndex] ?? '') && current.length > 0) {
      groups.push(current);
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0 || groups.length === 0) groups.push(current);
  return groups.map((group) => {
    const content = group.join('\n').trim();
    const firstContentLine = group.find((line) => line.trim().length > 0);
    const heading = firstContentLine
      ? /^###\s+(.+)$/u.exec(firstContentLine)
      : undefined;
    return {
      content,
      label: heading?.[1]?.trim() ?? '',
    };
  });
}

export function getSectionDisplayTitle(section: RequirementSection): string {
  const title = section.title.trim();
  return section.images.length === 0 && /^图示 [1-9]\d*$/u.test(title)
    ? ''
    : title;
}
