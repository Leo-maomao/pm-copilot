import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  link,
  mkdir,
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
    PM_WORKBENCH_AI_MODEL: 'fixture-alpha',
    PM_WORKBENCH_AI_MODELS: 'fixture-beta,fixture-alpha',
    PM_WORKBENCH_AI_BASE_URL: 'https://example.invalid/v1',
    PM_WORKBENCH_AI_API_KEY: 'synthetic-only',
  });
  const workspace = await snapshot();
  assert.equal(workspace.models.default, 'fixture-alpha');
  assert.deepEqual(
    workspace.models.available.map((model) => model.id),
    ['fixture-alpha', 'fixture-beta'],
  );
  // Unknown ids fall back to generic metadata; the real catalog is a
  // per-machine file outside the repository.
  assert.deepEqual(
    workspace.models.available[0].efforts.map((effort) => effort.id),
    ['low', 'medium', 'high'],
  );
  assert.equal(workspace.models.available[0].defaultEffort, 'medium');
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
  for (const effort of ['unconfigured', '', 42, null]) {
    const result = await write(
      '/api/projects/shop/conversations/shop-initial/messages',
      {
        text: '推理强度校验测试',
        model: 'fixture-alpha',
        effort,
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

test('document categories can be renamed and deleted with their documents', async (t) => {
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
  const cascaded = await write(
    '/api/projects/shop/categories',
    { name: '项目总览', cascade: true },
    'DELETE',
  );
  assert.equal(cascaded.status, 200);
  const afterCascade = await project();
  assert.ok(!afterCascade.categories.includes('项目总览'));
  assert.ok(!afterCascade.documents.some((doc) => doc.id === 'shop-overview'));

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

test('document saves accept captured figures and plain text without extra sync state', async (t) => {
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
    const saved = await save(body);
    assert.equal(saved.needsSync, undefined);
    assert.equal(saved.body, body);
  }
  const changed = `${original.body}\n调整退款资格：签收后八天内可申请。`;
  assert.equal((await save(changed)).body, changed);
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

test('question proposals validate structured choices and preserve legacy questions', () => {
  const project = demoProjects()[0];
  const question = {
    prompt: '首版是否包含退款审核？',
    options: ['包含退款审核', '首版暂缓退款审核'],
  };
  const parse = (value) => parseProposal(JSON.stringify(value), project);
  assert.deepEqual(
    parse({ reply: '请判断首版范围。', question }).question,
    question,
  );
  assert.equal(parse({ reply: '请补充范围。', question: true }).question, true);
  assert.equal(
    parse({ reply: '已完成。', question: false }).question,
    undefined,
  );
  assert.deepEqual(
    parse({
      reply: '请补充。',
      question: { prompt: '具体调整什么？', options: [] },
    }).question.options,
    [],
  );
  // Question turns cannot smuggle work-product changes through the parser.
  const pending = parse({
    reply: '请判断。',
    question,
    documents: [{ invalid: true }],
    prototype: { invalid: true },
    baseline: true,
  });
  assert.equal(pending.documents, undefined);
  assert.equal(pending.prototype, undefined);
  assert.equal(pending.baseline, undefined);
  for (const invalid of [
    null,
    '确认',
    { prompt: '', options: [] },
    { prompt: '选择', options: ['A', ' A '] },
    { prompt: '选择', options: [42] },
    { prompt: '选择', options: [''] },
    { prompt: '选择', options: Array.from({ length: 7 }, (_, i) => String(i)) },
  ]) {
    assert.throws(() => parse({ reply: '请判断。', question: invalid }));
  }
});

test('question answers persist choices, reject stale or duplicate submissions, and accept legacy replies', async (t) => {
  const { write, project, settle, root } = await launch(t);
  const path = '/api/projects/shop/conversations/shop-initial/messages';
  assert.equal((await write(path, { text: '还原订单现状' })).status, 200);
  const waiting = (await settle('shop-initial')).conversations.find(
    (c) => c.id === 'shop-initial',
  );
  assert.equal(waiting.status, 'waiting');
  const question = waiting.messages.at(-1);
  assert.equal(question.question.options.length, 2);
  const reload = new Store(root);
  await reload.init(false);
  assert.deepEqual(
    reload
      .get('shop')
      .conversations.find((c) => c.id === waiting.id)
      .messages.at(-1),
    question,
  );
  for (const payload of [
    {
      text: '伪造回答',
      answer: { messageId: question.id, option: '不存在的选项' },
    },
    {
      text: '不匹配的回答',
      answer: { messageId: question.id, option: question.question.options[0] },
    },
  ])
    assert.equal((await write(path, payload)).status, 400);
  assert.equal(
    (
      await write(path, {
        text: '回答',
        answer: { messageId: 'stale-question' },
      })
    ).status,
    409,
  );
  assert.deepEqual(
    (await project()).conversations.find((c) => c.id === waiting.id),
    waiting,
  );
  const answer = {
    text: question.question.options[0],
    answer: { messageId: question.id, option: question.question.options[0] },
  };
  const results = await Promise.all([write(path, answer), write(path, answer)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  await settle(waiting.id);
  await reload.reload();
  const saved = reload
    .get('shop')
    .conversations.find((c) => c.id === waiting.id);
  assert.equal(
    saved.messages.filter((m) => m.answerTo === question.id).length,
    1,
  );
  assert.equal(
    saved.messages.find((m) => m.answerTo === question.id).text,
    answer.text,
  );
  assert.equal((await write(path, { text: '还原订单现状' })).status, 200);
  const next = (await settle(waiting.id)).conversations
    .find((c) => c.id === waiting.id)
    .messages.at(-1);
  assert.equal(
    (
      await write(path, {
        text: '需要调整订单现状，我来补充具体差异。',
        answer: { messageId: next.id },
      })
    ).status,
    200,
  );
  const adjusted = (await settle(waiting.id)).conversations.find(
    (c) => c.id === waiting.id,
  );
  assert.equal(adjusted.status, 'waiting');
  assert.deepEqual(adjusted.messages.at(-1).question, {
    prompt: '哪些地方需要调整？',
    options: [],
  });
  // Seed an existing boolean waiting message with no question metadata.
  const legacy = await launch(t, {}, async (legacyRoot) => {
    const store = new Store(legacyRoot);
    await store.init(true);
    const p = store.get('shop');
    const c = p.conversations[0];
    await store.saveDevice({
      ...p,
      conversations: [
        {
          ...c,
          status: 'waiting',
          messages: [
            {
              id: 'legacy-question',
              role: 'assistant',
              text: '需要补充什么？',
              at: new Date().toISOString(),
            },
          ],
        },
      ],
    });
  });
  assert.equal(
    (
      await legacy.write(path, {
        text: '补充说明',
        answer: { messageId: 'legacy-question' },
      })
    ).status,
    200,
  );
  await legacy.settle(waiting.id);
});

test('legacy choice content exposes only an explicit single numbered decision list', async () => {
  const { questionContent } = await import('@pm-copilot/workbench-domain');
  const text =
    '已有材料可供参考。\n\n接下来你想做哪一类？我按你的选择推进：\n\n1. 梳理全貌：还原整体流程。\n2. 处理待确认项：逐条判断。\n3. 修改具体交互：提供页面和场景。\n4. 出完整正式需求：整理文档。\n5. 新产品或新功能探索：先确认目标。\n\n如果选择 3 或 4，请补充页面。';
  const result = questionContent({ text });
  assert.equal(result.question.options.length, 5);
  assert.equal(result.question.options[0], '梳理全貌：还原整体流程。');
  assert.ok(result.text.includes('如果选择 3 或 4'));
  assert.ok(!result.text.includes('1. 梳理'));
  for (const body of [
    '操作流程\n\n1. 打开订单\n2. 提交退款',
    '请选择方向\n\n1. A\n3. B',
    '请选择方向\n\n1. A\n2. B\n3. C\n4. D\n5. E\n6. F\n7. G',
    '请选择方向\n\n1. A\n2. B\n\n请选择范围\n\n1. C\n2. D',
    '```\n请选择方向\n\n1. A\n2. B\n```',
  ])
    assert.deepEqual(questionContent({ text: body }), { text: body });
  const question = { prompt: '明确的问题', options: [] };
  assert.deepEqual(questionContent({ text, question }), { text, question });
});

test('legacy numbered choices accept exact clicks through the messages API', async (t) => {
  const { write, project, settle } = await launch(t, {}, async (root) => {
    const store = new Store(root);
    await store.init(true);
    const p = store.get('shop');
    const c = p.conversations[0];
    await store.saveDevice({
      ...p,
      conversations: [
        {
          ...c,
          status: 'waiting',
          messages: [
            {
              id: 'numbered-question',
              role: 'assistant',
              at: new Date().toISOString(),
              text: '接下来你想做哪一类？\n\n1. 梳理全貌：查看订单流程。\n2. 处理待确认项：确认现状。',
            },
          ],
        },
      ],
    });
  });
  const path = '/api/projects/shop/conversations/shop-initial/messages';
  assert.equal(
    (
      await write(path, {
        text: '伪造选项',
        answer: { messageId: 'numbered-question', option: '伪造选项' },
      })
    ).status,
    400,
  );
  const option = '梳理全貌：查看订单流程。';
  assert.equal(
    (
      await write(path, {
        text: option,
        answer: { messageId: 'numbered-question', option },
      })
    ).status,
    200,
  );
  await settle('shop-initial');
  assert.equal(
    (await project()).conversations[0].messages.find(
      (m) => m.answerTo === 'numbered-question',
    ).text,
    option,
  );
});

async function lanAddress(port) {
  const { networkInterfaces } = await import('node:os');
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (
        address.family === 'IPv4' &&
        !address.internal &&
        !address.address.startsWith('169.254.') &&
        !address.address.startsWith('198.18.') &&
        !address.address.startsWith('198.19.')
      ) {
        return `http://${address.address}:${port}`;
      }
    }
  }
  return undefined;
}

test('LAN readers get a trimmed read-only workspace and cannot write', async (t) => {
  const { get, origin, root } = await launch(t);
  const port = new URL(origin).port;
  const lan = await lanAddress(port);
  if (!lan) {
    t.skip('no LAN address on this machine');
    return;
  }
  const lanGet = (path, options) => fetch(lan + path, options);
  const lanWrite = (path, body, method = 'POST') =>
    lanGet(path, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: lan },
      body: JSON.stringify(body),
    });
  const shared = await (await lanGet('/api/workspace')).json();
  assert.equal(shared.readOnly, true);
  assert.ok(shared.version);
  assert.ok(shared.lanOrigins.includes(lan));
  assert.ok(shared.projects.length > 0);
  const text = JSON.stringify(shared);
  assert.ok(!text.includes('shop-initial'));
  assert.ok(!text.includes('connections'));
  assert.ok(!text.includes('models'));
  assert.ok(!text.includes('conversations') || !text.includes('shop-initial'));
  assert.ok(!text.includes(root));
  for (const project of shared.projects) {
    assert.equal(project.cRepository, undefined);
    assert.equal(project.repository, undefined);
    assert.equal(project.links, undefined);
    assert.equal(project.history.length, 0);
    assert.deepEqual(project.conversations, []);
  }
  const doc = shared.projects[0].documents[0];
  assert.ok(doc.body.length > 0);

  // Writes are refused on every shape, not only the obvious endpoints.
  for (const [path, method, body] of [
    ['/api/projects', 'POST', { name: 'x' }],
    ['/api/projects/shop', 'PUT', { name: 'x' }],
    ['/api/projects/shop', 'DELETE', undefined],
    [
      `/api/projects/shop/documents/refund`,
      'PUT',
      { body: 'x', revision: 'x' },
    ],
    ['/api/sync', 'POST', {}],
    ['/api/projects/shop/conversations', 'POST', {}],
  ]) {
    const result = await lanWrite(path, body, method);
    assert.equal(result.status, 403, `${method} ${path}`);
  }

  // Reads the reader needs still work over the LAN.
  assert.equal((await lanGet('/api/assets/shop/x.png')).status, 404);
  const prototype = await lanGet('/api/projects/shop/prototype');
  assert.ok([200, 404].includes(prototype.status));
  const preview = await lanGet('/preview/shop/mobile');
  assert.equal(preview.status, 200);

  // Spoofing the Host header (fetch refuses to set it) does not grant writes
  // because the decision follows the socket address, and foreign Hosts are
  // rejected outright (DNS rebinding).
  const { request: httpRequest } = await import('node:http');
  const raw = (options, body) =>
    new Promise((resolve, reject) => {
      const req = httpRequest(options, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      });
      req.on('error', reject);
      if (body) req.write(body);
      req.end();
    });
  const lanHost = new URL(lan).hostname;
  const spoofed = await raw(
    {
      host: lanHost,
      port,
      path: '/api/projects',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: `http://127.0.0.1:${port}`,
        Host: `127.0.0.1:${port}`,
        'X-Forwarded-For': '127.0.0.1',
      },
    },
    JSON.stringify({ name: 'x' }),
  );
  assert.equal(spoofed, 403);
  const foreignHost = await raw({
    host: lanHost,
    port,
    path: '/api/workspace',
    headers: { Host: 'evil.example' },
  });
  assert.equal(foreignHost, 403);

  // The host keeps full access from loopback.
  const own = await (await get('/api/workspace')).json();
  assert.equal(own.readOnly, undefined);
  assert.ok(own.connections);
});

test('directory, single document, version and deep links serve readers and skill clients', async (t) => {
  const { get, write, project } = await launch(t);
  const directory = await (await get('/api/workspace?bodies=0')).json();
  const first = directory.projects.find((p) => p.id === 'shop');
  const summary = first.documents.find((d) => d.id === 'refund');
  assert.ok(summary);
  assert.equal(summary.body, undefined);
  assert.equal(summary.title.length > 0, true);
  const single = await (
    await get('/api/projects/shop/documents/refund')
  ).json();
  assert.equal(single.project.name, first.name);
  assert.equal(single.document.id, 'refund');
  assert.ok(single.document.body.length > 0);
  assert.equal(single.link, '/r/shop/refund');
  assert.equal((await get('/api/projects/shop/documents/missing')).status, 404);

  const version = await (await get('/api/version')).json();
  const doc = (await project()).documents.find((d) => d.id === 'refund');
  await write(
    '/api/projects/shop/documents/refund',
    { body: `${doc.body}\n版本变化`, revision: doc.revision },
    'PUT',
  );
  const next = await (await get('/api/version')).json();
  assert.notEqual(next.version, version.version);

  const shell = await get('/r/shop/refund');
  assert.equal(shell.status, 200);
  assert.match(await shell.text(), /<div id="root">/);
  assert.equal((await get('/assets/missing.js')).status, 404);
});

test('skill package downloads a zip with the LAN address', async (t) => {
  const { get } = await launch(t);
  const info = await (await get('/api/skill')).json();
  assert.match(info.url, /\/api\/skill\.zip$/);
  const response = await get('/api/skill.zip');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/zip');
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.subarray(0, 2).toString('latin1'), 'PK');
  const { inflateRawSync } = await import('node:zlib');
  const names = [];
  const contents = [];
  for (let at = 0; at + 30 <= bytes.length; ) {
    if (bytes.readUInt32LE(at) !== 0x04034b50) break;
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const extra = bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8');
    const start = at + 30 + nameLength + extra;
    names.push(name);
    contents.push(
      inflateRawSync(bytes.subarray(start, start + size)).toString('utf8'),
    );
    at = start + size;
  }
  assert.ok(names.includes('pm-copilot-requirements/SKILL.md'));
  assert.ok(names.includes('pm-copilot-requirements/README.md'));
  const skill = contents.find((item) =>
    item.includes('name: pm-copilot-requirements'),
  );
  assert.ok(skill);
  assert.match(skill, /\/api\/workspace\?bodies=0/);
  assert.match(skill, /\/api\/projects\/<项目ID>\/documents\/<文档ID>/);
  assert.match(skill, /\/api\/assets\/<项目ID>\/<文件名>/);
  assert.match(skill, /\/r\/<项目ID>\/<文档ID>/);
  assert.match(skill, /\/preview\/<项目ID>\/<端ID>/);
});

test('legacy publication fields are dropped from stored project files on startup', async (t) => {
  const { snapshot } = await launch(t, {}, async (root) => {
    const dir = join(root, 'workspace', 'projects', 'legacy');
    await mkdir(join(dir, 'docs'), { recursive: true });
    await writeFile(
      join(dir, 'project.json'),
      JSON.stringify({
        id: 'legacy',
        name: '旧项目',
        description: '',
        index: { id: 'doxcnIndex', url: 'https://docs.example.invalid/doc/index' },
        prototype: { revision: 'empty', surfaces: [] },
        history: [],
        documents: [
          {
            id: 'old',
            title: '旧需求',
            category: '需求文档',
            status: '需求中',
            priority: '普通',
            source: {
              url: 'https://docs.example.invalid/doc/a',
              documentId: 'doxcnA',
              owned: true,
            },
            publication: {
              url: 'https://docs.example.invalid/doc/a',
              documentId: 'doxcnA',
              indexed: true,
              at: '2026-12-01T00:00:00.000Z',
            },
            needsSync: true,
          },
        ],
      }),
    );
    await writeFile(join(dir, 'docs', 'old.md'), '# 旧需求\n\n正文保留。\n');
  });
  const workspace = await snapshot();
  const legacy = workspace.projects.find((p) => p.id === 'legacy');
  assert.ok(legacy);
  assert.equal(legacy.index, undefined);
  const old = legacy.documents.find((d) => d.id === 'old');
  assert.equal(old.source, undefined);
  assert.equal(old.publication, undefined);
  assert.equal(old.needsSync, undefined);
  assert.match(old.body, /正文保留/);
});

test('messages accept several reference images and reject malformed ones', async (t) => {
  const { write, project, settle } = await launch(t);
  const image = `data:image/png;base64,${Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03,
  ]).toString('base64')}`;
  const path = '/api/projects/shop/conversations/shop-initial/messages';
  const accepted = await write(path, {
    text: '两张参考图',
    images: [image, image],
  });
  assert.equal(accepted.status, 200);
  const chat = (await project()).conversations.find(
    (item) => item.id === 'shop-initial',
  );
  assert.equal(chat.status, 'running');
  await settle('shop-initial');
  // How many images a model takes is the provider's call; only the request
  // budget bounds the list, so a dozen small images are accepted.
  const many = await write(path, {
    text: '多张图',
    images: Array.from({ length: 12 }, () => image),
  });
  assert.equal(many.status, 200);
  await settle('shop-initial');
  const bad = await write(path, {
    text: '坏图',
    images: ['data:image/png;base64,AAAA'],
  });
  assert.equal(bad.status, 400);
});
