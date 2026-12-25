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
export interface Doc {
  id: string;
  title: string;
  category: Category;
  body: string;
  revision: string;
  status: string;
  priority: string;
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
interface HtmlPrototypeFrame {
  width: number;
  height: number;
  label: string;
  revision: string;
}
export interface HtmlPrototypeSurface extends HtmlPrototypeFrame {
  id: string;
}
export interface HtmlPrototype extends HtmlPrototypeFrame {
  surfaces?: HtmlPrototypeSurface[];
}
export interface Project {
  id: string;
  name: string;
  description: string;
  categories?: string[];
  repository?: string;
  links?: string[];
  /** Local Codex project names that write into this workbench project. */
  codexProjects?: string[];
  documents: Doc[];
  prototype: Prototype;
  htmlPrototype?: HtmlPrototype;
  history: { id: string; at: string; label: string; prototype: Prototype }[];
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
  connections?: { git: boolean };
  notice?: string;
  /** True when the page was opened from another machine on the LAN. */
  readOnly?: boolean;
  /** Content version of the workspace; changes on any visible edit. */
  version?: string;
  /** Origins other machines on the LAN can reach this workspace on. */
  lanOrigins?: string[];
}

/** Project and document directory without Markdown bodies. */
export type DocumentSummary = Omit<Doc, 'body'>;
export type ProjectSummary = Omit<
  Project,
  'documents' | 'repository' | 'links'
> & { documents: DocumentSummary[] };
export interface WorkspaceSummary {
  readOnly?: boolean;
  version?: string;
  lanOrigins?: string[];
  projects: ProjectSummary[];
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
