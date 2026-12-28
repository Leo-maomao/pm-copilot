import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import {
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  categories,
  type Doc,
  type HtmlPrototype,
  normalizePrototypeRoute,
  type Page,
  type Project,
  type Prototype,
  projectCategories,
} from '@pm-copilot/workbench-domain';
import { demoProjects } from './samples.js';

export const id = () => randomUUID();
export const hash = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');
export const now = () => new Date().toISOString();
export const safeId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,95}$/.test(value);
export const safeAsset = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[a-z0-9][a-z0-9_-]{0,124}\.(png|jpg|jpeg|webp|gif)$/.test(value);
const frameDimension = (value: unknown) => {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 280 ||
    value > 2400
  )
    throw new Error('无效的高保真原型尺寸');
  return value;
};
export const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
export const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('数据格式无效');
  return value as Record<string, unknown>;
};
export const str = (value: unknown, max = 1024) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new Error('内容缺失或过长');
  return value;
};
export const list = (value: unknown, max: number) => {
  if (!Array.isArray(value) || value.length > max)
    throw new Error('列表格式无效或过长');
  return value as unknown[];
};
export const ident = (value: unknown) => {
  if (!safeId(value)) throw new Error('无效标识');
  return value;
};
export function sameSet(keys: string[], label: string) {
  if (new Set(keys).size !== keys.length) throw new Error(`${label}标识重复`);
}
export function parsePrototype(value: unknown): Prototype {
  const data = object(value);
  const surfaces = list(data.surfaces, 8).map((raw) => {
    const s = object(raw);
    const pages = list(s.pages, 50).map((d): Page => {
      const p = object(d);
      const layout = p.layout;
      if (
        layout !== 'table' &&
        layout !== 'form' &&
        layout !== 'detail' &&
        layout !== 'dashboard'
      )
        throw new Error('不支持的原型页面布局');
      const fields = list(p.fields, 36).map((d) => {
        const f = object(d);
        return { label: str(f.label, 100), value: str(f.value, 700) };
      });
      const actions = list(p.actions, 14).map((d) => {
        const a = object(d);
        return {
          label: str(a.label, 100),
          ...(a.target ? { target: ident(a.target) } : {}),
          ...(a.message ? { message: str(a.message, 500) } : {}),
        };
      });
      const states = list(p.states, 12).map((s) => str(s, 80));
      sameSet(states, '场景');
      return {
        id: ident(p.id),
        title: str(p.title, 100),
        description: str(p.description, 750),
        layout,
        fields,
        actions,
        states,
      };
    });
    sameSet(
      pages.map((p) => p.id),
      '页面',
    );
    for (const page of pages)
      for (const action of page.actions) {
        if (action.target && !pages.some((p) => p.id === action.target))
          throw new Error('原型按钮指向不存在的页面');
      }
    const dimension = (n: unknown) => {
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 280 || n > 2400)
        throw new Error('无效的预览尺寸');
      return n;
    };
    return {
      id: ident(s.id),
      name: str(s.name, 70),
      width: dimension(s.width),
      height: dimension(s.height),
      pages,
    };
  });
  sameSet(
    surfaces.map((s) => s.id),
    '端',
  );
  return { surfaces, revision: ident(data.revision) };
}

