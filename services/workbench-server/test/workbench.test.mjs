import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  link,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { Store, withBody } from '../dist/data.js';
import { demoProjects } from '../dist/samples.js';
import { parseProposal } from '../dist/workflow.js';

async function launch(t, environment = {}, seed) {
  const root = await mkdtemp(join(tmpdir(), 'pm-workbench-test-'));
  if (seed) await seed(root);
  const child = spawn(process.execPath, ['dist/server.js'], {
    cwd: new URL('../', import.meta.url),
    env: {
      ...process.env,
      PM_WORKBENCH_HOME: root,
      PM_WORKBENCH_PORT: '0',
      PM_WORKBENCH_DEMO: '1',
      PM_WORKBENCH_CODEX_ENABLED: '0',
      PM_WORKBENCH_FEISHU_USER_TOKEN: '',
      PM_WORKBENCH_GITHUB_TOKEN: '',
      ...environment,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stopped = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await stopped;
    await rm(root, { recursive: true, force: true });
  });
  const origin = await new Promise((resolve, reject) => {
    child.stdout.once('data', (data) => {
      const address = /http:\/\/127\.0\.0\.1:\d+/.exec(data.toString())?.[0];
      if (address) resolve(address);
      else reject(new Error(data.toString()));
    });
    child.stderr.once('data', (data) => reject(new Error(data.toString())));
  });
  const get = (path, options) => fetch(origin + path, options);
  const write = (path, body, method = 'POST', override = origin) =>
    get(path, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: override },
      body: JSON.stringify(body),
    });
  const snapshot = async () => (await get('/api/workspace')).json();
  const project = async () =>
    (await snapshot()).projects.find((p) => p.id === 'shop');
  const settle = async (chatId) => {
    for (let i = 0; i < 25; i++) {
      const p = await project(),
        c = p.conversations.find((c) => c.id === chatId);
      if (c.status !== 'running') return p;
      await wait(75);
    }
    throw new Error('chat did not settle');
  };
  return { get, write, snapshot, project, settle, origin, root };
}

test('workspace exposes configured models and messages reject invalid selections before saving', async (t) => {
  const { snapshot, write, project } = await launch(t, {
    PM_WORKBENCH_CODEX_ENABLED: '1',
    PM_WORKBENCH_CODEX_BIN: process.execPath,
    PM_WORKBENCH_SEAWORK_MODEL: 'fixture-default',
    PM_WORKBENCH_SEAWORK_MODELS: 'fixture-second,fixture-default',
    PM_WORKBENCH_SEAWORK_BASE_URL: 'https://example.invalid/v1',
    PM_WORKBENCH_SEAWORK_API_KEY: 'synthetic-only',
  });
  const workspace = await snapshot();
  assert.deepEqual(workspace.models, {
    available: ['fixture-default', 'fixture-second'],
    default: 'fixture-default',
  });
  assert.equal(workspace.connections.agent, true);
  assert.ok(!JSON.stringify(workspace).includes('synthetic-only'));
  const before = await project();
  for (const model of ['unconfigured', '', 42, null]) {
    const result = await write(
      '/api/projects/shop/conversations/shop-initial/messages',
      {
        text: '模型校验测试',
        model,
      },
    );
    assert.equal(result.status, 400);
  }
  assert.deepEqual((await project()).conversations, before.conversations);
});

test('project links are optional, validated and persist across reloads', async (t) => {
  const { write, root } = await launch(t);
  const links = [
    'http://localhost:3000/project',
    'https://github.com/example/project',
  ];
  const created = await write('/api/projects', { name: '多链接项目', links });
  assert.equal(created.status, 200);
  assert.deepEqual(
    (await created.json()).projects.find((p) => p.name === '多链接项目').links,
    links,
  );
  const reloaded = new Store(root);
  await reloaded.init(false);
  assert.deepEqual(
    reloaded.projects.find((p) => p.name === '多链接项目').links,
    links,
  );
  assert.notEqual(
    (
      await write('/api/projects', {
        name: '无效链接',
        links: ['javascript:alert(1)'],
      })
    ).status,
    200,
  );
  assert.equal(
    (await write('/api/projects', { name: '无链接项目' })).status,
    200,
  );
  const legacy = await write('/api/projects', {
    name: '旧仓库项目',
    repository: 'https://github.com/example/legacy',
  });
  assert.equal(legacy.status, 200);
  await reloaded.reload();
  assert.equal(
    reloaded.projects.find((p) => p.name === '旧仓库项目').repository,
    'https://github.com/example/legacy',
  );
});

