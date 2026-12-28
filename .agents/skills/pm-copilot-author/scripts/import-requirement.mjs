#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const validator = join(scriptDir, 'validate-requirement-handoff.mjs');
const defaultCategories = [
  '项目概况',
  '产品规划',
  '需求文档',
  '调研与参考',
  '设计稿',
  '商业化方案',
  '业务规则与决策',
];
const safeId = /^[a-z0-9][a-z0-9_-]{0,95}$/;
const safeAsset = /^[a-z0-9][a-z0-9_-]{0,124}\.(?:png|jpg|jpeg|webp|gif)$/;
const extensionFor = (filename) => {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  return ext === 'jpeg' ? 'jpg' : ext;
};

function usage() {
  console.log(`用法:
  node import-requirement.mjs <交接目录> --project <工作台项目ID或Codex项目名> [--replace] [--dry-run]

不写 --project 时，按当前业务仓库目录名（或 --repo 指定路径）匹配工作台项目 ID。
  --replace   工作台同 ID 文档内容不同也覆盖；覆盖前自动备份旧文档和 project.json
  --dry-run   只校验和展示将写入什么，不改文件`);
}

function parseArgs(argv) {
  const options = { replace: false, dryRun: false };
  let target;
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--replace') options.replace = true;
    else if (value === '--dry-run') options.dryRun = true;
    else if (value === '--help' || value === '-h') {
      usage();
      process.exit(0);
    } else if (
      value === '--project' ||
      value === '--repo' ||
      value === '--workbench-root'
    ) {
      const next = argv[index + 1];
      if (!next) throw new Error(`${value} 缺少参数`);
      options[
        value === '--project'
          ? 'project'
          : value === '--repo'
            ? 'repo'
            : 'workbenchRoot'
      ] = next;
      index += 1;
    } else if (
      value.startsWith('--project=') ||
      value.startsWith('--repo=') ||
      value.startsWith('--workbench-root=')
    ) {
      const [key, ...rest] = value.slice(2).split('=');
      options[key] = rest.join('=');
    } else if (value.startsWith('-')) {
      throw new Error(`未知参数: ${value}`);
    } else if (!target) {
      target = value;
    } else {
      throw new Error(`多余参数: ${value}`);
    }
  }
  if (!target) throw new Error('缺少交接目录');
  return { ...options, target: resolve(target) };
}

function validRoute(value) {
  if (typeof value !== 'string' || !value || value.length > 500) return false;
  if (!/^[/#]/.test(value) || value.startsWith('//')) return false;
  return ![...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127 || character === '\\';
  });
}

function normalizeRouteObject(value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value))
    throw new Error('handoff.json: prototypeRoute 必须是对象');
  const allowed = new Set(['surfaceId', 'pageId', 'state', 'route']);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key))
      throw new Error(`handoff.json: prototypeRoute 含未知字段 ${key}`);
  }
  const result = {};
  if (value.surfaceId !== undefined) {
    if (!safeId.test(value.surfaceId))
      throw new Error('handoff.json: prototypeRoute.surfaceId 无效');
    result.surfaceId = value.surfaceId;
  }
  if (value.pageId !== undefined) {
    if (!safeId.test(value.pageId))
      throw new Error('handoff.json: prototypeRoute.pageId 无效');
    result.pageId = value.pageId;
  }
  if (value.state !== undefined) {
    if (
      typeof value.state !== 'string' ||
      !value.state.trim() ||
      value.state.length > 80
    )
      throw new Error('handoff.json: prototypeRoute.state 无效');
    result.state = value.state.trim();
  }
  if (value.route !== undefined) {
    if (!validRoute(value.route))
      throw new Error('handoff.json: prototypeRoute.route 无效');
    result.route = value.route;
  }
  return Object.keys(result).length ? result : undefined;
}

async function loadProjectIndex(workbenchRoot) {
  const projectsRoot = join(workbenchRoot, 'workspace', 'projects');
  const entries = await readdir(projectsRoot, { withFileTypes: true }).catch(
    () => {
      throw new Error(`找不到工作台项目目录：${projectsRoot}`);
    },
  );
  const projects = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !safeId.test(entry.name)) continue;
    const path = join(projectsRoot, entry.name);
    try {
      const project = JSON.parse(
        await readFile(join(path, 'project.json'), 'utf8'),
      );
      projects.push({ id: entry.name, project, dir: path });
    } catch {
      /* 忽略损坏的其他项目；匹配不到时再报告。 */
    }
  }
  return projects;
}

