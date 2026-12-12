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

function inlineText(value: unknown): string {
  return array((value as Fields | undefined)?.elements)
    .map((raw) => {
      const element = raw as Fields;
      const run = (element.text_run ?? {}) as Fields;
      if (typeof run.content === 'string') return run.content;
      const mention = (element.mention_doc ?? {}) as Fields;
      if (typeof mention.title === 'string') return mention.title;
      return '';
    })
    .join('');
}

function blockText(block: Fields): string {
  for (const key of [
    'heading1',
    'heading2',
    'heading3',
    'heading4',
    'heading5',
    'heading6',
    'text',
    'ordered',
    'bullet',
    'quote',
  ]) {
    if (block[key]) return inlineText(block[key]);
  }
  return '';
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

/** 按 H2 切分需求正文；H3 原样保留，由排版函数决定是否重复渲染。 */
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

/** 在文档正文宽度内等比缩放，横图优先占满宽度，长截图优先限制高度。 */
export function fitImageSize(
  width: number,
  height: number,
  maxWidth = 720,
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

type Subsection = {
  headingRoot: string;
  roots: string[];
  images: string[];
  assigned: string[];
};

/**
 * 把需求 Markdown 组装成「H2 → 图文穿插」的飞书 block 树：
 * - 每个 H3 子需求前放对应的截图，图后紧跟这一节的说明；
 * - 图片多于子需求时，多余图片按顺序分到靠后的子需求；
 * - 没有 H3 的小节，图片和正文段落交替出现，不把图集中堆在开头。
 */
export async function buildInterleavedDocument(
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
  const altByBlock = new Map<string, string>();
  const originalImages = converted.roots.filter((id) => imageIds.has(id));
  originalImages.forEach((id, index) => {
    altByBlock.set(id, alts[index]?.alt || '需求截图');
  });
  const sizes = new Map<string, ImageDisplaySize>();
  for (const src of sources.values()) {
    const size = options.imageSize?.(src);
    if (size) sizes.set(src, size);
  }

  const roots: string[] = [];
  const descendants: Fields[] = [];
  const images: LayoutImage[] = [];
  const pushed = new Set<string>();

  const pushSubtree = (rootId: string, parentId: string): void => {
    if (pushed.has(rootId)) return;
    const block = byId.get(rootId);
    if (!block) return;
    pushed.add(rootId);
    const blockId = text(block.block_id);
    const src = sources.get(blockId) ?? '';
    const size = src ? sizes.get(src) : undefined;
    if (block.image) {
      images.push({
        tempId: blockId,
        src,
        alt: altByBlock.get(blockId) || '需求截图',
        width: size?.width ?? 720,
        height: size?.height ?? 480,
      });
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
      parent_id: parents.get(blockId) ?? parentId,
    });
    for (const child of array(block.children))
      pushSubtree(text(child), blockId);
  };

  const pushRoot = (rootId: string): void => {
    roots.push(rootId);
    pushSubtree(rootId, '');
  };

  const interleave = (imageRoots: string[], textRoots: string[]): void => {
    if (!imageRoots.length) {
      for (const rootId of textRoots) pushRoot(rootId);
      return;
    }
    const perImage = Math.max(1, Math.ceil(textRoots.length / imageRoots.length));
    for (const [index, imageId] of imageRoots.entries()) {
      pushRoot(imageId);
      const slice = textRoots.slice(index * perImage, (index + 1) * perImage);
      for (const rootId of slice) pushRoot(rootId);
    }
  };

  const pushSection = (
    headingRoot: string | undefined,
    bodyRoots: string[],
  ): void => {
    const headingText = headingRoot
      ? blockText(byId.get(headingRoot) ?? {}).trim()
      : '';
    if (headingRoot) pushRoot(headingRoot);

    const leadingImages: string[] = [];
    const leadingText: string[] = [];
    const subsections: Subsection[] = [];
    let current: Subsection | undefined;

    for (const rootId of bodyRoots) {
      const block = byId.get(rootId);
      if (!block) continue;
      if (block.heading3) {
        current = {
          headingRoot: rootId,
          roots: [],
          images: [],
          assigned: [],
        };
        subsections.push(current);
        continue;
      }
      if (block.image) {
        if (current) current.images.push(rootId);
        else leadingImages.push(rootId);
        continue;
      }
      if (current) current.roots.push(rootId);
      else leadingText.push(rootId);
    }

    if (!subsections.length) {
      interleave(leadingImages, leadingText);
      return;
    }

    leadingImages.forEach((imageId, index) => {
      const target =
        leadingImages.length <= subsections.length
          ? index
          : Math.floor((index * subsections.length) / leadingImages.length);
      subsections[Math.min(target, subsections.length - 1)]?.assigned.push(
        imageId,
      );
    });

    for (const rootId of leadingText) pushRoot(rootId);
    for (const subsection of subsections) {
      const childHeading = blockText(byId.get(subsection.headingRoot) ?? {});
      if (
        !childHeading.trim() ||
        normalizeHeading(childHeading) !== normalizeHeading(headingText)
      ) {
        pushRoot(subsection.headingRoot);
      } else {
        for (const child of array(byId.get(subsection.headingRoot)?.children))
          pushRoot(text(child));
      }
      interleave(
        [...subsection.assigned, ...subsection.images],
        subsection.roots,
      );
    }
  };

  let intro: string[] = [];
  const sections: Array<{ headingRoot: string; body: string[] }> = [];
  for (const rootId of converted.roots) {
    const block = byId.get(rootId);
    if (block?.heading2) {
      sections.push({ headingRoot: rootId, body: [] });
      continue;
    }
    if (sections.length) sections.at(-1)?.body.push(rootId);
    else intro.push(rootId);
  }

  const introHasH3 = intro.some((rootId) => byId.get(rootId)?.heading3);
  if (introHasH3) {
    pushSection(undefined, intro);
  } else {
    const introImages = intro.filter((id) => imageIds.has(id));
    const introText = intro.filter((id) => !imageIds.has(id));
    interleave(introImages, introText);
  }
  for (const section of sections)
    pushSection(section.headingRoot, section.body);

  if (!roots.length) throw new Error('文档没有可写入的内容');
  if (descendants.length > 3000)
    throw new Error('单篇文档超过飞书可一次写入的 block 数量');
  return { roots, descendants, images };
}

/**
 * 清空文档正文并写入新的图文穿插排版。返回的图片 block 还需要调用方上传图片内容。
 */
export async function replaceDocumentWithInterleavedLayout(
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
      topLevel: current.topLevel.slice(end),
    };
  }

  const built = await buildInterleavedDocument(client, markdown, options);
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