test('document categories can be renamed and empty categories deleted', async (t) => {
  const { write, project } = await launch(t);
  const renamed = await write(
    '/api/projects/shop/categories',
    { from: '项目概况', to: '项目总览' },
    'PUT',
  );
  assert.equal(renamed.status, 200);
  const afterRename = await project();
  assert.ok(afterRename.categories.includes('项目总览'));
  assert.equal(
    afterRename.documents.find((doc) => doc.id === 'shop-overview')?.category,
    '项目总览',
  );
  assert.equal(
    (
      await write(
        '/api/projects/shop/categories',
        { name: '项目总览' },
        'DELETE',
      )
    ).status,
    409,
  );

  const created = await write('/api/projects', { name: '目录测试' });
  const target = (await created.json()).projects.find(
    (item) => item.name === '目录测试',
  );
  assert.ok(target);
  const removed = await write(
    `/api/projects/${target.id}/categories`,
    { name: '产品规划' },
    'DELETE',
  );
  assert.equal(removed.status, 200);
  const next = (await removed.json()).projects.find(
    (item) => item.id === target.id,
  );
  assert.ok(!next.categories.includes('产品规划'));
});

test('removed project document import endpoint is not available', async (t) => {
  const { write } = await launch(t);
  const response = await write('/api/projects/shop/import', { urls: [] });
  assert.equal(response.status, 404);
});

test('project editing preserves its identity, documents, and legacy repository', async (t) => {
  const { write, project, root } = await launch(t);
  const previous = await project();
  const links = ['https://example.com/new', 'http://localhost:3000/preview'];
  const edited = await write(
    '/api/projects/shop',
    { name: '新项目名', links },
    'PUT',
  );
  assert.equal(edited.status, 200);
  const updated = (await edited.json()).projects.find((p) => p.id === 'shop');
  assert.equal(updated.name, '新项目名');
  assert.deepEqual(updated.links, links);
  assert.equal(updated.repository, previous.repository);
  assert.deepEqual(updated.documents, previous.documents);
  assert.deepEqual(updated.conversations, previous.conversations);
  assert.equal(
    (await write('/api/projects/shop', { name: '空链接', links: [] }, 'PUT'))
      .status,
    200,
  );
  const reloaded = new Store(root);
  await reloaded.init(false);
  assert.equal(reloaded.get('shop').name, '空链接');
  assert.deepEqual(reloaded.get('shop').links, []);
  assert.notEqual(
    (
      await write(
        '/api/projects/shop',
        { name: '非法链接', links: ['javascript:alert(1)'] },
        'PUT',
      )
    ).status,
    200,
  );
  assert.equal((await project()).name, '空链接');
});

test('document image uploads validate image data and persist project assets', async (t) => {
  const { write, get } = await launch(t);
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const uploaded = await write('/api/projects/shop/assets', {
    image: `data:image/png;base64,${png.toString('base64')}`,
  });
  assert.equal(uploaded.status, 201);
  const { path } = await uploaded.json();
  assert.match(path, /^assets\/[a-z0-9-]+\.png$/);
  const saved = await get(`/api/assets/shop/${path.slice('assets/'.length)}`);
  assert.equal(saved.status, 200);
  assert.deepEqual(Buffer.from(await saved.arrayBuffer()), png);

  assert.notEqual(
    (
      await write('/api/projects/shop/assets', {
        image: `data:image/png;base64,${Buffer.from('not png').toString('base64')}`,
      })
    ).status,
    201,
  );
  assert.notEqual(
    (
      await write('/api/projects/shop/assets', {
        image: `data:image/svg+xml;base64,${png.toString('base64')}`,
      })
    ).status,
    201,
  );
});

