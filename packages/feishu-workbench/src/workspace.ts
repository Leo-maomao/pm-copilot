import { randomUUID } from 'node:crypto';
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
  shareTenantReadOnly,
  uploadFile,
} from './drive.js';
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
  WorkspaceOverview,
} from './types.js';
import { buildWorkbenchHtml } from './workbench-html.js';

const now = () => new Date().toISOString();
const id = () => randomUUID();

function fields(record: FeishuRecord): Record<string, unknown> {
  return record.fields;
}

function project(record: FeishuRecord): ProjectRecord {
  const value = fields(record);
  return {
    recordId: record.recordId,
    projectId: bitableText(value.projectId),
    name: bitableText(value.name),
    description: bitableText(value.description),
    status: bitableText(value.status),
    owner: bitableText(value.owner),
    driveFolderToken: bitableText(value.driveFolderToken),
    currentPrototypeVersion: bitableText(value.currentPrototypeVersion),
    lastSyncedAt: bitableText(value.lastSyncedAt),
  };
}

function document(record: FeishuRecord): DocumentRecord {
  const value = fields(record);
  const shareStatus =
    bitableText(value.shareStatus) === 'tenant_readable'
      ? 'tenant_readable'
      : 'private';
  return {
    recordId: record.recordId,
    documentId: bitableText(value.documentId),
    projectId: bitableText(value.projectId),
    title: bitableText(value.title),
    category: bitableText(value.category) || '需求文档',
    status: bitableText(value.status) || '规划中',
    shareStatus,
    revision: bitableNumber(value.revision),
    url: bitableText(value.url),
    lastSyncedAt: bitableText(value.lastSyncedAt),
    prototypeVersion: bitableText(value.prototypeVersion),
    prototypeLinkBlockId: bitableText(value.prototypeLinkBlockId),
  };
}

function chunk(record: FeishuRecord): DocChunkRecord {
  const value = fields(record);
  return {
    recordId: record.recordId,
    documentId: bitableText(value.documentId),
    projectId: bitableText(value.projectId),
    blockId: bitableText(value.blockId),
    headingPath: bitableText(value.headingPath),
    text: bitableText(value.text),
    ordinal: bitableNumber(value.ordinal),
  };
}

function prototype(record: FeishuRecord): PrototypeVersionRecord {
  const value = fields(record);
  return {
    recordId: record.recordId,
    versionId: bitableText(value.versionId),
    projectId: bitableText(value.projectId),
    label: bitableText(value.label),
    fileToken: bitableText(value.fileToken),
    fileUrl: bitableText(value.fileUrl),
    createdAt: bitableText(value.createdAt),
    basedOnVersionId: bitableText(value.basedOnVersionId),
  };
}

function illustration(record: FeishuRecord): IllustrationRecord {
  const value = fields(record);
  const status = bitableText(value.status);
  return {
    recordId: record.recordId,
    illustrationId: bitableText(value.illustrationId),
    documentId: bitableText(value.documentId),
    blockId: bitableText(value.blockId),
    fileToken: bitableText(value.fileToken),
    prototypeVersion: bitableText(value.prototypeVersion),
    status: status === 'inserted' || status === 'orphaned' ? status : 'failed',
    createdAt: bitableText(value.createdAt),
  };
}

