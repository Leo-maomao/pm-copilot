import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export type Fields = Record<string, unknown>;
type Asset = { name: string; bytes: Buffer };
type Comment = { id: string; text: string; author?: string };

export interface FeishuSnapshot {
  title: string;
  body: string;
  source: {
    url: string;
    documentId: string;
    owned: boolean;
    reviewHash: string;
  };
  assets?: Asset[];
}

interface PublishInput {
  title: string;
  body: string;
  existingId?: string;
  existingUrl?: string;
  expectedRemoteHash?: string;
  publicRead: boolean;
  loadAsset: (path: string) => Promise<Buffer>;
}

interface Publication {
  documentId: string;
  url: string;
  reviewHash: string;
  remote?: FeishuSnapshot;
  publicReadVerified?: boolean;
}

const origin = 'https://open.feishu.cn';
const maxImage = 10 * 1024 * 1024;
const maxAssets = 32;
const maxTotalImages = 40 * 1024 * 1024;
const maxBlocks = 5000;
const maxConvert = 3000;
const unsupportedBlock = '[此飞书块暂不支持，请查看原文]';
let nextDocWrite = 0;
let nextMediaCall = 0;

async function throttle(kind: 'write' | 'media') {
  const now = Date.now();
  const start = Math.max(now, kind === 'write' ? nextDocWrite : nextMediaCall);
  if (kind === 'write') nextDocWrite = start + 350;
  else nextMediaCall = start + 210;
  if (start > now) await delay(start - now);
}

export function feishuConfigured(): boolean {
  return !!process.env.PM_WORKBENCH_FEISHU_USER_TOKEN?.trim();
}

function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Fields)
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? (value as unknown[]) : [];
}

function string(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function id(value: unknown): string {
  const token = string(value);
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(token))
    throw new Error('飞书返回了无法验证的资源标识。');
  return token;
}

function positiveInteger(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : 0;
}

function revision(value: unknown): number {
  const known = positiveInteger(value);
  if (!known)
    throw new Error('飞书未返回可验证的正文版本，本次未启用强制覆盖。');
  return known;
}

export function trustedLink(value: string): {
  url: string;
  kind: 'docx' | 'wiki';
  token: string;
} {
  try {
    const url = new URL(value);
    const path = /^\/(docx|wiki)\/([a-zA-Z0-9_-]{1,128})\/?$/.exec(
      url.pathname,
    );
    if (
      url.protocol === 'https:' &&
      (url.hostname === 'feishu.cn' || url.hostname.endsWith('.feishu.cn')) &&
      !url.port &&
      !url.username &&
      !url.password &&
      path?.[1] &&
      path[2]
    ) {
      return {
        url: `${url.origin}/${path[1]}/${path[2]}`,
        kind: path[1] === 'wiki' ? 'wiki' : 'docx',
        token: path[2],
      };
    }
  } catch {
    // Do not pass user-provided links to fetch.
  }
  throw new Error(
    '请输入飞书新版文档（/docx/）或飞书知识库文档（/wiki/）链接。',
  );
}

