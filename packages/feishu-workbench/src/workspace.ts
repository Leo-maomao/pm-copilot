import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Bitable, bitableNumber, bitableText } from './bitable.js';
import { saveConfig } from './config.js';
import {
  appendHtml,
  appendMarkdown,
  applyDocumentEdits,
  insertImageAfter,
  loadDocumentView,
  replaceHtmlBlock,
} from './docx.js';
import {
  createDocument,
  createFolder,
  documentUrl,
  imageDimensions,
  shareTenantReadOnly,
  uploadDocxImage,
  uploadFile,
} from './drive.js';
import {
  collectImageSources,
  fitImageSize,
  normalizeRequirementMarkdown,
  replaceDocumentWithInterleavedLayout,
} from './layout.js';
import { Feishu } from './legacy/feishu.js';
import type {
  DocChunkRecord,
  DocumentEdit,
  DocumentRecord,
  DocumentView,
  FeishuRecord,
  FeishuWorkbenchConfig,
  IllustrationRecord,
  ProjectContext,
  ProjectRecord,
  PrototypeVersionRecord,
  SyncRunRecord,
  TableKey,
  WorkspaceOverview,
} from './types.js';
import { fieldLabels } from './types.js';
import { buildWorkbenchHtml } from './workbench-html.js';

const now = () => new Date().toISOString();
/** 面向界面的时间：多维表格里直接展示给产品和同事看，用本地可读格式。 */
const stamp = (date = new Date()) => {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
/** 老记录里存的是 ISO 时间串，读出来统一成本地可读格式。 */
function localStamp(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value))
    return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : stamp(date);
}
const id = () => randomUUID();

/** 逻辑字段键 → 该数据表里实际使用的字段名（中文优先，兼容英文旧字段）。 */
type FieldName = ((key: string) => string) & {
  /** 字段类型，15 表示超链接字段 */
  type: (key: string) => number;
  /** 该字段是否已存在于数据表，用于新增字段的兼容写入 */
  has: (key: string) => boolean;
};

function fields(record: FeishuRecord): Record<string, unknown> {
  return record.fields;
}