test('capture endpoint rejects untrusted dimensions before rendering', async (t) => {
  const { write, project } = await launch(t);
  const p = await project();
  const surface = p.prototype.surfaces[0];
  const page = surface.pages[0];
  const path = '/api/projects/shop/captures';
  const payload = {
    surfaceId: surface.id,
    pageId: page.id,
    state: page.states[0],
    prototypeRevision: p.prototype.revision,
    transient: {
      width: surface.width,
      height: surface.height,
      scrollX: 0,
      scrollY: 0,
      tableX: 0,
      navX: 0,
      fields: [],
      clicked: [],
      lastClicked: null,
      clip: { x: 0, y: 0, width: surface.width, height: surface.height },
    },
  };
  const patch = (transient) => ({
    ...payload,
    transient: { ...payload.transient, ...transient },
  });
  assert.equal((await write(path, patch({ width: 20 }))).status, 400);
  assert.equal(
    (await write(path, patch({ width: String(surface.width) }))).status,
    400,
  );
  assert.equal(
    (await write(path, patch({ clip: { ...payload.transient.clip, x: 1 } })))
      .status,
    400,
  );
  assert.equal(
    (await write(path, patch({ clicked: [13], lastClicked: 13 }))).status,
    400,
  );
  assert.equal(
    (await write(path, { ...payload, prototypeRevision: 'stale-revision' }))
      .status,
    409,
  );
  assert.equal(
    (await write(path, payload, 'POST', 'http://other.invalid')).status,
    403,
  );
});

test('AI proposals bind multiple scenes to unique markers in new and existing documents', () => {
  const project = demoProjects()[0];
  const mark = (id) => `<!-- pm-copilot-illustration:${id} -->`;
  const draft = {
    reply: '补齐正式需求和配图',
    documents: [
      {
        id: 'refund',
        documentKey: 'existing',
        title: '订单退款 · 一期',
        category: '需求文档',
        body: `## 交互与异常\n\n${mark('form')}`,
      },
      {
        documentKey: 'added',
        title: '订单退款 · 一期',
        category: '需求文档',
        body: `## 接口与数据\n\n${mark('review')}`,
      },
    ],
    illustrations: [
      {
        documentKey: 'existing',
        placement: 'form',
        surfaceId: 'mobile',
        pageId: 'refund-form',
        state: '可申请',
      },
      {
        documentKey: 'added',
        placement: 'review',
        surfaceId: 'admin',
        pageId: 'refund-review',
        state: '有待审核退款',
      },
    ],
  };
  const parse = (value) => parseProposal(JSON.stringify(value), project);
  const proposal = parse(draft);
  assert.equal(proposal.illustrations?.length, 2);
  assert.equal(proposal.illustrations?.[0]?.documentId, 'refund');
  assert.equal(
    proposal.illustrations?.[1]?.documentId,
    proposal.documents?.[1]?.id,
  );
  assert.notEqual(proposal.illustrations?.[1]?.documentId, 'refund');
  assert.equal(proposal.illustrations?.[1]?.placement, 'review');
  for (const body of [
    `\x60\x60\x60md\n\n${mark('form')}\n\n\x60\x60\x60`,
    `${mark('form')}\n\n${mark('form')}`,
    '## 缺少插图位置',
    `段落中的 ${mark('form')}`,
  ]) {
    assert.throws(
      () =>
        parse({
          ...draft,
          documents: [{ ...draft.documents[0], body }, draft.documents[1]],
        }),
      /配图/,
    );
  }
  assert.throws(() => parse({ ...draft, illustrations: [] }), /未绑定/);
  assert.throws(() => parse({ ...draft, documents: [] }), /目标文档/);
  assert.throws(
    () =>
      parse({
        ...draft,
        illustrations: [draft.illustrations[0], ...draft.illustrations],
      }),
    /唯一插图位置/,
  );
});