function sha(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function apiPath(
  resource: string,
  query: Record<string, string | number> = {},
): URL {
  const url = new URL(`/open-apis/${resource}`, origin);
  for (const [key, value] of Object.entries(query))
    url.searchParams.set(key, String(value));
  return url;
}

export class Feishu {
  private readonly token: string;

  constructor(token?: string) {
    this.token =
      token?.trim() || process.env.PM_WORKBENCH_FEISHU_USER_TOKEN?.trim() || '';
  }

  async request(
    resource: string,
    query: Record<string, string | number> = {},
    method = 'GET',
    body?: Fields | FormData,
  ): Promise<Response> {
    const token = this.token;
    if (!token)
      throw new Error(
        '尚未配置飞书用户授权。请在本机配置 PM_WORKBENCH_FEISHU_USER_TOKEN。',
      );
    const init: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body && !(body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
      },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    };
    if (body)
      init.body = body instanceof FormData ? body : JSON.stringify(body);
    if (resource.startsWith('drive/v1/medias/')) await throttle('media');
    if (resource.startsWith('docx/v1/documents') && method !== 'GET')
      await throttle('write');
    try {
      return await fetch(apiPath(resource, query), init);
    } catch {
      throw new Error('无法连接飞书开放平台，请检查网络或稍后再试。');
    }
  }

  async json(
    resource: string,
    query: Record<string, string | number> = {},
    method = 'GET',
    body?: Fields | FormData,
  ): Promise<Fields> {
    const response = await this.request(resource, query, method, body);
    const payload = fields(await response.json().catch(() => null));
    if (!response.ok || payload.code !== 0) {
      const code =
        typeof payload.code === 'number' ? payload.code : response.status;
      throw new Error(
        `飞书接口未完成（${code}）。请核实用户授权、文档权限和应用权限。`,
      );
    }
    return fields(payload.data);
  }

  async pages(
    resource: string,
    query: Record<string, string | number>,
    limit = maxBlocks,
  ): Promise<Fields[]> {
    const all: Fields[] = [];
    const seen = new Set<string>();
    let page = '';
    for (let count = 0; count < 60; count++) {
      const data = await this.json(resource, {
        ...query,
        ...(page ? { page_token: page } : {}),
      });
      all.push(...array(data.items).map(fields));
      if (all.length > limit) throw new Error('飞书资料超过本版可处理数量。');
      if (data.has_more !== true) return all;
      page = string(data.page_token);
      if (!page || seen.has(page)) break;
      seen.add(page);
    }
    throw new Error('飞书分页未完整返回，未使用不完整数据。');
  }

  async meta(documentId: string): Promise<Fields> {
    const data = await this.json(
      'drive/v1/metas/batch_query',
      { user_id_type: 'open_id' },
      'POST',
      {
        request_docs: [{ doc_token: documentId, doc_type: 'docx' }],
        with_url: true,
      },
    );
    return (
      array(data.metas)
        .map(fields)
        .find(
          (meta) => meta.doc_token === documentId && meta.doc_type === 'docx',
        ) ?? {}
    );
  }

  async hasOwner(
    documentId: string,
    meta: Fields,
    requireEdit: boolean,
  ): Promise<boolean> {
    const user = await this.json('authen/v1/user_info');
    const openId = string(user.open_id);
    if (!/^ou_[a-zA-Z0-9_-]{1,124}$/.test(openId) || meta.owner_id !== openId)
      return false;
    if (!requireEdit) return true;
    return (
      (
        await this.json(`drive/v1/permissions/${documentId}/members/auth`, {
          type: 'docx',
          action: 'edit',
        })
      ).auth_result === true
    );
  }
}

function docs(id: string): string {
  return `docx/v1/documents/${id}`;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(fields(value))
        .filter(([key]) => key !== 'comment_ids' && key !== 'revision_id')
        .sort(([left], [right]) => left.localeCompare(right, 'en'))
        .map(([key, child]) => [
          key,
          key === 'elements'
            ? compactRuns(array(child).map(canonical))
            : canonical(child),
        ]),
    );
  }
  return value;
}

function compactRuns(items: unknown[]): unknown[] {
  const compacted: unknown[] = [];
  for (const item of items) {
    const current = fields(fields(item).text_run);
    const previous = fields(fields(compacted.at(-1)).text_run);
    if (
      typeof current.content === 'string' &&
      typeof previous.content === 'string' &&
      JSON.stringify(fields(current.text_element_style)) ===
        JSON.stringify(fields(previous.text_element_style))
    ) {
      previous.content += current.content;
    } else compacted.push(item);
  }
  return compacted;
}

export interface RemoteDocument {
  title: string;
  revision: number;
  blocks: Fields[];
  rootId: string;
  topLevel: string[];
  hash: string;
}

