import { mkdir, readFile } from 'node:fs/promises';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { homedir, networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Doc,
  type DocPrototypeRoute,
  normalizePrototypeRoute,
  type Project,
  projectCategories,
  type Workspace,
  type WorkspaceSummary,
} from '@pm-copilot/workbench-domain';
import { type Browser, chromium, type Page } from 'playwright';
import { colleaguePack } from './colleague-pack.js';
import {
  category,
  hash,
  id,
  ident,
  list,
  makeDoc,
  object,
  projectLink,
  readProjects,
  repositoryLink,
  Store,
  safeAsset,
  safeId,
  str,
  withBody,
} from './data.js';
import { integrationStatus, syncGit } from './integrations.js';
import {
  previewActions,
  previewHasFields,
  renderPreview,
  stateForPreview,
} from './preview.js';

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
let capturePage: Page | undefined;
let captureQueue = Promise.resolve();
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
const projectLock = new Set<string>();
/** Open read-only pages waiting for a manual update push, keyed by page. */
const readerStreams = new Map<string, ServerResponse>();
/** Monotonic counter so a push reaches readers even when content is unchanged. */
let pushSequence = 0;
/** Drop connections that closed without a close event and keep the stream warm. */
const readerHeartbeat = setInterval(() => {
  for (const [page, client] of readerStreams) {
    if (client.destroyed || client.writableEnded) {
      readerStreams.delete(page);
      continue;
    }
    try {
      client.write(': ping\n\n');
    } catch {
      readerStreams.delete(page);
    }
  }
}, 20_000);
readerHeartbeat.unref();
const captureLimit = 2;
let capturesRunning = 0;
let syncing = false;
let origin: string;
let boundPort = 0;
function codexProjects(value: unknown) {
  if (value === undefined) return undefined;
  return [...new Set(list(value, 20).map((name) => str(name, 120).trim()))];
}
function assertCodexProjectsAvailable(
  names: readonly string[] | undefined,
  projectId?: string,
) {
  if (!names?.length) return;
  for (const project of store.projects) {
    if (project.id === projectId) continue;
    const overlap = names.find((name) => project.codexProjects?.includes(name));
    if (overlap)
      reject(
        409,
        `Codex 项目「${overlap}」已关联到工作台项目「${project.name}」，同一 Codex 项目只能关联一个工作台项目`,
      );
  }
}

