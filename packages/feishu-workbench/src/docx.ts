import { randomUUID } from 'node:crypto';
import { uploadDocxImage } from './drive.js';
import type { Feishu, Fields, RemoteDocument } from './legacy/feishu.js';
import { readDocument } from './legacy/feishu.js';
import type { DocumentBlockView, DocumentEdit, DocumentView } from './types.js';

export type Converted = {
  roots: string[];
  blocks: Fields[];
  imageRoots: Map<string, string>;
};

function object(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Fields)
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function id(value: unknown): string {
  const result = text(value);
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(result))
    throw new Error('飞书返回了无效的文档块标识');
  return result;
}

function revision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    throw new Error('飞书未返回可验证的正文修订');
  return value;
}

function inlineText(content: unknown): string {
  return array(object(content).elements)
    .map((raw) => {
      const element = object(raw);
      const run = object(element.text_run);
      if (typeof run.content === 'string') return run.content;
      const mention = object(element.mention_doc);
      if (typeof mention.title === 'string') return mention.title;
      const equation = object(element.equation);
      if (typeof equation.content === 'string') return equation.content;
      return '';
    })
    .join('');
}

function blockKind(block: Fields): {
  type: string;
  headingLevel?: number;
} {
  for (let level = 1; level <= 6; level++) {
    if (block[`heading${level}`])
      return { type: `heading${level}`, headingLevel: level };
  }
  if (block.text) return { type: 'text' };
  if (block.bullet) return { type: 'bullet' };
  if (block.ordered) return { type: 'ordered' };
  if (block.quote) return { type: 'quote' };
  if (block.code) return { type: 'code' };
  if (block.todo) return { type: 'todo' };
  if (block.add_ons) return { type: 'add_ons' };
  if (block.image) return { type: 'image' };
  if (block.table) return { type: 'table' };
  if (block.grid) return { type: 'grid' };
  if (block.grid_column) return { type: 'grid_column' };
  if (block.divider) return { type: 'divider' };
  if (block.quote_container) return { type: 'quote_container' };
  return { type: 'unknown' };
}

function blockText(block: Fields): string {
  const kind = blockKind(block);
  return inlineText(block[kind.type]);
}

function blockChildren(block: Fields): string[] {
  return array(block.children).map(id);
}

function headingPath(block: Fields, byId: Map<string, Fields>): string {
  const path: string[] = [];
  let current: Fields | undefined = block;
  const visited = new Set<string>();
  while (current) {
    const currentId = text(current.block_id);
    if (visited.has(currentId)) break;
    visited.add(currentId);
    const kind = blockKind(current);
    if (kind.headingLevel) {
      const value = blockText(current).trim();
      if (value) path.unshift(value);
    }
    const parentId = text(current.parent_id);
    current = parentId ? byId.get(parentId) : undefined;
  }
  return path.join(' / ');
}

export function documentView(remote: RemoteDocument): DocumentView {
  const byId = new Map(
    remote.blocks.map((block) => [text(block.block_id), block]),
  );
  // 两栏排版里正文挂在 grid_column 下，H2 是它的兄弟节点而不是祖先；
  // 这里按文档顺序补出「当前 H2 小节」，让检索结果仍能带上下文。
  const sectionByBlock = new Map<string, string>();
  const walkSections = (
    ids: string[],
    initialH2: string,
    initialH3: string,
  ): { h2: string; h3: string } => {
    let h2 = initialH2;
    let h3 = initialH3;
    for (const blockId of ids) {
      const block = byId.get(blockId);
      if (!block) continue;
      const kind = blockKind(block);
      if (kind.type === 'heading2') {
        h2 = blockText(block).trim();
        h3 = '';
      } else if (kind.type === 'heading3') {
        h3 = blockText(block).trim();
      }
      sectionByBlock.set(
        blockId,
        [h2, h3].filter(Boolean).join(' / '),
      );
      const next = walkSections(blockChildren(block), h2, h3);
      h2 = next.h2;
      h3 = next.h3;
    }
    return { h2, h3 };
  };
  walkSections(remote.topLevel, '', '');
  const blocks: DocumentBlockView[] = [];
  for (const [blockId, block] of byId) {
    const parentId = text(block.parent_id);
    const siblings =
      parentId === remote.rootId
        ? remote.topLevel
        : blockChildren(byId.get(parentId) ?? {});
    const kind = blockKind(block);
    const basePath = headingPath(block, byId);
    const section = sectionByBlock.get(blockId) ?? '';
    const headingPathValue =
      section && (!basePath || section.endsWith(basePath))
        ? section
        : section
          ? `${section} / ${basePath}`
          : basePath;
    blocks.push({
      blockId,
      parentId,
      type: kind.type,
      text: blockText(block),
      headingPath: headingPathValue,
      children: blockChildren(block),
      indexInParent: siblings.indexOf(blockId),
    });
  }
  return {
    documentId: remote.rootId,
    title: remote.title,
    revision: remote.revision,
    blocks,
    topLevel: remote.topLevel,
  };
}