export async function readDocument(
  client: Feishu,
  documentId: string,
): Promise<RemoteDocument> {
  const data = await client.json(docs(documentId));
  const document = fields(data.document);
  if (document.document_id !== documentId)
    throw new Error('飞书返回的文档与请求不一致。');
  const currentRevision = revision(document.revision_id);
  const blocks = await client.pages(`${docs(documentId)}/blocks`, {
    document_revision_id: currentRevision,
    page_size: 100,
  });
  const root = blocks.find(
    (block) => block.block_type === 1 && block.block_id === documentId,
  );
  if (!root) throw new Error('飞书文档缺少根节点，未使用不完整数据。');
  const title = string(document.title) || '未命名飞书文档';
  return {
    title,
    revision: currentRevision,
    blocks,
    rootId: id(root.block_id),
    topLevel: array(root.children).map(id),
    hash: sha(
      JSON.stringify(
        canonical({
          title,
          blocks: [...blocks].sort((left, right) =>
            string(left.block_id).localeCompare(string(right.block_id), 'en'),
          ),
        }),
      ),
    ),
  };
}

function safeHttp(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (
      ['https:', 'http:'].includes(url.protocol) &&
      !url.username &&
      !url.password
    )
      return url.href.replaceAll('(', '%28').replaceAll(')', '%29');
  } catch {
    // Ignore unsupported link.
  }
  return undefined;
}

function plain(value: string): string {
  return value.replace(/[\\\x60*_[\]<>]/g, '\\$&');
}

function inlineText(content: Fields): string {
  return array(content.elements)
    .map((raw) => {
      const element = fields(raw);
      const textRun = fields(element.text_run);
      const style = fields(textRun.text_element_style);
      const text = string(textRun.content);
      if (text) {
        let markdown = plain(text);
        if (style.bold === true) markdown = `**${markdown}**`;
        if (style.italic === true) markdown = `*${markdown}*`;
        if (style.strikethrough === true) markdown = `~~${markdown}~~`;
        if (style.inline_code === true && !text.includes('\x60'))
          markdown = `\`${text}\``;
        const rawUrl = string(fields(style.link).url);
        let link = safeHttp(rawUrl);
        if (!link && /^https?%3a/i.test(rawUrl)) {
          try {
            link = safeHttp(decodeURIComponent(rawUrl));
          } catch {
            /* Leave malformed links as text. */
          }
        }
        return link ? `[${markdown}](${link})` : markdown;
      }
      const mention = fields(element.mention_doc);
      const url = safeHttp(string(mention.url));
      if (url) return `[${plain(string(mention.title) || '飞书文档')}](${url})`;
      if (element.mention_user) return '[飞书提及]';
      return element.equation
        ? string(fields(element.equation).content)
        : '[飞书内联内容]';
    })
    .join('');
}

function imageFormat(bytes: Buffer): { extension: string; mime: string } {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    return { extension: 'png', mime: 'image/png' };
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')))
    return { extension: 'jpg', mime: 'image/jpeg' };
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)))
    return { extension: 'gif', mime: 'image/gif' };
  if (
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  )
    return { extension: 'webp', mime: 'image/webp' };
  throw new Error('图片格式未受支持。请使用 PNG、JPEG、GIF 或 WebP。');
}

async function downloadImage(client: Feishu, token: string): Promise<Asset> {
  const response = await client.request(`drive/v1/medias/${token}/download`);
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get('content-length')) > maxImage
  ) {
    throw new Error('飞书图片下载失败或超过 10 MB，未保存不完整快照。');
  }
  let size = 0;
  const parts: Buffer[] = [];
  for await (const part of response.body) {
    size += part.byteLength;
    if (size > maxImage)
      throw new Error('飞书图片超过 10 MB，未保存不完整快照。');
    parts.push(Buffer.from(part));
  }
  const bytes = Buffer.concat(parts, size);
  return {
    name: `feishu-${sha(bytes).slice(0, 32)}.${imageFormat(bytes).extension}`,
    bytes,
  };
}

function documentUrl(meta: Fields, documentId: string): string {
  const value = string(meta.url);
  if (value) {
    const link = trustedLink(value);
    if (link.kind === 'wiki' || link.token === documentId) return link.url;
  }
  throw new Error('飞书未返回已授权的文档链接。');
}

export async function objectId(
  client: Feishu,
  link: ReturnType<typeof trustedLink>,
): Promise<string> {
  if (link.kind === 'docx') return link.token;
  const node = fields(
    (await client.json('wiki/v2/spaces/get_node', { token: link.token })).node,
  );
  if (node.obj_type !== 'docx')
    throw new Error('该知识库条目不是飞书新版文档。');
  return id(node.obj_token);
}

