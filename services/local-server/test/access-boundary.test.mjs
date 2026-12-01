import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('keeps LAN reading public and protects editing, origins and unreferenced files', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pm-access-'));
  const directory = join(root, 'demo', 'sample');
  await mkdir(join(directory, 'assets'), { recursive: true });
  await mkdir(join(root, '.manager'));
  const legacyToken = 'a'.repeat(48);
  await writeFile(
    join(root, 'config.json'),
    JSON.stringify({ editorPasscode: 'unique-local-passcode' }),
  );
  await writeFile(
    join(root, '.manager', 'editor-sessions.json'),
    JSON.stringify({ sessions: [legacyToken] }),
  );
  await writeFile(
    join(root, '.manager', 'project-origins.json'),
    JSON.stringify({ origins: { demo: 'private-origin' } }),
  );
  await writeFile(join(root, 'private.txt'), 'private');
  await writeFile(join(directory, 'assets', 'figure.png'), 'figure');
  await writeFile(
    join(directory, 'assets', 'screenshot.png'),
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV9sAAAAASUVORK5CYII=',
      'base64',
    ),
  );
  await writeFile(
    join(directory, 'assets', 'figure.svg+xml'),
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  );
  await writeFile(join(directory, 'assets', 'unused.png'), 'unused');
  await symlink(
    join(root, 'private.txt'),
    join(directory, 'assets', 'escape.png'),
  );
  await writeFile(
    join(directory, 'requirement.md'),
    '---\nid: sample\ntitle: Access\nstatus: defined\ncreatedAt: 2026-09-10T10:00:00Z\nupdatedAt: 2026-09-10T10:00:00Z\n---\n\nBody.\n\n![Figure](assets/figure.png)\n![Screenshot](assets/screenshot.png)\n![SVG](assets/figure.svg+xml)\n![Escape](assets/escape.png)\n',
  );
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  listener.close();
  await once(listener, 'close');
  const server = spawn(process.execPath, ['dist/index.js'], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PM_COPILOT_HOST: '127.0.0.1',
      PM_COPILOT_PORT: String(port),
      PM_COPILOT_LIBRARY_ROOT: root,
      PM_COPILOT_CONFIG_PATH: join(root, 'config.json'),
    },
    stdio: 'ignore',
  });
  t.after(async () => {
    server.kill();
    await once(server, 'exit');
    await rm(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  let response;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      response = await fetch(`${base}/api/index`);
      if (response.ok) break;
    } catch {
      /* starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(response?.ok);
  const publicIndex = await response.json();
  assert.deepEqual(publicIndex.origins, {});
  assert.equal(publicIndex.projects[0].requirements.length, 1);
  const publicImages =
    publicIndex.projects[0].requirements[0].document.sections[0].images;
  assert.deepEqual(
    publicImages.find((image) => image.path === 'assets/screenshot.png'),
    { alt: 'Screenshot', path: 'assets/screenshot.png', width: 1, height: 1 },
  );
  assert.equal(
    publicImages.find((image) => image.path === 'assets/escape.png')?.width,
    undefined,
  );
  const legacy = await (
    await fetch(`${base}/api/index`, {
      headers: { Cookie: `requirement_manager_editor=${legacyToken}` },
    })
  ).json();
  assert.equal(legacy.canEdit, false);
  for (const [path, status] of [
    ['assets/figure.png', 200],
    ['assets/screenshot.png', 200],
    ['assets/unused.png', 404],
    ['assets/escape.png', 404],
    ['requirement.md', 404],
  ]) {
    assert.equal(
      (
        await fetch(
          `${base}/api/assets/demo%3Asample?path=${encodeURIComponent(path)}`,
        )
      ).status,
      status,
      path,
    );
  }
  const svg = await fetch(
    `${base}/api/assets/demo%3Asample?path=assets%2Ffigure.svg%2Bxml`,
  );
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');
  assert.match(svg.headers.get('content-security-policy'), /sandbox/);
  assert.match(
    svg.headers.get('content-security-policy'),
    /default-src 'none'/,
  );
  assert.equal(svg.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(svg.headers.get('cache-control'), 'no-store');
  const malformedCookie = await fetch(`${base}/api/index`, {
    headers: { Cookie: 'requirement_manager_editor=%' },
  });
  assert.equal(malformedCookie.status, 200);
  assert.equal((await malformedCookie.json()).canEdit, false);
  assert.equal((await fetch(`${base}/api/assets/%`)).status, 400);
  assert.equal((await fetch(`${base}/api/index`)).status, 200);
  const unlock = (passcode) =>
    fetch(`${base}/api/edit-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
  const manager = join(root, '.manager');
  const sessionFile = join(manager, 'editor-sessions.json');
  await rm(sessionFile);
  await mkdir(sessionFile);
  const unavailable = await unlock('unique-local-passcode');
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get('set-cookie'), null);
  assert.equal(
    (await readdir(manager)).some((name) => name.endsWith('.tmp')),
    false,
  );
  await rm(sessionFile, { recursive: true });
  const unlockedSessions = await Promise.all([
    unlock('unique-local-passcode'),
    unlock('unique-local-passcode'),
  ]);
  assert.deepEqual(
    unlockedSessions.map(({ status }) => status),
    [204, 204],
  );
  const cookies = unlockedSessions.map((session) =>
    session.headers.get('set-cookie'),
  );
  const stored = JSON.parse(await readFile(sessionFile, 'utf8'));
  assert.equal(stored.sessions.length, 2);
  for (const cookie of cookies) {
    assert.ok(cookie);
    assert.ok(
      stored.sessions.some((token) =>
        cookie.startsWith(`requirement_manager_editor=${token};`),
      ),
    );
  }
  const privateIndex = await (
    await fetch(`${base}/api/index`, {
      headers: { Cookie: cookies[0] },
    })
  ).json();
  assert.equal(privateIndex.origins.demo, 'private-origin');
  for (let attempt = 0; attempt < 5; attempt += 1)
    assert.equal((await unlock('wrong')).status, 401);
  const limited = await unlock('unique-local-passcode');
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
});