export async function loadDocumentView(
  client: Feishu,
  documentId: string,
): Promise<DocumentView> {
  return documentView(await readDocument(client, documentId));
}

export async function convertMarkdown(
  client: Feishu,
  markdown: string,
): Promise<Converted> {
  if (!markdown.trim()) throw new Error('插入内容不能为空');
  if (Buffer.byteLength(markdown) > 512 * 1024)
    throw new Error('单次插入内容超过 512 KB');
  const data = await client.json(
    'docx/v1/documents/blocks/convert',
    {},
    'POST',
    { content_type: 'markdown', content: markdown },
  );
  const roots = array(data.first_level_block_ids).map(id);
  const blocks = array(data.blocks).map((raw) => {
    const {
      parent_id: _parent,
      revision_id: _revision,
      ...block
    } = object(raw);
    if (block.table) {
      const table = object(block.table);
      const property = object(table.property);
      const { merge_info: _merge, ...writable } = property;
      return { ...block, table: { ...table, property: writable } };
    }
    return block;
  });
  if (!roots.length || !blocks.length || blocks.length > 3000)
    throw new Error('飞书未能完整转换插入内容');
  const imageRoots = new Map<string, string>();
  for (const entry of array(data.block_id_to_image_urls).map(object)) {
    const blockId = id(entry.block_id);
    const imageUrl = text(entry.image_url);
    if (imageUrl) imageRoots.set(blockId, imageUrl);
  }
  return { roots, blocks, imageRoots };
}

export async function insertConverted(
  client: Feishu,
  documentId: string,
  parentId: string,
  index: number,
  current: number,
  converted: Converted,
): Promise<{
  revision: number;
  ids: string[];
  relations: Map<string, string>;
}> {
  const data = await client.json(
    `docx/v1/documents/${documentId}/blocks/${parentId}/descendant`,
    { document_revision_id: current, client_token: randomUUID() },
    'POST',
    {
      children_id: converted.roots,
      descendants: converted.blocks,
      index,
    },
  );
  const next = revision(data.document_revision_id);
  if (next !== current + 1)
    throw new Error('飞书正文在插入期间发生变化，已停止写入');
  const mapped = new Map(
    array(data.block_id_relations).map(
      (raw) =>
        [
          text(object(raw).temporary_block_id),
          text(object(raw).block_id),
        ] as const,
    ),
  );
  const ids = converted.roots.map((root) => id(mapped.get(root)));
  return { revision: next, ids, relations: mapped };
}

export async function deleteChildrenRange(
  client: Feishu,
  documentId: string,
  parentId: string,
  startIndex: number,
  endIndex: number,
  current: number,
): Promise<number> {
  const data = await client.json(
    `docx/v1/documents/${documentId}/blocks/${parentId}/children/batch_delete`,
    { document_revision_id: current, client_token: randomUUID() },
    'DELETE',
    { start_index: startIndex, end_index: endIndex },
  );
  const next = revision(data.document_revision_id);
  if (next !== current + 1)
    throw new Error('飞书正文在删除期间发生变化，已停止写入');
  return next;
}

async function deleteChild(
  client: Feishu,
  documentId: string,
  parentId: string,
  index: number,
  current: number,
): Promise<number> {
  return deleteChildrenRange(
    client,
    documentId,
    parentId,
    index,
    index + 1,
    current,
  );
}

function resolve(view: DocumentView, blockId: string): DocumentBlockView {
  const block = view.blocks.find((item) => item.blockId === blockId);
  if (!block) throw new Error(`目标段落不存在：${blockId}`);
  return block;
}