type ProjectDisk = Omit<Project, 'documents'> & {
  documents: Omit<Doc, 'body' | 'revision' | 'updatedAt'>[];
};
function envelope(p: Project): ProjectDisk {
  const { documents, ...metadata } = p;
  return {
    ...metadata,
    documents: documents.map(
      ({
        body: _body,
        revision: _revision,
        updatedAt: _updatedAt,
        ...metadata
      }) => metadata,
    ),
  };
}
export function withBody(doc: Doc, body: string): Doc {
  return {
    ...doc,
    body,
    revision: hash(
      json([
        body,
        doc.status,
        doc.priority,
        doc.title,
        doc.category,
        doc.prototypeRoute,
      ]),
    ).slice(0, 24),
  };
}
export function category(
  value: unknown,
  allowed: readonly string[] = categories,
): Doc['category'] {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 80 ||
    !allowed.includes(value)
  )
    throw new Error('文档类型不受支持');
  return value;
}
export function makeDoc(
  title: string,
  cat: Doc['category'],
  body = '',
  slug: string = id(),
): Doc {
  return withBody(
    {
      id: slug,
      title,
      category: cat,
      body: '',
      revision: '',
      status: '规划中',
      priority: '普通',
    },
    body,
  );
}
async function exists(path: string) {
  try {
    await readFile(path);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw e;
  }
}
export async function atomic(path: string, bytes: Buffer | string) {
  const work = `${path}.${id()}.tmp`;
  await writeFile(work, bytes, { mode: 0o600, flag: 'wx' });
  try {
    await rename(work, path);
  } finally {
    await unlink(work).catch(() => {});
  }
}
async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T;
}
function checkedUrl(s: unknown) {
  const url = new URL(str(s, 2000));
  if (url.protocol !== 'https:' || url.username || url.password)
    throw new Error('链接不受支持');
  return url.href;
}
export function repositoryLink(s: unknown) {
  return checkedUrl(s);
}
export function projectLink(s: unknown) {
  const url = new URL(str(s, 2000));
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error('项目链接须为 HTTP 或 HTTPS 地址');
  return url.href;
}

function parseHtmlPrototype(raw: unknown): HtmlPrototype {
  const value = object(raw);
  function frame(data: Record<string, unknown>) {
    return {
      width: frameDimension(data.width),
      height: frameDimension(data.height),
      label: str(data.label, 80).trim(),
      revision: ident(data.revision),
    };
  }
  const surfaces =
    value.surfaces === undefined
      ? undefined
      : list(value.surfaces, 8).map((rawSurface) => {
          const surface = object(rawSurface);
          return { id: ident(surface.id), ...frame(surface) };
        });
  if (surfaces)
    sameSet(
      surfaces.map((surface) => surface.id),
      'HTML 原型端',
    );
  return { ...frame(value), ...(surfaces ? { surfaces } : {}) };
}

