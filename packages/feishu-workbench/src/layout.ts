import { randomUUID } from 'node:crypto';
import {
  convertMarkdown,
  deleteChildrenRange,
  insertConverted,
  loadDocumentView,
} from './docx.js';
import type { Feishu, Fields } from './legacy/feishu.js';
import type { DocumentView } from './types.js';

export type RequirementSection = {
  heading: string;
  body: string;
};

export type LayoutImage = {
  /** 插入前的临时 block id；插入后由调用方换成真实 id */
  tempId: string;
  src: string;
  alt: string;
  width: number;
  height: number;
};

export type BuiltLayout = {
  roots: string[];
  descendants: Fields[];
  images: LayoutImage[];
};

export type BuiltLayoutInserted = {
  view: DocumentView;
  images: Array<LayoutImage & { blockId: string }>;
};

export type ImageDisplaySize = {
  width: number;
  height: number;
};

const imagePattern = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 「一、账户范围」→「账户范围」；「1. 启动」→「启动」；去掉空白。 */
export function normalizeHeading(value: string): string {
  return value
    .trim()
    .replace(/^[一二三四五六七八九十百]+[、.．]\s*/, '')
    .replace(/^\d+(?:\.\d+)*[、.．]?\s*/, '')
    .replace(/\s+/g, '')
    .trim();
}

/**
 * 按 H2 切分需求正文。返回的 intro 是第一个 H2 之前的内容。
 * 子标题如果与 H2 完全同名（常见于旧版导出），会被去掉，避免正文里重复一遍标题。
 */
export function splitRequirementSections(markdown: string): {
  intro: string;
  sections: RequirementSection[];
} {
  const lines = markdown.replace(/^---[\s\S]*?---\s*/, '').split('\n');
  const intro: string[] = [];
  const sections: RequirementSection[] = [];
  let current: RequirementSection | undefined;

  for (const line of lines) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading?.[1]) {
      current = { heading: heading[1].trim(), body: '' };
      sections.push(current);
      continue;
    }
    if (current) current.body += `${line}\n`;
    else intro.push(line);
  }

  const headingKey = new Map(
    sections.map((section) => [section.heading, normalizeHeading(section.heading)]),
  );
  for (const section of sections) {
    const key = headingKey.get(section.heading);
    if (!key) continue;
    section.body = section.body
      .split('\n')
      .filter((line) => {
        const child = /^###\s+(.+?)\s*$/.exec(line);
        return !(child?.[1] && normalizeHeading(child[1]) === key);
      })
      .join('\n');
  }

  return {
    intro: intro.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    sections,
  };
}

export function normalizeRequirementMarkdown(markdown: string): string {
  const { intro, sections } = splitRequirementSections(markdown);
  const parts: string[] = [];
  if (intro) parts.push(intro);
  for (const section of sections) {
    const body = section.body.replace(/\n{3,}/g, '\n\n').trim();
    parts.push(`## ${section.heading}${body ? `\n\n${body}` : ''}`);
  }
  return `${parts.join('\n\n').trim()}\n`;
}

export function collectImageSources(
  markdown: string,
): Array<{ src: string; alt: string }> {
  const images: Array<{ src: string; alt: string }> = [];
  for (const match of markdown.matchAll(imagePattern)) {
    if (match[2]) images.push({ src: safeDecode(match[2]), alt: match[1] ?? '' });
  }
  return images;
}

/** 在左栏宽度内等比缩放，横图优先占满宽度，长截图优先限制高度。 */
export function fitImageSize(
  width: number,
  height: number,
  maxWidth = 520,
  maxHeight = 900,
): ImageDisplaySize {
  if (!width || !height) return { width: maxWidth, height: maxHeight };
  const ratio = width / height;
  const targetRatio = maxWidth / maxHeight;
  if (ratio >= targetRatio) {
    return { width: maxWidth, height: Math.max(1, Math.round(maxWidth / ratio)) };
  }
  return { width: Math.max(1, Math.round(maxHeight * ratio)), height: maxHeight };
}

function parentMap(blocks: Fields[]): Map<string, string> {
  const parents = new Map<string, string>();
  for (const block of blocks) {
    for (const child of array(block.children)) {
      const childId = text(child);
      if (childId) parents.set(childId, text(block.block_id));
    }
  }
  return parents;
}

function tempId(prefix: string): string {
  return `tmp-${prefix}-${randomUUID()}`;
}

/**
 * 把需求 Markdown 组装成「H2 标题 + 两栏网格」的飞书 block 树：
 * 左栏放本节图片，右栏放本节正文。无图或只有图时保持原来的单栏结构。
 */
