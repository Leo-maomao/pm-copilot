export const categories = [
  '项目概况',
  '产品规划',
  '需求文档',
  '调研与参考',
  '设计稿',
  '商业化方案',
  '业务规则与决策',
] as const;
export type Category = string;
export interface Source {
  url: string;
  documentId?: string;
  owned?: boolean;
  reviewHash?: string;
}
export interface Publication {
  url: string;
  documentId: string;
  indexed: boolean;
  at: string;
  reviewHash?: string;
  publicReadVerified?: boolean;
}
export interface Doc {
  id: string;
  title: string;
  category: Category;
  body: string;
  revision: string;
  status: string;
  priority: string;
  source?: Source;
  publication?: Publication;
  needsSync?: boolean;
  managedIllustrations?: {
    surfaceId: string;
    pageId: string;
    state: string;
    filename: string;
    prototypeRevision: string;
    afterHeading?: string;
    placement?: string;
  }[];
}
export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: string;
  links?: { documentId: string; title: string; heading?: string }[];
}
export interface Conversation {
  id: string;
  title: string;
  titleEdited?: boolean;
  documentId?: string;
  messages: Message[];
  status: 'idle' | 'running' | 'waiting' | 'failed';
  sessionId?: string;
}
export interface Page {
  id: string;
  title: string;
  description: string;
  layout: 'table' | 'form' | 'detail' | 'dashboard';
  fields: { label: string; value: string }[];
  actions: { label: string; target?: string; message?: string }[];
  states: string[];
}
export interface Surface {
  id: string;
  name: string;
  width: number;
  height: number;
  pages: Page[];
}
export interface Prototype {
  revision: string;
  surfaces: Surface[];
}
export interface FeishuDocumentBinding {
  documentId: string;
  url: string;
  revision: number;
  shareStatus: 'private' | 'tenant_readable';
  syncStatus: 'synced' | 'conflict' | 'error';
  lastSyncedAt: string;
}
export interface PrototypeVersion {
  versionId: string;
  projectId: string;
  fileToken: string;
  fileUrl?: string;
  label: string;
  createdAt: string;
  basedOnVersionId?: string;
}
export interface IllustrationBinding {
  illustrationId: string;
  documentId: string;
  blockId: string;
  fileToken: string;
  prototypeVersion: string;
  status: 'inserted' | 'failed' | 'orphaned';
  createdAt: string;
}
export interface SyncRun {
  syncRunId: string;
  projectId?: string;
  operation: string;
  result: 'success' | 'failed';
  documentId?: string;
  prototypeVersion?: string;
  error?: string;
  createdAt: string;
}
export interface FeishuOverview {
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
export interface Project {
  id: string;
  name: string;
  description: string;
  categories?: string[];
  repository?: string;
  links?: string[];
  documents: Doc[];
  conversations: Conversation[];
  prototype: Prototype;
  history: { id: string; at: string; label: string; prototype: Prototype }[];
  index?: { id: string; url: string };
}

export function projectCategories(project: {
  categories?: string[] | undefined;
  documents: ReadonlyArray<{ category: string }>;
}): string[] {
  return [
    ...new Set([
      ...(project.categories ?? categories),
      ...project.documents.map((doc) => doc.category),
    ]),
  ];
}
export interface Workspace {
  projects: Project[];
  connections: { agent: boolean; feishu: boolean; git: boolean };
  models?: { available: string[]; default: string };
  notice?: string;
}

// Older files may mirror their metadata title as the first Markdown heading.
// Only a matching first ATX heading is metadata, never an unrelated heading.
export function mirroredDocumentHeading(body: string, title: string) {
  const match = /^ {0,3}#[ \t]+([^\r\n]*)(?:\r?\n[ \t]*)*/.exec(body);
  if (!match) return '';
  const heading = (match[1] ?? '')
    .replace(/[ \t]+#+[ \t]*$/, '')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .trim();
  return heading === title.trim() ? match[0] : '';
}