function docPrototypeRoute(value: unknown): Doc['prototypeRoute'] {
  if (value === undefined || value === null) return undefined;
  const route = normalizePrototypeRoute(value);
  if (!route) throw new Error('需求原型路由无效');
  return route;
}
function safeMetadata(d: ProjectDisk, slug: string): ProjectDisk {
  if (d.id !== slug) throw new Error('项目目录和标识不一致');
  const docs = list(d.documents, 1000) as (ProjectDisk['documents'][number] & {
    updatedAt?: unknown;
  })[];
  const projectCategoryList = projectCategories({
    categories: d.categories,
    documents: docs.map((doc) => ({ ...doc, body: '', revision: '' })),
  });
  const allowedCategories = [
    ...new Set(projectCategoryList.map((name) => str(name, 80).trim())),
  ];
  sameSet(
    docs.map((p) => ident(p.id)),
    '文档',
  );
  for (const item of docs) {
    str(item.title, 240);
    category(item.category, allowedCategories);
    str(item.status, 80);
    str(item.priority, 50);
    for (const link of item.managedIllustrations ?? []) {
      ident(link.surfaceId);
      ident(link.pageId);
      ident(link.prototypeRevision);
      if (!safeAsset(link.filename)) throw new Error('配图标识无效');
      if (link.afterHeading !== undefined) str(link.afterHeading, 300);
      if (link.placement !== undefined) ident(link.placement);
    }
  }
  const history = list(d.history, 60).map((item) => {
    const h = object(item);
    return {
      id: ident(h.id),
      at: str(h.at, 100),
      label: str(h.label, 250),
      prototype: parsePrototype(h.prototype),
    };
  });
  const htmlPrototype = d.htmlPrototype
    ? parseHtmlPrototype(d.htmlPrototype)
    : undefined;
  return {
    id: slug,
    name: str(d.name, 180),
    categories: allowedCategories,
    description:
      typeof d.description === 'string' ? d.description.slice(0, 5000) : '',
    ...(d.repository ? { repository: repositoryLink(d.repository) } : {}),
    ...(d.links ? { links: list(d.links, 20).map(projectLink) } : {}),
    ...(d.codexProjects
      ? {
          codexProjects: [
            ...new Set(
              list(d.codexProjects, 20).map((name) => str(name, 120).trim()),
            ),
          ],
        }
      : {}),
    documents: docs.map((doc) => {
      const route = docPrototypeRoute(doc.prototypeRoute);
      const {
        prototypeRoute: _prototypeRoute,
        updatedAt: _updatedAt,
        ...rest
      } = doc;
      return route ? { ...rest, prototypeRoute: route } : rest;
    }),
    prototype: parsePrototype(d.prototype),
    ...(htmlPrototype ? { htmlPrototype } : {}),
    history,
  };
}
export async function readProjects(root: string): Promise<Project[]> {
  const entries = await readdir(join(root, 'projects'), {
    withFileTypes: true,
  });
  const output: Project[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !safeId(entry.name)) continue;
    const dir = join(root, 'projects', entry.name);
    const data = safeMetadata(
      await readJson<ProjectDisk>(join(dir, 'project.json')),
      entry.name,
    );
    const documents = await Promise.all(
      data.documents.map(async (d) => {
        const path = join(dir, 'docs', `${d.id}.md`);
        const [body, info] = await Promise.all([
          readFile(path, 'utf8'),
          stat(path),
        ]);
        if (body.length > 400_000) throw new Error('文档超过大小限制');
        const updatedAt = new Date(info.mtimeMs).toISOString();
        return withBody({ ...d, body, revision: '', updatedAt }, body);
      }),
    );
    output.push({ ...data, documents });
  }
  return output;
}
export type ProjectAsset = { filename: string; bytes: Buffer };
type PendingWrite =
  | Project
  | {
      operation: 'save-illustrated-project';
      project: Project;
      assets: { filename: string; base64: string }[];
    }
  | { operation: 'delete-project'; projectId: string }
  | { operation: 'delete-document'; project: Project; documentId: string };

async function requireRealDirectory(path: string) {
  if (!(await lstat(path)).isDirectory()) throw new Error('工作台目录路径无效');
}