export async function applyDocumentEdits(
  client: Feishu,
  documentId: string,
  expectedRevision: number,
  edits: DocumentEdit[],
): Promise<DocumentView> {
  if (!edits.length) throw new Error('没有要应用的文档修改');
  if (edits.length > 50) throw new Error('单次文档修改超过 50 个操作');
  let view = await loadDocumentView(client, documentId);
  if (view.revision !== expectedRevision)
    throw new Error(
      `正文已有更新（当前修订 ${view.revision}，预期 ${expectedRevision}），请重新读取后再改`,
    );
  for (const edit of edits) {
    if (edit.operation === 'insert_after') {
      if (!edit.afterBlockId || !edit.content)
        throw new Error('insert_after 需要 afterBlockId 和 content');
      const anchor = resolve(view, edit.afterBlockId);
      if (anchor.indexInParent < 0)
        throw new Error('目标段落不在可定位的父级中');
      const converted = await convertMarkdown(client, edit.content);
      const inserted = await insertConverted(
        client,
        documentId,
        anchor.parentId,
        anchor.indexInParent + 1,
        view.revision,
        converted,
      );
      view = await loadDocumentView(client, documentId);
      if (view.revision !== inserted.revision)
        throw new Error('飞书正文在插入后未达到预期修订');
      continue;
    }
    if (!edit.blockId) throw new Error(`${edit.operation} 需要 blockId`);
    const target = resolve(view, edit.blockId);
    if (target.children.length)
      throw new Error('目标段落包含子内容，不能直接替换或删除');
    if (target.indexInParent < 0) throw new Error('目标段落不在可定位的父级中');
    if (edit.operation === 'delete') {
      const next = await deleteChild(
        client,
        documentId,
        target.parentId,
        target.indexInParent,
        view.revision,
      );
      view = await loadDocumentView(client, documentId);
      if (view.revision !== next)
        throw new Error('飞书正文在删除后未达到预期修订');
      continue;
    }
    if (!edit.content) throw new Error('replace_text 需要 content');
    const converted = await convertMarkdown(client, edit.content);
    const inserted = await insertConverted(
      client,
      documentId,
      target.parentId,
      target.indexInParent + 1,
      view.revision,
      converted,
    );
    view = {
      ...view,
      revision: await deleteChild(
        client,
        documentId,
        target.parentId,
        target.indexInParent,
        inserted.revision,
      ),
    };
    view = await loadDocumentView(client, documentId);
    if (view.revision !== inserted.revision + 1)
      throw new Error('飞书正文在替换后未达到预期修订');
  }
  return view;
}

export async function insertMarkdownAfter(
  client: Feishu,
  documentId: string,
  afterBlockId: string,
  markdown: string,
): Promise<{ view: DocumentView; ids: string[] }> {
  const view = await loadDocumentView(client, documentId);
  const anchor = resolve(view, afterBlockId);
  const converted = await convertMarkdown(client, markdown);
  const inserted = await insertConverted(
    client,
    documentId,
    anchor.parentId,
    anchor.indexInParent + 1,
    view.revision,
    converted,
  );
  const viewAfter = await loadDocumentView(client, documentId);
  if (viewAfter.revision !== inserted.revision)
    throw new Error('飞书正文在插入后未达到预期修订');
  return {
    view: viewAfter,
    ids: inserted.ids,
  };
}

export async function appendMarkdown(
  client: Feishu,
  documentId: string,
  markdown: string,
): Promise<{ view: DocumentView; ids: string[] }> {
  const view = await loadDocumentView(client, documentId);
  const converted = await convertMarkdown(client, markdown);
  const inserted = await insertConverted(
    client,
    documentId,
    documentId,
    view.topLevel.length,
    view.revision,
    converted,
  );
  const viewAfter = await loadDocumentView(client, documentId);
  if (viewAfter.revision !== inserted.revision)
    throw new Error('飞书正文在追加后未达到预期修订');
  return {
    view: viewAfter,
    ids: inserted.ids,
  };
}

