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
export interface Question {
  prompt: string;
  options: string[];
}
export interface QuestionAnswer {
  messageId: string;
  option?: string;
}
export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: string;
  question?: Question;
  answerTo?: string;
  links?: { documentId: string; title: string; heading?: string }[];
}
/** Present legacy choice questions without changing their persisted message. */
export function questionContent(message: {
  text: string;
  question?: Question | undefined;
}): {
  text: string;
  question?: Question;
} {
  if (message.question)
    return { text: message.text, question: message.question };
  const text = message.text;
  if (/^\s*(```|~~~)/m.test(text)) return { text };
  const blocks = [
    ...text.matchAll(
      /(?:^|\n\n)([^\n]+)\n\n((?:[1-6][.、）)] +[^\n]+(?:\n|$)){2,6})/g,
    ),
  ];
  const choices = blocks.filter((match) =>
    /(?:你.*(?:选择|选哪|哪一类|哪个方向)|请.*(?:选择|选一)|以下.*(?:选项|选择))/.test(
      match[1] ?? '',
    ),
  );
  if (choices.length !== 1) return { text };
  const match = choices[0];
  if (!match) return { text };
  const lines = (match[2] ?? '').trimEnd().split('\n');
  const options = lines.map((line, index) => {
    const item = /^(\d)[.、）)] +(.+)$/.exec(line);
    return item && Number(item[1]) === index + 1 ? (item[2]?.trim() ?? '') : '';
  });
  if (
    options.some((option) => !option || option.length > 2000) ||
    new Set(options).size !== options.length
  )
    return { text };
  const start = (match.index ?? 0) + match[0].indexOf(match[2] ?? '');
  const end = start + (match[2]?.length ?? 0);
  if (/^\s*\d+[.、）)] /m.test(text.slice(0, start) + text.slice(end)))
    return { text };
  // A further numbered line means this was only a prefix of a larger list.
  if (/^\s*\d+[.、）)] /.test(text.slice(end))) return { text };
  return {
    text: `${text.slice(0, start).trimEnd()}\n\n${text.slice(end).trimStart()}`.trim(),
    question: { prompt: '', options },
  };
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
  documents: Doc[];
  conversations: Conversation[];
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
  connections?: { agent: boolean; git: boolean };
  models?: {
    available: ModelOption[];
    default: string;
  };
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
  'documents' | 'conversations' | 'repository' | 'links'
> & { documents: DocumentSummary[] };
export interface WorkspaceSummary {
  readOnly?: boolean;
  version?: string;
  lanOrigins?: string[];
  projects: ProjectSummary[];
}

export interface ModelEffortOption {
  id: string;
  label: string;
  description: string;
}

export interface ModelOption {
  id: string;
  label: string;
  description: string;
  defaultEffort: string;
  efforts: ModelEffortOption[];
  /** False when the model catalog declares no image input modality. */
  supportsImages?: boolean;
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