export async function bindingUrl(
  client: Feishu,
  meta: Fields,
  documentId: string,
  savedUrl?: string,
): Promise<string> {
  if (!savedUrl) return documentUrl(meta, documentId);
  const retained = trustedLink(savedUrl);
  if ((await objectId(client, retained)) !== documentId)
    throw new Error('保存的原文链接已不指向该文档，未写入。');
  return retained.url;
}

async function makeSnapshot(
  client: Feishu,
  documentId: string,
  url: string,
  owned: boolean,
  remote: RemoteDocument,
): Promise<FeishuSnapshot> {
  const byId = new Map(
    remote.blocks.map((block) => [string(block.block_id), block]),
  );
  const assets = new Map<string, Asset>();
  const imageNames = new Map<string, string>();
  let total = 0;
  async function render(blockId: string, depth = 0): Promise<string> {
    const block = byId.get(blockId);
    if (depth > 24 || !block)
      throw new Error('飞书正文层级不完整或过深，未保存不完整快照。');
    const childIds = array(block.children).map(id);
    const children = async () => {
      const result: string[] = [];
      for (const child of childIds) result.push(await render(child, depth + 1));
      return result;
    };
    if (block.image) {
      const image = fields(block.image);
      const token = id(image.token);
      let name = imageNames.get(token);
      if (!name) {
        if (imageNames.size >= maxAssets)
          throw new Error('飞书文档图片超过本版支持数量。');
        const asset = await downloadImage(client, token);
        total += asset.bytes.length;
        if (total > maxTotalImages)
          throw new Error('飞书文档图片总大小超过 40 MB。');
        assets.set(asset.name, asset);
        name = asset.name;
        imageNames.set(token, name);
      }
      return `![${plain(string(fields(image.caption).content) || '飞书图片').replaceAll('\n', ' ')}](assets/${name})`;
    }
    if (block.table) {
      const table = fields(block.table);
      const width = positiveInteger(fields(table.property).column_size);
      const cells = array(table.cells).map(id);
      if (width && cells.length && cells.length % width === 0) {
        const items: string[] = [];
        for (const cell of cells)
          items.push(
            (await render(cell, depth + 1))
              .replace(/\n+/g, ' ')
              .replaceAll('|', '\\|'),
          );
        const rows: string[] = [];
        for (let start = 0; start < items.length; start += width)
          rows.push(`| ${items.slice(start, start + width).join(' | ')} |`);
        rows.splice(
          1,
          0,
          `| ${Array.from({ length: width }, () => '---').join(' | ')} |`,
        );
        return rows.join('\n');
      }
    }
    if (block.divider) return '---';
    const heading = Object.keys(block).find(
      (key) => /^heading[1-9]$/.test(key) && block[key],
    );
    if (heading)
      return [
        `${'#'.repeat(Math.min(6, Number(heading.slice(-1))))} ${inlineText(fields(block[heading]))}`,
        ...(await children()),
      ].join('\n\n');
    if (block.code) {
      const code = array(fields(block.code).elements)
        .map((element) => string(fields(fields(element).text_run).content))
        .join('');
      const fence = '~'.repeat(
        Math.max(3, ...(code.match(/~+/g) ?? []).map((run) => run.length + 1)),
      );
      return `${fence}\n${code}\n${fence}`;
    }
    const list = block.bullet
      ? '- '
      : block.ordered
        ? '1. '
        : block.todo
          ? fields(fields(block.todo).style).done === true
            ? '- [x] '
            : '- [ ] '
          : '';
    const content =
      block.text || block.bullet || block.ordered || block.quote || block.todo;
    const base = content
      ? `${block.quote ? '> ' : list}${inlineText(fields(content))}`
      : '';
    const nested = await children();
    if (list && nested.length)
      return [
        base,
        ...nested.map((value) =>
          value
            .split('\n')
            .map((line) => `    ${line}`)
            .join('\n'),
        ),
      ].join('\n');
    if (block.quote_container)
      return nested
        .join('\n\n')
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
    return (
      [base, ...nested].filter(Boolean).join('\n\n') ||
      (content ? '' : unsupportedBlock)
    );
  }
  const parts: string[] = [];
  for (const item of remote.topLevel) parts.push(await render(item));
  return {
    title: remote.title,
    body: parts.join('\n\n'),
    source: { url, documentId, owned, reviewHash: remote.hash },
    ...(assets.size ? { assets: [...assets.values()] } : {}),
  };
}