test('only adding or removing a captured figure does not mark prototype sync pending', async (t) => {
  const { write, project } = await launch(t);
  const path = '/api/projects/shop/documents/refund';
  async function save(body) {
    const original = (await project()).documents.find(
      (doc) => doc.id === 'refund',
    );
    assert.equal(
      (await write(path, { body, revision: original.revision }, 'PUT')).status,
      200,
    );
    return (await project()).documents.find((doc) => doc.id === 'refund');
  }
  const original = (await project()).documents.find(
    (doc) => doc.id === 'refund',
  );
  const picture =
    '![运营后台 · 原型截图](assets/capture-abcdef0123456789abcdef01.png)';
  const inline = original.body.replace('退款。', `退款${picture}。`);
  assert.notEqual(inline, original.body);
  for (const body of [`${original.body}\n\n${picture}\n`, inline]) {
    assert.notEqual((await save(body)).needsSync, true);
    assert.notEqual((await save(original.body)).needsSync, true);
  }
  const changed = `${original.body}\n调整退款资格：签收后八天内可申请。`;
  assert.equal((await save(changed + picture)).needsSync, true);
  assert.equal((await save(changed)).needsSync, true);
});

test('illustrated project commits recover attachments together with Markdown after interruption', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pm-workbench-illustration-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new Store(root);
  await store.init(true);
  const project = store.get('shop');
  const original = project.documents[0];
  const filename = 'preview-abcdef0123456789abcdef01.png';
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a//sAAAAASUVORK5CYII=',
    'base64',
  );
  const doc = withBody(
    original,
    `${original.body}\n\n![原型演示](assets/${filename})\n`,
  );
  const updated = {
    ...project,
    documents: [doc, ...project.documents.slice(1)],
  };
  await assert.rejects(
    store.save(project, [{ filename, bytes }]),
    /与正文不一致/,
  );
  await assert.rejects(store.asset('shop', filename));
  const writeAsset = store.asset.bind(store);
  store.asset = async (...args) => {
    await writeAsset(...args);
    throw new Error('interrupted after asset write');
  };
  await assert.rejects(
    store.save(updated, [{ filename, bytes }]),
    /interrupted/,
  );
  assert.equal(store.get('shop').documents[0].body, original.body);
  const recovery = new Store(root);
  await recovery.init(false);
  assert.equal(recovery.get('shop').documents[0].body, doc.body);
  assert.deepEqual(await recovery.asset('shop', filename), bytes);
  await assert.rejects(readFile(recovery.journal), { code: 'ENOENT' });
});

test('conversation deletion removes local chat state without changing documents or prototype', async (t) => {
  const { write, project, root } = await launch(t);
  const before = await project();
  const target = before.conversations[0];
  assert.ok(target);
  const response = await write(
    `/api/projects/shop/conversations/${target.id}`,
    undefined,
    'DELETE',
  );
  assert.equal(response.status, 200);
  const after = await project();
  assert.equal(
    after.conversations.some((item) => item.id === target.id),
    false,
  );
  assert.deepEqual(after.documents, before.documents);
  assert.deepEqual(after.prototype, before.prototype);
  const reloaded = new Store(root);
  await reloaded.init(false);
  assert.equal(
    reloaded.get('shop').conversations.some((item) => item.id === target.id),
    false,
  );
});

