import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  githubRepository,
  pushSnapshot,
  reconcileWorkspace,
} from '../dist/integration-git.js';
import { syncGit } from '../dist/integrations.js';

const digest = (value) => createHash('sha256').update(value).digest('hex');
function env(t, key, value) {
  const old = process.env[key];
  process.env[key] = value;
  t.after(() => {
    if (old === undefined) delete process.env[key];
    else process.env[key] = old;
  });
}
const entry = (name, savedAt) => {
  const bytes = Buffer.from(name);
  return { bytes, version: { hash: digest(bytes), savedAt } };
};
const pathA = 'projects/demo/docs/a.md';
const pathB = 'projects/demo/docs/b.md';
const pathC = 'projects/demo/docs/c.md';

test('Git reconciliation retains nonconflicting paths and takes the most recently saved edited path', () => {
  const before = entry('before', 1000);
  const base = new Map([[pathA, before.version]]);
  const localA = entry('local', 4000);
  const remoteA = entry('remote', 5500);
  const local = new Map([
    [pathA, localA],
    [pathB, entry('other local', 9000)],
  ]);
  const remote = new Map([
    [pathA, remoteA],
    [pathC, entry('other remote', 10000)],
  ]);
  assert.deepEqual(
    [...reconcileWorkspace(local, remote, base, new Map()).files].map(
      ([path, file]) => [path, file.bytes.toString()],
    ),
    [
      [pathA, 'remote'],
      [pathB, 'other local'],
      [pathC, 'other remote'],
    ],
  );
  assert.throws(
    () =>
      reconcileWorkspace(
        new Map([[pathA, entry('local unknown', 0)]]),
        remote,
        base,
        new Map(),
      ),
    /无法可靠判定/,
  );
  assert.throws(
    () => reconcileWorkspace(new Map(), remote, base, new Map()),
    /无法可靠判定/,
  );
});

test('GitHub canonical remote refuses embedded credentials and unverified public repository never runs Git fetch', async (t) => {
  assert.deepEqual(githubRepository('git@github.com:sample/workbench.git'), {
    slug: 'sample/workbench',
    remote: 'https://github.com/sample/workbench.git',
  });
  assert.throws(
    () => githubRepository('https://token@github.com/sample/workbench.git'),
    /无内嵌凭据/,
  );
  const base = await mkdtemp(join(tmpdir(), 'pm-workbench-test-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const checkout = join(base, 'checkout');
  const local = join(base, 'local');
  await mkdir(checkout);
  await mkdir(local);
  git(checkout, ['init', '-b', 'main']);
  git(checkout, [
    'remote',
    'add',
    'origin',
    'https://github.com/sample/workbench.git',
  ]);
  env(t, 'PM_WORKBENCH_GIT_REPO', checkout);
  env(t, 'PM_WORKBENCH_GITHUB_REPOSITORY', 'sample/workbench');
  env(t, 'PM_WORKBENCH_GITHUB_TOKEN', 'example');
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'https://api.github.com/repos/sample/workbench');
    return Response.json({
      id: 1,
      full_name: 'sample/workbench',
      private: false,
      visibility: 'public',
    });
  });
  await assert.rejects(syncGit(local), /未通过 GitHub 私有仓库验证/);
  assert.equal(fetch.mock.callCount(), 1);
  git(checkout, [
    'remote',
    'set-url',
    'origin',
    'https://github.com/sample/not-allowlisted.git',
  ]);
  await assert.rejects(syncGit(local), /本机明确允许的仓库不一致/);
  assert.equal(fetch.mock.callCount(), 1);
  git(checkout, [
    'remote',
    'set-url',
    'origin',
    'https://github.com/sample/pm-copilot.git',
  ]);
  env(t, 'PM_WORKBENCH_GITHUB_REPOSITORY', 'sample/pm-copilot');
  await assert.rejects(syncGit(local), /pm-copilot 自身仓库不允许同步项目资料/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(git(checkout, ['status', '--short']), '');
});

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

test('Git isolated bare index commits only allowlisted workspace data to a local mock remote', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'pm-workbench-git-flow-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const checkout = join(base, 'checkout');
  const bare = join(base, 'bare');
  const remote = join(base, 'private-dummy');
  for (const path of [checkout, bare, remote]) await mkdir(path);
  git(checkout, ['init', '-b', 'main']);
  await writeFile(
    join(checkout, 'product-source.js'),
    'application code before sync',
  );
  await mkdir(join(checkout, 'workspace-data/projects/demo/docs'), {
    recursive: true,
  });
  await writeFile(join(checkout, 'workspace-data', pathA), 'old');
  git(checkout, ['add', '.']);
  git(checkout, [
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'fixture',
  ]);
  const parent = git(checkout, ['rev-parse', 'HEAD']);
  git(remote, ['init', '--bare']);
  git(checkout, ['push', remote, 'main']);
  git(bare, ['init', '--bare']);
  git(bare, ['fetch', remote, 'refs/heads/main']);
  const previous = new Map([[pathA, entry('old', 1000)]]);
  const merged = new Map([[pathB, entry('new markdown', 10000)]]);
  assert.equal(
    await pushSnapshot(
      bare,
      remote,
      parent,
      previous,
      merged,
      Buffer.from('fixture sync metadata'),
    ),
    true,
  );
  const listing = git(remote, [
    'ls-tree',
    '-r',
    '--name-only',
    'refs/heads/main',
  ]);
  assert.deepEqual(listing.split('\n'), [
    'product-source.js',
    'workspace-data/.sync-meta.json',
    `workspace-data/${pathB}`,
  ]);
  assert.equal(
    git(remote, ['show', 'main:product-source.js']),
    'application code before sync',
  );
  assert.equal(
    git(remote, ['show', `main:workspace-data/${pathB}`]),
    'new markdown',
  );
  assert.equal(git(checkout, ['rev-parse', 'HEAD']), parent);
  assert.equal(
    await readFile(join(checkout, 'workspace-data', pathA), 'utf8'),
    'old',
  );
});