function workspaceVersion() {
  return hash(
    JSON.stringify(
      store.projects.map((p) => [
        p.id,
        p.name,
        p.description,
        p.categories,
        p.documents.map((d) => [
          d.id,
          d.title,
          d.category,
          d.status,
          d.priority,
          d.revision,
          d.prototypeRoute,
        ]),
        p.prototype.revision,
        p.htmlPrototype?.revision,
        p.htmlPrototype?.surfaces?.map((s) => [s.id, s.revision]),
      ]),
    ),
  ).slice(0, 24);
}
async function refreshWorkspaceFromDisk() {
  await store.reloadIfChanged();
}
function workspace(notice?: string): Workspace {
  return {
    projects: store.projects,
    connections: integrationStatus(),
    version: workspaceVersion(),
    lanOrigins: lanOrigins(),
    ...(notice ? { notice } : {}),
  };
}
/** What another machine on the LAN may read: no machine config or private links. */
function sharedWorkspace(): Workspace {
  return {
    readOnly: true,
    version: workspaceVersion(),
    lanOrigins: lanOrigins(),
    projects: store.projects.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      ...(p.categories ? { categories: p.categories } : {}),
      documents: p.documents.map((d) => ({
        id: d.id,
        title: d.title,
        category: d.category,
        body: d.body,
        revision: d.revision,
        status: d.status,
        priority: d.priority,
        ...(d.updatedAt ? { updatedAt: d.updatedAt } : {}),
        ...(d.prototypeRoute ? { prototypeRoute: d.prototypeRoute } : {}),
        ...(d.managedIllustrations
          ? { managedIllustrations: d.managedIllustrations }
          : {}),
      })),
      prototype: p.prototype,
      ...(p.htmlPrototype ? { htmlPrototype: p.htmlPrototype } : {}),
      history: [],
    })),
  };
}
function directory(): WorkspaceSummary {
  return {
    version: workspaceVersion(),
    projects: store.projects.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      ...(p.categories ? { categories: p.categories } : {}),
      documents: p.documents.map(({ body: _body, ...d }) => d),
      prototype: p.prototype,
      ...(p.htmlPrototype ? { htmlPrototype: p.htmlPrototype } : {}),
      history: [],
    })),
  };
}
function isShareableAddress(address: string): boolean {
  const [first = 0, second = 0] = address.split('.').map(Number);
  if (first === 169 && second === 254) return false;
  if (first === 198 && (second === 18 || second === 19)) return false;
  return true;
}
/** Ordinary LAN ranges first, so a tunnel address is only a fallback. */
function networkRank(address: string): number {
  const [first = 0, second = 0] = address.split('.').map(Number);
  if (first === 192 && second === 168) return 0;
  if (first === 10) return 1;
  if (first === 172 && second >= 16 && second <= 31) return 2;
  return 3;
}
function lanOrigins(): string[] {
  const list: string[] = [];
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (
        address.family === 'IPv4' &&
        !address.internal &&
        isShareableAddress(address.address)
      )
        list.push(`http://${address.address}:${boundPort}`);
    }
  }
  return list.sort(
    (left, right) =>
      networkRank(left) - networkRank(right) || left.localeCompare(right),
  );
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
function replaceDoc(p: Project, doc: Doc) {
  return {
    ...p,
    documents: p.documents.map((d) => (d.id === doc.id ? doc : d)),
  };
}
function htmlRouteBridge(html: string, route: string | undefined) {
  if (!route) return html;
  const path = route.startsWith('#/') ? route.slice(1) : route;
  const pathRoute = path.startsWith('/') ? path : `/${path}`;
  const routeJson = JSON.stringify(route).replaceAll('<', '\\u003c');
  const pathJson = JSON.stringify(pathRoute).replaceAll('<', '\\u003c');
  // Only expose the internal route to the sandboxed prototype; it decides how
  // to navigate. The bridge never rewrites the iframe URL or its history.
  const script = `<script>window.__workbenchRoute=${routeJson};window.__protoRoute=${pathJson};</script>`;
  const head = /<head(?:\s[^>]*)?>/i.exec(html);
  if (!head) return `${script}${html}`;
  const at = head.index + head[0].length;
  return `${html.slice(0, at)}${script}${html.slice(at)}`;
}
function assertPrototypeRoute(
  project: Project,
  route: DocPrototypeRoute | undefined,
) {
  if (!route) return;
  if (project.htmlPrototype) {
    if (route.pageId !== undefined || route.state !== undefined)
      reject(400, 'HTML 原型路由不支持页面或演示状态字段');
    if (
      route.surfaceId !== undefined &&
      !project.htmlPrototype.surfaces?.some(
        (surface) => surface.id === route.surfaceId,
      )
    )
      reject(400, '需求原型路由指向了不存在的 HTML 原型端');
    return;
  }
  if (route.route !== undefined) reject(400, '结构化原型路由不支持 HTML 路径');
  if (route.surfaceId === undefined) {
    if (route.pageId !== undefined || route.state !== undefined)
      reject(400, '需求原型路由缺少原型端');
    return;
  }
  const surface = project.prototype.surfaces.find(
    (item) => item.id === route.surfaceId,
  );
  if (!surface) return reject(400, '需求原型路由指向了不存在的原型端');
  if (route.pageId === undefined) {
    if (route.state !== undefined) reject(400, '需求原型路由缺少页面');
    return;
  }
  const page = surface.pages.find((item) => item.id === route.pageId);
  if (!page) return reject(400, '需求原型路由指向了不存在的页面');
  if (route.state !== undefined && !page.states.includes(route.state))
    reject(400, '需求原型路由指向了不存在的演示状态');
}
function requireWrite(p: Project) {
  if (syncing) reject(409, '工作区正在同步，请稍后重试');
  if (projectLock.has(p.id)) reject(409, '该项目正在处理其他操作，请稍后重试');
}
function requireIdleProject(p: Project) {
  requireWrite(p);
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
  return withCapturePage(async (browserPage) => {
    try {
      await browserPage.setViewportSize({
        width: transient?.width ?? surface.width,
        height: transient?.height ?? surface.height,
      });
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
      if (capturePage === browserPage) capturePage = undefined;
      await browserPage.close().catch(() => {});
      throw new Error('无法生成原型截图，请确认该场景可以预览后重试');
    }
  });
}