test('document deletion checks its revision, removes the Markdown and preserves conversations', async (t) => {
  const { write, settle, root } = await launch(t);
  const chat = '/api/projects/shop/conversations/shop-initial/messages';
  assert.equal(
    (await write(chat, { text: '帮我找订单退款 · 一期和退款一期业务决策' }))
      .status,
    200,
  );
  const previous = await settle('shop-initial');
  const document = previous.documents.find((doc) => doc.id === 'refund');
  const originalLinks = previous.conversations[0].messages.at(-1).links;
  assert.ok(originalLinks.some((link) => link.documentId === 'refund'));
  assert.ok(originalLinks.some((link) => link.documentId !== 'refund'));
  const path = '/api/projects/shop/documents/refund';
  const store = new Store(root);
  const markdown = join(
    store.dataRoot,
    'projects',
    'shop',
    'docs',
    'refund.md',
  );
  assert.equal(
    (await write(path, { revision: 'stale' }, 'DELETE')).status,
    409,
  );
  assert.equal(await readFile(markdown, 'utf8'), document.body);
  const deleted = await write(path, { revision: document.revision }, 'DELETE');
  assert.equal(deleted.status, 200);
  const updated = (await deleted.json()).projects.find((p) => p.id === 'shop');
  assert.equal(
    updated.documents.some((doc) => doc.id === 'refund'),
    false,
  );
  assert.equal(
    updated.conversations.some((chat) => chat.documentId === 'refund'),
    false,
  );
  assert.deepEqual(
    updated.conversations.map((chat) => chat.messages.map((msg) => msg.text)),
    previous.conversations.map((chat) => chat.messages.map((msg) => msg.text)),
  );
  assert.deepEqual(
    updated.conversations[0].messages.at(-1).links,
    originalLinks.filter((link) => link.documentId !== 'refund'),
  );
  await assert.rejects(readFile(markdown), { code: 'ENOENT' });
  await store.init(false);
  assert.deepEqual(store.get('shop').documents, updated.documents);
  assert.equal(
    (await write(path, { revision: document.revision }, 'DELETE')).status,
    404,
  );
});

test('document deletion does not traverse a symlinked document directory', async (t) => {
  const { write, project, root } = await launch(t);
  const document = (await project()).documents.find(
    (doc) => doc.id === 'refund',
  );
  const store = new Store(root);
  const docs = join(store.dataRoot, 'projects', 'shop', 'docs');
  const outside = join(root, 'outside');
  await rename(docs, outside);
  await symlink(outside, docs, 'dir');
  assert.notEqual(
    (
      await write(
        '/api/projects/shop/documents/refund',
        { revision: document.revision },
        'DELETE',
      )
    ).status,
    200,
  );
  assert.equal(
    await readFile(join(outside, 'refund.md'), 'utf8'),
    document.body,
  );
  await assert.rejects(readFile(store.journal), { code: 'ENOENT' });
});

test('document saves refuse a symlinked project directory', async (t) => {
  const { write, project, root } = await launch(t);
  const current = await project();
  const document = current.documents.find((doc) => doc.id === 'refund');
  const store = new Store(root);
  const projectDirectory = join(store.dataRoot, 'projects', 'shop');
  const outside = join(root, 'outside-project');
  await rename(projectDirectory, outside);
  await symlink(outside, projectDirectory, 'dir');

  const response = await write(
    '/api/projects/shop/documents/refund',
    {
      revision: document.revision,
      body: `${document.body}\n外部路径不得写入。`,
    },
    'PUT',
  );

  assert.notEqual(response.status, 200);
  assert.equal(
    await readFile(join(outside, 'docs', 'refund.md'), 'utf8'),
    document.body,
  );
});

test('project deletion refuses a pending task and removes local project data', async (t) => {
  const { get, write, root, settle } = await launch(t);
  const path = '/api/projects/shop';
  const message = await write(`${path}/conversations/shop-initial/messages`, {
    text: '模拟失败演示',
  });
  assert.equal(message.status, 200);
  assert.equal((await write(path, {}, 'DELETE')).status, 409);
  await settle('shop-initial');
  const store = new Store(root);
  await store.asset('shop', 'test.png', Buffer.from('test attachment'));
  const deleted = await get(path, {
    method: 'DELETE',
    headers: { Origin: new URL(message.url).origin },
  });
  assert.equal(deleted.status, 200);
  const { projects } = await deleted.json();
  assert.equal(
    projects.some((p) => p.id === 'shop'),
    false,
  );
  assert.ok(projects.length > 0);
  await assert.rejects(store.asset('shop', 'test.png'), { code: 'ENOENT' });
  assert.equal(
    Object.hasOwn(JSON.parse(await readFile(store.deviceFile, 'utf8')), 'shop'),
    false,
  );
  await store.init(true);
  assert.equal(
    store.projects.some((p) => p.id === 'shop'),
    false,
  );
});