export async function buildTwoColumnDocument(
  client: Feishu,
  markdown: string,
  options: {
    imageSize?: (src: string) => ImageDisplaySize | undefined;
  } = {},
): Promise<BuiltLayout> {
  const normalized = normalizeRequirementMarkdown(markdown);
  const converted = await convertMarkdown(client, normalized);
  const byId = new Map(
    converted.blocks.map((block) => [text(block.block_id), block]),
  );
  const parents = parentMap(converted.blocks);
  const imageIds = new Set(converted.imageRoots.keys());
  const sources = new Map(
    [...converted.imageRoots.entries()].map(([blockId, src]) => [
      blockId,
      safeDecode(src),
    ]),
  );
  const alts = collectImageSources(normalized);
  let altIndex = 0;
  const sizes = new Map<string, ImageDisplaySize>();
  for (const src of sources.values()) {
    const size = options.imageSize?.(src);
    if (size) sizes.set(src, size);
  }

  const roots: string[] = [];
  const descendants: Fields[] = [];
  const images: LayoutImage[] = [];
  const seenImages = new Set<string>();
  const sections: Array<{ heading: string; body: string[] }> = [];
  let intro: string[] = [];

  for (const root of converted.roots) {
    const block = byId.get(root);
    if (block?.heading2) {
      sections.push({ heading: root, body: [] });
      continue;
    }
    if (sections.length) sections.at(-1)?.body.push(root);
    else intro.push(root);
  }

  const pushSubtree = (
    rootId: string,
    parentId: string,
    overrides = new Map<string, string>(),
  ) => {
    const block = byId.get(rootId);
    if (!block) return;
    const blockId = text(block.block_id);
    const src = sources.get(blockId) ?? '';
    const size = src ? sizes.get(src) : undefined;
    if (block.image && !seenImages.has(blockId)) {
      seenImages.add(blockId);
      images.push({
        tempId: blockId,
        src,
        alt: alts[altIndex]?.alt || '需求截图',
        width: size?.width ?? 520,
        height: size?.height ?? 390,
      });
      altIndex++;
    }
    descendants.push({
      ...block,
      ...(block.image && size
        ? {
            image: {
              ...(block.image as Fields),
              width: size.width,
              height: size.height,
              scale: 1,
            },
          }
        : {}),
      parent_id: overrides.get(blockId) ?? parents.get(blockId) ?? parentId,
    });
    for (const child of array(block.children))
      pushSubtree(text(child), blockId, overrides);
  };

  for (const root of intro) {
    roots.push(root);
    pushSubtree(root, '');
  }

  for (const section of sections) {
    roots.push(section.heading);
    pushSubtree(section.heading, '');
    const imageRoots = section.body.filter((id) => imageIds.has(id));
    const textRoots = section.body.filter((id) => !imageIds.has(id));

    if (imageRoots.length && textRoots.length) {
      const gridId = tempId('grid');
      const leftId = tempId('left');
      const rightId = tempId('right');
      descendants.push(
        {
          block_id: gridId,
          block_type: 24,
          grid: { column_size: 2 },
          children: [leftId, rightId],
        },
        {
          block_id: leftId,
          block_type: 25,
          grid_column: { width_ratio: 50 },
          children: imageRoots,
          parent_id: gridId,
        },
        {
          block_id: rightId,
          block_type: 25,
          grid_column: { width_ratio: 50 },
          children: textRoots,
          parent_id: gridId,
        },
      );
      const overrides = new Map<string, string>([
        ...imageRoots.map((blockId) => [blockId, leftId] as const),
        ...textRoots.map((blockId) => [blockId, rightId] as const),
      ]);
      for (const blockId of section.body)
        pushSubtree(blockId, '', overrides);
      roots.push(gridId);
      continue;
    }

    for (const blockId of section.body) {
      roots.push(blockId);
      pushSubtree(blockId, '');
    }
  }

  if (!roots.length) throw new Error('文档没有可写入的内容');
  if (descendants.length > 3000)
    throw new Error('单篇文档超过飞书可一次写入的 block 数量');
  return { roots, descendants, images };
}

/**
 * 清空文档正文并写入新的两栏排版。返回的图片 block 还需要调用方上传图片内容。
 */
export async function replaceDocumentWithTwoColumnLayout(
  client: Feishu,
  documentId: string,
  markdown: string,
  options: {
    imageSize?: (src: string) => ImageDisplaySize | undefined;
  } = {},
): Promise<BuiltLayoutInserted> {
  let current = await loadDocumentView(client, documentId);
  while (current.topLevel.length) {
    const end = Math.min(200, current.topLevel.length);
    current = {
      ...current,
      revision: await deleteChildrenRange(
        client,
        documentId,
        documentId,
        0,
        end,
        current.revision,
      ),
    };
    const next = await loadDocumentView(client, documentId);
    if (next.topLevel.length >= current.topLevel.length)
      throw new Error('飞书正文删除未生效，已停止重排');
    current = next;
  }

  const built = await buildTwoColumnDocument(client, markdown, options);
  const inserted = await insertConverted(
    client,
    documentId,
    documentId,
    0,
    current.revision,
    {
      roots: built.roots,
      blocks: built.descendants,
      imageRoots: new Map(),
    },
  );
  const view = await loadDocumentView(client, documentId);
  if (view.revision !== inserted.revision)
    throw new Error('飞书正文在重排后未达到预期修订');
  return {
    view,
    images: built.images.map((image) => ({
      ...image,
      blockId: inserted.relations.get(image.tempId) ?? '',
    })),
  };
}
