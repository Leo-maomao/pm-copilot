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
  /** Optional browser layout hints, not stored in Markdown. */
  width?: number;
  height?: number;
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
  const fences = fencedCodeRanges(description);
  let placeholderPrefix = '\u0000pm-copilot-fence-';
  while (description.includes(placeholderPrefix)) placeholderPrefix += '-';
  let protectedDescription = description;
  for (let index = fences.length - 1; index >= 0; index -= 1) {
    const range = fences[index];
    if (!range) continue;
    protectedDescription = `${protectedDescription.slice(0, range.start)}${placeholderPrefix}${index}\u0000${protectedDescription.slice(range.end)}`;
  }
  let result = normalizeUnfencedDescription(protectedDescription);
  for (let index = 0; index < fences.length; index += 1) {
    const range = fences[index];
    if (!range) continue;
    result = result.replace(`${placeholderPrefix}${index}\u0000`, () =>
      description.slice(range.start, range.end),
    );
  }
  return result;
}

function normalizeUnfencedDescription(description: string): string {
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
    .map((section, index) =>
      serializeSection(section, index, document.sections.length),
    )
    .join('\n\n');
  return `---\nid: ${frontMatterValue(document.id)}\ntitle: ${frontMatterValue(document.title)}\nstatus: ${frontMatterValue(document.status)}\ncreatedAt: ${frontMatterValue(document.createdAt)}\nupdatedAt: ${frontMatterValue(document.updatedAt)}\n---\n\n${sections}\n`;
}

function serializeSection(
  section: RequirementSection,
  index: number,
  sectionCount: number,
  explicitHeading = false,
): string {
  const images = section.images
    .map((image) => `![${image.alt}](${image.path})`)
    .join('\n\n');
  const description = normalizeRequirementDescription(section.description);
  const needsUntitledHeading =
    explicitHeading ||
    index > 0 ||
    (sectionCount > 1 && !images && !description);
  const heading = section.title
    ? `## ${section.title}`
    : needsUntitledHeading
      ? '##'
      : '';
  return [heading, images, description].filter(Boolean).join('\n\n');
}

type MarkdownRange = Readonly<{ start: number; end: number }>;

/** Fenced code is opaque to requirement structure and prose normalization. */
function fencedCodeRanges(markdown: string): readonly MarkdownRange[] {
  const ranges: MarkdownRange[] = [];
  let opening: { start: number; marker: string; length: number } | undefined;
  for (const match of markdown.matchAll(/[^\n]*(?:\n|$)/gu)) {
    const raw = match[0];
    if (!raw) continue;
    const line = raw.replace(/\r?\n$/u, '');
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (!fence) continue;
    const marker = fence[1] ?? '';
    const suffix = fence[2] ?? '';
    if (!opening) {
      if (marker[0] === '`' && suffix.includes('`')) continue;
      opening = {
        start: match.index,
        marker: marker[0] ?? '',
        length: marker.length,
      };
    } else if (
      marker[0] === opening.marker &&
      marker.length >= opening.length &&
      !suffix.trim()
    ) {
      ranges.push({ start: opening.start, end: match.index + line.length });
      opening = undefined;
    }
  }
  if (opening) ranges.push({ start: opening.start, end: markdown.length });
  return ranges;
}

/** Mask fenced code without changing character offsets or line breaks. */
export function maskMarkdownCodeFences(markdown: string): string {
  let masked = markdown;
  for (const range of fencedCodeRanges(markdown)) {
    masked = `${masked.slice(0, range.start)}${markdown.slice(range.start, range.end).replace(/[^\r\n]/g, ' ')}${masked.slice(range.end)}`;
  }
  return masked;
}

/**
 * Validate the section structure shared by manager writes and MCP writes.
 * Images belong in the image collection so their ownership stays explicit.
 */
