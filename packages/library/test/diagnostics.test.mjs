import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  appendFile,
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('../../../scripts/diagnose-library.mjs', import.meta.url),
);

test('diagnostics distinguish empty, missing, unreadable libraries and implicit mapping conflicts', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pm-diagnostic-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const library = join(root, 'library');
  const config = join(root, 'config.json');
  await writeFile(config, '{}');
  function report() {
    const options = {
      env: {
        ...process.env,
        PM_COPILOT_LIBRARY_ROOT: library,
        PM_COPILOT_CONFIG_PATH: config,
        CODEX_HOME: root,
      },
      encoding: 'utf8',
    };
    try {
      return JSON.parse(execFileSync(process.execPath, [script], options));
    } catch (caught) {
      return JSON.parse(caught.stdout);
    }
  }
  assert.equal(report().checks[0].status, 'missing');
  await mkdir(library);
  assert.equal(report().checks[0].status, 'empty');
  await chmod(library, 0);
  try {
    assert.equal(report().checks[0].status, 'unreadable');
  } finally {
    await chmod(library, 0o755);
  }
  await mkdir(join(library, 'A'));
  await mkdir(join(library, 'B'));
  await mkdir(join(library, '.manager'));
  const mapping = join(library, '.manager', 'project-origins.json');
  await writeFile(mapping, JSON.stringify({ origins: { A: 'B' } }));
  assert.equal(
    report().checks.find((check) => check.name === 'origins').status,
    'conflict',
  );
  await writeFile(mapping, JSON.stringify({ origins: [] }));
  assert.equal(
    report().checks.find((check) => check.name === 'origins').status,
    'invalid',
  );
  await writeFile(
    mapping,
    JSON.stringify({ origins: { A: 'project-a', B: 'project-b' } }),
  );
  assert.equal(
    report().checks.find((check) => check.name === 'origins').status,
    'valid',
  );
});

test('plugin diagnostics report same-version drift and continue past incomplete or unreadable versions', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pm-plugin-diagnostic-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const library = join(root, 'library');
  const config = join(root, 'config.json');
  await mkdir(library);
  await writeFile(config, '{}');
  const source = fileURLToPath(
    new URL('../../../plugins/pm-copilot', import.meta.url),
  );
  const manifest = JSON.parse(
    await readFile(join(source, '.codex-plugin', 'plugin.json'), 'utf8'),
  );
  const cache = join(root, 'plugins', 'cache', 'personal', 'pm-copilot');
  const installed = join(cache, manifest.version);
  function plugins() {
    const report = JSON.parse(
      execFileSync(process.execPath, [script], {
        env: {
          ...process.env,
          PM_COPILOT_LIBRARY_ROOT: library,
          PM_COPILOT_CONFIG_PATH: config,
          CODEX_HOME: root,
        },
        encoding: 'utf8',
      }),
    );
    return report.checks
      .filter((check) => check.name === 'plugin')
      .sort((left, right) =>
        (left.version ?? '').localeCompare(right.version ?? ''),
      );
  }
  assert.deepEqual(plugins(), [{ name: 'plugin', status: 'not-installed' }]);
  await cp(source, installed, { recursive: true });
  assert.deepEqual(plugins(), [
    { name: 'plugin', version: manifest.version, status: 'matches' },
  ]);
  const installedScript = join(installed, 'scripts', 'pm-copilot-mcp.mjs');
  await appendFile(installedScript, '\n// Same-version content drift.\n');
  assert.equal(plugins()[0].status, 'version-or-content-mismatch');
  await cp(join(source, 'scripts', 'pm-copilot-mcp.mjs'), installedScript);
  const incomplete = join(cache, '0-incomplete');
  await cp(source, incomplete, { recursive: true });
  await rm(join(incomplete, 'scripts', 'pm-copilot-mcp.mjs'));
  assert.deepEqual(plugins(), [
    { name: 'plugin', version: '0-incomplete', status: 'incomplete' },
    { name: 'plugin', version: manifest.version, status: 'matches' },
  ]);
  await cp(
    join(source, 'scripts', 'pm-copilot-mcp.mjs'),
    join(incomplete, 'scripts', 'pm-copilot-mcp.mjs'),
  );
  await chmod(join(incomplete, '.mcp.json'), 0);
  try {
    assert.deepEqual(plugins(), [
      { name: 'plugin', version: '0-incomplete', status: 'unreadable' },
      { name: 'plugin', version: manifest.version, status: 'matches' },
    ]);
  } finally {
    await chmod(join(incomplete, '.mcp.json'), 0o644);
  }
});
