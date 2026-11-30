export const requirementStatuses = [
  { id: 'scheduled', label: '已排期' },
  { id: 'defined', label: '需求中' },
  { id: 'planning', label: '待规划' },
  { id: 'completed', label: '已上线' },
] as const;

export type RequirementStatus = (typeof requirementStatuses)[number]['id'];
export type RequirementStatusDefinition = (typeof requirementStatuses)[number];

export type RequirementImage = Readonly<{
  alt: string;
  path: string;
}>;

export type RequirementSection = Readonly<{
  title: string;
  description: string;
  images: readonly RequirementImage[];
}>;

export type RequirementDocument = Readonly<{
  id: string;
  title: string;
  status: RequirementStatus;
  createdAt: string;
  updatedAt: string;
  updatedAtTimestamp: number;
  sections: readonly RequirementSection[];
}>;

export type RequirementSnapshot = Readonly<{
  statuses: readonly RequirementStatusDefinition[];
  items: readonly RequirementDocument[];
}>;

/**
 * Convert legacy prose numbering into Markdown, then enforce the canonical body
 * shape: a `### 主题` heading owns the numbered list directly beneath it, that
 * list counts from 1, nested items use a three-space Markdown indent, and
 * blocks are separated by exactly one blank line.
 */
export function normalizeRequirementDescription(description: string): string {
  const normalized = description
    .replace(
      /(^|\n)([ \t]*)(\d+(?:\.\d+)*[.)](?!\d))(?:[ \t]*\n)+[ \t]*/gu,
      '$1$2$3 ',
    )
    .replace(
      /(?<=[\u4e00-\u9fff。；：])(?=(?:[1-9]|1[0-9])[.)](?=[\u4e00-\u9fff「“]))/gu,
      '\n',
    )
    .replace(/(^|\n)([ \t]*)(\d+(?:\.\d+)*[.)](?!\d))[ \t]*/gu, '$1$2$3 ')
    .replace(/(^|\n)([ \t]*)([一二三四五六七八九十]+、)(?=\S)/gu, '$1$2### $3')
    // A heading opens a block: one blank line before it, and the list it owns
    // starts on the very next line.
    .replace(/\n{2,}(?=### )/gu, '\n\n')
    .replace(/(^|[^\n])\n(?=### )/gu, '$1\n\n')
    .replace(/^(### [^\n]*)\n{2,}(?=[ \t]*\d+(?:\.\d+)*[.)] )/gmu, '$1\n')
    // Ordered items stay contiguous: a blank line between them renders a loose
    // list and adds spacing that is not in the content.
    .replace(
      /(^[ \t]*\d+(?:\.\d+)*[.)] [^\n]*)\n{2,}(?=[ \t]*\d+(?:\.\d+)*[.)] )/gmu,
      '$1\n',
    )
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return normalizeOrderedItemNumbers(normalizeUnnumberedTopics(normalized));
}

/**
 * A new outline can use plain `### 主题` headings. Number those headings only
 * when the whole outline is unnumbered, so existing documents that intentionally
 * continue their Chinese numbering across chapters keep their authored values.
 */
function normalizeUnnumberedTopics(description: string): string {
  const lines = description.split('\n');
  const headings = lines.filter((line) => /^###\s+/u.test(line));
  const hasNumberedHeading = headings.some((line) =>
    /^###\s+[一二三四五六七八九十百千万]+、/u.test(line),
  );
  if (!headings.length || hasNumberedHeading) return description;

  let topicNumber = 0;
  return lines
    .map((line) => {
      const heading = /^###\s+(.+)$/u.exec(line);
      if (!heading) return line;
      topicNumber += 1;
      return `### ${chineseNumber(topicNumber)}、${heading[1]?.trim() ?? ''}`;
    })
    .join('\n');
}

function chineseNumber(value: number): string {
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (value < 10) return digits[value] ?? String(value);
  if (value < 20) return `十${value === 10 ? '' : digits[value - 10]}`;
  if (value < 100) {
    const tens = Math.floor(value / 10);
    const remainder = value % 10;
    return `${digits[tens]}十${remainder ? digits[remainder] : ''}`;
  }
  return String(value);
}

type OrderedItem = Readonly<{
  depth: number;
  text: string;
}>;

function readOrderedItem(line: string): OrderedItem | undefined {
  const match =
    /^([ \t]*)(\d+(?:\.\d+)+)([.)]?)[ \t]*(.*)$/u.exec(line) ??
    /^([ \t]*)(\d+)([.)])[ \t]*(.*)$/u.exec(line);
  if (!match) return undefined;
  const marker = match[2] ?? '';
  const punctuation = match[3] ?? '';
  if (!punctuation && !marker.includes('.')) return undefined;
  const indentation = (match[1] ?? '').replace(/\t/gu, '    ').length;
  const depth = marker.includes('.')
    ? marker.split('.').length
    : Math.max(1, Math.floor(indentation / 3) + 1);
  return { depth, text: match[4] ?? '' };
}

/**
 * Normalize both `1.` with indentation and shorthand `1.1` input into nested
 * ordered Markdown lists. The renderer supplies the visible decimal outline
 * (`1.1`, `1.2`) through CSS counters.
 */
function normalizeOrderedItemNumbers(description: string): string {
  const counters: number[] = [];
  return description
    .split('\n')
    .map((line) => {
      if (line.startsWith('### ')) {
        counters.length = 0;
        return line;
      }
      const item = readOrderedItem(line);
      if (!item) return line;

      const depth = Math.max(1, item.depth);
      counters.length = depth;
      counters[depth - 1] = (counters[depth - 1] ?? 0) + 1;
      return `${'   '.repeat(depth - 1)}${counters[depth - 1]}. ${item.text}`;
    })
    .join('\n');
}

export function createRequirementMarkdown(
  document: RequirementDocument,
): string {
  const sections = document.sections
    .map((section, index) => {
      const images = section.images
        .map((image) => `![${image.alt}](${image.path})`)
        .join('\n\n');
      const description = normalizeRequirementDescription(section.description);
      // Leading content already has an implicit section. An empty leading
      // section or any later untitled section needs its own boundary.
      const needsUntitledHeading =
        index > 0 || (document.sections.length > 1 && !images && !description);
      const heading = section.title
        ? `## ${section.title}`
        : needsUntitledHeading
          ? '##'
          : '';
      return [heading, images, description].filter(Boolean).join('\n\n');
    })
    .join('\n\n');
  return `---\nid: ${frontMatterValue(document.id)}\ntitle: ${frontMatterValue(document.title)}\nstatus: ${frontMatterValue(document.status)}\ncreatedAt: ${frontMatterValue(document.createdAt)}\nupdatedAt: ${frontMatterValue(document.updatedAt)}\n---\n\n${sections}\n`;
}

/** Create a text-only Markdown copy for handing a requirement to an AI assistant. */
export function createRequirementClipboardMarkdown(
  document: RequirementDocument,
): string {
  const sections = document.sections
    .map((section) => normalizeRequirementDescription(section.description))
    .filter(Boolean)
    .join('\n\n');
  return `# ${document.title}\n\n${sections}\n`;
}

const frontMatterPattern = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const imagePattern = /!\[([^\]]*)\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g;

function readFrontMatter(frontMatter: string): Record<string, string> {
  const fields: Record<string, string> = {};

  for (const line of frontMatter.split(/\r?\n/)) {
    const separatorIndex = line.indexOf(':');
    if (separatorIndex <= 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();
    fields[key] = parseFrontMatterValue(value);
  }

  return fields;
}

function frontMatterValue(value: string): string {
  if (/\r|\n/u.test(value)) {
    throw new Error('Requirement front matter values must be single-line.');
  }
  return JSON.stringify(value);
}

function parseFrontMatterValue(value: string): string {
  if (value.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === 'string') return parsed;
    } catch {
      // Unquoted scalar fields remain valid persisted input.
    }
  }
  return value.replace(/^['"]|['"]$/g, '');
}

function isRequirementStatus(value: string): value is RequirementStatus {
  return requirementStatuses.some((status) => status.id === value);
}

function parseSection(title: string, content: string): RequirementSection {
  const images = readImages(content);
  const description = content
    .replace(imagePattern, '')
    .replace(/\r?\n{3,}/g, '\n\n')
    .trim();

  return { title, description, images };
}

function normalizeAssetPath(path: string): string {
  return path.replace(/^\.\//, '').trim();
}

function imageName(path: string): string {
  const filename = path.split('/').at(-1) ?? '';
  return filename.replace(/\.[^.]+$/, '').trim() || '需求图示';
}

function imageAlt(alt: string | undefined, path: string): string {
  const name = alt?.trim();
  return name && name !== '需求图示' ? name : imageName(path);
}

function readImages(content: string): readonly RequirementImage[] {
  const markdownImages = Array.from(content.matchAll(imagePattern)).map(
    (match) => {
      const path = normalizeAssetPath(match[2] ?? '');
      return { alt: imageAlt(match[1], path), path };
    },
  );
  const images = markdownImages.filter((image) => image.path);
  return images.filter(
    (image, index) =>
      images.findIndex((candidate) => candidate.path === image.path) === index,
  );
}

export function parseRequirementMarkdown(
  markdown: string,
): RequirementDocument {
  const match = markdown.match(frontMatterPattern);
  if (!match) {
    throw new Error('Requirement Markdown must start with front matter.');
  }

  const fields = readFrontMatter(match[1] ?? '');
  const id = fields.id;
  const title = fields.title;
  const status = fields.status;
  const updatedAt = fields.updatedAt;
  const createdAt = fields.createdAt ?? updatedAt;
  const updatedAtTimestamp = Date.parse(updatedAt ?? '');

  if (
    !id ||
    !title ||
    !status ||
    !updatedAt ||
    !createdAt ||
    !isRequirementStatus(status)
  ) {
    throw new Error('Requirement front matter is missing a required field.');
  }
  if (Number.isNaN(updatedAtTimestamp)) {
    throw new Error('Requirement updatedAt must be an ISO 8601 timestamp.');
  }

  const body = match[2] ?? '';
  const headings = Array.from(body.matchAll(/^##(?:[ \t]+(.*))?\r?$/gmu));
  const sections = headings.length
    ? [
        ...(body.slice(0, headings[0]?.index ?? 0).trim()
          ? [parseSection('', body.slice(0, headings[0]?.index ?? 0))]
          : []),
        ...headings.map((heading, index) => {
          const contentStart = (heading.index ?? 0) + heading[0].length;
          const contentEnd = headings[index + 1]?.index ?? body.length;
          return parseSection(
            heading[1]?.trim() ?? '',
            body.slice(contentStart, contentEnd),
          );
        }),
      ]
    : [parseSection('', body)];

  return {
    id,
    title,
    status,
    createdAt,
    updatedAt,
    updatedAtTimestamp,
    sections,
  };
}

export function createEmptyRequirementSnapshot(): RequirementSnapshot {
  return { statuses: requirementStatuses, items: [] };
}
