import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Conversation,
  type Doc,
  type Message,
  mirroredDocumentHeading,
  type Project,
  projectCategories,
  type Workspace,
} from '@pm-copilot/workbench-domain';
import { type Browser, chromium } from 'playwright';
import {
  category,
  hash,
  id,
  ident,
  list,
  makeDoc,
  now,
  object,
  type ProjectAsset,
  projectLink,
  readProjects,
  repositoryLink,
  Store,
  safeAsset,
  safeId,
  str,
  withBody,
} from './data.js';
import {
  importFeishu,
  integrationStatus,
  publishFeishu,
  readFeishuComments,
  readPublishedFeishu,
  syncGit,
  updateIndex,
} from './integrations.js';
import {
  previewActions,
  previewHasFields,
  renderPreview,
  stateForPreview,
} from './preview.js';
import { readPublicRepository } from './repository.js';
import { runAgent, runtimeAvailable, runtimeModels } from './runtime.js';
import {
  applyProposal,
  type Illustration,
  illustrationMarker,
  parseProposal,
  projectBase,
  promptFor,
  simulate,
  validateIllustrations,
} from './workflow.js';

const portRaw = process.env.PM_WORKBENCH_PORT ?? '57402';
if (!/^\d{1,5}$/.test(portRaw) || Number(portRaw) > 65535)
  throw new Error('PM_WORKBENCH_PORT 无效');
const root =
  process.env.PM_WORKBENCH_HOME?.trim() ||
  join(homedir(), '.local', 'share', 'pm-copilot-workbench');
const site = fileURLToPath(
  new URL('../../../apps/workbench-web/dist/', import.meta.url),
);
const store = new Store(resolve(root));
let captureBrowser: Browser | undefined;
process.once('exit', () => {
  void captureBrowser?.close();
});
await mkdir(store.root, { recursive: true, mode: 0o700 });
await store.init(process.env.PM_WORKBENCH_DEMO !== '0');
const maxBody = 9_000_000;
const type: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};
class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
const reject = (status: number, message: string): never => {
  throw new HttpError(status, message);
};
const message = (
  role: Message['role'],
  text: string,
  links?: Message['links'],
): Message => ({
  id: id(),
  role,
  text,
  at: now(),
  ...(links?.length ? { links } : {}),
});
const active = new Map<
  string,
  {
    chatId: string;
    abort: AbortController;
    steer?: (value: string) => Promise<void>;
    latest?: string;
    version: number;
    model?: string;
  }
>();
const pending = new Map<string, Promise<void>>();
const publicationLock = new Set<string>();
const captureLimit = 2;
let capturesRunning = 0;
let syncing = false;
let origin: string;
function workspace(notice?: string): Workspace {
  const models = runtimeModels();
  return {
    projects: store.projects.map((p) => ({
      ...p,
      conversations: p.conversations.map(({ sessionId: _session, ...c }) => c),
    })),
    connections: { agent: Boolean(models), ...integrationStatus() },
    ...(models ? { models } : {}),
    ...(notice ? { notice } : {}),
  };
}
function send(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(value));
}
async function params(req: IncomingMessage) {
  if (
    !req.headers['content-type']?.toLowerCase().startsWith('application/json')
  )
    reject(415, '需要 JSON 请求');
  let total = 0;
  const content: Buffer[] = [];
  for await (const data of req) {
    const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data);
    total += chunk.length;
    if (total > maxBody) reject(413, '请求内容过大');
    content.push(chunk);
  }
  return object(JSON.parse(Buffer.concat(content).toString('utf8')));
}
function findDoc(p: Project, key: string) {
  return p.documents.find((d) => d.id === key) ?? reject(404, '未找到文档');
}
function findProject(key: string) {
  return store.projects.find((p) => p.id === key) ?? reject(404, '未找到项目');
}
function findChat(p: Project, key: string) {
  return p.conversations.find((c) => c.id === key) ?? reject(404, '未找到会话');
}
function withChat(p: Project, c: Conversation) {
  return {
    ...p,
    conversations: p.conversations.map((old) => (old.id === c.id ? c : old)),
  };
}
function replaceDoc(p: Project, doc: Doc) {
  return {
    ...p,
    documents: p.documents.map((d) => (d.id === doc.id ? doc : d)),
  };
}
function requireWrite(p: Project) {
  if (syncing) reject(409, '工作区正在同步，请稍后重试');
  if (publicationLock.has(p.id))
    reject(409, '该项目正在处理飞书操作，请稍后重试');
}
function requireIdleProject(p: Project) {
  requireWrite(p);
  if (pending.has(p.id)) reject(409, '请等此项目的 AI 任务结束再执行');
}
interface CaptureTransient {
  width: number;
  height: number;
  scrollX: number;
  scrollY: number;
  tableX: number;
  navX: number;
  fields: string[];
  clicked: number[];
  lastClicked: number | null;
  clip: { x: number; y: number; width: number; height: number };
}

