export const projectFields = [
  'projectId',
  'name',
  'description',
  'status',
  'owner',
  'driveFolderToken',
  'currentPrototypeVersion',
  'lastSyncedAt',
] as const;

export const documentFields = [
  'documentId',
  'projectId',
  'title',
  'category',
  'status',
  'shareStatus',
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
  'versionId',
  'projectId',
  'label',
  'fileToken',
  'fileUrl',
  'createdAt',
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
  driveFolderToken: string;
  currentPrototypeVersion: string;
  lastSyncedAt: string;
}

export interface DocumentRecord {
  recordId: string;
  documentId: string;
  projectId: string;
  title: string;
  category: string;
  status: string;
  shareStatus: 'private' | 'tenant_readable';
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
