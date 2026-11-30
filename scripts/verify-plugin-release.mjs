import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const root = await mkdtemp(join(tmpdir(), 'pm-release-'));
const children = [];
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const value = server.address().port;
  server.close();
  await once(server, 'close');
  return value;
}
async function waitForServer(baseUrl) {
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      const response = await fetch(`${baseUrl}/api/index`);
      if (response.ok) return;
    } catch {
      /* startup */
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 25));
  }
  throw new Error('Isolated manager did not start.');
}
try {
  const codexHome = join(root, 'codex-home');
  const marketplace = join(root, 'marketplace');
  await mkdir(codexHome);
  await mkdir(join(marketplace, '.agents', 'plugins'), { recursive: true });
  await cp(
    join(repositoryRoot, 'plugins', 'pm-copilot'),
    join(marketplace, 'plugins', 'pm-copilot'),
    { recursive: true },
  );
  await writeFile(
    join(marketplace, '.agents', 'plugins', 'marketplace.json'),
    JSON.stringify({
      name: 'pm-validation',
      interface: { displayName: 'PM Validation' },
      plugins: [
        {
          name: 'pm-copilot',
          source: { source: 'local', path: './plugins/pm-copilot' },
          policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
          category: 'Productivity',
        },
      ],
    }),
  );
  const installEnv = { ...process.env, CODEX_HOME: codexHome };
  execFileSync(
    'codex',
    ['plugin', 'marketplace', 'add', marketplace, '--json'],
    { env: installEnv, stdio: 'pipe' },
  );
  const installed = JSON.parse(
    execFileSync(
      'codex',
      ['plugin', 'add', 'pm-copilot@pm-validation', '--json'],
      { env: installEnv, encoding: 'utf8' },
    ),
  );
  const artifactPath =
    process.env.PM_COPILOT_VERIFY_PLUGIN_PATH ?? installed.installedPath;
  const artifactVersion = JSON.parse(
    await readFile(join(artifactPath, '.codex-plugin', 'plugin.json'), 'utf8'),
  ).version;
  const configPath = join(root, 'config.json');
  const libraryRoot = join(root, 'custom-library');
  const projectRoot = join(root, 'release-project');
  await mkdir(projectRoot);
  await writeFile(
    configPath,
    JSON.stringify({
      repositoryRoot,
      libraryRoot,
      editorPasscode: 'isolated-release-passcode',
    }),
  );
  const child = spawn(
    process.execPath,
    [join(artifactPath, 'scripts', 'pm-copilot-mcp.mjs')],
    {
      env: {
        ...process.env,
        PM_COPILOT_CONFIG_PATH: configPath,
        PM_COPILOT_LIBRARY_ROOT: libraryRoot,
      },
      stdio: ['pipe', 'pipe', 'inherit'],
    },
  );
  children.push(child);
  const responses = new Map();
  let identifier = 0;
  createInterface({ input: child.stdout }).on('line', (line) => {
    const response = JSON.parse(line);
    responses.get(response.id)?.(response);
    responses.delete(response.id);
  });
  const request = (method, params) =>
    new Promise((resolveResponse) => {
      const id = ++identifier;
      responses.set(id, resolveResponse);
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`,
      );
    });
  const call = async (name, args) => {
    const response = await request('tools/call', { name, arguments: args });
    const result = JSON.parse(response.result.content[0].text);
    assert.equal(result.ok, true, result.error);
    return result;
  };
  assert.equal(
    (await request('initialize')).result.serverInfo.version,
    artifactVersion,
  );
  assert.ok(
    (await request('tools/list')).result.tools.some(
      (tool) => tool.name === 'update_requirement_content',
    ),
  );
  const sections = [
    { title: '', description: '第一个纯文本子需求。' },
    { title: '', description: '第二个纯文本子需求。' },
  ];
  await call('create_text_requirement', {
    project_root: projectRoot,
    requirement_id: 'text-sections',
    title: '安装产物往返',
    sections,
  });
  const found = await call('inspect_project_requirements', {
    project_root: projectRoot,
  });
  assert.equal(found.requirements[0].sections.length, 2);
  await call('update_requirement_content', {
    project_root: projectRoot,
    requirement_id: 'text-sections',
    sections: sections.map((section) => ({ ...section, image_paths: [] })),
  });
  const textFilename = join(
    libraryRoot,
    'release-project',
    'text-sections',
    'requirement.md',
  );
  const textMarkdown = await readFile(textFilename, 'utf8');
  const legacyMarkdown = `${textMarkdown.replace('第一个纯文本子需求。', '#### 旧格式标题\n\n7. 保留旧编号。')}\n\n##\n`;
  await writeFile(textFilename, legacyMarkdown);
  const legacy = await call('inspect_project_requirements', {
    project_root: projectRoot,
  });
  await call('update_requirement_content', {
    project_root: projectRoot,
    requirement_id: 'text-sections',
    title: '兼容旧正文',
    expected_revision: legacy.requirements[0].revision,
    sections: legacy.requirements[0].sections,
  });
  assert.equal(
    await readFile(textFilename, 'utf8'),
    legacyMarkdown.replace('title: "安装产物往返"', 'title: "兼容旧正文"'),
  );
  await writeFile(textFilename, textMarkdown);
  const serverPort = await freePort();
  const baseUrl = `http://127.0.0.1:${serverPort}`;
  const server = spawn(
    process.execPath,
    [join(repositoryRoot, 'services/local-server/dist/index.js')],
    {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PM_COPILOT_HOST: '127.0.0.1',
        PM_COPILOT_PORT: String(serverPort),
        PM_COPILOT_CONFIG_PATH: configPath,
        PM_COPILOT_LIBRARY_ROOT: libraryRoot,
      },
      stdio: 'ignore',
    },
  );
  children.push(server);
  await waitForServer(baseUrl);
  assert.equal(
    (await (await fetch(`${baseUrl}/api/index`)).json()).projects[0]
      .requirements[0].document.id,
    'text-sections',
  );
  const unlock = await fetch(`${baseUrl}/api/edit-session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode: 'isolated-release-passcode' }),
  });
  assert.equal(unlock.status, 204);
  const headers = {
    'Content-Type': 'application/json',
    Cookie: unlock.headers.get('set-cookie').split(';')[0],
  };
  const created = await (
    await fetch(`${baseUrl}/api/requirements`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        projectName: 'release-project',
        title: '管理器贴图',
      }),
    })
  ).json();
  const item = created.projects[0].requirements.find(
    (requirement) => requirement.document.id === created.created.id,
  );
  const uploaded = await fetch(
    `${baseUrl}/api/requirements/${encodeURIComponent(item.assetKey)}/visuals`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        filename: 'example.png',
        data: 'data:image/png;base64,aW1hZ2U=',
        sectionIndex: 0,
        revision: item.revision,
      }),
    },
  );
  assert.equal(uploaded.status, 200);
  const inspect = await call('inspect_project_requirements', {
    project_root: projectRoot,
  });
  const target = inspect.requirements.find(
    (requirement) => requirement.id === created.created.id,
  );
  await call('complete_implemented_requirement', {
    project_root: projectRoot,
    requirement_id: target.id,
    title: target.title,
    expected_revision: target.revision,
    sections: [
      {
        title: '',
        description: '管理器贴图后，由安装产物完成正文。',
        image_paths: target.sections.flatMap((section) => section.image_paths),
      },
    ],
  });
  const mappingPath = join(libraryRoot, '.manager', 'project-origins.json');
  const mapping = `${JSON.stringify({ origins: { 'release-project': 'release-project' } })}\n`;
  await writeFile(mappingPath, mapping);
  const concurrent = await call('inspect_project_requirements', {
    project_root: projectRoot,
  });
  const current = concurrent.requirements.find(
    (requirement) => requirement.id === target.id,
  );
  const rawMcp = request('tools/call', {
    name: 'update_requirement_content',
    arguments: {
      project_root: projectRoot,
      requirement_id: target.id,
      expected_revision: current.revision,
      sections: current.sections.map((section) => ({
        ...section,
        description: 'MCP并发正文。',
      })),
    },
  });
  const manager = fetch(
    `${baseUrl}/api/requirements/${encodeURIComponent(item.assetKey)}`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        revision: current.revision,
        sections: [{ description: '管理器并发正文。' }],
      }),
    },
  );
  const [mcpResponse, managerResponse] = await Promise.all([rawMcp, manager]);
  const mcpResult = JSON.parse(mcpResponse.result.content[0].text);
  assert.equal(Number(mcpResult.ok) + Number(managerResponse.ok), 1);
  if (!managerResponse.ok) assert.equal(managerResponse.status, 409);
  if (!mcpResult.ok) assert.match(mcpResult.error, /修改/);
  const snapshot = join(root, 'backup');
  await cp(libraryRoot, snapshot, {
    recursive: true,
    filter: (source) =>
      !source.endsWith('editor-sessions.json') &&
      !source.includes('write-lock'),
  });
  const expected = await readFile(
    join(snapshot, 'release-project', target.id, 'requirement.md'),
  );
  await rm(libraryRoot, { recursive: true });
  await cp(snapshot, libraryRoot, { recursive: true });
  assert.deepEqual(
    await readFile(
      join(libraryRoot, 'release-project', target.id, 'requirement.md'),
    ),
    expected,
  );
  assert.equal(
    await readFile(
      join(libraryRoot, 'release-project', target.id, 'assets', 'example.png'),
      'utf8',
    ),
    'image',
  );
  const restored = await call('inspect_project_requirements', {
    project_root: projectRoot,
  });
  assert.equal(restored.requirements.length, 2);
  assert.equal(await readFile(mappingPath, 'utf8'), mapping);
  process.stdout.write(
    `${JSON.stringify({ installedVersion: artifactVersion, toolLoading: 'passed', untitledSections: 'passed', legacyUpdate: 'passed', customLibraryBothDirections: 'passed', managerMcpConcurrency: 'passed', backupRestore: 'passed', previousUsableVersion: '0.2.1', previousRepositoryCommit: '16fa2aa' }, null, 2)}\n`,
  );
} finally {
  await Promise.all(
    children.map(async (child) => {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }),
  );
  await rm(root, { recursive: true, force: true });
}