async function resolveProject(workbenchRoot, selector, repoPath) {
  const projects = await loadProjectIndex(workbenchRoot);
  const identify = (entry) =>
    `${entry.project.name ?? entry.id} (${entry.id}${entry.project.codexProjects?.length ? `；Codex 项目：${entry.project.codexProjects.join('、')}` : ''})`;
  const explicit = selector ?? process.env.PM_WORKBENCH_PROJECT;
  if (explicit) {
    const matches = projects.filter(
      (entry) =>
        entry.id === explicit ||
        entry.project.name === explicit ||
        entry.project.codexProjects?.includes(explicit),
    );
    if (matches.length === 1) return matches[0];
    if (matches.length > 1)
      throw new Error(
        `项目「${explicit}」匹配到多个工作台项目：${matches.map(identify).join('；')}`,
      );
    throw new Error(
      `没有与「${explicit}」匹配的工作台项目。现有项目：${projects.map(identify).join('；')}`,
    );
  }
  const repo = resolve(repoPath ?? process.cwd());
  const repoName = basename(repo);
  const matches = projects.filter((entry) => entry.id === repoName);
  if (matches.length === 1) return matches[0];
  throw new Error(
    `无法仅凭目录名「${repoName}」确定工作台项目。请加 --project <工作台项目ID或Codex项目名>。现有项目：${projects.map(identify).join('；')}`,
  );
}

function assertDefaultRoute(project, route) {
  if (!route) return;
  if (project.htmlPrototype) {
    if (route.pageId !== undefined || route.state !== undefined)
      throw new Error('HTML 原型路由不支持 pageId / state 字段');
    if (
      route.surfaceId !== undefined &&
      !project.htmlPrototype.surfaces?.some(
        (surface) => surface.id === route.surfaceId,
      )
    )
      throw new Error(
        `prototypeRoute.surfaceId「${route.surfaceId}」不在项目 HTML 原型端中`,
      );
    if (route.route !== undefined && !validRoute(route.route))
      throw new Error('prototypeRoute.route 无效');
    return;
  }
  if (route.route !== undefined)
    throw new Error('结构化原型路由不支持 route 路径');
  if (route.surfaceId === undefined) {
    if (route.pageId !== undefined || route.state !== undefined)
      throw new Error('prototypeRoute 缺少 surfaceId');
    return;
  }
  const surface = project.prototype?.surfaces?.find(
    (item) => item.id === route.surfaceId,
  );
  if (!surface)
    throw new Error(`prototypeRoute.surfaceId「${route.surfaceId}」不存在`);
  if (route.pageId === undefined) {
    if (route.state !== undefined)
      throw new Error('prototypeRoute 缺少 pageId');
    return;
  }
  const page = surface.pages.find((item) => item.id === route.pageId);
  if (!page) throw new Error(`prototypeRoute.pageId「${route.pageId}」不存在`);
  if (route.state !== undefined && !page.states.includes(route.state))
    throw new Error(`prototypeRoute.state「${route.state}」不存在`);
}

function parsePrototypePlaceholder(href) {
  const params = new URLSearchParams(
    href.slice('prototype:'.length).replace(/^\?/, ''),
  );
  const surface = params.get('surface') ?? undefined;
  const route = params.get('route');
  if (!route || !validRoute(route)) throw new Error(`原型链接无效: ${href}`);
  if (surface !== undefined && !safeId.test(surface))
    throw new Error(`原型链接 surface 无效: ${href}`);
  return { ...(surface ? { surface } : {}), route };
}

function codeMask(lines) {
  const masked = new Set();
  let fence;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (opening) {
      masked.add(index);
      if (!fence)
        fence = { character: opening[1][0], length: opening[1].length };
      else if (
        opening[1][0] === fence.character &&
        opening[1].length >= fence.length
      )
        fence = undefined;
      continue;
    }
    if (fence) masked.add(index);
  }
  return masked;
}