async function requireRealDirectoryIfPresent(path: string) {
  try {
    const info = await lstat(path);
    if (!info.isDirectory()) throw new Error('工作台目录路径无效');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export class Store {
  readonly dataRoot: string;
  readonly journal: string;
  projects: Project[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  constructor(readonly root: string) {
    this.dataRoot = join(root, 'workspace');
    this.journal = join(root, 'pending.json');
  }
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const job = this.queue.then(fn);
    this.queue = job.catch(() => {});
    return job;
  }
  async init(demos: boolean) {
    const projectsDirectory = join(this.dataRoot, 'projects');
    const freshWorkspace = !(await lstat(projectsDirectory).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return undefined;
        throw error;
      },
    ));
    await mkdir(join(this.dataRoot, 'projects'), {
      recursive: true,
      mode: 0o700,
    });
    if (await exists(this.journal)) {
      const apply = await this.prepare(
        await readJson<PendingWrite>(this.journal),
      );
      await apply();
      await unlink(this.journal);
    }
    await this.removeLegacyPublicationData();
    await this.reload();
    if (demos && this.projects.length === 0 && freshWorkspace) {
      for (const p of demoProjects()) await this.save(p);
    }
  }
  /** Retired publication fields are dropped from stored project files once. */
  private async removeLegacyPublicationData() {
    const projects = join(this.dataRoot, 'projects');
    for (const entry of await readdir(projects, { withFileTypes: true })) {
      if (!entry.isDirectory() || !safeId(entry.name)) continue;
      const path = join(projects, entry.name, 'project.json');
      if (!(await exists(path))) continue;
      let raw: Record<string, unknown>;
      try {
        raw = object(JSON.parse(await readFile(path, 'utf8')));
      } catch {
        continue;
      }
      let changed = false;
      if ('index' in raw) {
        delete raw.index;
        changed = true;
      }
      if (Array.isArray(raw.documents)) {
        const documents = raw.documents.map((item) => {
          if (!item || typeof item !== 'object' || Array.isArray(item))
            return item;
          const doc = { ...(item as Record<string, unknown>) };
          for (const legacy of ['source', 'publication', 'needsSync'])
            if (legacy in doc) {
              delete doc[legacy];
              changed = true;
            }
          return doc;
        });
        if (changed) raw.documents = documents;
      }
      if (changed) await atomic(path, json(raw));
    }
  }
  async reload() {
    this.projects = await readProjects(this.dataRoot);
  }
  async reloadIfChanged() {
    try {
      await this.reload();
    } catch {
      // Keep the last valid snapshot when an external write is partial or invalid.
    }
  }
  get(key: string): Project {
    const project = this.projects.find((p) => p.id === key);
    if (!project) throw new Error('未找到项目');
    return project;
  }
  async save(p: Project, assets: readonly ProjectAsset[] = []) {
    const previous = this.projects.find((item) => item.id === p.id);
    const savedAt = now();
    const updated = {
      ...p,
      documents: p.documents.map((d) => {
        const doc = withBody(d, d.body);
        const before = previous?.documents.find((item) => item.id === d.id);
        const updatedAt =
          before && before.body === d.body
            ? (before.updatedAt ?? doc.updatedAt)
            : savedAt;
        const { updatedAt: _previous, ...rest } = doc;
        return updatedAt ? { ...rest, updatedAt } : rest;
      }),
    };
    await this.commit(
      assets.length
        ? {
            operation: 'save-illustrated-project',
            project: updated,
            assets: assets.map(({ filename, bytes }) => ({
              filename,
              base64: bytes.toString('base64'),
            })),
          }
        : updated,
    );
    this.replace(updated);
  }
  async deleteProject(projectId: string) {
    await this.commit({ operation: 'delete-project', projectId });
    this.projects = this.projects.filter((p) => p.id !== projectId);
  }
  async deleteDocument(p: Project, documentId: string) {
    const updated = {
      ...p,
      documents: p.documents.filter((doc) => doc.id !== documentId),
    };
    await this.commit({
      operation: 'delete-document',
      project: updated,
      documentId,
    });
    this.replace(updated);
  }
  private async commit(write: PendingWrite) {
    if (await exists(this.journal))
      throw new Error('上次写入未完成，请重启工作台恢复');
    const apply = await this.prepare(write);
    await atomic(this.journal, json(write));
    await apply();
    await unlink(this.journal);
  }
  private async deletionRoot(projectId?: string) {
    const projects = join(this.dataRoot, 'projects');
    await requireRealDirectory(this.dataRoot);
    await requireRealDirectory(projects);
    if (!projectId) return projects;
    const dir = join(projects, ident(projectId));
    const docs = join(dir, 'docs');
    await requireRealDirectory(dir);
    await requireRealDirectory(docs);
    return docs;
  }
  private async prepare(write: PendingWrite): Promise<() => Promise<void>> {
    if (!('operation' in write)) {
      safeMetadata(envelope(write), ident(write.id));
      await this.checkProjectDirectories(write.id);
      return () => this.writeProject(write);
    }
    if (write.operation === 'delete-project') {
      const projectId = ident(write.projectId);
      const projects = await this.deletionRoot();
      return async () => {
        await rm(join(projects, projectId), { recursive: true, force: true });
      };
    }
    if (write.operation === 'save-illustrated-project') {
      const { project, assets } = write;
      const projectId = ident(project.id);
      safeMetadata(envelope(project), projectId);
      await this.checkProjectDirectories(projectId);
      await requireRealDirectory(join(this.dataRoot, 'projects', projectId));
      await requireRealDirectoryIfPresent(
        join(this.dataRoot, 'projects', projectId, 'assets'),
      );
      const attachments = list(assets, 12).map((entry) => {
        const asset = object(entry);
        const { filename, base64 } = asset;
        if (
          !safeAsset(filename) ||
          !/^preview-[a-f0-9]{24}\.png$/.test(filename) ||
          typeof base64 !== 'string' ||
          base64.length > 32 * 1024 * 1024 ||
          !/^[a-zA-Z0-9+/]+={0,2}$/.test(base64)
        )
          throw new Error('配图附件无效');
        const bytes = Buffer.from(base64, 'base64');
        if (
          !bytes
            .subarray(0, 8)
            .equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
          !project.documents.some((doc) =>
            doc.body.includes(`assets/${filename}`),
          )
        )
          throw new Error('配图附件与正文不一致');
        return { filename, bytes };
      });
      return async () => {
        for (const { filename, bytes } of attachments)
          await this.asset(projectId, filename, bytes);
        await this.writeProject(project);
      };
    }
    const { project, documentId } = write;
    const projectId = ident(project.id);
    const doc = ident(documentId);
    const docs = await this.deletionRoot(projectId);
    safeMetadata(envelope(project), projectId);
    if (project.documents.some((item) => item.id === doc))
      throw new Error('待删除文档仍在项目目录中');
    return async () => {
      await this.writeProject(project);
      await rm(join(docs, `${doc}.md`), { force: true });
    };
  }
  private replace(p: Project) {
    const i = this.projects.findIndex((x) => x.id === p.id);
    this.projects =
      i < 0
        ? [...this.projects, p]
        : this.projects.map((x, k) => (k === i ? p : x));
  }
  private async checkProjectDirectories(projectId: string) {
    const projects = join(this.dataRoot, 'projects');
    const project = join(projects, ident(projectId));
    await requireRealDirectoryIfPresent(this.dataRoot);
    await requireRealDirectoryIfPresent(projects);
    await requireRealDirectoryIfPresent(project);
    await requireRealDirectoryIfPresent(join(project, 'docs'));
  }
  private async writeProjectInstructions(p: Project) {
    const dir = join(this.dataRoot, 'projects', ident(p.id));
    const source = p.codexProjects?.length
      ? p.codexProjects.map((name) => `- ${name}`).join('\n')
      : '- 尚未关联 Codex 项目，请先在工作台项目设置中关联。';
    const guidance = `# 工作台项目写入约定

本目录是 PM Copilot 工作台项目，不是业务代码仓库。

- 项目 ID：${p.id}
- 项目名称：${p.name}
- 对应 Codex 项目（这些 Codex 项目下的会话都写入本工作台项目）：
${source}

## 写入入口

用户只会在对应 Codex 项目下发起会话；收到“把这条需求/这个原型维护到工作台”时，直接改本目录文件，不需要另开会话或询问工作台项目 ID。

## 可以改的文件

- 需求文档：\`docs/<文档ID>.md\`
- 项目资料与原型元数据：\`project.json\`
- HTML 原型：\`prototype.html\` 或 \`prototype-<端ID>.html\`
- 图片附件：\`assets/\`

修改需求正文只改对应 Markdown 文件；文档 ID 和文件名不要改。新增文档时在 \`project.json\` 的 documents 中登记稳定 ID、标题、分类、状态和优先级，并创建同名 \`docs/<文档ID>.md\`。

修改 HTML 原型时只改当前项目的原型文件，并同步递增 \`project.json\` 中对应端或默认端的 \`revision\`。不要修改其他项目或工作台代码。

需求文档必须在 \`project.json\` 的对应文档项中记录 \`prototypeRoute\`，否则打开该需求时右侧原型不会跳到对应页面：结构化原型写 \`surfaceId\` / \`pageId\` / \`state\`，HTML 原型写 \`surfaceId\`（可选）和内部路径 \`route\`（如 \`/membership\` 或 \`#/access-users\`）。工作台界面只显示只读路由摘要，路由只能由这里写入。一个项目共用一套原型，不要为单份需求复制原型；HTML 原型优先读取 \`window.__workbenchRoute\`（路径型同时兼容 \`window.__protoRoute\`），未实现该读取约定时打开需求不会自动跳转，修改原型时一并补上读取逻辑。

刷新工作台页面会重新读取本目录；写入前检查目标文件，避免覆盖用户在工作台里尚未保存的修改。
`;
    const path = join(dir, 'AGENTS.md');
    if (!(await exists(path)) || (await readFile(path, 'utf8')) !== guidance)
      await atomic(path, guidance);
    const documents = p.documents
      .map((doc) => `- ${doc.title}: docs/${doc.id}.md`)
      .join('\n');
    const manifest = `# 工作台项目文件索引

- 项目 ID：${p.id}
- 项目名称：${p.name}
- 对应 Codex 项目：${p.codexProjects?.join('、') || '未关联'}

## 当前文档

${documents || '暂无文档'}
`;
    const manifestPath = join(dir, 'CODEX.md');
    if (!(await exists(manifestPath))) await atomic(manifestPath, manifest);
  }
  private async writeProject(p: Project) {
    const dir = join(this.dataRoot, 'projects', ident(p.id));
    await this.checkProjectDirectories(p.id);
    await mkdir(join(dir, 'docs'), { recursive: true, mode: 0o700 });
    await requireRealDirectory(this.dataRoot);
    await requireRealDirectory(join(this.dataRoot, 'projects'));
    await requireRealDirectory(dir);
    await requireRealDirectory(join(dir, 'docs'));
    for (const doc of p.documents) {
      const path = join(dir, 'docs', `${ident(doc.id)}.md`);
      if (!(await exists(path)) || (await readFile(path, 'utf8')) !== doc.body)
        await atomic(path, doc.body);
    }
    const path = join(dir, 'project.json');
    const metadata = json(envelope(p));
    if (!(await exists(path)) || (await readFile(path, 'utf8')) !== metadata)
      await atomic(path, metadata);
    await this.writeProjectInstructions(p);
  }
  async asset(
    projectId: string,
    name: string,
    bytes?: Buffer,
  ): Promise<Buffer> {
    if (!safeAsset(name) || basename(name) !== name)
      throw new Error('附件路径无效');
    const dir = join(this.dataRoot, 'projects', ident(projectId), 'assets');
    await this.checkProjectDirectories(projectId);
    await requireRealDirectory(join(this.dataRoot, 'projects'));
    await requireRealDirectory(join(this.dataRoot, 'projects', projectId));
    const path = join(dir, name);
    if (bytes) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await requireRealDirectory(dir);
      await atomic(path, bytes);
      return bytes;
    }
    await requireRealDirectory(dir);
    return readFile(path);
  }
  async prototypeHtml(
    projectId: string,
    surfaceId: string | null,
  ): Promise<Buffer> {
    const metadata = this.get(ident(projectId)).htmlPrototype;
    if (
      !metadata ||
      (surfaceId !== null &&
        (!safeId(surfaceId) ||
          !metadata.surfaces?.some((surface) => surface.id === surfaceId)))
    )
      throw new Error('没有高保真原型');
    const dir = join(this.dataRoot, 'projects', projectId);
    await this.checkProjectDirectories(projectId);
    await requireRealDirectory(dir);
    const path = join(
      dir,
      surfaceId === null ? 'prototype.html' : `prototype-${surfaceId}.html`,
    );
    const maxBytes = 12 * 1024 * 1024;
    const handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.nlink !== 1 || info.size > maxBytes)
        throw new Error('高保真原型文件无效');
      const bytes = Buffer.alloc(info.size + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(
          bytes,
          offset,
          bytes.length - offset,
          offset,
        );
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      if (offset !== info.size) throw new Error('高保真原型文件已变化');
      return bytes.subarray(0, offset);
    } finally {
      await handle.close();
    }
  }
}