function syncRun(record: FeishuRecord): SyncRunRecord {
  const value = fields(record);
  return {
    recordId: record.recordId,
    syncRunId: bitableText(value.syncRunId),
    projectId: bitableText(value.projectId),
    operation: bitableText(value.operation),
    result: bitableText(value.result) === 'success' ? 'success' : 'failed',
    documentId: bitableText(value.documentId),
    prototypeVersion: bitableText(value.prototypeVersion),
    error: bitableText(value.error),
    createdAt: bitableText(value.createdAt),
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

  async listProjects(): Promise<ProjectRecord[]> {
    return (await this.records(this.tables.projects)).map(project);
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    return (await this.records(this.tables.documents)).map(document);
  }

  async listPrototypeVersions(): Promise<PrototypeVersionRecord[]> {
    return (await this.records(this.tables.prototypeVersions)).map(prototype);
  }

  async listSyncRuns(): Promise<SyncRunRecord[]> {
    return (await this.records(this.tables.syncRuns)).map(syncRun);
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

  private async userOwner(): Promise<string> {
    try {
      const data = await this.client.json('authen/v1/user_info');
      const value = data.open_id;
      return typeof value === 'string' ? value : 'me';
    } catch {
      return 'me';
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
    const record = await this.db.create(this.tables.projects, {
      projectId,
      name,
      description: input.description?.trim() ?? '',
      status: input.status?.trim() || '进行中',
      owner: await this.userOwner(),
      driveFolderToken: folder,
      currentPrototypeVersion: '',
      lastSyncedAt: now(),
    });
    return project(record);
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
    await this.db.update(this.tables.projects, projectRecord.recordId, {
      driveFolderToken: folder,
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
    const record = await this.db.create(this.tables.documents, {
      documentId: created.documentId,
      projectId: projectRecord.projectId,
      title,
      category: input.category?.trim() || '需求文档',
      status: input.status?.trim() || '规划中',
      shareStatus: 'private',
      revision: String(view.revision),
      url: created.url,
      lastSyncedAt: now(),
      prototypeVersion: projectRecord.currentPrototypeVersion,
      prototypeLinkBlockId: '',
    });
    const binding = document(record);
    await this.refreshChunks(projectRecord.projectId, binding, view);
    await this.recordSync({
      projectId: projectRecord.projectId,
      operation: 'create_requirement',
      result: 'success',
      documentId: binding.documentId,
    });
    return { document: binding, view };
  }

  async readDocument(documentId: string): Promise<DocumentView> {
    return loadDocumentView(this.client, documentId);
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
      await this.db.update(this.tables.documents, binding.recordId, {
        revision: String(view.revision),
        lastSyncedAt: now(),
      });
      await this.refreshChunks(binding.projectId, binding, view);
      await this.recordSync({
        projectId: binding.projectId,
        operation: 'update_document',
        result: 'success',
        documentId: binding.documentId,
      });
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

  private async refreshChunks(
    projectId: string,
    binding: DocumentRecord,
    view: DocumentView,
  ): Promise<void> {
    const existing = (await this.records(this.tables.docChunks)).map(chunk);
    for (const item of existing)
      if (item.documentId === binding.documentId)
        await this.db.remove(this.tables.docChunks, item.recordId);
    let ordinal = 0;
    for (const block of view.blocks) {
      if (!block.text.trim()) continue;
      await this.db.create(this.tables.docChunks, {
        documentId: binding.documentId,
        projectId,
        blockId: block.blockId,
        headingPath: block.headingPath,
        text: block.text.slice(0, 20_000),
        ordinal: String(ordinal++),
      });
    }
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
    const record = await this.db.create(this.tables.prototypeVersions, {
      versionId,
      projectId: projectRecord.projectId,
      label: input.label.trim() || '原型版本',
      fileToken: uploaded.token,
      fileUrl: uploaded.url,
      createdAt,
      basedOnVersionId: input.basedOnVersionId ?? '',
    });
    const version = prototype(record);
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
              prototypeVersion: versionId,
              prototypeLinkBlockId: replaced.blockId,
              revision: String(view.revision),
              lastSyncedAt: createdAt,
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
            prototypeVersion: versionId,
            prototypeLinkBlockId: appended.blockId,
            revision: String(view.revision),
            lastSyncedAt: createdAt,
          });
        }
        await this.refreshChunks(
          projectRecord.projectId,
          await this.getDocument(binding.documentId),
          view,
        );
      }
      await this.db.update(this.tables.projects, projectRecord.recordId, {
        currentPrototypeVersion: versionId,
        lastSyncedAt: createdAt,
      });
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
      const record = await this.db.create(this.tables.illustrations, {
        illustrationId: id(),
        documentId: binding.documentId,
        blockId: result.imageBlockId,
        fileToken: result.fileToken,
        prototypeVersion: binding.prototypeVersion,
        status: 'inserted',
        createdAt: now(),
      });
      await this.db.update(this.tables.documents, binding.recordId, {
        revision: String(result.view.revision),
        lastSyncedAt: now(),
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
      return {
        view: result.view,
        illustration: illustration(record),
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
      const lastSyncedAt = now();
      await this.db.update(this.tables.documents, binding.recordId, {
        shareStatus: 'tenant_readable',
        lastSyncedAt,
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
    const chunks = (await this.records(this.tables.docChunks))
      .map(chunk)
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

  private async recordSync(input: {
    projectId?: string;
    operation: string;
    result: 'success' | 'failed';
    documentId?: string;
    prototypeVersion?: string;
    error?: string;
  }): Promise<void> {
    await this.db.create(this.tables.syncRuns, {
      syncRunId: id(),
      projectId: input.projectId ?? '',
      operation: input.operation,
      result: input.result,
      documentId: input.documentId ?? '',
      prototypeVersion: input.prototypeVersion ?? '',
      error: input.error?.slice(0, 2000) ?? '',
      createdAt: now(),
    });
  }
}