export async function importFeishu(value: string): Promise<FeishuSnapshot> {
  const client = new Feishu();
  const link = trustedLink(value);
  const documentId = await objectId(client, link);
  const remote = await readDocument(client, documentId);
  const owned = await client
    .meta(documentId)
    .then((meta) => client.hasOwner(documentId, meta, false))
    .catch(() => false);
  return makeSnapshot(client, documentId, link.url, owned, remote);
}

export async function readPublishedFeishu(
  value: string,
  savedUrl?: string,
  knownHash?: string,
): Promise<FeishuSnapshot> {
  const client = new Feishu();
  const documentId = id(value);
  const meta = await client.meta(documentId);
  if (!(await client.hasOwner(documentId, meta, false)))
    throw new Error('无法确认该飞书文档属于当前授权用户。');
  const url = await bindingUrl(client, meta, documentId, savedUrl);
  const remote = await readDocument(client, documentId);
  if (knownHash === remote.hash)
    return {
      title: remote.title,
      body: '',
      source: { url, documentId, owned: true, reviewHash: remote.hash },
    };
  return makeSnapshot(client, documentId, url, true, remote);
}

interface PreparedImage {
  bytes: Buffer;
  filename: string;
  mime: string;
  caption: string;
}

interface Section {
  roots: string[];
  blocks: Fields[];
  images: [string, PreparedImage][];
}

function splitSections(
  roots: string[],
  blocks: Fields[],
  images: Map<string, PreparedImage>,
): Section[] {
  const all = new Map(blocks.map((block) => [id(block.block_id), block]));
  const visited = new Set<string>();
  const sections: Section[] = [];
  let section: Section = { roots: [], blocks: [], images: [] };
  if (all.size !== blocks.length) throw new Error('飞书转换返回重复的文档块。');
  function descend(
    token: string,
    depth: number,
    tree: Fields[],
    treeImages: Section['images'],
  ) {
    const block = all.get(token);
    if (!block || visited.has(token) || depth > 24)
      throw new Error('飞书转换返回不完整的文档树。');
    visited.add(token);
    tree.push(block);
    const image = images.get(token);
    if (image) treeImages.push([token, image]);
    for (const child of array(block.children).map(id))
      descend(child, depth + 1, tree, treeImages);
  }
  for (const root of roots) {
    const tree: Fields[] = [];
    const treeImages: Section['images'] = [];
    descend(root, 0, tree, treeImages);
    if (tree.length > 1000 || treeImages.length > 20)
      throw new Error('单个章节内文档块或图片超限，请拆分章节再发布。');
    if (
      section.blocks.length + tree.length > 1000 ||
      section.images.length + treeImages.length > 20
    ) {
      sections.push(section);
      section = { roots: [], blocks: [], images: [] };
    }
    section.roots.push(root);
    section.blocks.push(...tree);
    section.images.push(...treeImages);
  }
  if (visited.size !== all.size)
    throw new Error('飞书转换返回游离文档块，未发布不完整内容。');
  if (section.roots.length) sections.push(section);
  return sections;
}

