import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { Store } from '../dist/data.js';
import { demoProjects } from '../dist/samples.js';

async function launch(t) {
  const root = await mkdtemp(join(tmpdir(), 'pm-workbench-test-'));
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

test('failed AI changes retain both outputs; manual changes persist even when prototype sync fails', async (t) => {
  const { write, project, settle } = await launch(t);
  const initial = await project(),
    original = initial.documents.find((d) => d.id === 'refund');
  const message = '/api/projects/shop/conversations/shop-initial/messages';
  assert.equal((await write(message, { text: '模拟失败演示' })).status, 200);
  const failed = await settle('shop-initial');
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
  const started = (await project()).conversations.find((c) =>
    c.title.startsWith('同步原型'),
  );
  assert.ok(started);
  const after = await settle(started.id);
  assert.equal(
    after.conversations.find((c) => c.id === started.id).status,
    'failed',
  );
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