test('deletions can replay their journal after an interrupted write', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pm-workbench-delete-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new Store(root);
  await store.init(true);
  const project = store.get('shop');
  const documentId = 'refund';
  const markdown = join(
    store.dataRoot,
    'projects',
    'shop',
    'docs',
    `${documentId}.md`,
  );
  await writeFile(
    store.journal,
    JSON.stringify({
      operation: 'delete-document',
      documentId,
      project: {
        ...project,
        documents: project.documents.filter((doc) => doc.id !== documentId),
      },
    }),
  );
  await store.init(true);
  await assert.rejects(readFile(markdown), { code: 'ENOENT' });
  assert.equal(
    store.get('shop').documents.some((doc) => doc.id === documentId),
    false,
  );
  await writeFile(
    store.journal,
    JSON.stringify({ operation: 'delete-project', projectId: 'shop' }),
  );
  await store.init(true);
  assert.equal(
    store.projects.some((p) => p.id === 'shop'),
    false,
  );
  await assert.rejects(readFile(store.journal), { code: 'ENOENT' });
});

test('renaming a document and its mirrored Markdown heading does not trigger prototype sync', async (t) => {
  const { write, project } = await launch(t);
  const before = await project();
  const doc = before.documents.find((item) => item.id === 'refund');
  const title = '退款需求（新版）';
  const body = doc.body.replace('# 订单退款 · 一期', `# ${title}`);
  const response = await write(
    '/api/projects/shop/documents/refund',
    { title, body, revision: doc.revision },
    'PUT',
  );
  assert.equal(response.status, 200);
  const after = await project();
  assert.equal(after.documents.find((item) => item.id === 'refund').body, body);
  assert.equal(after.conversations.length, before.conversations.length);
});