export function validateRequirementSections(
  sections: readonly RequirementSection[],
  options: Readonly<{
    allowImages?: boolean;
    expectedImagePaths?: readonly string[];
  }> = {},
): void {
  if (!sections.length) throw new Error('sections must not be empty.');
  const suppliedPaths: string[] = [];
  for (const section of sections) {
    if (/\r|\n/u.test(section.title)) {
      throw new Error('Section titles must be single-line.');
    }
    const prose = maskMarkdownCodeFences(section.description);
    if (/^(?:#{1,2}|#{4,6})(?:\s|$)/mu.test(prose)) {
      throw new Error(
        'Section descriptions may only contain level-three Markdown headings.',
      );
    }
    if (Array.from(prose.matchAll(imagePattern)).length) {
      throw new Error(
        'Section images must be supplied through the image collection.',
      );
    }
    if (options.allowImages === false && section.images.length) {
      throw new Error('Pure text requirements must not contain image paths.');
    }
    for (const image of section.images) {
      if (
        !image.path ||
        image.path !== image.path.trim() ||
        /[\s)\\]/u.test(image.path) ||
        !image.path.startsWith('assets/') ||
        image.path.split('/').some((part) => part === '..' || part === '.') ||
        /[\r\n\]]/u.test(image.alt)
      ) {
        throw new Error('Invalid section image.');
      }
      suppliedPaths.push(image.path);
    }
  }
  if (new Set(suppliedPaths).size !== suppliedPaths.length) {
    throw new Error('Each image path may belong to only one section.');
  }
  if (
    options.expectedImagePaths &&
    (suppliedPaths.length !== options.expectedImagePaths.length ||
      suppliedPaths.some((path) => !options.expectedImagePaths?.includes(path)))
  ) {
    throw new Error(
      'Every existing image path must be assigned to exactly one section.',
    );
  }
}

/**
 * Preserve authored Markdown outside the sections that actually changed.
 * Metadata edits leave the entire body byte-for-byte intact.
 */
export function updateRequirementMarkdown(
  original: string,
  updated: RequirementDocument,
): string {
  const previous = parseRequirementMarkdown(original);
  const match = original.match(frontMatterPattern);
  if (!match)
    throw new Error('Requirement Markdown must start with front matter.');
  const body = match[2] ?? '';
  let header = original.slice(0, original.length - body.length);
  const fields = ['id', 'title', 'status', 'createdAt', 'updatedAt'] as const;
  for (const key of fields) {
    if (previous[key] === updated[key]) continue;
    const value = frontMatterValue(updated[key]);
    const pattern = new RegExp(`^${key}:[^\\r\\n]*`, 'gmu');
    if (pattern.test(header)) {
      header = header.replace(pattern, () => `${key}: ${value}`);
    } else {
      const newline = header.includes('\r\n') ? '\r\n' : '\n';
      header = header.replace(
        /(\r?\n)---(\r?\n?)$/u,
        (_match, before: string, after: string) =>
          `${before}${key}: ${value}${newline}---${after}`,
      );
    }
  }
  if (JSON.stringify(previous.sections) === JSON.stringify(updated.sections)) {
    return header + body;
  }
  const chunks = sectionChunks(body);
  const prefix = /^(?:[ \t]*\r?\n)*/u.exec(body)?.[0] ?? '';
  const available = chunks.map((chunk, index) => ({
    ...chunk,
    section: previous.sections[index],
    used: false,
  }));
  // Reserve every unchanged section before matching partial edits. Repeated
  // descriptions must never consume a later section's original Markdown.
  const sources = updated.sections.map((section, index) => {
    const serialized = JSON.stringify(section);
    const atIndex = available[index];
    const unchanged =
      atIndex && !atIndex.used && JSON.stringify(atIndex.section) === serialized
        ? atIndex
        : available.find(
            (candidate) =>
              !candidate.used &&
              JSON.stringify(candidate.section) === serialized,
          );
    if (unchanged) unchanged.used = true;
    return unchanged;
  });
  const changedFields = updated.sections.map((section, index) => {
    let source = sources[index];
    if (!source) {
      const sameDescription = available.filter(
        (candidate) =>
          !candidate.used &&
          candidate.section?.description === section.description,
      );
      source =
        sameDescription.find((candidate) => candidate === available[index]) ??
        sameDescription.find(
          (candidate) => candidate.section?.title === section.title,
        ) ??
        sameDescription[0];
      if (source) source.used = true;
      sources[index] = source;
    }
    const originalSection = source?.section ?? previous.sections[index];
    return {
      title: section.title === originalSection?.title ? '' : section.title,
      description:
        section.description === originalSection?.description
          ? ''
          : section.description,
      images: section.images.filter(
        (image) =>
          !previous.sections.some((previousSection) =>
            previousSection.images.some(
              (existing) =>
                existing.path === image.path && existing.alt === image.alt,
            ),
          ),
      ),
    };
  });
  validateRequirementSections(changedFields);
  const imagePaths = updated.sections.flatMap((section) =>
    section.images.map((image) => image.path),
  );
  if (new Set(imagePaths).size !== imagePaths.length) {
    throw new Error('Each image path may belong to only one section.');
  }
  const nextChunks = updated.sections.map((section, index) => {
    const source = sources[index];
    if (source?.section && source.section.description === section.description) {
      const raw =
        JSON.stringify(source.section) === JSON.stringify(section)
          ? source.raw
          : patchSectionStructure(source.raw, section);
      return ensureSectionBoundary(
        raw,
        section,
        index,
        updated.sections.length,
      );
    }
    const current = chunks[index];
    const suffix =
      current && chunks.length === updated.sections.length
        ? (/\s*$/u.exec(current.raw)?.[0] ?? '')
        : index === updated.sections.length - 1
          ? '\n'
          : '\n\n';
    return `${serializeSection(section, index, updated.sections.length, current?.explicitHeading)}${suffix}`;
  });
  const nextBody = nextChunks
    .map((chunk, index) =>
      index < nextChunks.length - 1 && !chunk.endsWith('\n')
        ? `${chunk}\n\n`
        : chunk,
    )
    .join('');
  return header + prefix + nextBody;
}