async function convert(
  client: Feishu,
  input: PublishInput,
): Promise<Section[]> {
  if (!input.body.trim()) return [];
  if (input.body.includes(unsupportedBlock))
    throw new Error(
      '草稿包含未能完整导入的飞书内容。本版不能直接覆盖，请先在飞书处理该内容。',
    );
  if (Buffer.byteLength(input.body) > 512 * 1024)
    throw new Error('正文超过本版可发布的长度。');
  const assets = new Map<string, { filename: string; caption: string }>();
  const content = input.body.replace(
    /!\[((?:\\.|[^\]\\])*)\]\(([^\s)]+)\)/g,
    (_full, alt: string, filename: string) => {
      if (!/^assets\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(filename))
        throw new Error('发布仅支持当前项目素材中的相对路径图片。');
      const placeholder = `https://pm-workbench.invalid/${assets.size}`;
      assets.set(placeholder, {
        filename,
        caption: alt.replaceAll('\\]', ']'),
      });
      return `![${alt}](${placeholder})`;
    },
  );
  if (assets.size > maxAssets)
    throw new Error('待发布文档图片超过本版支持数量。');
  let total = 0;
  const loaded = new Map<string, PreparedImage>();
  for (const [placeholder, { filename, caption }] of assets) {
    const bytes = await input.loadAsset(filename);
    total += bytes.length;
    if (bytes.length > maxImage || total > maxTotalImages)
      throw new Error('图片超过 10 MB 或图片总大小超过 40 MB。');
    const format = imageFormat(bytes);
    loaded.set(placeholder, {
      bytes,
      caption: caption.slice(0, 100),
      mime: format.mime,
      filename: filename.slice(7),
    });
  }

  const result = await client.json(
    'docx/v1/documents/blocks/convert',
    {},
    'POST',
    { content_type: 'markdown', content },
  );
  const roots = array(result.first_level_block_ids).map(id);
  const blocks = array(result.blocks).map((raw) => {
    const {
      parent_id: _parent,
      revision_id: _revision,
      ...block
    } = fields(raw);
    // The conversion response returns read-only table merge/cell data.
    if (block.table) {
      const property = fields(fields(block.table).property);
      const { merge_info: _merge, ...writable } = property;
      return { ...block, table: { property: writable } };
    }
    return block;
  });
  if (!roots.length || !blocks.length || blocks.length > maxConvert)
    throw new Error('飞书未能完整转换正文或块数超过上限。');
  const images = new Map<string, PreparedImage>();
  for (const entry of array(result.block_id_to_image_urls).map(fields)) {
    const image = loaded.get(string(entry.image_url));
    if (!image) throw new Error('文档包含飞书无法安全发布的图片链接。');
    images.set(id(entry.block_id), image);
  }
  const imageBlocks = blocks.filter((block) => block.block_type === 27);
  if (
    images.size !== loaded.size ||
    imageBlocks.length !== images.size ||
    imageBlocks.some((block) => !images.has(id(block.block_id)))
  ) {
    throw new Error('飞书未能完整转换图片，未更改原文。');
  }
  return splitSections(roots, blocks, images);
}

async function verifyPublic(
  client: Feishu,
  documentId: string,
): Promise<boolean> {
  try {
    const path = `drive/v2/permissions/${documentId}/public`;
    await client.json(path, { type: 'docx' }, 'PATCH', {
      external_access_entity: 'open',
      link_share_entity: 'anyone_readable',
    });
    const permission = fields(
      (await client.json(path, { type: 'docx' })).permission_public,
    );
    return (
      permission.external_access_entity === 'open' &&
      permission.link_share_entity === 'anyone_readable'
    );
  } catch {
    return false;
  }
}

export async function publishFeishu(input: PublishInput): Promise<Publication> {
  const client = new Feishu();
  let documentId: string;
  let remote: RemoteDocument;
  let url: string;
  if (input.existingId) {
    documentId = id(input.existingId);
    const meta = await client.meta(documentId);
    if (!(await client.hasOwner(documentId, meta, true)))
      throw new Error('原文不属于当前飞书用户，或无法确认编辑权限；未写入。');
    remote = await readDocument(client, documentId);
    url = await bindingUrl(client, meta, documentId, input.existingUrl);
    if (remote.hash !== input.expectedRemoteHash) {
      return {
        documentId,
        url,
        reviewHash: remote.hash,
        remote: await makeSnapshot(client, documentId, url, true, remote),
      };
    }
  } else {
    // Verify user identity before issuing the first mutating request.
    const account = await client.json('authen/v1/user_info');
    if (!/^ou_[a-zA-Z0-9_-]{1,124}$/.test(string(account.open_id)))
      throw new Error('无法验证飞书用户身份，未创建文档。');
    const prepared = await convert(client, input);
    const folder = process.env.PM_WORKBENCH_FEISHU_FOLDER_TOKEN?.trim();
    const data = await client.json('docx/v1/documents', {}, 'POST', {
      title: input.title,
      ...(folder ? { folder_token: id(folder) } : {}),
    });
    documentId = id(fields(data.document).document_id);
    const meta = await client.meta(documentId);
    if (!(await client.hasOwner(documentId, meta, true)))
      throw new Error(
        '已建新文档，但未能验证本人所有权和编辑权限，未写入正文。',
      );
    url = documentUrl(meta, documentId);
    remote = await readDocument(client, documentId);
    return applyPublication(client, input, documentId, url, remote, prepared);
  }
  return applyPublication(
    client,
    input,
    documentId,
    url,
    remote,
    await convert(client, input),
  );
}