/** 从 Markdown 中取第一句正文，作为需求卡片摘要。 */
export function summarizeMarkdown(markdown: string, maxLength = 90): string {
  const lines = markdown
    .replace(/^---[\s\S]*?---\s*/, '')
    .split('\n')
    .map((line) => line.trim());
  const first = lines.find(
    (line) =>
      line &&
      !line.startsWith('#') &&
      !line.startsWith('![') &&
      !line.startsWith('|') &&
      !line.startsWith('---'),
  );
  if (!first) return '';
  return first
    .replace(/^([-*+]|\d+\.)\s+/, '')
    .replace(/[*_`[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function documentSummary(view: DocumentView): string {
  const byId = new Map(view.blocks.map((block) => [block.blockId, block]));
  const walk = (ids: string[]): string => {
    for (const id of ids) {
      const block = byId.get(id);
      if (!block) continue;
      if (
        (block.type === 'text' ||
          block.type === 'ordered' ||
          block.type === 'bullet') &&
        block.text.trim()
      )
        return block.text.trim().slice(0, 90);
      const nested = walk(block.children);
      if (nested) return nested;
    }
    return '';
  };
  return walk(view.topLevel);
}

function project(record: FeishuRecord, f: FieldName): ProjectRecord {
  const value = fields(record);
  const text = (key: string) => bitableText(value[f(key)]);
  return {
    recordId: record.recordId,
    projectId: text('projectId'),
    name: text('name'),
    description: text('description'),
    status: text('status'),
    owner: text('owner'),
    ownerName: text('ownerName'),
    driveFolderToken: text('driveFolderToken'),
    currentPrototypeVersion: text('currentPrototypeVersion'),
    lastSyncedAt: text('lastSyncedAt'),
    recentRequirement: text('recentRequirement'),
  };
}

function document(record: FeishuRecord, f: FieldName): DocumentRecord {
  const value = fields(record);
  const text = (key: string) => bitableText(value[f(key)]);
  const shared = text('shareStatus');
  const shareStatus =
    shared === 'tenant_readable' || shared === '组织内可读'
      ? 'tenant_readable'
      : 'private';
  return {
    recordId: record.recordId,
    documentId: text('documentId'),
    projectId: text('projectId'),
    projectName: text('projectName'),
    title: text('title'),
    category: text('category') || '需求文档',
    status: text('status') || '规划中',
    shareStatus,
    summary: text('summary'),
    revision: bitableNumber(value[f('revision')]),
    url: text('url'),
    lastSyncedAt: text('lastSyncedAt'),
    prototypeVersion: text('prototypeVersion'),
    prototypeLinkBlockId: text('prototypeLinkBlockId'),
  };
}

function chunk(record: FeishuRecord, f: FieldName): DocChunkRecord {
  const value = fields(record);
  const text = (key: string) => bitableText(value[f(key)]);
  return {
    recordId: record.recordId,
    documentId: text('documentId'),
    projectId: text('projectId'),
    blockId: text('blockId'),
    headingPath: text('headingPath'),
    text: text('text'),
    ordinal: bitableNumber(value[f('ordinal')]),
  };
}

function prototype(record: FeishuRecord, f: FieldName): PrototypeVersionRecord {
  const value = fields(record);
  const text = (key: string) => bitableText(value[f(key)]);
  return {
    recordId: record.recordId,
    versionId: text('versionId'),
    projectId: text('projectId'),
    label: text('label'),
    fileToken: text('fileToken'),
    fileUrl: text('fileUrl'),
    createdAt: text('createdAt'),
    basedOnVersionId: text('basedOnVersionId'),
  };
}

function illustration(record: FeishuRecord, f: FieldName): IllustrationRecord {
  const value = fields(record);
  const text = (key: string) => bitableText(value[f(key)]);
  const status = text('status');
  return {
    recordId: record.recordId,
    illustrationId: text('illustrationId'),
    documentId: text('documentId'),
    blockId: text('blockId'),
    fileToken: text('fileToken'),
    prototypeVersion: text('prototypeVersion'),
    status: status === 'inserted' || status === 'orphaned' ? status : 'failed',
    createdAt: localStamp(text('createdAt')),
  };
}

function syncRun(record: FeishuRecord, f: FieldName): SyncRunRecord {
  const value = fields(record);
  const text = (key: string) => bitableText(value[f(key)]);
  return {
    recordId: record.recordId,
    syncRunId: text('syncRunId'),
    projectId: text('projectId'),
    operation: text('operation'),
    result: text('result') === 'success' ? 'success' : 'failed',
    documentId: text('documentId'),
    prototypeVersion: text('prototypeVersion'),
    error: text('error'),
    createdAt: localStamp(text('createdAt')),
  };
}

function imageMime(bytes: Buffer, name: string): string {
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')))
    return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF') return 'image/webp';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)))
    return 'image/gif';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    return 'image/png';
  if (/\.jpe?g$/i.test(name)) return 'image/jpeg';
  if (/\.webp$/i.test(name)) return 'image/webp';
  if (/\.gif$/i.test(name)) return 'image/gif';
  return 'image/png';
}

export class FeishuWorkbench {
  private readonly client: Feishu;
  private readonly db: Bitable;
  private readonly fieldNames = new Map<string, Promise<FieldName>>();

  constructor(
    private readonly config: FeishuWorkbenchConfig,
    client?: Feishu,
  ) {
    this.client = client ?? new Feishu(config.userAccessToken);
    this.db = new Bitable(this.client, config.baseAppToken);
  }

  private get tables() {
    return this.config.tables;
  }

  private async records(tableId: string) {
    return this.db.list(tableId);
  }

  /**
   * 解析数据表的字段名：界面已统一改为中文，读旧数据时仍识别英文键。
   * 结果按数据表缓存，避免每次读写都请求字段定义。
   */
  private fieldName(table: TableKey): Promise<FieldName> {
    const tableId = this.tables[table];
    const cached = this.fieldNames.get(table);
    if (cached) return cached;
    const resolving = (async () => {
      let names: string[] = [];
      try {
        names = (await this.db.listFields(tableId)).map((item) => item.name);
      } catch {
        names = [];
      }
      const types = new Map(
        (await this.db.listFields(tableId)).map((item) => [item.name, item.type]),
      );
      const available = new Set(types.keys());
      const labels = fieldLabels[table];
      const resolve = ((key: string) => {
        const label = labels[key];
        return label && available.has(label) ? label : key;
      }) as FieldName;
      resolve.type = (key: string) => {
        const label = labels[key];
        return types.get(label ?? key) ?? 1;
      };
      resolve.has = (key: string) => {
        const label = labels[key];
        return available.has(label ?? key);
      };
      return resolve;
    })();
    this.fieldNames.set(table, resolving);
    return resolving;
  }

  async listProjects(): Promise<ProjectRecord[]> {
    const f = await this.fieldName('projects');
    return (await this.records(this.tables.projects)).map((item) =>
      project(item, f),
    );
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    const f = await this.fieldName('documents');
    return (await this.records(this.tables.documents)).map((item) =>
      document(item, f),
    );
  }

  async listPrototypeVersions(): Promise<PrototypeVersionRecord[]> {
    const f = await this.fieldName('prototypeVersions');
    return (await this.records(this.tables.prototypeVersions)).map((item) =>
      prototype(item, f),
    );
  }

  async listSyncRuns(): Promise<SyncRunRecord[]> {
    const f = await this.fieldName('syncRuns');
    return (await this.records(this.tables.syncRuns)).map((item) =>
      syncRun(item, f),
    );
  }

  async getProject(projectId: string): Promise<ProjectRecord> {
    const result = (await this.listProjects()).find(
      (item) => item.projectId === projectId,
    );
    if (!result) throw new Error(`项目不存在：${projectId}`);
    return result;
  }

  async getDocument(documentId: string): Promise<DocumentRecord> {
    const result = (await this.listDocuments()).find(
      (item) => item.documentId === documentId,
    );
    if (!result) throw new Error(`文档不存在：${documentId}`);
    return result;
  }

  /** 当前用户：open_id 用于机器身份，姓名用于人看的「负责人姓名」。 */
  private async userProfile(): Promise<{ id: string; name: string }> {
    try {
      const data = await this.client.json('authen/v1/user_info');
      const id = typeof data.open_id === 'string' ? data.open_id : 'me';
      const name = typeof data.name === 'string' ? data.name : '';
      return { id, name };
    } catch {
      return { id: 'me', name: '' };
    }
  }

  async createProject(input: {
    name: string;
    description?: string;
    status?: string;
  }): Promise<ProjectRecord> {
    const name = input.name.trim();
    if (!name) throw new Error('项目名称不能为空');
    const folder = await createFolder(
      this.client,
      name,
      this.config.rootFolderToken,
    );
    const projectId = id();
    const owner = await this.userProfile();
    const f = await this.fieldName('projects');
    const record = await this.db.create(this.tables.projects, {
      [f('projectId')]: projectId,
      [f('name')]: name,
      [f('description')]: input.description?.trim() ?? '',
      [f('status')]: input.status?.trim() || '进行中',
      [f('owner')]: owner.id,
      [f('ownerName')]: owner.name,
      [f('driveFolderToken')]: folder,
      [f('currentPrototypeVersion')]: '',
      [f('lastSyncedAt')]: stamp(),
    });
    return project(record, f);
  }

  private async ensureProjectFolder(
    projectRecord: ProjectRecord,
  ): Promise<string> {
    if (projectRecord.driveFolderToken) return projectRecord.driveFolderToken;
    const folder = await createFolder(
      this.client,
      projectRecord.name,
      this.config.rootFolderToken,
    );
    const f = await this.fieldName('projects');
    await this.db.update(this.tables.projects, projectRecord.recordId, {
      [f('driveFolderToken')]: folder,
    });
    return folder;
  }

  async createRequirement(input: {
    projectId: string;
    title: string;
    markdown: string;
    category?: string;
    status?: string;
  }): Promise<{ document: DocumentRecord; view: DocumentView }> {
    const projectRecord = await this.getProject(input.projectId);
    const folder = await this.ensureProjectFolder(projectRecord);
    const title = input.title.trim();
    if (!title) throw new Error('文档标题不能为空');
    const created = await createDocument(this.client, title, folder);
    let view: DocumentView;
    try {
      if (input.markdown.trim()) {
        await appendMarkdown(this.client, created.documentId, input.markdown);
      }
      view = await loadDocumentView(this.client, created.documentId);
    } catch (error) {
      throw new Error(
        `飞书文档已创建，但正文未完整写入：${error instanceof Error ? error.message : '未知错误'}；文档：${created.url}`,
      );
    }
    const f = await this.fieldName('documents');
    const record = await this.db.create(this.tables.documents, {
      [f('documentId')]: created.documentId,
      [f('projectId')]: projectRecord.projectId,
      // 项目名称是跨表展示用的冗余字段，老库还没加这个字段时跳过
      ...(f.has('projectName') ? { [f('projectName')]: projectRecord.name } : {}),
      [f('title')]: title,
      [f('category')]: input.category?.trim() || '需求文档',
      [f('status')]: input.status?.trim() || '规划中',
      [f('shareStatus')]: '仅自己可见',
      ...(f.has('summary')
        ? { [f('summary')]: summarizeMarkdown(input.markdown) }
        : {}),
      [f('revision')]: String(view.revision),
      [f('url')]:
        f.type('url') === 15
          ? { link: created.url, text: title }
          : created.url,
      [f('lastSyncedAt')]: stamp(),
      [f('prototypeVersion')]: projectRecord.currentPrototypeVersion,
      [f('prototypeLinkBlockId')]: '',
    });
    const binding = document(record, f);
    await this.refreshChunks(projectRecord.projectId, binding, view);
    await this.recordSync({
      projectId: projectRecord.projectId,
      operation: 'create_requirement',
      result: 'success',
      documentId: binding.documentId,
    });
    await this.refreshProjectSummary(projectRecord.projectId);
    return { document: binding, view };
  }

  async readDocument(documentId: string): Promise<DocumentView> {
    return loadDocumentView(this.client, documentId);
  }

  /** 只重建某一篇文档的段落索引，不改正文。 */
  async refreshDocumentIndex(documentId: string): Promise<DocumentRecord> {
    const binding = await this.getDocument(documentId);
    const view = await this.readDocument(binding.documentId);
    await this.refreshChunks(binding.projectId, binding, view);
    return binding;
  }

  async updateDocument(input: {
    documentId: string;
    expectedRevision: number;
    edits: DocumentEdit[];
  }): Promise<DocumentView> {
    const binding = await this.getDocument(input.documentId);
    try {
      const view = await applyDocumentEdits(
        this.client,
        binding.documentId,
        input.expectedRevision,
        input.edits,
      );
      const f = await this.fieldName('documents');
      const patch: Record<string, unknown> = {
        [f('revision')]: String(view.revision),
        [f('lastSyncedAt')]: stamp(),
      };
      if (f.has('summary')) {
        const summary = documentSummary(view);
        if (summary) patch[f('summary')] = summary;
      }
      // 项目改名后，顺手把需求表的冗余项目名刷新成最新值
      if (f.has('projectName')) {
        try {
          const projectRecord = await this.getProject(binding.projectId);
          if (projectRecord.name) patch[f('projectName')] = projectRecord.name;
        } catch {
          // 项目记录缺失时不影响正文更新
        }
      }
      // 文档链接是文本字段，界面上可能被改成纯文案；同步时顺手补回真实 URL
      if (!/^https?:\/\//.test(binding.url)) {
        try {
          const fixed = await documentUrl(this.client, binding.documentId);
          if (/^https?:\/\//.test(fixed))
            patch[f('url')] =
              f.type('url') === 15
                ? { link: fixed, text: binding.title }
                : fixed;
        } catch {
          // 补链接失败不影响正文写入
        }
      }
      await this.db.update(this.tables.documents, binding.recordId, patch);
      await this.refreshChunks(binding.projectId, binding, view);
      await this.recordSync({
        projectId: binding.projectId,
        operation: 'update_document',
        result: 'success',
        documentId: binding.documentId,
      });
      await this.refreshProjectSummary(binding.projectId);
      return view;
    } catch (error) {
      await this.recordSync({
        projectId: binding.projectId,
        operation: 'update_document',
        result: 'failed',
        documentId: binding.documentId,
        error: error instanceof Error ? error.message : '未知错误',
      });
      throw error;
    }
  }

  /**
   * 把一篇需求文档重排为「每个 H2 小节：图文穿插」。
   * 会清空正文后重建，图片从本机 assetRoot 下按 Markdown 里的相对路径读取。
   */
  async relayoutDocument(input: {
    documentId: string;
    markdown: string;
    assetRoot: string;
  }): Promise<DocumentRecord> {
    const binding = await this.getDocument(input.documentId);
    const markdown = normalizeRequirementMarkdown(input.markdown);
    try {
      const assets = new Map<
        string,
        {
          bytes: Buffer;
          mime: string;
          name: string;
          size: { width: number; height: number };
        }
      >();
      for (const { src } of collectImageSources(markdown)) {
        if (assets.has(src)) continue;
        const bytes = await readFile(join(input.assetRoot, src));
        const dimensions = imageDimensions(bytes) ?? { width: 4, height: 3 };
        assets.set(src, {
          bytes,
          mime: imageMime(bytes, src),
          name: basename(src),
          size: fitImageSize(dimensions.width, dimensions.height),
        });
      }

      const built = await replaceDocumentWithInterleavedLayout(
        this.client,
        binding.documentId,
        markdown,
        {
          imageSize: (src) => assets.get(src)?.size,
        },
      );
      let revision = built.view.revision;
      for (const image of built.images) {
        if (!image.blockId)
          throw new Error(`飞书未返回图片块：${image.src}`);
        const asset = assets.get(image.src);
        if (!asset) throw new Error(`找不到图片文件：${image.src}`);
        const token = await uploadDocxImage(this.client, image.blockId, {
          name: asset.name,
          bytes: asset.bytes,
          mime: asset.mime,
        });
        const data = await this.client.json(
          `docx/v1/documents/${binding.documentId}/blocks/${image.blockId}`,
          { document_revision_id: revision, client_token: randomUUID() },
          'PATCH',
          {
            replace_image: {
              token,
              ...(image.alt ? { caption: { content: image.alt } } : {}),
            },
          },
        );
        const next =
          typeof data.document_revision_id === 'number'
            ? data.document_revision_id
            : 0;
        if (next !== revision + 1)
          throw new Error('飞书正文在插入图片后未达到预期修订');
        revision = next;
      }

      const view = await loadDocumentView(this.client, binding.documentId);
      const f = await this.fieldName('documents');
      const patch: Record<string, unknown> = {
        [f('revision')]: String(view.revision),
        [f('lastSyncedAt')]: stamp(),
      };
      if (f.has('summary'))
        patch[f('summary')] = summarizeMarkdown(markdown);
      if (f.has('projectName')) {
        try {
          const projectRecord = await this.getProject(binding.projectId);
          if (projectRecord.name) patch[f('projectName')] = projectRecord.name;
        } catch {
          // 项目记录缺失时不影响正文重排
        }
      }
      await this.db.update(this.tables.documents, binding.recordId, patch);
      await this.refreshChunks(binding.projectId, binding, view);
      await this.recordSync({
        projectId: binding.projectId,
        operation: 'relayout_document',
        result: 'success',
        documentId: binding.documentId,
      });
      await this.refreshProjectSummary(binding.projectId);
      return await this.getDocument(binding.documentId);
    } catch (error) {
      await this.recordSync({
        projectId: binding.projectId,
        operation: 'relayout_document',
        result: 'failed',
        documentId: binding.documentId,
        error: error instanceof Error ? error.message : '未知错误',
      });
      throw error;
    }
  }

  private async refreshChunks(
    projectId: string,
    binding: DocumentRecord,
    view: DocumentView,
  ): Promise<void> {
    const f = await this.fieldName('docChunks');
    let existing: DocChunkRecord[] = [];
    try {
      existing = (
        await this.db.listByField(
          this.tables.docChunks,
          f('documentId'),
          binding.documentId,
        )
      ).map((item) => chunk(item, f));
    } catch {
      // 筛选接口不可用时退回整表读取，保证索引仍然能刷新
      existing = (await this.records(this.tables.docChunks)).map((item) =>
        chunk(item, f),
      );
    }
    const stale = existing
      .filter((item) => item.documentId === binding.documentId)
      .map((item) => item.recordId);
    if (stale.length) await this.db.batchDelete(this.tables.docChunks, stale);
    let ordinal = 0;
    const rows: Record<string, unknown>[] = [];
    for (const block of view.blocks) {
      if (!block.text.trim()) continue;
      rows.push({
        [f('documentId')]: binding.documentId,
        [f('projectId')]: projectId,
        [f('blockId')]: block.blockId,
        [f('headingPath')]: block.headingPath,
        [f('text')]: block.text.slice(0, 20_000),
        [f('ordinal')]: String(ordinal++),
      });
    }
    if (rows.length) await this.db.batchCreate(this.tables.docChunks, rows);
  }

  async projectContext(input: {
    projectId: string;
    documentId?: string;
  }): Promise<ProjectContext> {
    const projectRecord = await this.getProject(input.projectId);
    const documents = (await this.listDocuments()).filter(
      (item) => item.projectId === projectRecord.projectId,
    );
    const versions = (await this.listPrototypeVersions())
      .filter((item) => item.projectId === projectRecord.projectId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const currentPrototype = versions.find(
      (item) => item.versionId === projectRecord.currentPrototypeVersion,
    );
    let selected: ProjectContext['document'];
    if (input.documentId) {
      const binding = documents.find(
        (item) => item.documentId === input.documentId,
      );
      if (!binding) throw new Error(`项目中没有这份文档：${input.documentId}`);
      selected = {
        binding,
        view: await this.readDocument(binding.documentId),
      };
    }
    return {
      project: projectRecord,
      documents,
      ...(currentPrototype ? { currentPrototype } : {}),
      recentPrototypeVersions: versions.slice(0, 6),
      ...(selected ? { document: selected } : {}),
    };
  }

  async syncPrototype(input: {
    projectId: string;
    documentId?: string;
    label: string;
    html: string;
    basedOnVersionId?: string;
  }): Promise<{
    version: PrototypeVersionRecord;
    view?: DocumentView;
    mode: 'html';
  }> {
    const projectRecord = await this.getProject(input.projectId);
    if (!input.html.trim()) throw new Error('原型 HTML 不能为空');
    const bytes = Buffer.from(input.html, 'utf8');
    if (bytes.length > 5 * 1024 * 1024) throw new Error('原型 HTML 超过 5 MB');
    const folder = await this.ensureProjectFolder(projectRecord);
    const versionId = id();
    const uploaded = await uploadFile(this.client, {
      name: `prototype-${versionId}.html`,
      bytes,
      mime: 'text/html; charset=utf-8',
      folderToken: folder,
    });
    const createdAt = now();
    const [pf, df] = await Promise.all([
      this.fieldName('prototypeVersions'),
      this.fieldName('documents'),
    ]);
    const record = await this.db.create(this.tables.prototypeVersions, {
      [pf('versionId')]: versionId,
      [pf('projectId')]: projectRecord.projectId,
      [pf('label')]: input.label.trim() || '原型版本',
      [pf('fileToken')]: uploaded.token,
      [pf('fileUrl')]:
        pf.type('fileUrl') === 15
          ? { link: uploaded.url, text: '打开原型' }
          : uploaded.url,
      [pf('createdAt')]: stamp(new Date(createdAt)),
      // 原生图表的趋势轴只认日期字段，缺这个字段时保持旧行为。
      ...(pf.type('createdAtDate') === 5
        ? { [pf('createdAtDate')]: new Date(createdAt).getTime() }
        : {}),
      [pf('basedOnVersionId')]: input.basedOnVersionId ?? '',
    });
    const version = prototype(record, pf);
    let view: DocumentView | undefined;
    try {
      if (input.documentId) {
        const binding = await this.getDocument(input.documentId);
        if (binding.projectId !== projectRecord.projectId)
          throw new Error('文档不属于当前项目');
        if (binding.prototypeLinkBlockId) {
          try {
            const replaced = await replaceHtmlBlock(
              this.client,
              binding.documentId,
              binding.prototypeLinkBlockId,
              input.html,
            );
            view = replaced.view;
            await this.db.update(this.tables.documents, binding.recordId, {
              [df('prototypeVersion')]: versionId,
              [df('prototypeLinkBlockId')]: replaced.blockId,
              [df('revision')]: String(view.revision),
              [df('lastSyncedAt')]: stamp(new Date(createdAt)),
            });
          } catch (error) {
            if (
              !(error instanceof Error) ||
              !/目标段落不存在|不是文档小组件块|目标段落包含子内容/.test(
                error.message,
              )
            )
              throw error;
          }
        }
        if (!view) {
          const appended = await appendHtml(
            this.client,
            binding.documentId,
            input.html,
          );
          view = appended.view;
          await this.db.update(this.tables.documents, binding.recordId, {
            [df('prototypeVersion')]: versionId,
            [df('prototypeLinkBlockId')]: appended.blockId,
            [df('revision')]: String(view.revision),
            [df('lastSyncedAt')]: stamp(new Date(createdAt)),
          });
        }
        await this.refreshChunks(
          projectRecord.projectId,
          await this.getDocument(binding.documentId),
          view,
        );
      }
      const prf = await this.fieldName('projects');
      await this.db.update(this.tables.projects, projectRecord.recordId, {
        [prf('currentPrototypeVersion')]: versionId,
        [prf('lastSyncedAt')]: stamp(new Date(createdAt)),
      });
      await this.refreshProjectSummary(projectRecord.projectId);
      await this.recordSync({
        projectId: projectRecord.projectId,
        operation: 'sync_prototype',
        result: 'success',
        ...(input.documentId ? { documentId: input.documentId } : {}),
        prototypeVersion: versionId,
      });
      return {
        version,
        ...(view ? { view } : {}),
        mode: 'html',
      };
    } catch (error) {
      await this.recordSync({
        projectId: projectRecord.projectId,
        operation: 'sync_prototype',
        result: 'failed',
        ...(input.documentId ? { documentId: input.documentId } : {}),
        prototypeVersion: versionId,
        error: error instanceof Error ? error.message : '未知错误',
      });
      throw error;
    }
  }

  async insertCapture(input: {
    documentId: string;
    anchorBlockId: string;
    base64: string;
    caption?: string;
  }): Promise<{
    view: DocumentView;
    illustration: IllustrationRecord;
    imageBlockId: string;
  }> {
    const binding = await this.getDocument(input.documentId);
    const encoded = input.base64.replace(/^data:image\/[^;]+;base64,/, '');
    const bytes = Buffer.from(encoded, 'base64');
    if (!bytes.length) throw new Error('截图为空');
    if (bytes.length > 10 * 1024 * 1024) throw new Error('截图超过 10 MB');
    const name = `capture-${id()}.png`;
    try {
      const result = await insertImageAfter(
        this.client,
        binding.documentId,
        input.anchorBlockId,
        {
          name,
          bytes,
          mime: imageMime(bytes, name),
          ...(input.caption ? { caption: input.caption } : {}),
        },
      );
      const [ifld, dfld] = await Promise.all([
        this.fieldName('illustrations'),
        this.fieldName('documents'),
      ]);
      const record = await this.db.create(this.tables.illustrations, {
        [ifld('illustrationId')]: id(),
        [ifld('documentId')]: binding.documentId,
        [ifld('blockId')]: result.imageBlockId,
        [ifld('fileToken')]: result.fileToken,
        [ifld('prototypeVersion')]: binding.prototypeVersion,
        [ifld('status')]: 'inserted',
        [ifld('createdAt')]: now(),
      });
      await this.db.update(this.tables.documents, binding.recordId, {
        [dfld('revision')]: String(result.view.revision),
        [dfld('lastSyncedAt')]: stamp(),
      });
      await this.refreshChunks(
        binding.projectId,
        await this.getDocument(binding.documentId),
        result.view,
      );
      await this.recordSync({
        projectId: binding.projectId,
        operation: 'insert_capture',
        result: 'success',
        documentId: binding.documentId,
        prototypeVersion: binding.prototypeVersion,
      });
      // 插图也会刷新文档时间，项目卡片的「最近同步」要跟着走
      await this.refreshProjectSummary(binding.projectId);
      return {
        view: result.view,
        illustration: illustration(record, ifld),
        imageBlockId: result.imageBlockId,
      };
    } catch (error) {
      await this.recordSync({
        projectId: binding.projectId,
        operation: 'insert_capture',
        result: 'failed',
        documentId: binding.documentId,
        error: error instanceof Error ? error.message : '未知错误',
      });
      throw error;
    }
  }

  async shareDocument(documentId: string): Promise<DocumentRecord> {
    const binding = await this.getDocument(documentId);
    try {
      await shareTenantReadOnly(this.client, binding.documentId);
      const lastSyncedAt = stamp();
      const f = await this.fieldName('documents');
      await this.db.update(this.tables.documents, binding.recordId, {
        [f('shareStatus')]: '组织内可读',
        [f('lastSyncedAt')]: lastSyncedAt,
      });
      await this.recordSync({
        projectId: binding.projectId,
        operation: 'share_document',
        result: 'success',
        documentId: binding.documentId,
      });
      return {
        ...binding,
        shareStatus: 'tenant_readable',
        lastSyncedAt,
      };
    } catch (error) {
      await this.recordSync({
        projectId: binding.projectId,
        operation: 'share_document',
        result: 'failed',
        documentId: binding.documentId,
        error: error instanceof Error ? error.message : '未知错误',
      });
      throw error;
    }
  }

  async search(input: {
    query: string;
    projectId?: string;
    limit?: number;
  }): Promise<
    {
      projectId: string;
      projectName: string;
      documentId: string;
      title: string;
      url: string;
      blockId: string;
      headingPath: string;
      text: string;
    }[]
  > {
    const query = input.query.trim().toLowerCase();
    if (!query) throw new Error('检索词不能为空');
    const cf = await this.fieldName('docChunks');
    const chunks = (await this.records(this.tables.docChunks))
      .map((item) => chunk(item, cf))
      .filter((item) => !input.projectId || item.projectId === input.projectId);
    const projects = new Map(
      (await this.listProjects()).map((item) => [item.projectId, item]),
    );
    const documents = new Map(
      (await this.listDocuments()).map((item) => [item.documentId, item]),
    );
    const terms = query.split(/\s+/).filter(Boolean);
    return chunks
      .map((item) => {
        const haystack = `${item.headingPath}\n${item.text}`.toLowerCase();
        const score =
          (haystack.includes(query) ? 10 : 0) +
          terms.filter((term) => haystack.includes(term)).length;
        return { item, score };
      })
      .filter(({ score }) => score > 0)
      .sort(
        (left, right) =>
          right.score - left.score || left.item.ordinal - right.item.ordinal,
      )
      .slice(0, Math.max(1, Math.min(20, input.limit ?? 10)))
      .map(({ item }) => {
        const binding = documents.get(item.documentId);
        const projectRecord = projects.get(item.projectId);
        return {
          projectId: item.projectId,
          projectName: projectRecord?.name ?? '',
          documentId: item.documentId,
          title: binding?.title ?? '',
          url: binding?.url ?? '',
          blockId: item.blockId,
          headingPath: item.headingPath,
          text: item.text.slice(0, 1200),
        };
      });
  }

  async overview(): Promise<WorkspaceOverview> {
    const [projects, documents, versions, syncs] = await Promise.all([
      this.listProjects(),
      this.listDocuments(),
      this.listPrototypeVersions(),
      this.listSyncRuns(),
    ]);
    const names = new Map(projects.map((item) => [item.projectId, item.name]));
    const sortedSyncs = syncs.sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt),
    );
    const latestByProject = new Map<string, (typeof sortedSyncs)[number]>();
    for (const item of sortedSyncs) {
      const key = item.projectId || '__workspace__';
      if (!latestByProject.has(key)) latestByProject.set(key, item);
    }
    return {
      projects: projects.length,
      documents: documents.length,
      sharedDocuments: documents.filter(
        (item) => item.shareStatus === 'tenant_readable',
      ).length,
      prototypeVersions: versions.length,
      syncErrors: [...latestByProject.values()].filter(
        (item) => item.result === 'failed',
      ).length,
      recent: sortedSyncs.slice(0, 10).map((item) => ({
        projectId: item.projectId,
        projectName: names.get(item.projectId) ?? '',
        operation: item.operation,
        result: item.result,
        at: item.createdAt,
      })),
    };
  }

  async syncWorkbench(): Promise<{
    documentId: string;
    url: string;
    blockId: string;
    generatedAt: string;
  }> {
    const [overview, projects, documents, versions, syncs] = await Promise.all([
      this.overview(),
      this.listProjects(),
      this.listDocuments(),
      this.listPrototypeVersions(),
      this.listSyncRuns(),
    ]);
    const generatedAt = now();
    const projectViews = projects.map((projectRecord) => {
      const projectDocuments = documents
        .filter((item) => item.projectId === projectRecord.projectId)
        .sort((left, right) =>
          right.lastSyncedAt.localeCompare(left.lastSyncedAt),
        );
      const projectVersions = versions
        .filter((item) => item.projectId === projectRecord.projectId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
      const currentPrototype = projectVersions.find(
        (item) => item.versionId === projectRecord.currentPrototypeVersion,
      );
      return {
        project: projectRecord,
        documents: projectDocuments,
        prototypeVersions: projectVersions,
        ...(currentPrototype ? { currentPrototype } : {}),
        recentSyncs: syncs
          .filter((item) => item.projectId === projectRecord.projectId)
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
          .slice(0, 8),
      };
    });
    const html = buildWorkbenchHtml({
      generatedAt,
      overview,
      projects: projectViews,
    });
    let documentId = this.config.workbenchDocumentId;
    let url = '';
    if (!documentId) {
      const created = await createDocument(
        this.client,
        'PM Copilot 工作台',
        this.config.rootFolderToken,
      );
      documentId = created.documentId;
      url = created.url;
    } else {
      url = await documentUrl(this.client, documentId);
    }
    let blockId = this.config.workbenchBlockId ?? '';
    if (blockId) {
      try {
        const replaced = await replaceHtmlBlock(
          this.client,
          documentId,
          blockId,
          html,
        );
        blockId = replaced.blockId;
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !/目标段落不存在|不是文档小组件块|目标段落包含子内容/.test(
            error.message,
          )
        )
          throw error;
        blockId = '';
      }
    }
    if (!blockId) {
      const appended = await appendHtml(this.client, documentId, html);
      blockId = appended.blockId;
    }
    this.config.workbenchDocumentId = documentId;
    this.config.workbenchBlockId = blockId;
    await saveConfig(this.config);
    return { documentId, url, blockId, generatedAt };
  }

  /**
   * 首页需要「项目 + 最近需求」一行看完，这里把该项目最近更新的需求摘要写回项目记录。
   * 多维表格无法在一个卡片里嵌套另一张表的记录，所以用摘要字段承载。
   */
  private async refreshProjectSummary(projectId: string): Promise<void> {
    const projectRecord = await this.getProject(projectId);
    const latest = (await this.listDocuments())
      .filter((item) => item.projectId === projectId)
      .sort((left, right) => right.lastSyncedAt.localeCompare(left.lastSyncedAt))[0];
    const summary = latest ? `${latest.title} · ${latest.status}` : '';
    const f = await this.fieldName('projects');
    const patch: Record<string, unknown> = {};
    // 项目卡片的「最近同步」要跟着文档/原型变化走，否则永远停在建项目那一刻
    const latestSync =
      latest && latest.lastSyncedAt > projectRecord.lastSyncedAt
        ? latest.lastSyncedAt
        : stamp();
    if (latestSync !== projectRecord.lastSyncedAt)
      patch[f('lastSyncedAt')] = latestSync;
    if (summary !== projectRecord.recentRequirement)
      patch[f('recentRequirement')] = summary;
    if (!projectRecord.ownerName) {
      const owner = await this.userProfile();
      if (owner.name) patch[f('ownerName')] = owner.name;
    }
    if (Object.keys(patch).length === 0) return;
    await this.db.update(
      this.tables.projects,
      projectRecord.recordId,
      patch,
    );
  }

  private async recordSync(input: {
    projectId?: string;
    operation: string;
    result: 'success' | 'failed';
    documentId?: string;
    prototypeVersion?: string;
    error?: string;
  }): Promise<void> {
    const f = await this.fieldName('syncRuns');
    await this.db.create(this.tables.syncRuns, {
      [f('syncRunId')]: id(),
      [f('projectId')]: input.projectId ?? '',
      [f('operation')]: input.operation,
      [f('result')]: input.result,
      [f('documentId')]: input.documentId ?? '',
      [f('prototypeVersion')]: input.prototypeVersion ?? '',
      [f('error')]: input.error?.slice(0, 2000) ?? '',
      [f('createdAt')]: stamp(),
    });
  }
}
