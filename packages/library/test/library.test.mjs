import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  configureLocalConfig,
  resolveLibraryRoot,
  withLibraryLock,
} from '../src/index.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'pm-library-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('library paths share environment, local config, and default precedence', async (t) => {
  const root = await fixture(t);
  const configPath = join(root, 'config.json');
  assert.equal(
    await resolveLibraryRoot(root, { configPath, env: {} }),
    join(root, 'requirements'),
  );
  await configureLocalConfig(
    {
      repositoryRoot: root,
      editorPasscode: 'private',
      libraryRoot: join(root, 'custom'),
    },
    { configPath },
  );
  await configureLocalConfig(
    { repositoryRoot: `${root}/next` },
    { configPath },
  );
  assert.equal(
    JSON.parse(await readFile(configPath, 'utf8')).editorPasscode,
    'private',
  );
  assert.equal(
    await resolveLibraryRoot(root, { configPath, env: {} }),
    join(root, 'custom'),
  );
  assert.equal(
    await resolveLibraryRoot(root, {
      configPath,
      env: { PM_COPILOT_LIBRARY_ROOT: join(root, 'environment') },
    }),
    join(root, 'environment'),
  );
});

test('independent processes serialize read-modify-write and recover dead owners', async (t) => {
  const root = await fixture(t);
  const directory = join(root, '.manager', 'write-lock');
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, 'abandoned.json'),
    JSON.stringify({ pid: 2147483647, nonce: 'abandoned', ticket: 1 }),
  );
  const countFile = join(root, 'count');
  await writeFile(countFile, '0');
  const moduleUrl = new URL('../src/index.mjs', import.meta.url).href;
  const children = Array.from({ length: 4 }, () =>
    spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
    import { withLibraryLock } from ${JSON.stringify(moduleUrl)};
    import { readFile, writeFile } from 'node:fs/promises';
    for (let index = 0; index < 12; index++) await withLibraryLock(${JSON.stringify(root)}, async () => {
      const current = Number(await readFile(${JSON.stringify(countFile)}, 'utf8'));
      await new Promise(resolve => setTimeout(resolve, 2));
      await writeFile(${JSON.stringify(countFile)}, String(current + 1));
    });
  `,
      ],
      { stdio: 'inherit' },
    ),
  );
  const exits = await Promise.all(children.map((child) => once(child, 'exit')));
  assert.ok(exits.every(([code]) => code === 0));
  assert.equal(await readFile(countFile, 'utf8'), '48');
});

test('failures release their own lock', async (t) => {
  const root = await fixture(t);
  await assert.rejects(
    withLibraryLock(root, async () => {
      throw new Error('failure');
    }),
    /failure/,
  );
  assert.equal(await withLibraryLock(root, async () => 'ready'), 'ready');
});

test('an active owner is never evicted when another writer times out', async (t) => {
  const root = await fixture(t);
  let release;
  let acquired;
  const ready = new Promise((resolveReady) => {
    acquired = resolveReady;
  });
  const owner = withLibraryLock(root, async () => {
    acquired();
    await new Promise((resolveRelease) => {
      release = resolveRelease;
    });
    return 'owner';
  });
  await ready;
  let entered = false;
  await assert.rejects(
    withLibraryLock(
      root,
      async () => {
        entered = true;
      },
      { timeoutMs: 30 },
    ),
    /正在写入/,
  );
  assert.equal(entered, false);
  release();
  assert.equal(await owner, 'owner');
  assert.equal(await withLibraryLock(root, async () => 'after'), 'after');
});

test('a process killed inside its write releases the library to the next process', async (t) => {
  const root = await fixture(t);
  const moduleUrl = new URL('../src/index.mjs', import.meta.url).href;
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { withLibraryLock } from ${JSON.stringify(moduleUrl)};
    await withLibraryLock(${JSON.stringify(root)}, async () => {
      process.stdout.write('locked');
      await new Promise(resolve => setTimeout(resolve, 30000));
    });
  `,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  await once(child.stdout, 'data');
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  assert.equal(
    await withLibraryLock(root, async () => 'recovered'),
    'recovered',
  );
});