async function applyPublication(
  client: Feishu,
  input: PublishInput,
  documentId: string,
  url: string,
  remote: RemoteDocument,
  prepared: Awaited<ReturnType<typeof convert>>,
): Promise<Publication> {
  let current = remote.revision;
  const root = `${docs(documentId)}/blocks/${remote.rootId}`;
  const query = () => ({
    document_revision_id: current,
    client_token: randomUUID(),
  });
  function useNext(value: unknown) {
    const next = revision(value);
    if (next !== current + 1)
      throw new Error(
        '飞书正文在发布期间已变化。本次停止继续写入，未强制覆盖后续改动。',
      );
    current = next;
  }
  const authoritative = async (doc: RemoteDocument): Promise<Publication> => ({
    documentId,
    url,
    reviewHash: doc.hash,
    remote: await makeSnapshot(client, documentId, url, true, doc),
  });
  const before = await readDocument(client, documentId);
  if (before.hash !== remote.hash) return authoritative(before);
  current = before.revision;
  if (
    remote.blocks.length +
      prepared.reduce((total, section) => total + section.blocks.length, 0) >
    maxBlocks
  )
    throw new Error('原文与新稿合计超出安全发布容量，本次未覆盖。');
  // Insert before removing old content. A failed upload/revision check cannot remove the old version.
  const insertedRoots: string[] = [];
  let removalAttempted = false;
  try {
    for (const section of prepared) {
      const inserted = await client.json(
        `${root}/descendant`,
        query(),
        'POST',
        {
          children_id: section.roots,
          descendants: section.blocks,
          index: remote.topLevel.length + insertedRoots.length,
        },
      );
      useNext(inserted.document_revision_id);
      const mapped = new Map(
        array(inserted.block_id_relations).map((raw) => [
          string(fields(raw).temporary_block_id),
          fields(raw).block_id,
        ]),
      );
      insertedRoots.push(
        ...section.roots.map((temporaryId) => id(mapped.get(temporaryId))),
      );
      for (const [temporaryId, image] of section.images) {
        const blockId = id(mapped.get(temporaryId));
        const form = new FormData();
        form.set('file_name', image.filename);
        form.set('parent_type', 'docx_image');
        form.set('parent_node', blockId);
        form.set('size', String(image.bytes.length));
        form.set(
          'file',
          new Blob([new Uint8Array(image.bytes)], { type: image.mime }),
          image.filename,
        );
        const uploaded = await client.json(
          'drive/v1/medias/upload_all',
          {},
          'POST',
          form,
        );
        const patched = await client.json(
          `${docs(documentId)}/blocks/${blockId}`,
          query(),
          'PATCH',
          {
            replace_image: {
              token: id(uploaded.file_token),
              ...(image.caption ? { caption: { content: image.caption } } : {}),
            },
          },
        );
        useNext(patched.document_revision_id);
      }
    }
    // Feishu accepts older revision IDs under some circumstances. Re-read latest topology
    // immediately before indexing into it; never remove children if another edit intervened.
    const staged = await readDocument(client, documentId);
    if (
      staged.revision !== current ||
      JSON.stringify(staged.topLevel) !==
        JSON.stringify([...remote.topLevel, ...insertedRoots])
    )
      throw new Error('正文在发布过程中变化，已停止更新。');
    if (input.title !== staged.title) {
      const renamed = await client.json(root, query(), 'PATCH', {
        update_text_elements: {
          elements: [{ text_run: { content: input.title } }],
        },
      });
      useNext(renamed.document_revision_id);
    }
    if (remote.topLevel.length) {
      removalAttempted = true;
      const removed = await client.json(
        `${root}/children/batch_delete`,
        query(),
        'DELETE',
        { start_index: 0, end_index: remote.topLevel.length },
      );
      useNext(removed.document_revision_id);
    }
  } catch (failure) {
    // Remove only a verified suffix added by this operation, while preserving the old
    // version and any newer edits. If the delete was attempted its outcome may be unknown.
    if (!removalAttempted && insertedRoots.length) {
      try {
        const latest = await readDocument(client, documentId);
        if (
          latest.revision === current &&
          JSON.stringify(latest.topLevel) ===
            JSON.stringify([...remote.topLevel, ...insertedRoots]) &&
          latest.title === remote.title
        ) {
          const cleaned = await client.json(
            `${root}/children/batch_delete`,
            query(),
            'DELETE',
            {
              start_index: remote.topLevel.length,
              end_index: latest.topLevel.length,
            },
          );
          useNext(cleaned.document_revision_id);
        }
      } catch {
        throw new Error(
          '飞书操作未完整结束，自动清理未能确认，请在飞书核对正文后再继续。',
        );
      }
    }
    throw failure;
  }
  const published = await readDocument(client, documentId);
  if (published.revision !== current) {
    return authoritative(published);
  }
  return {
    documentId,
    url,
    reviewHash: published.hash,
    ...(input.publicRead
      ? { publicReadVerified: await verifyPublic(client, documentId) }
      : {}),
  };
}