async function preparePrototypeRefs(project, projectDir, markdown) {
  const lines = markdown.split(/\r?\n/);
  const masked = codeMask(lines);
  const html = project.htmlPrototype;
  const checkedFiles = new Map();
  const refs = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (masked.has(index)) continue;
    for (const match of (lines[index] ?? '').matchAll(
      /\[原型\]\((prototype:[^)]+)\)/g,
    )) {
      const ref = parsePrototypePlaceholder(match[1]);
      if (!html)
        throw new Error(
          `第 ${index + 1} 行: 项目没有 HTML 原型，无法导入 prototype: 占位 ${ref.route}`,
        );
      if (
        ref.surface &&
        !html.surfaces?.some((surface) => surface.id === ref.surface)
      )
        throw new Error(
          `第 ${index + 1} 行: 原型端「${ref.surface}」不在项目 HTML 原型端中`,
        );
      const file = join(
        projectDir,
        ref.surface ? `prototype-${ref.surface}.html` : 'prototype.html',
      );
      if (!checkedFiles.has(file)) {
        const info = await stat(file).catch(() => undefined);
        if (!info?.isFile())
          throw new Error(
            `找不到原型文件：${ref.surface ? `prototype-${ref.surface}.html` : 'prototype.html'}`,
          );
        const source = await readFile(file, 'utf8');
        if (
          !source.includes('__workbenchRoute') &&
          !source.includes('__protoRoute')
        )
          throw new Error(
            `原型文件 ${basename(file)} 未读取 window.__workbenchRoute，无法按路由进入状态`,
          );
        checkedFiles.set(file, true);
      }
      refs.push(ref);
    }
  }
  return refs;
}

function transformMarkdown(projectId, markdown, assetNames) {
  const lines = markdown.split(/\r?\n/);
  const masked = codeMask(lines);
  return lines
    .map((line, index) => {
      if (masked.has(index)) return line;
      let next = line;
      for (const match of line.matchAll(/!\[([^\]]*)\]\(assets\/([^)]+)\)/g)) {
        const target = assetNames.get(match[2]);
        if (!target) throw new Error(`图片 ${match[2]} 没有对应导入文件`);
        next = next.replace(match[0], `![${match[1]}](assets/${target})`);
      }
      for (const match of line.matchAll(/\[原型\]\((prototype:[^)]+)\)/g)) {
        const ref = parsePrototypePlaceholder(match[1]);
        const query = new URLSearchParams();
        if (ref.surface) query.set('surface', ref.surface);
        query.set('route', ref.route);
        next = next.replace(
          match[0],
          `[原型](/api/projects/${encodeURIComponent(projectId)}/prototype?${query.toString()})`,
        );
      }
      return next;
    })
    .join('\n');
}

