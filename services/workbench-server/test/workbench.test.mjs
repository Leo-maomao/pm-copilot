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
import { makeDoc, Store, withBody } from '../dist/data.js';
import { demoProjects } from '../dist/samples.js';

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
  return { get, write, snapshot, project, origin, root };
}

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

test('removed conversation, model and runtime endpoints are unavailable', async (t) => {
  const { get, write } = await launch(t);
  for (const [path, body, method] of [
    ['/api/projects/shop/conversations', { title: '新会话' }, 'POST'],
    [
      '/api/projects/shop/conversations/shop-initial/messages',
      { text: '继续' },
      'POST',
    ],
    ['/api/projects/shop/conversations/shop-initial', { title: '改名' }, 'PUT'],
    ['/api/projects/shop/conversations/shop-initial/stop', {}, 'POST'],
    ['/api/projects/shop/conversations/shop-initial', undefined, 'DELETE'],
    ['/api/models', undefined, 'GET'],
    ['/api/runtime', undefined, 'GET'],
  ]) {
    const response =
      method === 'GET' ? await get(path) : await write(path, body, method);
    assert.equal(response.status, 404, `${method} ${path}`);
  }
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

test('documents expose Markdown modification time without persisting it', async (t) => {
  const { get, project, root } = await launch(t);
  const document = (await project()).documents.find(
    (doc) => doc.id === 'refund',
  );
  assert.match(document.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
  const saved = await get('/api/workspace');
  const listed = (await saved.json()).projects
    .find((p) => p.id === 'shop')
    .documents.find((doc) => doc.id === 'refund');
  assert.equal(listed.updatedAt, document.updatedAt);
  const stored = JSON.parse(
    await readFile(
      join(root, 'workspace', 'projects', 'shop', 'project.json'),
      'utf8',
    ),
  );
  assert.equal(
    stored.documents.some((doc) => 'updatedAt' in doc),
    false,
  );
});

test('document deletion checks its revision and removes the Markdown', async (t) => {
  const { write, project, root } = await launch(t);
  const previous = await project();
  const document = previous.documents.find((doc) => doc.id === 'refund');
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

test('project deletion removes local project data', async (t) => {
  const { get, origin, root } = await launch(t);
  const path = '/api/projects/shop';
  const store = new Store(root);
  await store.asset('shop', 'test.png', Buffer.from('test attachment'));
  const deleted = await get(path, {
    method: 'DELETE',
    headers: { Origin: origin },
  });
  assert.equal(deleted.status, 200);
  const { projects } = await deleted.json();
  assert.equal(
    projects.some((p) => p.id === 'shop'),
    false,
  );
  assert.ok(projects.length > 0);
  await assert.rejects(store.asset('shop', 'test.png'), { code: 'ENOENT' });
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

test('workbench persists Markdown and prototype separately', async (t) => {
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
  assert.equal(next.get('shop').documents[0].id, 'refund');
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
  assert.ok(!text.includes('conversations'));
  assert.ok(!text.includes(root));
  for (const project of shared.projects) {
    assert.equal(project.cRepository, undefined);
    assert.equal(project.repository, undefined);
    assert.equal(project.links, undefined);
    assert.equal(project.history.length, 0);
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
    ['/api/publish', 'POST', {}],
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
  assert.equal(single.link, '/canvas/r/shop/refund');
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

test('editors push updates to connected read-only readers without polling', async (t) => {
  const { get, write, project } = await launch(t);
  const controller = new AbortController();
  const events = await get('/api/events', { signal: controller.signal });
  assert.equal(events.status, 200);
  assert.match(events.headers.get('content-type') ?? '', /text\/event-stream/);
  const reader = events.body.getReader();
  const decoder = new TextDecoder();
  const nextFrame = async () => {
    let text = '';
    while (!text.includes('\n\n')) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    const line = text.split('\n\n')[0];
    return JSON.parse(line.replace(/^data: /, ''));
  };

  const initial = await nextFrame();
  assert.ok(initial.version);
  const doc = (await project()).documents.find((d) => d.id === 'refund');
  await write(
    '/api/projects/shop/documents/refund',
    { body: `${doc.body}\n推送更新`, revision: doc.revision },
    'PUT',
  );
  const pushed = await write('/api/publish', {});
  assert.equal(pushed.status, 200);
  const result = await pushed.json();
  assert.notEqual(result.version, initial.version);
  assert.equal(result.readers, 1);
  assert.equal((await nextFrame()).version, result.version);
  controller.abort();
});

test('one read-only page counts once even after reconnecting, and pushes always signal', async (t) => {
  const { get, write } = await launch(t);
  const open = async (page) => {
    const controller = new AbortController();
    const response = await get(`/api/events?page=${page}`, {
      signal: controller.signal,
    });
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const nextFrame = async () => {
      let text = '';
      while (!text.includes('\n\n')) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
      }
      return JSON.parse(text.split('\n\n')[0].replace(/^data: /, ''));
    };
    return { controller, nextFrame };
  };

  const first = await open('pagea');
  const initial = await first.nextFrame();
  // The same page reconnecting replaces its old stream instead of adding one.
  const second = await open('pagea');
  await second.nextFrame();
  const other = await open('pageb');
  await other.nextFrame();
  const pushed = await (await write('/api/publish', {})).json();
  assert.equal(pushed.readers, 2);
  assert.ok(pushed.push > (initial.push ?? 0));
  assert.equal((await second.nextFrame()).push, pushed.push);
  // Pushing again without editing still carries a newer sequence for the reader.
  const again = await (await write('/api/publish', {})).json();
  assert.ok(again.push > pushed.push);
  assert.equal((await second.nextFrame()).push, again.push);
  first.controller.abort();
  second.controller.abort();
  other.controller.abort();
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
  assert.match(skill, /\/canvas\/r\/<项目ID>\/<文档ID>/);
  assert.match(skill, /\/preview\/<项目ID>\/<端ID>/);
  assert.match(skill, /__workbenchRoute|window\.__workbenchRoute/);
  assert.match(skill, /### 界面对象 \/ 状态/);
  assert.match(skill, /## 主题/);
});

test('requirement routes bind a document to a structured prototype location and persist', async (t) => {
  const { write, project, root } = await launch(t);
  const path = '/api/projects/shop/documents/refund';
  const original = (await project()).documents.find(
    (doc) => doc.id === 'refund',
  );
  const response = await write(
    path,
    {
      body: original.body,
      revision: original.revision,
      prototypeRoute: {
        surfaceId: 'admin',
        pageId: 'refund-review',
        state: '有待审核退款',
      },
    },
    'PUT',
  );
  assert.equal(response.status, 200);
  const saved = (await project()).documents.find((doc) => doc.id === 'refund');
  assert.deepEqual(saved.prototypeRoute, {
    surfaceId: 'admin',
    pageId: 'refund-review',
    state: '有待审核退款',
  });
  assert.notEqual(saved.revision, original.revision);

  // The editor saves body edits without echoing the route; it must survive.
  const bodyOnly = await write(
    path,
    { body: saved.body, revision: saved.revision },
    'PUT',
  );
  assert.equal(bodyOnly.status, 200);
  const preserved = (await project()).documents.find(
    (doc) => doc.id === 'refund',
  );
  assert.deepEqual(preserved.prototypeRoute, saved.prototypeRoute);

  const invalid = await write(
    path,
    {
      body: original.body,
      revision: preserved.revision,
      prototypeRoute: { surfaceId: 'admin', pageId: 'missing-page' },
    },
    'PUT',
  );
  assert.equal(invalid.status, 400);
  const invalidState = await write(
    path,
    {
      body: original.body,
      revision: preserved.revision,
      prototypeRoute: {
        surfaceId: 'admin',
        pageId: 'refund-review',
        state: '不存在的状态',
      },
    },
    'PUT',
  );
  assert.equal(invalidState.status, 400);

  const cleared = await write(
    path,
    { body: original.body, revision: preserved.revision, prototypeRoute: null },
    'PUT',
  );
  assert.equal(cleared.status, 200);
  const afterClear = (await project()).documents.find(
    (doc) => doc.id === 'refund',
  );
  assert.equal(afterClear.prototypeRoute, undefined);
  assert.doesNotMatch(
    await readFile(
      join(root, 'workspace', 'projects', 'shop', 'project.json'),
      'utf8',
    ),
    /prototypeRoute/,
  );

  const stored = new Store(root);
  await stored.init(false);
  assert.equal(
    stored.get('shop').documents.find((doc) => doc.id === 'refund')
      .prototypeRoute,
    undefined,
  );
});

test('HTML prototype routes accept only internal paths and bridge the route into the sandbox', async (t) => {
  const { get, write, snapshot } = await launch(
    t,
    { PM_WORKBENCH_DEMO: '0' },
    async (root) => {
      const store = new Store(root);
      await store.init(false);
      await store.save({
        id: 'html-route',
        name: 'HTML 路由项目',
        description: '',
        categories: ['需求文档'],
        documents: [
          makeDoc('页面需求', '需求文档', '# 页面需求\n', 'page-doc'),
        ],
        prototype: { revision: 'empty', surfaces: [] },
        htmlPrototype: {
          width: 1280,
          height: 800,
          label: '前台',
          revision: 'html-route-v1',
          surfaces: [
            {
              id: 'admin',
              width: 1280,
              height: 800,
              label: '后台',
              revision: 'admin-v1',
            },
          ],
        },
        history: [],
      });
      const dir = join(root, 'workspace', 'projects', 'html-route');
      await writeFile(
        join(dir, 'prototype.html'),
        '<!doctype html><html><head><title>route</title></head><body>route</body></html>',
      );
      await writeFile(
        join(dir, 'prototype-admin.html'),
        '<!doctype html><html><head></head><body>admin</body></html>',
      );
    },
  );
  const path = '/api/projects/html-route/documents/page-doc';
  const save = async (prototypeRoute) => {
    const current = (await snapshot()).projects.find(
      (p) => p.id === 'html-route',
    ).documents[0];
    return write(
      path,
      { body: current.body, revision: current.revision, prototypeRoute },
      'PUT',
    );
  };
  const saved = await save({ surfaceId: 'admin', route: '/membership' });
  assert.equal(saved.status, 200);
  assert.deepEqual(
    (await saved.json()).projects.find((p) => p.id === 'html-route')
      .documents[0].prototypeRoute,
    { surfaceId: 'admin', route: '/membership' },
  );
  for (const route of [
    'https://evil.test/x',
    '//evil.test/x',
    'javascript:alert(1)',
    '/x\\ny',
  ]) {
    const response = await save({ route });
    assert.equal(response.status, 400, `${route}: ${await response.text()}`);
  }
  const prototype = await get(
    '/api/projects/html-route/prototype?surface=admin&route=%2Fmembership',
  );
  assert.equal(prototype.status, 200);
  const html = await prototype.text();
  assert.match(html, /__workbenchRoute="\/membership"/);
  assert.match(html, /__protoRoute="\/membership"/);
  // The bridge only exposes the route globals; it must never rewrite the
  // iframe URL, its history or click prototype navigation on its own.
  assert.doesNotMatch(html, /replaceState/);
  assert.doesNotMatch(html, /popstate/);
  assert.doesNotMatch(html, /click\(\)/);
  assert.match(
    prototype.headers.get('content-security-policy') ?? '',
    /connect-src 'none'/,
  );
  assert.equal(
    (await get('/api/projects/html-route/prototype?route=%2F%2Fevil.test'))
      .status,
    200,
  );
  assert.doesNotMatch(
    await (
      await get('/api/projects/html-route/prototype?route=%2F%2Fevil.test')
    ).text(),
    /__workbenchRoute/,
  );
});

test('workspace refresh reads external Codex writes and prototype revisions from disk', async (t) => {
  const { get, root } = await launch(t);
  const docPath = join(
    root,
    'workspace',
    'projects',
    'shop',
    'docs',
    'refund.md',
  );
  const projectPath = join(
    root,
    'workspace',
    'projects',
    'shop',
    'project.json',
  );
  const prototypePath = join(
    root,
    'workspace',
    'projects',
    'shop',
    'prototype-refund.html',
  );
  const originalDoc = await readFile(docPath, 'utf8');
  const originalProject = await readFile(projectPath, 'utf8');
  await writeFile(
    docPath,
    `${originalDoc}

外部 Codex 追加内容。`,
  );
  const metadata = JSON.parse(originalProject);
  metadata.htmlPrototype = {
    width: 390,
    height: 844,
    label: '前台',
    revision: 'external-v1',
    surfaces: [
      {
        id: 'refund',
        width: 390,
        height: 844,
        label: '退款',
        revision: 'external-v1',
      },
    ],
  };
  await writeFile(
    projectPath,
    `${JSON.stringify(metadata, null, 2)}
`,
  );
  await writeFile(prototypePath, '<!doctype html><p>external prototype v1</p>');
  const updated = await (await get('/api/workspace')).json();
  assert.match(
    updated.projects
      .find((p) => p.id === 'shop')
      .documents.find((d) => d.id === 'refund').body,
    /外部 Codex 追加内容/,
  );
  assert.equal(
    updated.projects.find((p) => p.id === 'shop').htmlPrototype.revision,
    'external-v1',
  );
  const prototype = await get('/api/projects/shop/prototype?surface=refund');
  assert.equal(prototype.status, 200);
  assert.match(await prototype.text(), /external prototype v1/);
  await writeFile(
    docPath,
    `${originalDoc}

外部 Codex 第二版。`,
  );
  const next = await (await get('/api/workspace')).json();
  assert.match(
    next.projects
      .find((p) => p.id === 'shop')
      .documents.find((d) => d.id === 'refund').body,
    /外部 Codex 第二版/,
  );
});

test('document saves refuse to overwrite an external edit before browser refresh', async (t) => {
  const { project, root, write } = await launch(t);
  const original = (await project()).documents.find(
    (doc) => doc.id === 'refund',
  );
  const path = join(root, 'workspace', 'projects', 'shop', 'docs', 'refund.md');
  const external = `${original.body}\nCodex edit.\n`;
  await writeFile(path, external);
  const result = await write(
    '/api/projects/shop/documents/refund',
    {
      body: 'Older browser draft',
      revision: original.revision,
    },
    'PUT',
  );
  assert.equal(result.status, 409);
  assert.equal(await readFile(path, 'utf8'), external);
});

test('projects can associate Codex projects and write the mapping into their workbench directory', async (t) => {
  const { write, project, root } = await launch(t);
  const response = await write(
    '/api/projects/shop',
    {
      name: '云栈商城',
      codexProjects: ['示例产品', '示例产品 Agent', ' 示例产品 '],
    },
    'PUT',
  );
  assert.equal(response.status, 200);
  const updated = (await response.json()).projects.find((p) => p.id === 'shop');
  assert.deepEqual(updated.codexProjects, ['示例产品', '示例产品 Agent']);
  const directory = await (async () => {
    const { Store } = await import('../dist/data.js');
    const store = new Store(root);
    await store.init(false);
    return store.dataRoot;
  })();
  const guide = await readFile(
    join(directory, 'projects', 'shop', 'AGENTS.md'),
    'utf8',
  );
  assert.match(guide, /示例产品 Agent/);
  assert.match(guide, /docs\/<文档ID>\.md/);
  const codexManifest = await readFile(
    join(directory, 'projects', 'shop', 'CODEX.md'),
    'utf8',
  );
  assert.match(codexManifest, /订单退款 · 一期: docs\/refund\.md/);
  assert.equal((await project()).codexProjects.length, 2);
  const metadata = await readFile(
    join(directory, 'projects', 'shop', 'project.json'),
    'utf8',
  );
  assert.match(metadata, /示例产品 Agent/);
  assert.doesNotMatch(guide, /Users\/|\\Users\\/);
  const conflict = await write(
    '/api/projects/shop',
    { name: '云栈商城', codexProjects: ['示例应用'] },
    'PUT',
  );
  assert.equal(conflict.status, 200);
  const duplicate = await write(
    '/api/projects/booking',
    { name: '拾光预约', codexProjects: ['示例应用'] },
    'PUT',
  );
  assert.equal(duplicate.status, 409);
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
        index: {
          id: 'doxcnIndex',
          url: 'https://docs.example.invalid/doc/index',
        },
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