export async function readFeishuComments(value: string): Promise<Comment[]> {
  const client = new Feishu();
  const documentId = id(value);
  const route = `drive/v1/files/${documentId}/comments`;
  const query = { file_type: 'docx', page_size: 50, user_id_type: 'open_id' };
  const result: Comment[] = [];
  const seen = new Set<string>();
  for (const scope of ['true', 'false']) {
    const comments = await client.pages(
      route,
      { ...query, is_whole: scope },
      300,
    );
    for (const comment of comments) {
      const commentId = id(comment.comment_id);
      const first = array(fields(comment.reply_list).replies).map(fields);
      const replies =
        comment.has_more === true
          ? [
              ...first,
              ...(await client.pages(
                `${route}/${commentId}/replies`,
                {
                  ...query,
                  ...(string(comment.page_token)
                    ? { page_token: string(comment.page_token) }
                    : {}),
                },
                300,
              )),
            ]
          : first;
      for (const reply of replies) {
        const replyId = string(reply.reply_id) || commentId;
        if (seen.has(replyId)) continue;
        seen.add(replyId);
        const text = array(fields(reply.content).elements)
          .map((raw) => {
            const element = fields(raw);
            return (
              string(fields(element.text_run).text) ||
              safeHttp(string(fields(element.docs_link).url)) ||
              (element.person ? '@飞书用户' : '')
            );
          })
          .join('')
          .trim();
        const author = string(reply.user_id) || string(comment.user_id);
        result.push({
          id: replyId,
          text: text || '[请在飞书查看评论附件或内容]',
          ...(author ? { author } : {}),
        });
      }
    }
  }
  return result;
}

export async function updateIndex(input: {
  projectName: string;
  existingId?: string;
  docs: { title: string; url: string }[];
  publicRead: boolean;
}): Promise<Publication> {
  const initial = input.existingId
    ? await readPublishedFeishu(input.existingId)
    : undefined;
  const links = input.docs.map(
    (doc) =>
      `- [${plain(doc.title.replaceAll('\n', ' '))}](${trustedLink(doc.url).url})`,
  );
  return publishFeishu({
    title: `${input.projectName} · 评审目录`,
    body: links.join('\n') || '当前没有加入目录的文档。',
    ...(initial
      ? {
          existingId: initial.source.documentId,
          existingUrl: initial.source.url,
          expectedRemoteHash: initial.source.reviewHash,
        }
      : {}),
    publicRead: !input.existingId && input.publicRead,
    loadAsset: async () => {
      throw new Error('评审目录不接受图片。');
    },
  });
}