export async function insertImageAfter(
  client: Feishu,
  documentId: string,
  afterBlockId: string,
  input: { name: string; bytes: Buffer; mime: string; caption?: string },
): Promise<{ view: DocumentView; imageBlockId: string; fileToken: string }> {
  const caption = (input.caption ?? '原型截图').replace(/[[\]\r\n]/g, ' ');
  const placeholder = `https://pm-copilot.invalid/${randomUUID()}.png`;
  const inserted = await insertMarkdownAfter(
    client,
    documentId,
    afterBlockId,
    `![${caption}](${placeholder})`,
  );
  const imageBlockId = inserted.ids[0];
  if (!imageBlockId) throw new Error('飞书未返回图片块');
  const fileToken = await uploadDocxImage(client, imageBlockId, input);
  const data = await client.json(
    `docx/v1/documents/${documentId}/blocks/${imageBlockId}`,
    {
      document_revision_id: inserted.view.revision,
      client_token: randomUUID(),
    },
    'PATCH',
    {
      replace_image: {
        token: fileToken,
        ...(caption ? { caption: { content: caption } } : {}),
      },
    },
  );
  const next = revision(data.document_revision_id);
  if (next !== inserted.view.revision + 1)
    throw new Error('飞书正文在插入图片后未达到预期修订');
  return {
    view: await loadDocumentView(client, documentId),
    imageBlockId,
    fileToken,
  };
}

const htmlBlockTypeId = 'blk_6358a421bca0001c190a9805';

function htmlBlock(html: string): { blockId: string; block: Fields } {
  const blockId = `tmp${randomUUID().replaceAll('-', '')}`;
  return {
    blockId,
    block: {
      block_id: blockId,
      block_type: 40,
      children: [],
      add_ons: {
        component_id: '',
        component_type_id: htmlBlockTypeId,
        record: JSON.stringify({ html }),
      },
    },
  };
}

export async function insertHtmlAfter(
  client: Feishu,
  documentId: string,
  afterBlockId: string,
  html: string,
): Promise<{ view: DocumentView; blockId: string }> {
  if (!html.trim()) throw new Error('HTML 块内容不能为空');
  if (Buffer.byteLength(html) > 5 * 1024 * 1024)
    throw new Error('HTML 块超过 5 MB');
  const view = await loadDocumentView(client, documentId);
  const anchor = resolve(view, afterBlockId);
  const prepared = htmlBlock(html);
  const inserted = await insertConverted(
    client,
    documentId,
    anchor.parentId,
    anchor.indexInParent + 1,
    view.revision,
    {
      roots: [prepared.blockId],
      blocks: [prepared.block],
      imageRoots: new Map(),
    },
  );
  const viewAfter = await loadDocumentView(client, documentId);
  if (viewAfter.revision !== inserted.revision)
    throw new Error('飞书正文在插入 HTML 块后未达到预期修订');
  return { view: viewAfter, blockId: inserted.ids[0] ?? '' };
}

export async function appendHtml(
  client: Feishu,
  documentId: string,
  html: string,
): Promise<{ view: DocumentView; blockId: string }> {
  if (!html.trim()) throw new Error('HTML 块内容不能为空');
  if (Buffer.byteLength(html) > 5 * 1024 * 1024)
    throw new Error('HTML 块超过 5 MB');
  const view = await loadDocumentView(client, documentId);
  const prepared = htmlBlock(html);
  const inserted = await insertConverted(
    client,
    documentId,
    documentId,
    view.topLevel.length,
    view.revision,
    {
      roots: [prepared.blockId],
      blocks: [prepared.block],
      imageRoots: new Map(),
    },
  );
  const viewAfter = await loadDocumentView(client, documentId);
  if (viewAfter.revision !== inserted.revision)
    throw new Error('飞书正文在追加 HTML 块后未达到预期修订');
  return { view: viewAfter, blockId: inserted.ids[0] ?? '' };
}

export async function replaceHtmlBlock(
  client: Feishu,
  documentId: string,
  blockId: string,
  html: string,
): Promise<{ view: DocumentView; blockId: string }> {
  const current = await loadDocumentView(client, documentId);
  const target = resolve(current, blockId);
  if (target.type !== 'add_ons')
    throw new Error('目标段落不是文档小组件块，不能替换为原型');
  const prepared = htmlBlock(html);
  const inserted = await insertConverted(
    client,
    documentId,
    target.parentId,
    target.indexInParent + 1,
    current.revision,
    {
      roots: [prepared.blockId],
      blocks: [prepared.block],
      imageRoots: new Map(),
    },
  );
  const next = await deleteChild(
    client,
    documentId,
    target.parentId,
    target.indexInParent,
    inserted.revision,
  );
  const viewAfter = await loadDocumentView(client, documentId);
  if (viewAfter.revision !== next)
    throw new Error('飞书正文在替换 HTML 块后未达到预期修订');
  return { view: viewAfter, blockId: inserted.ids[0] ?? '' };
}