async function captureBrowserInstance() {
  if (captureBrowser?.isConnected()) return captureBrowser;
  // Prefer Playwright's bundled Chromium. Launching system Chrome headless on
  // macOS registers a windowless Google Chrome instance with LaunchServices,
  // which makes the user's own Chrome appear not to open.
  try {
    captureBrowser = await chromium.launch({ headless: true, timeout: 8000 });
  } catch {
    captureBrowser =
      process.platform === 'darwin'
        ? undefined
        : await chromium
            .launch({ headless: true, channel: 'chrome', timeout: 8000 })
            .catch(() => undefined);
  }
  if (!captureBrowser)
    throw new Error(
      process.platform === 'darwin'
        ? '未安装截图所需的 Playwright Chromium，请在 services/workbench-server 目录运行 pnpm exec playwright install chromium。'
        : '未安装截图所需的浏览器，请安装 Playwright Chromium 或 Chrome。',
    );
  return captureBrowser;
}

async function capturePageInstance() {
  const browser = await captureBrowserInstance();
  if (capturePage && !capturePage.isClosed()) return capturePage;
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.route('**/*', (route) => route.abort());
  capturePage = page;
  return page;
}

async function withCapturePage<T>(run: (page: Page) => Promise<T>) {
  const previous = captureQueue;
  let release = () => {};
  captureQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await run(await capturePageInstance());
  } finally {
    release();
  }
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
  projectLock.add(projectId);
  try {
    return await operation(p);
  } finally {
    projectLock.delete(projectId);
  }
}
function loopback(address: string | undefined) {
  if (!address) return false;
  return (
    address === '127.0.0.1' ||
    address === '::1' ||
    address === '::ffff:127.0.0.1'
  );
}
const server = createServer(async (req, res) => {
  try {
    const address = server.address();
    const actual =
      typeof address === 'object' && address ? address.port : Number(portRaw);
    const host = req.headers.host ?? '';
    const accepted = new Set([
      `127.0.0.1:${actual}`,
      `localhost:${actual}`,
      `[::1]:${actual}`,
      ...lanOrigins().map((item) => new URL(item).host),
    ]);
    if (!accepted.has(host))
      return send(res, { error: '仅支持本机或局域网地址访问' }, 403);
    // Write access follows the interface the connection arrived on, not any
    // header the caller can forge. Remote connections can never be loopback.
    const readOnly = !loopback(req.socket.remoteAddress);
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', `http://${host}`);
    if (url.origin !== `http://${host}`) reject(403, '禁止跨域请求');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const parts = url.pathname
      .split('/')
      .filter(Boolean)
      .map(decodeURIComponent);
    if (req.headers['sec-fetch-site'] === 'cross-site')
      reject(403, '禁止跨站访问');
    const origin = `http://${host}`;
    if (parts[0] === 'preview' && method === 'GET' && parts.length === 3) {
      const p = store.get(ident(parts[1]));
      const rendered = renderPreview(p, ident(parts[2]), url, origin);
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
      // Shared requirement links (`/canvas/r/<project>/<document>`, legacy `/r/...`) have no file
      // behind them; unknown routes answer with the app shell, while missing
      // bundle files keep their 404 so a stale build is not hidden.
      const requested = parts.join('/');
      const candidate = resolve(site, requested || 'index.html');
      const inSite = candidate.startsWith(resolve(site) + sep);
      const isBundle = parts[0] === 'assets';
      const path =
        inSite &&
        (await readFile(candidate).then(
          () => true,
          () => false,
        ))
          ? candidate
          : isBundle
            ? candidate
            : join(site, 'index.html');
      const asset = await readFile(path).catch(() =>
        reject(404, '文件不存在，请先构建工作台'),
      );
      res.writeHead(200, {
        'Content-Type': type[extname(path)] ?? 'application/octet-stream',
        'Cache-Control':
          extname(path) === '.html'
            ? 'no-store'
            : 'public, max-age=31536000, immutable',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      });
      res.end(method === 'HEAD' ? undefined : asset);
      return;
    }
    if (method !== 'GET' && req.headers.origin !== `http://${host}`)
      reject(403, '仅接受同源写入');
    if (readOnly && method !== 'GET' && method !== 'HEAD')
      reject(403, '只读访问，不能修改工作台内容');
    if (method === 'GET' && parts.length === 2 && parts[1] === 'events') {
      await refreshWorkspaceFromDisk();
      // One page keeps one stream; a reconnect replaces its previous stream
      // instead of counting as another reader.
      const requested = url.searchParams.get('page');
      const page = safeId(requested) ? requested : id();
      const previous = readerStreams.get(page);
      readerStreams.set(page, res);
      if (previous && previous !== res) previous.end();
      res.setTimeout(0);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });
      res.write(
        `data: ${JSON.stringify({ version: workspaceVersion(), push: pushSequence })}\n\n`,
      );
      const cleanup = () => {
        if (readerStreams.get(page) === res) readerStreams.delete(page);
      };
      res.on('close', cleanup);
      res.on('error', cleanup);
      return;
    }
    if (method === 'POST' && parts.length === 2 && parts[1] === 'publish') {
      await params(req);
      await refreshWorkspaceFromDisk();
      const version = workspaceVersion();
      pushSequence += 1;
      const payload = `data: ${JSON.stringify({ version, push: pushSequence })}\n\n`;
      let delivered = 0;
      for (const [page, client] of readerStreams) {
        if (client.destroyed || client.writableEnded) {
          readerStreams.delete(page);
          continue;
        }
        try {
          client.write(payload);
          delivered += 1;
        } catch {
          readerStreams.delete(page);
        }
      }
      return send(res, { version, push: pushSequence, readers: delivered });
    }
    if (method === 'GET' && parts.length === 2 && parts[1] === 'version') {
      await refreshWorkspaceFromDisk();
      return send(res, { version: workspaceVersion() });
    }
    if (method === 'GET' && parts.length === 2 && parts[1] === 'workspace') {
      await refreshWorkspaceFromDisk();
      if (url.searchParams.get('bodies') === '0') return send(res, directory());
      if (readOnly) return send(res, sharedWorkspace());
      return send(res, workspace());
    }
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
      if (syncing || projectLock.size) reject(409, '请等当前任务结束再同步');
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
      await refreshWorkspaceFromDisk();
      const projectId = ident(parts[2]);
      const surfaces = url.searchParams.getAll('surface');
      const surfaceId = surfaces[0] ?? null;
      if (surfaces.length > 1 || (surfaceId !== null && !safeId(surfaceId)))
        reject(404, '没有高保真原型');
      const html = await store
        .prototypeHtml(projectId, surfaceId)
        .catch(() => reject(404, '没有高保真原型'));
      const route = normalizePrototypeRoute({
        route: url.searchParams.get('route') ?? undefined,
      })?.route;
      const rendered = htmlRouteBridge(html.toString('utf8'), route);
      res.writeHead(200, {
        'Content-Type': type['.html'] ?? 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'SAMEORIGIN',
        'Content-Security-Policy':
          "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
      });
      res.end(rendered);
      return;
    }
    if (method === 'GET' && parts.length === 2 && parts[1] === 'skill')
      return send(res, {
        url: `${lanOrigins()[0] ?? `http://${host}`}/api/skill.zip`,
      });
    if (method === 'GET' && parts.length === 2 && parts[1] === 'skill.zip') {
      const bytes = colleaguePack(lanOrigins()[0] ?? `http://${host}`);
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="pm-copilot-skill.zip"',
        'Cache-Control': 'no-store',
      });
      res.end(bytes);
      return;
    }
    if (parts[1] !== 'projects') return reject(404, '未找到接口');
    if (method === 'POST' && parts.length === 2) {
      const b = await params(req);
      if (syncing) reject(409, '正在同步');
      const linkedCodex = codexProjects(b.codexProjects);
      assertCodexProjectsAvailable(linkedCodex);
      const project: Project = {
        id: id(),
        name: str(b.name, 180).trim(),
        description:
          typeof b.description === 'string' ? b.description.slice(0, 5000) : '',
        ...(b.repository ? { repository: repositoryLink(b.repository) } : {}),
        ...(b.links !== undefined
          ? { links: list(b.links, 20).map(projectLink) }
          : {}),
        ...(linkedCodex !== undefined ? { codexProjects: linkedCodex } : {}),
        prototype: { revision: 'empty', surfaces: [] },
        history: [],
        documents: [],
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
      const linkedCodex = codexProjects(b.codexProjects);
      assertCodexProjectsAvailable(linkedCodex, projectId);
      await store.exclusive(() =>
        exclusiveProject(projectId, (p) =>
          store.save({
            ...p,
            name,
            ...(links !== undefined ? { links } : {}),
            ...(linkedCodex !== undefined
              ? { codexProjects: linkedCodex }
              : {}),
          }),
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
      key = parts[4];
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
            const docs = p.documents.filter((doc) => doc.category === name);
            const cascade = b.cascade === true;
            if (docs.length && !cascade)
              reject(409, '目录下还有文档，请先移动或删除文档');
            const categories = names.filter((item) => item !== name);
            if (!categories.length) reject(400, '至少保留一个文档目录');
            for (const doc of docs)
              await store.deleteDocument(store.get(projectId), doc.id);
            await store.save({ ...store.get(projectId), categories });
          }),
        );
        return send(res, workspace());
      }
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
    if (method === 'GET' && parts.length === 5 && topic === 'documents') {
      await refreshWorkspaceFromDisk();
      const docId = ident(key);
      const p = findProject(projectId);
      const d = findDoc(p, docId);
      return send(res, {
        project: { id: p.id, name: p.name },
        document: d,
        link: `/canvas/r/${encodeURIComponent(p.id)}/${encodeURIComponent(d.id)}`,
      });
    }
    if (method === 'PUT' && parts.length === 5 && topic === 'documents') {
      const b = await params(req);
      const docId = ident(key);
      await store.exclusive(async () => {
        await store.reload();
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
        const status = b.status === undefined ? d.status : str(b.status, 80);
        const priority =
          b.priority === undefined ? d.priority : str(b.priority, 50);
        let route = d.prototypeRoute;
        if (b.prototypeRoute === null) route = undefined;
        else if (b.prototypeRoute !== undefined) {
          route = normalizePrototypeRoute(b.prototypeRoute);
          if (!route) reject(400, '需求原型路由无效');
          // Only validate a route the caller is writing; a route that is
          // already on disk must not block editing the document body.
          assertPrototypeRoute(p, route);
        }
        const { prototypeRoute: _previousRoute, ...rest } = d;
        const doc = withBody(
          {
            ...rest,
            title,
            category: documentCategory,
            status,
            priority,
            ...(route === undefined ? {} : { prototypeRoute: route }),
          },
          body,
        );
        await store.save(replaceDoc(p, doc));
      });
      return send(res, workspace());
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
  server.listen(Number(portRaw), '0.0.0.0', resolve);
});
const address = server.address();
if (!address || typeof address === 'string')
  throw new Error('无法获取服务地址');
origin = `http://127.0.0.1:${address.port}`;
boundPort = address.port;
if (portRaw !== '0')
  void capturePageInstance().catch(() => {
    // The first capture will retry and surface the concrete browser error.
  });
const shared = lanOrigins();
console.info(`PM Copilot 需求白板（本机编辑）→ ${origin}`);
if (shared.length) console.info(`发给同事（只读）→ ${shared.join('  ')}`);
else console.info('未发现可用局域网地址；同事暂时无法访问，只可从本机编辑。');