function captureTransient(value: unknown): CaptureTransient {
  const input = object(value);
  const text = (entry: unknown) => {
    if (typeof entry !== 'string' || entry.length > 1200)
      throw new Error('截图内容无效或过长');
    return entry;
  };
  const dimensions = (entry: unknown, min: number, max: number) => {
    if (
      typeof entry !== 'number' ||
      !Number.isInteger(entry) ||
      entry < min ||
      entry > max
    )
      throw new Error('截图尺寸、裁切或操作无效');
    return entry;
  };
  const offset = (entry: unknown) => {
    if (
      typeof entry !== 'number' ||
      !Number.isFinite(entry) ||
      entry < 0 ||
      entry > 100_000
    )
      throw new Error('截图滚动位置无效');
    return entry;
  };
  const width = dimensions(input.width, 280, 2400);
  const height = dimensions(input.height, 280, 2400);
  const rawClip = object(input.clip);
  const clip = {
    x: dimensions(rawClip.x, 0, width - 1),
    y: dimensions(rawClip.y, 0, height - 1),
    width: dimensions(rawClip.width, 1, width),
    height: dimensions(rawClip.height, 1, height),
  };
  if (clip.x + clip.width > width || clip.y + clip.height > height)
    throw new Error('截图裁切超出原型视口');
  const clicked = list(input.clicked, 14).map((entry) =>
    dimensions(entry, 0, 13),
  );
  const lastClicked =
    input.lastClicked === null ? null : dimensions(input.lastClicked, 0, 13);
  if (
    new Set(clicked).size !== clicked.length ||
    (lastClicked === null
      ? clicked.length !== 0
      : !clicked.includes(lastClicked))
  )
    throw new Error('截图操作状态无效');
  return {
    width,
    height,
    clip,
    scrollX: offset(input.scrollX),
    scrollY: offset(input.scrollY),
    tableX: offset(input.tableX),
    navX: offset(input.navX),
    fields: list(input.fields, 36).map(text),
    clicked,
    lastClicked,
  };
}
function illustrationScene(
  p: Project,
  surfaceId: string,
  pageId: string,
  state: string,
) {
  const surface = p.prototype.surfaces.find((entry) => entry.id === surfaceId);
  const page = surface?.pages.find((entry) => entry.id === pageId);
  if (!surface || !page || stateForPreview(page, state) !== state)
    throw new Error('找不到配图场景');
  return { surface, page };
}

async function screenshot(
  p: Project,
  surfaceId: string,
  pageId: string,
  state: string,
  transient?: CaptureTransient,
) {
  const { surface, page } = illustrationScene(p, surfaceId, pageId, state);
  if (transient) {
    const actions = previewActions(page, state);
    if (
      transient.fields.length !==
        (previewHasFields(page, state) ? page.fields.length : 0) ||
      transient.clicked.some(
        (index) => !actions[index] || actions[index].target,
      )
    )
      throw new Error('截图内容与当前原型不一致');
  }
  const browser = await captureBrowserInstance();
  try {
    const browserPage = await browser.newPage({
      viewport: {
        width: transient?.width ?? surface.width,
        height: transient?.height ?? surface.height,
      },
    });
    browserPage.setDefaultTimeout(8000);
    await browserPage.route('**/*', (route) => route.abort());
    const render = renderPreview(
      p,
      surfaceId,
      new URL(`/?${new URLSearchParams({ page: pageId, state })}`, origin),
    );
    await browserPage.setContent(render.markup, { timeout: 7000 });
    if (transient) {
      await browserPage.evaluate((snapshot) => {
        document
          .querySelectorAll<HTMLInputElement>('.form input')
          .forEach((input, index) => {
            input.value = snapshot.fields[index] ?? '';
          });
        const result = document.getElementById('result');
        for (const button of document.querySelectorAll<HTMLButtonElement>(
          'button[data-message]',
        )) {
          const index = Number(button.dataset.action);
          if (snapshot.clicked.includes(index)) button.disabled = true;
          if (index === snapshot.lastClicked && result)
            result.textContent = button.dataset.message ?? '';
        }
        window.scrollTo(snapshot.scrollX, snapshot.scrollY);
        const table = document.querySelector('.table-wrap');
        const nav = document.querySelector('.nav');
        if (table) table.scrollLeft = snapshot.tableX;
        if (nav) nav.scrollLeft = snapshot.navX;
      }, transient);
    }
    return await browserPage.screenshot({
      type: 'png',
      animations: 'disabled',
      timeout: 8000,
      ...(transient ? { clip: transient.clip } : {}),
    });
  } catch {
    throw new Error('无法生成原型截图，请确认该场景可以预览后重试');
  }
}

async function captureBrowserInstance() {
  if (captureBrowser?.isConnected()) return captureBrowser;
  captureBrowser = await chromium
    .launch({ headless: true, channel: 'chrome', timeout: 8000 })
    .catch(() => chromium.launch({ headless: true, timeout: 8000 }))
    .catch(() => {
      throw new Error(
        '未安装截图所需的浏览器，请安装 Chrome 或 Playwright Chromium。',
      );
    });
  return captureBrowser;
}
type ManagedIllustration = NonNullable<Doc['managedIllustrations']>[number];

function managedAsset(
  doc: Doc,
  placement: string,
  bytes: Buffer,
): ProjectAsset {
  const prefix = hash(JSON.stringify([doc.id, placement, hash(bytes)]));
  return { filename: `preview-${prefix.slice(0, 24)}.png`, bytes };
}

async function decorate(p: Project, request: Illustration) {
  const doc = findDoc(p, request.documentId);
  const { surfaceId, pageId, state, placement } = request;
  const bytes = await screenshot(p, surfaceId, pageId, state);
  const asset = managedAsset(doc, placement, bytes);
  const body = doc.body.replace(
    illustrationMarker(placement),
    `![原型演示](assets/${asset.filename})`,
  );
  const managedIllustrations = [
    ...(doc.managedIllustrations ?? []).filter(
      (x) => x.placement !== placement,
    ),
    {
      surfaceId,
      pageId,
      state,
      filename: asset.filename,
      prototypeRevision: p.prototype.revision,
      placement,
    },
  ];
  return {
    project: replaceDoc(p, withBody({ ...doc, managedIllustrations }, body)),
    asset,
  };
}

async function refreshIllustration(
  p: Project,
  doc: Doc,
  entry: ManagedIllustration,
) {
  const bytes = await screenshot(p, entry.surfaceId, entry.pageId, entry.state);
  const asset = managedAsset(
    doc,
    entry.placement ??
      `${entry.surfaceId}/${entry.pageId}/${entry.state}/${entry.afterHeading ?? ''}`,
    bytes,
  );
  const previousPath = `assets/${entry.filename}`;
  const nextPath = `assets/${asset.filename}`;
  // New figures have a placement-specific filename. If the user copied that
  // reference in the same document, do not guess which copy should update.
  const token = `](${previousPath})`;
  if (
    entry.placement &&
    previousPath !== nextPath &&
    doc.body.split(token).length !== 2
  )
    throw new Error('正文中的受管配图位置无法验证');
  const body = entry.placement
    ? doc.body.replace(token, `](${nextPath})`)
    : doc.body.replaceAll(token, `](${nextPath})`);
  if (body === doc.body && previousPath !== nextPath) {
    throw new Error('正文中的受管配图位置无法验证');
  }
  const managedIllustrations =
    doc.managedIllustrations?.map((item) =>
      item === entry
        ? {
            ...entry,
            filename: asset.filename,
            prototypeRevision: p.prototype.revision,
          }
        : item,
    ) ?? [];
  return {
    doc: withBody({ ...doc, managedIllustrations }, body),
    asset,
  };
}

