// 第一列即多维表格主字段，必须是人类可读的名称（uuid 放在 projectId）
export const projectFields = [
  'name',
  'projectId',
  'description',
  'status',
  'owner',
  'ownerName',
  'driveFolderToken',
  'currentPrototypeVersion',
  'recentRequirement',
  'lastSyncedAt',
] as const;

/**
 * 数据表字段的界面显示名（按数据表区分）。
 * 多维表格的字段名会被产品和同事直接看到，因此统一使用中文；
 * 代码内部仍用英文字段键，通过 `fieldName()` 解析成实际字段名。
 */
export const fieldLabels: Record<TableKey, Record<string, string>> = {
  projects: {
    projectId: '项目标识',
    name: '项目名称',
    description: '项目描述',
    status: '状态',
    owner: '负责人',
    ownerName: '负责人姓名',
    driveFolderToken: '云盘目录',
    currentPrototypeVersion: '当前原型版本',
    lastSyncedAt: '最近同步',
    recentRequirement: '最近需求',
  },
  documents: {
    documentId: '文档标识',
    projectId: '所属项目',
    projectName: '项目名称',
    title: '标题',
    category: '分类',
    status: '状态',
    shareStatus: '分享状态',
    summary: '摘要',
    revision: '修订号',
    url: '文档链接',
    lastSyncedAt: '最近同步',
    prototypeVersion: '原型版本',
    prototypeLinkBlockId: '原型块标识',
  },
  docChunks: {
    documentId: '文档标识',
    projectId: '所属项目',
    blockId: '段落标识',
    headingPath: '标题路径',
    text: '段落内容',
    ordinal: '序号',
  },
  prototypeVersions: {
    versionId: '版本标识',
    projectId: '所属项目',
    label: '版本说明',
    fileToken: '文件标识',
    fileUrl: '文件链接',
    createdAt: '创建时间',
    createdAtDate: '创建日期',
    basedOnVersionId: '基于版本',
  },
  illustrations: {
    illustrationId: '配图标识',
    documentId: '文档标识',
    blockId: '段落标识',
    fileToken: '文件标识',
    prototypeVersion: '原型版本',
    status: '状态',
    createdAt: '创建时间',
  },
  syncRuns: {
    syncRunId: '同步标识',
    projectId: '所属项目',
    operation: '操作',
    result: '结果',
    documentId: '文档标识',
    prototypeVersion: '原型版本',
    error: '错误信息',
    createdAt: '创建时间',
  },
};

export const tableLabels: Record<TableKey, string> = {
  projects: '项目',
  documents: '需求文档',
  docChunks: '段落索引',
  prototypeVersions: '原型版本',
  illustrations: '配图',
  syncRuns: '同步记录',
};

export const documentFields = [
  'title',
  'documentId',
  'projectId',
  'projectName',
  'category',
  'status',
  'shareStatus',
  'summary',
  'revision',
  'url',
  'lastSyncedAt',
  'prototypeVersion',
  'prototypeLinkBlockId',
] as const;

export const chunkFields = [
  'documentId',
  'projectId',
  'blockId',
  'headingPath',
  'text',
  'ordinal',
] as const;

export const prototypeFields = [
  'label',
  'versionId',
  'projectId',
  'fileToken',
  'fileUrl',
  'createdAt',
  'createdAtDate',
  'basedOnVersionId',
] as const;

export const illustrationFields = [
  'illustrationId',
  'documentId',
  'blockId',
  'fileToken',
  'prototypeVersion',
  'status',
  'createdAt',
] as const;

export const syncRunFields = [
  'syncRunId',
  'projectId',
  'operation',
  'result',
  'documentId',
  'prototypeVersion',
  'error',
  'createdAt',
] as const;

export type TableKey =
  | 'projects'
  | 'documents'
  | 'docChunks'
  | 'prototypeVersions'
  | 'illustrations'
  | 'syncRuns';

export interface FeishuTableConfig {
  projects: string;
  documents: string;
  docChunks: string;
  prototypeVersions: string;
  illustrations: string;
  syncRuns: string;
}

export interface FeishuWorkbenchConfig {
  userAccessToken: string;
  /** 用于无感续期，可选；没有时按普通 token 使用 */
  userRefreshToken?: string;
  tokenExpiresAt?: number;
  appId?: string;
  appSecret?: string;
  baseAppToken: string;
  rootFolderToken?: string;
  workbenchDocumentId?: string;
  workbenchBlockId?: string;
  tables: FeishuTableConfig;
}

export interface FeishuRecord {
  recordId: string;
  fields: Record<string, unknown>;
}

export interface ProjectRecord {
  recordId: string;
  projectId: string;
  name: string;
  description: string;
  status: string;
  owner: string;
  ownerName: string;
  driveFolderToken: string;
  currentPrototypeVersion: string;
  lastSyncedAt: string;
  recentRequirement: string;
}

export interface DocumentRecord {
  recordId: string;
  documentId: string;
  projectId: string;
  /** 跨表展示用的冗余项目名，老库可能为空 */
  projectName: string;
  title: string;
  category: string;
  status: string;
  shareStatus: 'private' | 'tenant_readable';
  /** 需求正文第一句摘要，供项目页卡片和检索结果展示 */
  summary: string;
  revision: number;
  url: string;
  lastSyncedAt: string;
  prototypeVersion: string;
  prototypeLinkBlockId: string;
}

export interface DocChunkRecord {
  recordId: string;
  documentId: string;
  projectId: string;
  blockId: string;
  headingPath: string;
  text: string;
  ordinal: number;
}

export interface PrototypeVersionRecord {
  recordId: string;
  versionId: string;
  projectId: string;
  label: string;
  fileToken: string;
  fileUrl: string;
  createdAt: string;
  basedOnVersionId: string;
}

export interface IllustrationRecord {
  recordId: string;
  illustrationId: string;
  documentId: string;
  blockId: string;
  fileToken: string;
  prototypeVersion: string;
  status: 'inserted' | 'failed' | 'orphaned';
  createdAt: string;
}

export interface SyncRunRecord {
  recordId: string;
  syncRunId: string;
  projectId: string;
  operation: string;
  result: 'success' | 'failed';
  documentId: string;
  prototypeVersion: string;
  error: string;
  createdAt: string;
}

export interface DocumentEdit {
  operation: 'replace_text' | 'insert_after' | 'delete';
  blockId?: string;
  afterBlockId?: string;
  content?: string;
}

export interface DocumentBlockView {
  blockId: string;
  parentId: string;
  type: string;
  text: string;
  headingPath: string;
  children: string[];
  indexInParent: number;
}

export interface DocumentView {
  documentId: string;
  title: string;
  revision: number;
  blocks: DocumentBlockView[];
  topLevel: string[];
}

export interface ProjectContext {
  project: ProjectRecord;
  documents: DocumentRecord[];
  currentPrototype?: PrototypeVersionRecord;
  recentPrototypeVersions: PrototypeVersionRecord[];
  document?: {
    binding: DocumentRecord;
    view: DocumentView;
  };
}

export interface WorkspaceOverview {
  projects: number;
  documents: number;
  sharedDocuments: number;
  prototypeVersions: number;
  syncErrors: number;
  recent: {
    projectId: string;
    projectName: string;
    operation: string;
    result: 'success' | 'failed';
    at: string;
  }[];
}