function safeAssetName(filename, ext) {
  if (safeAsset.test(filename)) return filename;
  const stem = filename
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${stem || 'image'}.${ext === 'jpeg' ? 'jpg' : ext}`;
}

async function prepareAssets(sourceDir, projectDir, markdown) {
  const assetsDir = join(projectDir, 'assets');
  const sources = new Map();
  const lines = markdown.split(/\r?\n/);
  const masked = codeMask(lines);
  for (let index = 0; index < lines.length; index += 1) {
    if (masked.has(index)) continue;
    for (const match of (lines[index] ?? '').matchAll(
      /!\[[^\]]*\]\(assets\/([^)]+)\)/g,
    )) {
      const filename = match[1];
      if (!sources.has(filename)) {
        const sourcePath = join(sourceDir, 'assets', filename);
        const info = await lstat(sourcePath).catch(() => undefined);
        if (!info?.isFile())
          throw new Error(`找不到图片或不是普通文件：assets/${filename}`);
        if (info.isSymbolicLink())
          throw new Error(`图片不能是符号链接：assets/${filename}`);
        if (info.size > 12 * 1024 * 1024)
          throw new Error(`图片超过 12 MB：assets/${filename}`);
        const bytes = await readFile(sourcePath);
        sources.set(filename, bytes);
      }
    }
  }
  const names = new Map();
  const writes = [];
  const used = new Set();
  for (const [filename, bytes] of sources) {
    const ext = extensionFor(filename);
    let target = safeAssetName(filename, ext);
    const digest = createHash('sha256')
      .update(bytes)
      .digest('hex')
      .slice(0, 10);
    const existingPath = join(assetsDir, target);
    const existing = await lstat(existingPath).catch(() => undefined);
    if (existing) {
      if (!existing.isFile() || existing.isSymbolicLink())
        throw new Error(`工作台附件位置不是普通文件：assets/${target}`);
      const same = (await readFile(existingPath)).equals(bytes);
      if (!same) {
        const base = target.replace(/\.[^.]+$/, '');
        target = `${base}-${digest}.${ext}`;
      }
    }
    if (used.has(target))
      throw new Error(`两个不同图片映射到同一附件名：${target}`);
    used.add(target);
    const targetPath = join(assetsDir, target);
    const targetInfo = await lstat(targetPath).catch(() => undefined);
    if (targetInfo) {
      if (!targetInfo.isFile() || targetInfo.isSymbolicLink())
        throw new Error(`工作台附件位置不是普通文件：assets/${target}`);
      if (!(await readFile(targetPath)).equals(bytes))
        throw new Error(`工作台已有不同内容的附件：assets/${target}`);
    } else {
      writes.push({ path: targetPath, bytes });
    }
    names.set(filename, target);
  }
  return { names, writes };
}

async function atomicWrite(path, bytes) {
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, bytes, { mode: 0o600, flag: 'wx' });
  try {
    await rename(temp, path);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

async function backupExisting(workbenchRoot, projectDir, docId) {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:.TZ]/g, '')
    .slice(0, 14);
  const backupDir = join(
    workbenchRoot,
    'backups',
    `handoff-${docId}-${stamp}-${process.pid}`,
  );
  await mkdir(join(backupDir, 'docs'), { recursive: true, mode: 0o700 });
  const docPath = join(projectDir, 'docs', `${docId}.md`);
  const projectPath = join(projectDir, 'project.json');
  if (
    await lstat(docPath).then(
      () => true,
      () => false,
    )
  ) {
    await copyFile(docPath, join(backupDir, 'docs', `${docId}.md`));
  }
  await copyFile(projectPath, join(backupDir, 'project.json'));
  return backupDir;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const check = spawnSync(process.execPath, [validator, options.target], {
    stdio: 'inherit',
  });
  if (check.status !== 0) process.exit(check.status ?? 1);

  const workbenchRoot = resolve(
    options.workbenchRoot ??
      process.env.PM_WORKBENCH_HOME?.trim() ??
      join(process.env.HOME ?? '', '.local', 'share', 'pm-copilot-workbench'),
  );
  const {
    id: projectId,
    project,
    dir: projectDir,
  } = await resolveProject(workbenchRoot, options.project, options.repo);
  const handoff = JSON.parse(
    await readFile(join(options.target, 'handoff.json'), 'utf8'),
  );
  const sourceMarkdown = await readFile(
    join(options.target, 'requirement.md'),
    'utf8',
  );
  const title = sourceMarkdown
    .split(/\r?\n/)
    .find((line) => line.trim())
    .replace(/^#\s+/, '')
    .trim();
  const route = normalizeRouteObject(handoff.prototypeRoute);
  assertDefaultRoute(project, route);

  const allowedCategories = [
    ...new Set([
      ...(project.categories ?? defaultCategories),
      ...(project.documents ?? []).map((doc) => doc.category),
    ]),
  ];
  if (!allowedCategories.includes(handoff.category))
    throw new Error(
      `handoff.json 的 category「${handoff.category}」不是工作台项目可用分类。可选：${allowedCategories.join('、')}`,
    );
  if (title.length > 240) throw new Error('需求标题过长');
  if (sourceMarkdown.length > 300_000) throw new Error('需求正文过长');

  await preparePrototypeRefs(project, projectDir, sourceMarkdown);
  const { names: assetNames, writes: assetWrites } = await prepareAssets(
    options.target,
    projectDir,
    sourceMarkdown,
  );
  const body = transformMarkdown(projectId, sourceMarkdown, assetNames);

  const documents = Array.isArray(project.documents) ? project.documents : [];
  const existing = documents.find((doc) => doc.id === handoff.id);
  const docPath = join(projectDir, 'docs', `${handoff.id}.md`);
  let existingBody;
  if (existing)
    existingBody = await readFile(docPath, 'utf8').catch(() => undefined);
  const sameBody = existing ? existingBody === body : false;
  if (existing && !sameBody && !options.replace)
    throw Object.assign(
      new Error(
        `工作台已存在同 ID 文档「${handoff.id}」，但正文内容不同。为避免覆盖工作台里的手工修改，本次没有写入。\n` +
          `请先核对差异；确认用业务仓库版本覆盖时，在命令后加 --replace（会自动备份旧文档和 project.json）。` +
          `如果这是另一份新需求，请修改 handoff.json 的 id。`,
      ),
      { exitCode: 3 },
    );
  if (existing && !sameBody && existingBody === undefined)
    throw new Error(
      `工作台元数据有「${handoff.id}」，但 docs/${handoff.id}.md 不存在，请先检查工作台资料`,
    );

  const nextDoc = {
    ...(existing ?? {}),
    id: handoff.id,
    title,
    category: handoff.category,
    status: handoff.status,
    priority: handoff.priority,
    ...(route ? { prototypeRoute: route } : {}),
  };
  if (!route) delete nextDoc.prototypeRoute;
  const nextDocuments = existing
    ? documents.map((doc) => (doc.id === handoff.id ? nextDoc : doc))
    : [...documents, nextDoc];
  const nextProject = { ...project, documents: nextDocuments };

  const changes = [];
  if (!existing)
    changes.push(`新增文档 docs/${handoff.id}.md 与 project.json 元数据`);
  else {
    if (!sameBody) changes.push(`覆盖 docs/${handoff.id}.md（--replace）`);
    if (JSON.stringify(existing) !== JSON.stringify(nextDoc))
      changes.push('更新 project.json 中的文档元数据');
  }
  if (assetWrites.length)
    changes.push(`写入 ${assetWrites.length} 个附件到 assets/`);

  if (options.dryRun) {
    console.log(`\n[dry-run] 工作台项目：${project.name} (${projectId})`);
    console.log(`文档：docs/${handoff.id}.md`);
    console.log(
      `变化：${changes.length ? changes.join('；') : '无（内容与元数据一致）'}`,
    );
    console.log(
      `白板：${process.env.PM_WORKBENCH_URL ?? 'http://127.0.0.1:57402'}/canvas/r/${projectId}/${handoff.id}`,
    );
    return;
  }

  let backupDir;
  if (existing && !sameBody) {
    backupDir = await backupExisting(workbenchRoot, projectDir, handoff.id);
  }
  if (assetWrites.length) {
    const assetsDir = join(projectDir, 'assets');
    await mkdir(assetsDir, { recursive: true, mode: 0o700 });
    for (const write of assetWrites) await atomicWrite(write.path, write.bytes);
  }
  if (!sameBody) {
    await mkdir(join(projectDir, 'docs'), { recursive: true, mode: 0o700 });
    await atomicWrite(docPath, body);
  }
  if (
    !existing ||
    !sameBody ||
    JSON.stringify(existing) !== JSON.stringify(nextDoc)
  ) {
    await atomicWrite(
      join(projectDir, 'project.json'),
      `${JSON.stringify(nextProject, null, 2)}\n`,
    );
  }

  console.log(`\n导入成功：${project.name} / ${nextDoc.title}`);
  console.log(`文档：docs/${handoff.id}.md`);
  console.log(
    `变化：${changes.length ? changes.join('；') : '无（内容与元数据一致）'}`,
  );
  if (backupDir) console.log(`旧稿备份：${backupDir}`);
  console.log(
    `白板：${process.env.PM_WORKBENCH_URL ?? 'http://127.0.0.1:57402'}/canvas/r/${projectId}/${handoff.id}`,
  );
  // Only query a running workbench when it uses the same data root. A custom
  // --workbench-root is an isolated copy; probing the default port would read
  // the real workspace and mislead the user.
  const sameRoot =
    resolve(
      process.env.PM_WORKBENCH_HOME?.trim() ??
        join(process.env.HOME ?? '', '.local', 'share', 'pm-copilot-workbench'),
    ) === workbenchRoot;
  if (sameRoot) {
    const origin = (
      process.env.PM_WORKBENCH_URL ?? 'http://127.0.0.1:57402'
    ).replace(/\/$/, '');
    let served = false;
    try {
      const response = await fetch(`${origin}/api/workspace`, {
        signal: AbortSignal.timeout(3000),
      });
      served = response.ok;
      if (!response.ok)
        console.warn(
          `\n已写入文件，但工作台返回 HTTP ${response.status}；刷新前请检查工作区是否有效。`,
        );
    } catch {
      console.warn(
        '\n已写入文件；未检测到正在运行的本机工作台，启动/刷新后即可在 /canvas 查看。',
      );
    }
    if (served) {
      const page = await fetch(
        `${origin}/api/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(handoff.id)}`,
        { signal: AbortSignal.timeout(3000) },
      ).catch(() => undefined);
      if (page?.ok) {
        const data = await page.json();
        if (data?.document?.body !== undefined && data.document.body !== body)
          console.warn(
            '工作台读取到的正文与刚写入的文件不同，请稍后重试或在白板中确认。',
          );
      } else if (page) {
        console.warn(
          `已写入文件，但工作台尚未读到该文档（HTTP ${page.status}）；稍后刷新。`,
        );
      }
    }
  }
  console.log('未改业务仓库。');
}

main().catch((error) => {
  console.error(`\n导入失败：${error.message ?? error}`);
  process.exit(error.exitCode ?? 1);
});