function imageUpload(value: unknown, max: number) {
  const input = str(value, Math.ceil(max * 1.4) + 100);
  const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(
    input,
  );
  if (!m?.[1] || !m[2]) throw new Error('仅支持 PNG、JPEG、WebP、GIF 图片');
  const data = Buffer.from(m[2], 'base64');
  if (!data.length || data.length > max) throw new Error('图片超出大小限制');
  const kind = m[1];
  if (
    (kind === 'png' &&
      !data
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (kind === 'jpeg' && (data[0] !== 255 || data[1] !== 216)) ||
    (kind === 'gif' &&
      !/^GIF8[79]a$/.test(data.subarray(0, 6).toString('ascii'))) ||
    (kind === 'webp' &&
      (data.subarray(0, 4).toString() !== 'RIFF' ||
        data.subarray(8, 12).toString() !== 'WEBP'))
  )
    throw new Error('图片内容不符合声明格式');
  return { data, kind };
}

type JobInput = {
  text: string;
  model?: string;
  reference?: string;
  documentId?: string;
  image?: { data: Buffer; kind: string };
  syncDocument?: string;
};
function schedule(projectId: string, chatId: string, input: JobInput) {
  const model = input.model ?? runtimeModels()?.default;
  input = { ...input, ...(model ? { model } : {}) };
  const run = async () => {
    let scratch: string | undefined;
    const box: {
      chatId: string;
      abort: AbortController;
      steer?: (value: string) => Promise<void>;
      latest?: string;
      version: number;
      model?: string;
    } = {
      chatId,
      abort: new AbortController(),
      version: 0,
      ...(input.model ? { model: input.model } : {}),
    };
    active.set(projectId, box);
    const controller = box.abort;
    const timeout = setTimeout(() => controller.abort(), 240_000);
    let agentSession: string | undefined;
    try {
      let base = store.get(projectId);
      if (integrationStatus().feishu) {
        const targets = base.documents.filter(
          (d) =>
            ownedBinding(d) &&
            (d.id === (input.documentId ?? findChat(base, chatId).documentId) ||
              input.text.includes(d.title)),
        );
        for (const target of targets) {
          const remote = await readPublishedFeishu(
            ownedBinding(target) as string,
            target.publication?.url ?? target.source?.url,
            target.publication?.reviewHash ?? target.source?.reviewHash,
          );
          const recorded =
            target.publication?.reviewHash ?? target.source?.reviewHash;
          if (remote.source.reviewHash !== recorded) {
            await store.exclusive(async () => {
              const latest = store.get(projectId),
                current = findDoc(latest, target.id);
              if (current.revision !== target.revision)
                throw new Error('工作稿已有更新，请重试。');
              await reflectRemote(latest, current, remote, false);
            });
            base = store.get(projectId);
          }
        }
      }
      const chat = findChat(base, chatId);
      if (chat.status !== 'running') return;
      const baseToken = projectBase(base);
      let proposal: ReturnType<typeof simulate>;
      let acceptedVersion = box.version;
      const doc = base.documents.find(
        (d) =>
          d.id === (input.syncDocument ?? input.documentId ?? chat.documentId),
      );
      if (runtimeAvailable()) {
        scratch = await mkdtemp(join(tmpdir(), 'pm-workbench-agent-'));
        let imagePath: string | undefined;
        if (input.image) {
          imagePath = join(scratch, `attachment.${input.image.kind}`);
          await writeFile(imagePath, input.image.data, {
            mode: 0o600,
            flag: 'wx',
          });
        }
        const explicit = /参考|借鉴|对照|引用/.test(input.text)
          ? store.projects
              .filter((p) => p.id !== base.id && input.text.includes(p.name))
              .slice(0, 3)
          : [];
        const repository =
          base.repository ??
          base.links?.find((link) => {
            const url = new URL(link);
            return url.hostname === 'github.com';
          });
        const repo =
          repository && /仓库|代码|现状|还原|产品架构/.test(input.text)
            ? await readPublicRepository(repository)
            : undefined;
        for (;;) {
          const version = box.version;
          const text = box.latest
            ? `${input.text}\n用户最新纠正：${box.latest}`
            : input.text;
          const result = await runAgent({
            cwd: scratch,
            ...(input.model ? { model: input.model } : {}),
            prompt: promptFor(
              base,
              chat,
              text,
              input.reference,
              input.documentId,
              explicit,
              repo,
            ),
            signal: controller.signal,
            ...(imagePath ? { imagePath } : {}),
            ...((agentSession ?? chat.sessionId)
              ? { sessionId: (agentSession ?? chat.sessionId) as string }
              : {}),
            onSession: (value) => {
              agentSession = value;
            },
            onSteer: (steer) => {
              box.steer = async (value: string) => {
                await steer(
                  `用户纠正（覆盖之前同项指示），最终只输出修正后的方案 JSON：${value}`,
                );
              };
            },
          });
          delete box.steer;
          if (version !== box.version) continue;
          proposal = parseProposal(result, base);
          acceptedVersion = version;
          break;
        }
      } else {
        await new Promise((resolve) => setTimeout(resolve, 400));
        if (input.syncDocument && doc && !box.latest) {
          const deadline = doc.body.match(/签收后\s*(\d{1,3})\s*天内/)?.[1];
          const oldDeadline =
            input.text.match(/签收后\s*(\d{1,3})\s*天内/)?.[1];
          if (deadline && deadline !== oldDeadline && base.id === 'shop')
            proposal = simulate(
              base,
              chat,
              `同步退款规则：${deadline} 天`,
              doc,
            );
          else
            throw new Error('本地演示只支持同步退款期限，这次原型尚未更新。');
        } else proposal = simulate(base, chat, box.latest ?? input.text, doc);
        acceptedVersion = box.version;
      }
      if (controller.signal.aborted) return;
      if (
        input.syncDocument &&
        !proposal.prototype &&
        base.prototype.surfaces.length
      )
        throw new Error('未生成对应的原型改动，已保留文档，原型待同步');
      if (input.syncDocument && proposal.prototype) {
        const original = findDoc(base, input.syncDocument);
        proposal.documents = [
          ...(proposal.documents ?? []).filter((d) => d.id !== original.id),
          { ...original, needsSync: false },
        ];
      }
      if (proposal.question && runtimeAvailable()) {
        delete proposal.prototype;
        delete proposal.documents;
        delete proposal.illustrations;
        delete proposal.baseline;
      }
      validateIllustrations(proposal);
      let next = applyProposal(base, proposal);
      const assets: ProjectAsset[] = [];
      for (const { surfaceId, pageId, state } of proposal.illustrations ?? []) {
        illustrationScene(base, surfaceId, pageId, state);
        illustrationScene(next, surfaceId, pageId, state);
      }
      for (const illustration of proposal.illustrations ?? []) {
        if (controller.signal.aborted) return;
        const result = await decorate(next, illustration);
        next = result.project;
        assets.push(result.asset);
      }
      await store.exclusive(async () => {
        if (controller.signal.aborted) return;
        base = store.get(projectId);
        if (projectBase(base) !== baseToken)
          throw new Error('执行期间工作稿已变化，本次未覆盖，请重试');
        const current = findChat(base, chatId);
        if (current.status !== 'running') return;
        if (acceptedVersion !== box.version) {
          schedule(projectId, chatId, {
            ...input,
            text: `${input.text}\n用户最新纠正：${box.latest ?? ''}`.slice(
              0,
              20000,
            ),
          });
          return;
        }
        next = withChat(
          { ...next, conversations: base.conversations },
          {
            ...current,
            ...(agentSession ? { sessionId: agentSession } : {}),
            status: proposal.question ? 'waiting' : 'idle',
            messages: [
              ...current.messages,
              message('assistant', proposal.reply, proposal.links),
            ],
          },
        );
        await store.save(next, assets);
      });
    } catch (e) {
      await store
        .exclusive(async () => {
          const p = store.get(projectId);
          const chat = findChat(p, chatId);
          if (chat.status !== 'running') return;
          const detail = controller.signal.aborted
            ? '执行已中止或超时'
            : errorMessage(e);
          await store.saveDevice(
            withChat(p, {
              ...chat,
              status: 'failed',
              messages: [
                ...chat.messages,
                message('assistant', `未应用这次 AI 改动：${detail}`),
              ],
            }),
          );
        })
        .catch(() => {});
    } finally {
      clearTimeout(timeout);
      if (scratch)
        await rm(scratch, { recursive: true, force: true }).catch(() => {});
      if (active.get(projectId) === box) active.delete(projectId);
      // A turn canceled by a timeout may return without throwing.
      if (controller.signal.aborted)
        await store
          .exclusive(async () => {
            const p = store.get(projectId);
            const c = findChat(p, chatId);
            if (c.status === 'running')
              await store.saveDevice(
                withChat(p, {
                  ...c,
                  status: 'failed',
                  messages: [
                    ...c.messages,
                    message('assistant', '任务已停止或超时，未应用改动。'),
                  ],
                }),
              );
          })
          .catch(() => {});
    }
  };
  const job = (pending.get(projectId) ?? Promise.resolve()).then(run);
  pending.set(projectId, job);
  void job
    .finally(() => {
      if (pending.get(projectId) === job) pending.delete(projectId);
    })
    .catch(() => {});
}
function errorMessage(e: unknown) {
  return (e instanceof Error ? e.message : '未知错误')
    .replaceAll(store.root, '[工作目录]')
    .slice(0, 550);
}
async function exclusiveProject<T>(
  projectId: string,
  operation: (project: Project) => Promise<T>,
): Promise<T> {
  const p = findProject(projectId);
  requireIdleProject(p);
  publicationLock.add(projectId);
  try {
    return await operation(p);
  } finally {
    publicationLock.delete(projectId);
  }
}
function ownedBinding(doc: Doc) {
  return (
    doc.publication?.documentId ??
    (doc.source?.owned ? doc.source.documentId : undefined)
  );
}
async function reflectRemote(
  p: Project,
  d: Doc,
  remote: Awaited<ReturnType<typeof readPublishedFeishu>>,
  lock = true,
) {
  for (const asset of remote.assets ?? [])
    await store.asset(p.id, asset.name, asset.bytes);
  const { managedIllustrations: _images, ...data } = d;
  const updated = withBody(
    {
      ...data,
      title: remote.title,
      ...(d.publication
        ? {
            publication: {
              ...d.publication,
              reviewHash: remote.source.reviewHash,
            },
          }
        : { source: remote.source }),
    },
    remote.body,
  );
  const next = replaceDoc(p, updated);
  if (lock) await store.exclusive(() => store.save(next));
  else await store.save(next);
  return { next, updated };
}
async function refreshOwned(p: Project, d: Doc) {
  const bind = ownedBinding(d);
  if (!bind) return { next: p, updated: d };
  const recorded = d.publication?.reviewHash ?? d.source?.reviewHash;
  const remote = await readPublishedFeishu(
    bind,
    d.publication?.url ?? d.source?.url,
    recorded,
  );
  if (remote.source.reviewHash === recorded) return { next: p, updated: d };
  return reflectRemote(p, d, remote);
}
async function preparePublication(p: Project, doc: Doc) {
  if (doc.needsSync)
    return {
      project: p,
      doc,
      blocked: '正文与原型尚未同步，修复并更新截图后再发布。',
    };
  let project = p;
  const assets: ProjectAsset[] = [];
  for (const entry of doc.managedIllustrations ?? []) {
    if (!doc.body.includes(`assets/${entry.filename}`)) continue;
    if (entry.prototypeRevision !== project.prototype.revision) {
      try {
        const current = findDoc(project, doc.id);
        const refreshed = await refreshIllustration(project, current, entry);
        project = replaceDoc(project, refreshed.doc);
        assets.push(refreshed.asset);
      } catch {
        return {
          project: p,
          doc,
          blocked: '有配图的原型场景已变化，无法重新截图。请先修复对应场景。',
        };
      }
    }
  }
  const withImgs = findDoc(project, doc.id);
  for (const match of withImgs.body.matchAll(
    /!\[[^\]]*\]\(([^\s)]+)[^)]*\)/g,
  )) {
    const name = match[1]?.match(/^assets\/([^/]+)$/)?.[1];
    if (!name || !safeAsset(name))
      return {
        project: p,
        doc,
        blocked: '正文含外部或无法读取的配图，请先导入图片。',
      };
    try {
      if (!assets.some((asset) => asset.filename === name))
        await store.asset(p.id, name);
    } catch {
      return { project: p, doc, blocked: '有配图文件缺失，请先补图。' };
    }
  }
  return { project, doc: withImgs, assets };
}
function publicationChange(doc: Doc, value: unknown) {
  if (doc.category !== '需求文档' || typeof value !== 'string') return '';
  if (value.length > 800) reject(400, '本次业务变化不能超过 800 字');
  return value.trim().replace(/\s+/g, ' ');
}
function releaseNotes(doc: Doc, change: string) {
  if (!change) return doc.body;
  const text = change.replace(/[\\`*_{}[\]()<>!]/g, '\\$&');
  const note = `- ${new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())} · ${text}`;
  const body = doc.body.replace(/^暂无发布记录。[ \t]*$/m, '').trimEnd();
  const re = /^##[ \t]+变更记录[ \t]*$/m;
  const hit = re.exec(body);
  if (!hit) return `${body}\n\n## 变更记录\n\n${note}\n`;
  const at = hit.index + hit[0].trimEnd().length;
  return `${body.slice(0, at)}\n\n${note}\n${body.slice(at).trimStart()}\n`;
}
function publicationVersion(project: Project, doc: Doc, change: string) {
  return hash(
    JSON.stringify([
      doc.revision,
      doc.title,
      doc.source?.reviewHash,
      doc.publication?.reviewHash,
      project.prototype.revision,
      releaseNotes(doc, change),
    ]),
  );
}
const server = createServer(async (req, res) => {
  try {
    const address = server.address();
    const actual =
      typeof address === 'object' && address ? address.port : Number(portRaw);
    const host = req.headers.host ?? '';
    if (host !== `127.0.0.1:${actual}` && host !== `localhost:${actual}`)
      return send(res, { error: '仅支持本机访问' }, 403);
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', origin);
    if (url.origin !== origin) reject(403, '禁止跨域请求');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const parts = url.pathname
      .split('/')
      .filter(Boolean)
      .map(decodeURIComponent);
    if (req.headers['sec-fetch-site'] === 'cross-site')
      reject(403, '禁止跨站访问');
    if (parts[0] === 'preview' && method === 'GET' && parts.length === 3) {
      const p = store.get(ident(parts[1]));
      const rendered = renderPreview(p, ident(parts[2]), url, `http://${host}`);
      res.writeHead(200, {
        'Content-Type': type['.html'] ?? 'text/html',
        'Content-Security-Policy': rendered.policy,
        'Cache-Control': 'no-store',
      });
      res.end(rendered.markup);
      return;
    }
    if (parts[0] !== 'api') {
      if (method !== 'GET' && method !== 'HEAD') reject(405, '请求方式不支持');
      const path = resolve(site, parts.length ? parts.join('/') : 'index.html');
      if (!path.startsWith(resolve(site) + sep)) reject(403, '路径无效');
      const asset = await readFile(path).catch(() =>
        reject(404, '文件不存在，请先构建工作台'),
      );
      res.writeHead(200, {
        'Content-Type': type[extname(path)] ?? 'application/octet-stream',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      });
      res.end(method === 'HEAD' ? undefined : asset);
      return;
    }
    if (method !== 'GET' && req.headers.origin !== `http://${host}`)
      reject(403, '仅接受同源写入');
    if (method === 'GET' && parts.length === 2 && parts[1] === 'workspace')
      return send(res, workspace());
    if (method === 'GET' && parts.length === 4 && parts[1] === 'assets') {
      const projectId = ident(parts[2]);
      if (!safeAsset(parts[3])) return reject(404, '没有这个附件');
      const filename = parts[3];
      const bytes = await store
        .asset(projectId, filename)
        .catch(() => reject(404, '没有这个附件'));
      res.writeHead(200, {
        'Content-Type': type[extname(filename)] ?? 'application/octet-stream',
        'Cache-Control': 'private, max-age=86400',
        'Content-Security-Policy': "default-src 'none'",
      });
      return res.end(bytes);
    }
    if (method === 'POST' && parts.length === 2 && parts[1] === 'sync') {
      await params(req);
      if (syncing || pending.size || publicationLock.size)
        reject(409, '请等当前任务结束再同步');
      syncing = true;
      try {
        const result = await store.exclusive(async () => {
          const output = await syncGit(store.dataRoot, async (root) => {
            await readProjects(root);
          });
          await store.reload();
          return output;
        });
        return send(res, workspace(result.message));
      } finally {
        syncing = false;
      }
    }
    if (
      method === 'GET' &&
      parts.length === 4 &&
      parts[1] === 'projects' &&
      parts[3] === 'prototype'
    ) {
      const projectId = ident(parts[2]);
      const surfaces = url.searchParams.getAll('surface');
      const surfaceId = surfaces[0] ?? null;
      if (surfaces.length > 1 || (surfaceId !== null && !safeId(surfaceId)))
        reject(404, '没有高保真原型');
      const html = await store
        .prototypeHtml(projectId, surfaceId)
        .catch(() => reject(404, '没有高保真原型'));
      res.writeHead(200, {
        'Content-Type': type['.html'] ?? 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'SAMEORIGIN',
        'Content-Security-Policy':
          "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
      });
      res.end(html);
      return;
    }
    if (parts[1] !== 'projects') return reject(404, '未找到接口');
    if (method === 'POST' && parts.length === 2) {
      const b = await params(req);
      if (syncing) reject(409, '正在同步');
      const project: Project = {
        id: id(),
        name: str(b.name, 180).trim(),
        description:
          typeof b.description === 'string' ? b.description.slice(0, 5000) : '',
        ...(b.repository ? { repository: repositoryLink(b.repository) } : {}),
        ...(b.links !== undefined
          ? { links: list(b.links, 20).map(projectLink) }
          : {}),
        prototype: { revision: 'empty', surfaces: [] },
        history: [],
        documents: [],
        conversations: [],
      };
      await store.exclusive(() => store.save(project));
      return send(res, workspace());
    }
    const projectId = ident(parts[2]);
    if (method === 'POST' && parts.length === 4 && parts[3] === 'assets') {
      const b = await params(req);
      const project = store.get(projectId);
      requireWrite(project);
      const { data, kind } = imageUpload(b.image, 6 * 1024 * 1024);
      const extension = kind === 'jpeg' ? 'jpg' : kind;
      const filename = `${id()}.${extension}`;
      await store.asset(projectId, filename, data);
      return send(res, { path: `assets/${filename}` }, 201);
    }
    if (method === 'POST' && parts.length === 4 && parts[3] === 'captures') {
      const b = await params(req);
      const project = store.get(projectId);
      requireWrite(project);
      const transient = captureTransient(b.transient);
      const revision = ident(b.prototypeRevision);
      if (revision !== project.prototype.revision)
        reject(409, '原型已更新，请重新截图');
      const surface = ident(b.surfaceId);
      const page = ident(b.pageId);
      const state = str(b.state, 80);
      if (capturesRunning >= captureLimit)
        reject(429, '正在生成其他截图，请稍后重试');
      let bytes: Buffer;
      capturesRunning++;
      try {
        bytes = await screenshot(project, surface, page, state, transient);
      } finally {
        capturesRunning--;
      }
      const filename = `capture-${hash(bytes).slice(0, 24)}.png`;
      await store.exclusive(async () => {
        const current = store.get(projectId);
        requireWrite(current);
        if (revision !== current.prototype.revision)
          reject(409, '原型已更新，请重新截图');
        await store.asset(projectId, filename, bytes);
      });
      return send(res, { path: `assets/${filename}` }, 201);
    }
    if (method === 'PUT' && parts.length === 3) {
      const b = await params(req);
      const name = str(b.name, 180).trim();
      const links =
        b.links === undefined ? undefined : list(b.links, 20).map(projectLink);
      await store.exclusive(() =>
        exclusiveProject(projectId, (p) =>
          store.save({ ...p, name, ...(links !== undefined ? { links } : {}) }),
        ),
      );
      return send(res, workspace());
    }
    if (method === 'DELETE' && parts.length === 3) {
      await store.exclusive(() =>
        exclusiveProject(projectId, (p) => store.deleteProject(p.id)),
      );
      return send(res, workspace());
    }
    const topic = parts[3],
      key = parts[4],
      action = parts[5];
    if (parts.length === 4 && topic === 'categories') {
      const b = await params(req);
      if (method === 'PUT') {
        await store.exclusive(() =>
          exclusiveProject(projectId, async (p) => {
            const names = projectCategories(p);
            const from = category(b.from, names);
            const to = str(b.to, 80).trim();
            if (from === to) return;
            if (names.includes(to)) reject(409, '已存在同名文档目录');
            const categories = names.map((name) => (name === from ? to : name));
            const documents = p.documents.map((doc) =>
              doc.category === from
                ? withBody({ ...doc, category: to }, doc.body)
                : doc,
            );
            await store.save({ ...p, categories, documents });
          }),
        );
        return send(res, workspace());
      }
      if (method === 'DELETE') {
        await store.exclusive(() =>
          exclusiveProject(projectId, async (p) => {
            const names = projectCategories(p);
            const name = category(b.name, names);
            if (p.documents.some((doc) => doc.category === name))
              reject(409, '目录下还有文档，请先移动或删除文档');
            const categories = names.filter((item) => item !== name);
            if (!categories.length) reject(400, '至少保留一个文档目录');
            await store.save({ ...p, categories });
          }),
        );
        return send(res, workspace());
      }
    }
    if (method === 'POST' && parts.length === 4 && topic === 'conversations') {
      const b = await params(req);
      await store.exclusive(async () => {
        const p = store.get(projectId);
        requireWrite(p);
        const doc = b.documentId ? findDoc(p, ident(b.documentId)) : undefined;
        const c: Conversation = {
          id: id(),
          title: b.title ? str(b.title, 150) : '新会话',
          ...(doc ? { documentId: doc.id } : {}),
          status: 'idle',
          messages: [],
        };
        await store.saveDevice({
          ...p,
          conversations: [...p.conversations, c],
        });
      });
      return send(res, workspace());
    }
    if (method === 'PUT' && parts.length === 5 && topic === 'conversations') {
      const b = await params(req);
      const title = str(b.title, 150).trim();
      const chatId = ident(key);
      await store.exclusive(async () => {
        const p = store.get(projectId);
        requireWrite(p);
        const chat = findChat(p, chatId);
        await store.saveDevice(
          withChat(p, { ...chat, title, titleEdited: true }),
        );
      });
      return send(res, workspace());
    }
    if (
      method === 'DELETE' &&
      parts.length === 5 &&
      topic === 'conversations'
    ) {
      const chatId = ident(key);
      await store.exclusive(() =>
        exclusiveProject(projectId, async (p) => {
          const chat = findChat(p, chatId);
          if (chat.status === 'running')
            reject(409, '请先停止这条会话中的任务，再删除会话');
          await store.saveDevice({
            ...p,
            conversations: p.conversations.filter((item) => item.id !== chatId),
          });
        }),
      );
      return send(res, workspace());
    }
    if (
      method === 'POST' &&
      parts.length === 6 &&
      topic === 'conversations' &&
      action === 'messages'
    ) {
      const b = await params(req);
      const text = str(b.text, 20000);
      const chatId = ident(key);
      const models = runtimeModels();
      if (
        b.model !== undefined &&
        (typeof b.model !== 'string' || !models?.available.includes(b.model))
      )
        reject(400, '所选模型不可用。');
      const model = typeof b.model === 'string' ? b.model : models?.default;
      const payload: JobInput = {
        text,
        ...(model ? { model } : {}),
        ...(b.documentId ? { documentId: ident(b.documentId) } : {}),
        ...(b.prototypeRef ? { reference: str(b.prototypeRef, 1600) } : {}),
        ...(b.image
          ? { image: imageUpload(b.image, Math.floor(3.9 * 1024 * 1024)) }
          : {}),
      };
      let correction = false;
      await store.exclusive(async () => {
        const p = store.get(projectId);
        requireWrite(p);
        const c = findChat(p, chatId);
        if (payload.documentId) findDoc(p, payload.documentId);
        const job = active.get(projectId);
        if (c.status === 'running') {
          if (job?.chatId !== chatId)
            reject(409, '这条会话正在等待执行，请稍后再补充');
          if (payload.image) reject(409, '运行中的会话只支持补充文字');
          if (b.model !== undefined && payload.model !== job?.model)
            reject(409, '运行中的会话不能切换模型。');
          if (job) {
            job.latest = text;
            job.version++;
            void job.steer?.(text.slice(0, 4800)).catch(() => {});
          }
          correction = true;
        }
        await store.saveDevice(
          withChat(p, {
            ...c,
            title:
              !c.titleEdited && c.title === '新会话'
                ? text.slice(0, 42)
                : c.title,
            status: 'running',
            messages: [...c.messages, message('user', text)],
          }),
        );
        if (!correction) schedule(projectId, chatId, payload);
      });
      return send(res, workspace());
    }
    if (
      method === 'POST' &&
      parts.length === 6 &&
      topic === 'conversations' &&
      action === 'stop'
    ) {
      await params(req);
      const chatId = ident(key);
      await store.exclusive(async () => {
        const p = store.get(projectId);
        const c = findChat(p, chatId);
        const job = active.get(projectId);
        if (job?.chatId === chatId) job.abort.abort();
        if (c.status === 'running' || c.status === 'waiting')
          await store.saveDevice(
            withChat(p, {
              ...c,
              status: 'idle',
              messages: [
                ...c.messages,
                message('assistant', '已停止，保留当前工作稿。'),
              ],
            }),
          );
      });
      return send(res, workspace());
    }
    if (method === 'POST' && parts.length === 4 && topic === 'documents') {
      const b = await params(req);
      await store.exclusive(async () => {
        const p = store.get(projectId);
        requireWrite(p);
        const d = makeDoc(
          str(b.title, 180),
          category(b.category, projectCategories(p)),
          typeof b.body === 'string' ? b.body.slice(0, 300000) : '',
        );
        await store.save({ ...p, documents: [...p.documents, d] });
      });
      return send(res, workspace());
    }
    if (method === 'DELETE' && parts.length === 5 && topic === 'documents') {
      const b = await params(req);
      const revision = str(b.revision, 24);
      const docId = ident(key);
      await store.exclusive(() =>
        exclusiveProject(projectId, (p) => {
          const d = findDoc(p, docId);
          if (d.revision !== revision)
            reject(409, '文档已有更新，请重新确认后再删除');
          return store.deleteDocument(p, docId);
        }),
      );
      return send(res, workspace());
    }
    if (method === 'PUT' && parts.length === 5 && topic === 'documents') {
      const b = await params(req);
      const docId = ident(key);
      await store.exclusive(async () => {
        const p = store.get(projectId);
        requireWrite(p);
        const d = findDoc(p, docId);
        if (d.revision !== b.revision)
          reject(409, '正文已有更新，请重新打开后再保存');
        const body =
          typeof b.body === 'string' && b.body.length <= 300000
            ? b.body
            : reject(400, '正文内容无效或过长');
        const title = b.title === undefined ? d.title : str(b.title, 180);
        const documentCategory =
          b.category === undefined
            ? d.category
            : category(b.category, projectCategories(p));
        const bodyChanged = body !== d.body;
        const status = b.status === undefined ? d.status : str(b.status, 80);
        const priority =
          b.priority === undefined ? d.priority : str(b.priority, 50);
        const before = d.body.slice(
          mirroredDocumentHeading(d.body, d.title).length,
        );
        const after = body.slice(mirroredDocumentHeading(body, title).length);
        const comparable = (markdown: string) =>
          markdown
            .replace(
              /(?<!\\)!\[(?:\\.|[^\]\\\r\n])*\]\((?:\.\/)?assets\/(?:capture|preview)-[a-f0-9]{24}\.png\)/g,
              '',
            )
            .replace(/\s+/g, '');
        const compared = comparable(after);
        const semantic =
          /退款|预约|按钮|资格|跳转|状态|到期/.test(compared) &&
          compared !== comparable(before);
        const need =
          d.needsSync ||
          (bodyChanged &&
            semantic &&
            d.category === '需求文档' &&
            p.prototype.surfaces.length > 0);
        const doc = withBody(
          {
            ...d,
            title,
            category: documentCategory,
            status,
            priority,
            ...(need ? { needsSync: true } : {}),
          },
          body,
        );
        await store.save(replaceDoc(p, doc));
      });
      return send(res, workspace());
    }
    if (parts.length === 6 && topic === 'documents') {
      const docId = ident(key);
      if (method === 'GET' && action === 'comments') {
        const d = findDoc(store.get(projectId), docId);
        const token =
          ownedBinding(d) ?? reject(400, '先发布到飞书再读取评审意见');
        return send(res, { comments: await readFeishuComments(token) });
      }
      if (method === 'POST' && action === 'refresh') {
        await params(req);
        return send(
          res,
          workspace(
            await exclusiveProject(projectId, async (p) => {
              const d = findDoc(p, docId);
              if (ownedBinding(d)) {
                await refreshOwned(p, d);
              } else if (d.source?.url) {
                const snap = await importFeishu(d.source.url);
                await reflectRemote(p, d, snap);
              } else reject(400, '这份文档没有飞书来源');
              return '已检查飞书正文';
            }),
          ),
        );
      }
      if (method === 'POST' && action === 'publication-preview') {
        const b = await params(req);
        return send(
          res,
          await exclusiveProject(projectId, async (p) => {
            const d = findDoc(p, docId);
            const current = integrationStatus().feishu
              ? await refreshOwned(p, d)
              : { next: p, updated: d };
            const ready = await preparePublication(
              current.next,
              current.updated,
            );
            if (ready.project !== current.next)
              await store.exclusive(() =>
                store.save(ready.project, ready.assets),
              );
            const change = publicationChange(ready.doc, b.change);
            return {
              body: releaseNotes(ready.doc, change),
              revision: publicationVersion(ready.project, ready.doc, change),
              ...(ready.blocked ? { blocked: ready.blocked } : {}),
            };
          }),
        );
      }
      if (method === 'POST' && action === 'publish') {
        const b = await params(req);
        if (!integrationStatus().feishu)
          reject(409, '尚未配置飞书个人账号授权');
        const notice = await exclusiveProject(projectId, async (p) => {
          const d = findDoc(p, docId);
          const change = publicationChange(d, b.change);
          if (d.category === '需求文档' && !change)
            reject(400, '请填写这次发给同事的业务变化');
          const current = await refreshOwned(p, d);
          if (current.updated !== d) return '';
          if (b.revision !== publicationVersion(p, d, change))
            reject(409, '正文或原型有新改动，请重新预览后再发布');
          const ready = await preparePublication(p, d);
          if (ready.blocked) reject(409, ready.blocked);
          if (
            publicationVersion(ready.project, ready.doc, change) !== b.revision
          )
            reject(409, '配图有变化，请重新预览后再发布');
          const binding = ownedBinding(d);
          const body = releaseNotes(ready.doc, change);
          const remoteHash = d.publication?.reviewHash ?? d.source?.reviewHash;
          const boundUrl = d.publication?.url ?? d.source?.url;
          const result = await publishFeishu({
            title: ready.doc.title,
            body,
            ...(binding ? { existingId: binding } : {}),
            ...(binding && boundUrl ? { existingUrl: boundUrl } : {}),
            ...(binding && remoteHash
              ? { expectedRemoteHash: remoteHash }
              : {}),
            publicRead: !binding && b.publicRead === true,
            loadAsset: async (path) => {
              const filename = path.match(/^assets\/([^/]+)$/)?.[1];
              if (!safeAsset(filename)) throw new Error('不能发布未导入的配图');
              return (
                ready.assets?.find((asset) => asset.filename === filename)
                  ?.bytes ?? store.asset(projectId, filename)
              );
            },
          });
          if (result.remote) {
            await reflectRemote(ready.project, ready.doc, result.remote);
            return undefined;
          }
          const indexed = b.indexed === true;
          const publicReadVerified =
            result.publicReadVerified ?? d.publication?.publicReadVerified;
          const published = withBody(
            {
              ...ready.doc,
              publication: {
                url: result.url,
                documentId: result.documentId,
                at: now(),
                indexed,
                reviewHash: result.reviewHash,
                ...(publicReadVerified !== undefined
                  ? { publicReadVerified }
                  : {}),
              },
            },
            body,
          );
          let next = replaceDoc(ready.project, published);
          await store.exclusive(() => store.save(next, ready.assets));
          let directoryNotice: string | undefined;
          if (indexed || d.publication?.indexed)
            try {
              const items = next.documents.flatMap((item) =>
                item.publication?.indexed
                  ? [{ title: item.title, url: item.publication.url }]
                  : [],
              );
              const result = await updateIndex({
                projectName: p.name,
                ...(p.index ? { existingId: p.index.id } : {}),
                docs: items,
                publicRead: b.publicRead === true,
              });
              if (result.remote) {
                directoryNotice =
                  '飞书里的项目分享目录有新改动，本次未覆盖目录。';
              } else {
                next = {
                  ...next,
                  index: { id: result.documentId, url: result.url },
                };
                await store.exclusive(() => store.save(next));
                if (result.publicReadVerified === false)
                  directoryNotice =
                    '飞书尚未确认项目分享目录公开可读。请到飞书检查目录的分享设置。';
              }
            } catch (e) {
              directoryNotice = `项目评审目录未更新：${errorMessage(e)}`;
            }
          const notices = [
            result.publicReadVerified === false
              ? '飞书尚未确认文档链接公开可读。请到飞书检查分享设置。'
              : undefined,
            directoryNotice,
          ].filter(Boolean);
          return notices.length
            ? `已发布到飞书。${notices.join(' ')}`
            : '已发布到飞书';
        });
        return send(res, workspace(notice));
      }
    }
    reject(404, '未找到接口');
  } catch (e) {
    if (!res.headersSent)
      send(
        res,
        { error: errorMessage(e) },
        e instanceof HttpError ? e.status : 400,
      );
    else res.end();
  }
});
await new Promise<void>((resolve, reject) => {
  server.once('error', reject);
  server.listen(Number(portRaw), '127.0.0.1', resolve);
});
const address = server.address();
if (!address || typeof address === 'string')
  throw new Error('无法获取服务地址');
origin = `http://127.0.0.1:${address.port}`;
console.info(`PM Copilot 产品工作台 → ${origin}`);