test('origin protections, stale revision rejection and independent Markdown/device storage', async (t) => {
  const { get, write, project } = await launch(t);
  assert.equal(
    (
      await write(
        '/api/projects',
        { name: 'blocked' },
        'POST',
        'https://foreign.test',
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await get('/api/workspace', {
        headers: { 'Sec-Fetch-Site': 'cross-site' },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await get('/preview/shop/mobile', {
        headers: { 'Sec-Fetch-Site': 'cross-site' },
      })
    ).status,
    403,
  );
  assert.equal(
    (await get('/preview/shop/mobile')).headers
      .get('Content-Security-Policy')
      .includes("connect-src 'none'"),
    true,
  );
  const doc = (await project()).documents.find((d) => d.id === 'refund');
  const path = '/api/projects/shop/documents/refund';
  assert.equal(
    (
      await write(
        path,
        { body: doc.body, revision: doc.revision, status: '待评审' },
        'PUT',
      )
    ).status,
    200,
  );
  assert.equal(
    (await write(path, { body: 'stale', revision: doc.revision }, 'PUT'))
      .status,
    409,
  );
  const good = await write(`${path}/publication-preview`, {
    change: '调整已签收订单的退款资格',
  });
  assert.equal(good.status, 200);
  const preview = await good.json();
  assert.match(preview.body, /调整已签收订单的退款资格/);
  assert.equal(preview.revision.length, 64);
  const different = await write(`${path}/publication-preview`, {
    change: '补充退款异常场景',
  });
  assert.notEqual((await different.json()).revision, preview.revision);
});

test('failed AI changes retain both outputs; document saves never create sync conversations', async (t) => {
  const { write, project, settle } = await launch(t);
  const initial = await project(),
    original = initial.documents.find((d) => d.id === 'refund');
  const message = '/api/projects/shop/conversations/shop-initial/messages';
  assert.equal((await write(message, { text: '模拟失败演示' })).status, 200);
  const failed = await settle('shop-initial');
  const conversationsBeforeSave = failed.conversations.length;
  assert.equal(failed.prototype.revision, initial.prototype.revision);
  assert.equal(
    failed.documents.find((d) => d.id === 'refund').body,
    original.body,
  );
  const text = `${original.body}\n退款资格变动：变更需要另行讨论。`;
  const docPath = '/api/projects/shop/documents/refund';
  assert.equal(
    (await write(docPath, { body: text, revision: original.revision }, 'PUT'))
      .status,
    200,
  );
  const after = await project();
  assert.equal(after.conversations.length, conversationsBeforeSave);
  assert.equal(after.prototype.revision, initial.prototype.revision);
  const current = after.documents.find((d) => d.id === 'refund');
  assert.equal(current.body, text);
  assert.equal(current.needsSync, true);
  const preview = await (
    await write(`${docPath}/publication-preview`, {})
  ).json();
  assert.match(preview.blocked, /尚未同步/);
});

test('workbench persists Markdown and prototype separately from local chat state', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pm-workbench-store-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new Store(root);
  await store.init(false);
  const demo = demoProjects()[0];
  await store.save(demo);
  const metadata = await readFile(
    join(store.dataRoot, 'projects', 'shop', 'project.json'),
    'utf8',
  );
  assert.doesNotMatch(metadata, /shop-opening|退款流程改版|# 订单退款/);
  assert.match(
    await readFile(
      join(store.dataRoot, 'projects', 'shop', 'docs', 'refund.md'),
      'utf8',
    ),
    /退款条件/,
  );
  const next = new Store(root);
  await next.init(false);
  assert.equal(next.get('shop').conversations[0].id, 'shop-initial');
});

test('static HTML prototypes are exposed only through their project route', async (t) => {
  const { get, snapshot } = await launch(
    t,
    { PM_WORKBENCH_DEMO: '0' },
    async (root) => {
      const store = new Store(root);
      await store.init(false);
      await store.save({
        id: 'html-demo',
        name: 'HTML 原型项目',
        description: '',
        categories: ['需求文档'],
        documents: [],
        conversations: [],
        prototype: { revision: 'empty', surfaces: [] },
        htmlPrototype: {
          width: 375,
          height: 812,
          label: 'HTML Demo',
          revision: 'html-v1',
        },
        history: [],
      });
      await writeFile(
        join(root, 'workspace', 'projects', 'html-demo', 'prototype.html'),
        '<!doctype html><html><body>html-prototype-marker</body></html>',
      );
    },
  );
  const project = (await snapshot()).projects.find(
    (item) => item.id === 'html-demo',
  );
  assert.deepEqual(project.htmlPrototype, {
    width: 375,
    height: 812,
    label: 'HTML Demo',
    revision: 'html-v1',
  });
  const response = await get('/api/projects/html-demo/prototype');
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get('content-security-policy') ?? '',
    /connect-src 'none'/,
  );
  assert.match(await response.text(), /html-prototype-marker/);
  assert.equal(
    (await get('/api/projects/html-demo/prototype?surface=admin')).status,
    404,
  );
  assert.equal((await get('/api/projects/missing/prototype')).status, 404);
});

test('static HTML prototype surfaces use declared, isolated project files', async (t) => {
  const surfaces = [
    {
      id: 'admin',
      width: 1280,
      height: 800,
      label: '后台',
      revision: 'admin-v1',
    },
    {
      id: 'not-ready',
      width: 1280,
      height: 800,
      label: '待提供',
      revision: 'v1',
    },
    {
      id: 'symlink',
      width: 1280,
      height: 800,
      label: '符号链接',
      revision: 'v1',
    },
    {
      id: 'hardlink',
      width: 1280,
      height: 800,
      label: '硬链接',
      revision: 'v1',
    },
    {
      id: 'too-large',
      width: 1280,
      height: 800,
      label: '过大文件',
      revision: 'v1',
    },
  ];
  const { get, snapshot } = await launch(
    t,
    { PM_WORKBENCH_DEMO: '0' },
    async (root) => {
      const store = new Store(root);
      await store.init(false);
      const project = {
        id: 'multi-html',
        name: '多端项目',
        description: '',
        documents: [],
        conversations: [],
        prototype: { revision: 'empty', surfaces: [] },
        history: [],
      };
      await store.save({
        ...project,
        htmlPrototype: {
          width: 1440,
          height: 900,
          label: '前台',
          revision: 'front-v1',
          surfaces,
        },
      });
      await store.save({ ...project, id: 'without-metadata' });
      const dir = join(root, 'workspace', 'projects', 'multi-html');
      const privateFixture = join(root, 'outside-fixture.html');
      await writeFile(privateFixture, 'not for preview');
      await writeFile(join(dir, 'prototype.html'), 'front-preview');
      await writeFile(join(dir, 'prototype-admin.html'), 'admin-preview');
      await writeFile(join(dir, 'prototype-unlisted.html'), 'unlisted-html');
      await writeFile(join(dir, 'prototype-too-large.html'), '');
      await truncate(
        join(dir, 'prototype-too-large.html'),
        12 * 1024 * 1024 + 1,
      );
      await symlink(privateFixture, join(dir, 'prototype-symlink.html'));
      await link(privateFixture, join(dir, 'prototype-hardlink.html'));
      await writeFile(
        join(
          root,
          'workspace',
          'projects',
          'without-metadata',
          'prototype.html',
        ),
        'not declared',
      );
    },
  );
  const project = (await snapshot()).projects.find(
    (p) => p.id === 'multi-html',
  );
  assert.deepEqual(project.htmlPrototype.surfaces, surfaces);
  const endpoint = '/api/projects/multi-html/prototype';
  const front = await get(endpoint);
  const admin = await get(`${endpoint}?surface=admin&v=admin-v1`);
  assert.equal(front.status, 200);
  assert.equal(admin.status, 200);
  assert.equal(await front.text(), 'front-preview');
  assert.equal(await admin.text(), 'admin-preview');
  const policy = admin.headers.get('content-security-policy') ?? '';
  assert.equal(policy, front.headers.get('content-security-policy'));
  assert.match(policy, /(?:^|; )sandbox allow-scripts(?:;|$)/);
  assert.match(policy, /connect-src 'none'/);
  assert.match(policy, /frame-ancestors 'self'/);
  for (const surface of [
    '',
    'admin&surface=not-ready',
    '..%2Foutside-fixture',
    'unlisted',
    'not-ready',
    'symlink',
    'hardlink',
    'too-large',
  ]) {
    const response = await get(`${endpoint}?surface=${surface}`);
    assert.equal(response.status, 404, `unexpected surface: ${surface}`);
    assert.deepEqual(await response.json(), { error: '没有高保真原型' });
  }
  assert.equal(
    (await get('/api/projects/without-metadata/prototype')).status,
    404,
  );
  assert.equal(
    (
      await get(`${endpoint}?surface=admin`, {
        headers: { 'Sec-Fetch-Site': 'cross-site' },
      })
    ).status,
    403,
  );
});

test('static HTML prototype surface metadata rejects duplicate IDs and invalid frames', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pm-workbench-surfaces-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new Store(root);
  await store.init(false);
  const frame = { width: 800, height: 600, label: '后台', revision: 'v1' };
  const surface = { ...frame, id: 'admin' };
  for (const surfaces of [
    [surface, surface],
    [{ ...surface, id: '../admin' }],
    [{ ...surface, width: 0 }],
    [{ ...surface, label: ' ' }],
    [{ ...surface, revision: 'v1/invalid' }],
    Array.from({ length: 9 }, (_, i) => ({ ...surface, id: `p-${i}` })),
    null,
  ]) {
    await assert.rejects(
      () =>
        store.save({
          id: 'invalid',
          name: '无效项目',
          description: '',
          documents: [],
          conversations: [],
          prototype: { revision: 'empty', surfaces: [] },
          htmlPrototype: { ...frame, surfaces },
          history: [],
        }),
      /HTML 原型端|无效|缺失|过长/,
    );
  }
  assert.deepEqual(store.projects, []);
});
