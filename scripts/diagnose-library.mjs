import { createHash } from 'node:crypto';
import { access, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getConfigPath,
  readLocalConfig,
  resolveLibraryRoot,
} from '../packages/library/src/index.mjs';

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const report = { config: getConfigPath(), checks: [] };
try {
  const config = await readLocalConfig();
  const libraryRoot = await resolveLibraryRoot(repositoryRoot);
  report.libraryRoot = libraryRoot;
  const projects = (await readdir(libraryRoot, { withFileTypes: true })).filter(
    (entry) => entry.isDirectory() && !entry.name.startsWith('.'),
  );
  await access(libraryRoot);
  report.checks.push({
    name: 'library',
    status: projects.length ? 'readable' : 'empty',
  });
  try {
    const mapping = JSON.parse(
      await readFile(
        join(libraryRoot, '.manager', 'project-origins.json'),
        'utf8',
      ),
    );
    if (
      !mapping?.origins ||
      typeof mapping.origins !== 'object' ||
      Array.isArray(mapping.origins)
    ) {
      throw new Error('Project origin mapping is invalid.');
    }
    const origins = new Set();
    let conflict = false;
    for (const project of projects) {
      const directory = project.name;
      const origin = mapping.origins?.[directory] ?? directory;
      if (
        typeof origin !== 'string' ||
        !origin ||
        origins.has(origin) ||
        /[\\/]/.test(directory) ||
        directory.startsWith('.')
      )
        conflict = true;
      origins.add(origin);
    }
    for (const directory of Object.keys(mapping.origins ?? {})) {
      if (!projects.some((project) => project.name === directory))
        conflict = true;
    }
    report.checks.push({
      name: 'origins',
      status: conflict ? 'conflict' : 'valid',
    });
  } catch (caught) {
    report.checks.push({
      name: 'origins',
      status: caught?.code === 'ENOENT' ? 'absent' : 'invalid',
    });
  }
  if (
    config.repositoryRoot &&
    resolve(config.repositoryRoot) !== repositoryRoot
  )
    report.checks.push({
      name: 'repository',
      status: 'different-configured-repository',
    });
  const source = join(repositoryRoot, 'plugins', 'pm-copilot');
  const manifest = JSON.parse(
    await readFile(join(source, '.codex-plugin', 'plugin.json'), 'utf8'),
  );
  report.sourceVersion = manifest.version;
  const cache = join(
    process.env.CODEX_HOME ?? join(process.env.HOME, '.codex'),
    'plugins',
    'cache',
    'personal',
    'pm-copilot',
  );
  try {
    const versions = await readdir(cache);
    const hashes = async (root) =>
      Promise.all(
        [
          '.codex-plugin/plugin.json',
          '.mcp.json',
          'scripts/pm-copilot-mcp.mjs',
          'skills/pm-copilot/SKILL.md',
        ].map(async (filename) =>
          createHash('sha256')
            .update(await readFile(join(root, filename)))
            .digest('hex'),
        ),
      );
    const expected = await hashes(source);
    for (const version of versions) {
      try {
        const actual = await hashes(join(cache, version));
        report.checks.push({
          name: 'plugin',
          version,
          status:
            version === manifest.version &&
            actual.every((hash, index) => hash === expected[index])
              ? 'matches'
              : 'version-or-content-mismatch',
        });
      } catch (caught) {
        report.checks.push({
          name: 'plugin',
          version,
          status: caught?.code === 'ENOENT' ? 'incomplete' : 'unreadable',
        });
      }
    }
  } catch (caught) {
    report.checks.push({
      name: 'plugin',
      status: caught?.code === 'ENOENT' ? 'not-installed' : 'unreadable',
    });
  }
} catch (caught) {
  report.checks.push({
    name: 'library',
    status: caught?.code === 'ENOENT' ? 'missing' : 'unreadable',
    error: caught.message,
  });
  process.exitCode = 1;
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