function ensureSectionBoundary(
  raw: string,
  section: RequirementSection,
  index: number,
  count: number,
): string {
  const needsHeading =
    index > 0 || (count > 1 && !section.description && !section.images.length);
  return needsHeading && !/^##(?:[ \t]+.*)?\r?(?:\n|$)/u.test(raw)
    ? `##\n\n${raw}`
    : raw;
}

function patchSectionStructure(
  raw: string,
  section: RequirementSection,
): string {
  const matches = Array.from(
    maskMarkdownCodeFences(raw).matchAll(imagePattern),
  );
  const imageMarkdown = section.images
    .map((image) => `![${image.alt}](${image.path})`)
    .join('\n\n');
  let patched = raw;
  for (const [matchIndex, match] of Array.from(matches.entries()).reverse()) {
    patched = `${patched.slice(0, match.index)}${matchIndex === 0 ? imageMarkdown : ''}${patched.slice(match.index + match[0].length)}`;
  }
  const heading = /^##(?:[ \t]+.*)?\r?(?:\n|$)/u.exec(patched);
  if (!matches.length && imageMarkdown) {
    const position = heading?.[0].length ?? 0;
    patched = `${patched.slice(0, position)}\n${imageMarkdown}\n\n${patched.slice(position)}`;
  }
  if (heading) {
    const lineEnding = heading[0].endsWith('\r\n')
      ? '\r\n'
      : heading[0].endsWith('\n')
        ? '\n'
        : '';
    const currentTitle =
      /^##(?:[ \t]+(.*))?\r?$/u.exec(heading[0].trimEnd())?.[1]?.trim() ?? '';
    if (currentTitle !== section.title) {
      patched = `${section.title ? `## ${section.title}` : '##'}${lineEnding}${patched.slice(heading[0].length)}`;
    }
  } else if (section.title) {
    patched = `${section.title ? `## ${section.title}` : '##'}\n\n${patched}`;
  }
  return patched;
}

type SectionChunk = Readonly<{
  title: string;
  content: string;
  raw: string;
  explicitHeading: boolean;
}>;

function sectionChunks(body: string): readonly SectionChunk[] {
  const prefix = /^(?:[ \t]*\r?\n)*/u.exec(body)?.[0] ?? '';
  const headings = Array.from(
    maskMarkdownCodeFences(body).matchAll(/^##(?:[ \t]+(.*))?\r?$/gmu),
  );
  if (!headings.length) {
    return [
      {
        title: '',
        content: body.slice(prefix.length),
        raw: body.slice(prefix.length),
        explicitHeading: false,
      },
    ];
  }
  const chunks: SectionChunk[] = [];
  const firstHeading = headings[0]?.index ?? 0;
  if (body.slice(0, firstHeading).trim()) {
    const raw = body.slice(prefix.length, firstHeading);
    chunks.push({ title: '', content: raw, raw, explicitHeading: false });
  }
  for (const [index, heading] of headings.entries()) {
    const start = heading.index;
    const end = headings[index + 1]?.index ?? body.length;
    chunks.push({
      title: heading[1]?.trim() ?? '',
      content: body.slice(start + heading[0].length, end),
      raw: body.slice(start, end),
      explicitHeading: true,
    });
  }
  return chunks;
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
  const imageMatches = Array.from(
    maskMarkdownCodeFences(content).matchAll(imagePattern),
  );
  let description = content;
  for (const match of imageMatches.reverse()) {
    description = `${description.slice(0, match.index)}${description.slice(match.index + match[0].length)}`;
  }
  // Parsing exposes authored prose without rewriting code examples.
  description = description.trim();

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
  const markdownImages = Array.from(
    maskMarkdownCodeFences(content).matchAll(imagePattern),
  ).map((match) => {
    const path = normalizeAssetPath(match[2] ?? '');
    return { alt: imageAlt(match[1], path), path };
  });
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
  const sections = sectionChunks(body).map((chunk) =>
    parseSection(chunk.title, chunk.content),
  );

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
