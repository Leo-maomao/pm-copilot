import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';

type Version = { hash: string | null; savedAt: number };
type WorkspaceFile = { bytes: Buffer; version: Version };
type Files = Map<string, WorkspaceFile>;
type Versions = Map<string, Version>;
type State = { repository: string; entries: Versions };
const prefix = 'workspace-data/';
const metadataPath = `${prefix}.sync-meta.json`;
const localState = '.git-sync-state.json';
const safeId = '[a-z0-9][a-z0-9_-]{0,95}';
const pathPattern = new RegExp(
  `^projects/${safeId}/(?:project\\.json|docs/${safeId}\\.md|assets/[a-z0-9][a-z0-9_-]{0,124}\\.(?:png|jpg|jpeg|webp|gif))$`,
);
const limitTotal = 100 * 1024 * 1024;
const limitFile = 10 * 1024 * 1024;
const limitFiles = 2000;
// This repository hosts the tool itself; project data must never sync back into it.
const policyBlockedRepository = '';

function githubToken(): string {
  return process.env.PM_WORKBENCH_GITHUB_TOKEN?.trim() ?? '';
}

function allowlistedRepository(): string {
  return process.env.PM_WORKBENCH_GITHUB_REPOSITORY?.trim().toLowerCase() ?? '';
}

export function gitConfigured(): boolean {
  const checkout = process.env.PM_WORKBENCH_GIT_REPO?.trim() ?? '';
  return (
    isAbsolute(checkout) &&
    existsSync(checkout) &&
    !!githubToken() &&
    /^[a-z0-9-]{1,39}\/[a-z0-9_.-]{1,100}$/.test(allowlistedRepository())
  );
}

function safePath(path: string): boolean {
  return pathPattern.test(path) && !path.endsWith('\n');
}

function sha(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function absent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

function ordered<T>(values: Map<string, T>): [string, T][] {
  return [...values].sort(([left], [right]) => left.localeCompare(right, 'en'));
}

function encode(state: State): Buffer {
  return Buffer.from(
    JSON.stringify({
      version: 1,
      repository: state.repository,
      entries: ordered(state.entries),
    }),
  );
}

function decode(bytes: Buffer, repository: string): State {
  const value = JSON.parse(bytes.toString('utf8')) as {
    version?: unknown;
    repository?: unknown;
    entries?: unknown;
  };
  if (
    value.version !== 1 ||
    value.repository !== repository ||
    !Array.isArray(value.entries) ||
    value.entries.length > 4 * limitFiles
  ) {
    throw new Error('Git 同步记录格式不受支持，或属于另一个仓库。');
  }
  const entries: Versions = new Map();
  for (const raw of value.entries) {
    if (!Array.isArray(raw) || raw.length !== 2)
      throw new Error('Git 同步记录损坏。');
    const [path, version] = raw as [unknown, unknown];
    if (
      typeof path !== 'string' ||
      !safePath(path) ||
      entries.has(path) ||
      !version ||
      typeof version !== 'object'
    ) {
      throw new Error('Git 同步记录含有无效路径或版本。');
    }
    const { hash, savedAt } = version as Partial<Version>;
    if (
      (hash !== null &&
        (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) ||
      typeof savedAt !== 'number' ||
      !Number.isSafeInteger(savedAt) ||
      savedAt < 0 ||
      savedAt > Date.now() + 60_000
    )
      throw new Error('Git 同步记录含有无效哈希或保存时间。');
    entries.set(path, { hash, savedAt });
  }
  return { repository, entries };
}

function hasSameVersion(
  left: Version | undefined,
  right: Version | undefined,
): boolean {
  return (left?.hash ?? null) === (right?.hash ?? null);
}

function chooseIdentical(
  left: Version | undefined,
  right: Version | undefined,
): Version | undefined {
  if (!left || !right) return left ?? right;
  const times = [left.savedAt, right.savedAt].filter((time) => time > 0);
  return { hash: left.hash, savedAt: times.length ? Math.min(...times) : 0 };
}

export function reconcileWorkspace(
  local: Files,
  remote: Files,
  base: Versions,
  remoteMetadata: Versions,
): { files: Files; entries: Versions } {
  const files: Files = new Map();
  const entries: Versions = new Map();
  const paths = new Set([
    ...local.keys(),
    ...remote.keys(),
    ...base.keys(),
    ...remoteMetadata.keys(),
  ]);
  for (const path of paths) {
    const localEntry = local.get(path);
    const remoteEntry = remote.get(path);
    const before = base.get(path);
    const localVersion =
      localEntry?.version ??
      (before?.hash ? { hash: null, savedAt: 0 } : before);
    const remoteVersion = remoteEntry?.version ?? remoteMetadata.get(path);
    let winner: Version | undefined;
    if (hasSameVersion(localVersion, remoteVersion)) {
      winner = chooseIdentical(localVersion, remoteVersion);
    } else if (hasSameVersion(localVersion, before)) {
      winner = remoteVersion;
    } else if (hasSameVersion(remoteVersion, before)) {
      winner = localVersion;
    } else if (
      localVersion &&
      remoteVersion &&
      localVersion.savedAt > 0 &&
      remoteVersion.savedAt > 0 &&
      Math.abs(localVersion.savedAt - remoteVersion.savedAt) >= 1000
    ) {
      winner =
        localVersion.savedAt > remoteVersion.savedAt
          ? localVersion
          : remoteVersion;
    } else {
      throw new Error(
        `「${path}」两端均发生修改，无法可靠判定最后一次保存。请先确认保留口径，未同步任何项目资料。`,
      );
    }
    if (!winner) continue;
    if (winner.hash === null && winner.savedAt === 0)
      winner = { hash: null, savedAt: Date.now() };
    entries.set(path, winner);
    if (winner.hash !== null) {
      const file = [localEntry, remoteEntry].find(
        (item) => item?.version.hash === winner?.hash,
      );
      if (!file) throw new Error('未找到 Git 同步目标版本。');
      files.set(path, { bytes: file.bytes, version: winner });
    }
  }
  if (
    entries.size > 4 * limitFiles ||
    files.size > limitFiles ||
    [...files.values()].reduce((total, item) => total + item.bytes.length, 0) >
      limitTotal
  ) {
    throw new Error('合并后的项目资料超过 Git 同步容量。');
  }
  return { files, entries };
}

async function scanLocal(root: string): Promise<Files> {
  const files: Files = new Map();
  let total = 0;
  async function visit(path: string, depth: number): Promise<void> {
    const full = join(root, path);
    const info = await lstat(full);
    if (info.isSymbolicLink())
      throw new Error('工作台目录含符号链接，未读取文件。');
    if (
      info.isDirectory() &&
      (depth === 1 ||
        (depth === 2 && new RegExp(`^projects/${safeId}$`).test(path)) ||
        (depth === 3 && /\/(docs|assets)$/.test(path)))
    ) {
      for (const entry of await readdir(full))
        await visit(`${path}/${entry}`, depth + 1);
    } else if (
      info.isFile() &&
      safePath(path) &&
      info.nlink === 1 &&
      info.size <= limitFile
    ) {
      total += info.size;
      if (total > limitTotal || files.size >= limitFiles)
        throw new Error('项目资料超过 Git 同步容量。');
      const bytes = await readFile(full);
      files.set(path, {
        bytes,
        version: { hash: sha(bytes), savedAt: Math.floor(info.mtimeMs) },
      });
    } else {
      throw new Error(
        `工作台含不同步的项目文件或目录「${path}」，请移出工作台资料后重试。`,
      );
    }
  }
  try {
    await visit('projects', 1);
  } catch (error) {
    if (!absent(error)) throw error;
    if (await lstat(join(root, 'projects')).catch(() => null)) throw error;
  }
  return files;
}

type GitOptions = {
  input?: string | Buffer;
  authenticated?: boolean;
  max?: number;
};
function runGit(
  cwd: string,
  args: string[],
  options: GitOptions = {},
): Promise<Buffer> {
  const input = options.input;
  const max = options.max ?? 2 * 1024 * 1024;
  const token = options.authenticated ? githubToken() : '';
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_AUTHOR_NAME: 'PM Copilot Workbench',
    GIT_AUTHOR_EMAIL: 'workbench@users.noreply.github.com',
    GIT_COMMITTER_NAME: 'PM Copilot Workbench',
    GIT_COMMITTER_EMAIL: 'workbench@users.noreply.github.com',
    ...(token
      ? {
          GIT_CONFIG_COUNT: '1',
          GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader',
          GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
        }
      : {}),
  };
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 45_000,
    });
    const chunks: Buffer[] = [];
    let size = 0;
    child.on('error', () =>
      reject(new Error('无法执行 Git，请检查 Git 是否已安装与可用。')),
    );
    child.stdout.on('data', (value: Buffer) => {
      size += value.length;
      if (size <= max) chunks.push(value);
      else child.kill();
    });
    child.stdin.on('error', () => {
      /* Process exit is handled below. */
    });
    child.on('close', (code) => {
      if (code === 0 && size <= max) resolve(Buffer.concat(chunks, size));
      else
        reject(
          new Error(
            `Git 操作未完成（${args[0]}）。请检查网络、令牌、权限及远端是否已变化。`,
          ),
        );
    });
    child.stdin.end(input);
  });
}

export function githubRepository(remote: string): {
  slug: string;
  remote: string;
} {
  const match =
    /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([a-zA-Z0-9-]{1,39})\/([a-zA-Z0-9_.-]{1,100})(?:\/)?$/.exec(
      remote,
    );
  const name = match?.[2]?.replace(/\.git$/, '');
  if (!match?.[1] || !name || name === '.' || name === '..')
    throw new Error('同步只支持无内嵌凭据的 github.com Git 远端。');
  const slug = `${match[1]}/${name}`;
  return { slug, remote: `https://github.com/${slug}.git` };
}

async function verifyPrivate(slug: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`https://api.github.com/repos/${slug}`, {
      headers: {
        Authorization: `Bearer ${githubToken()}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error('无法向 GitHub 核实目标仓库可见性，未同步任何项目资料。');
  }
  const detail = (await response.json().catch(() => null)) as {
    id?: number;
    full_name?: string;
    private?: boolean;
    visibility?: string;
  } | null;
  if (
    !response.ok ||
    !detail ||
    !Number.isSafeInteger(detail.id) ||
    !detail.id ||
    typeof detail.full_name !== 'string' ||
    detail.full_name.toLowerCase() !== slug.toLowerCase() ||
    detail.private !== true ||
    detail.visibility !== 'private'
  ) {
    throw new Error('目标仓库未通过 GitHub 私有仓库验证，未同步任何项目资料。');
  }
  return String(detail.id);
}

async function resources(
  bare: string,
  commit: string,
  repository: string,
): Promise<{ files: Files; metadata: Versions }> {
  const listing = (
    await runGit(bare, ['ls-tree', '-r', '-z', commit, '--', prefix])
  ).toString('utf8');
  const files: Files = new Map();
  let metadata: Versions = new Map();
  let metadataFound = false;
  let size = 0;
  for (const item of listing.split('\0').filter(Boolean)) {
    const match = /^([0-9]{6}) ([a-z]+) ([a-f0-9]{40,64})\t([^\r\n]+)$/.exec(
      item,
    );
    const gitPath = match?.[4];
    const oid = match?.[3];
    if (match?.[1] !== '100644' || match[2] !== 'blob' || !gitPath || !oid)
      throw new Error('远端资料包含非普通文件。');
    const path = gitPath.slice(prefix.length);
    if (gitPath !== metadataPath && !safePath(path))
      throw new Error('远端资料包含工作台不支持的路径。');
    if (files.size >= limitFiles)
      throw new Error('远端资料超过 Git 同步容量。');
    const bytes = await runGit(bare, ['cat-file', 'blob', oid], {
      max: limitFile,
    });
    size += bytes.length;
    if (size > limitTotal) throw new Error('远端资料超过 Git 同步容量。');
    if (gitPath === metadataPath) {
      metadata = decode(bytes, repository).entries;
      metadataFound = true;
    } else {
      files.set(path, { bytes, version: { hash: sha(bytes), savedAt: 0 } });
    }
  }
  for (const [path, file] of files) {
    const saved = metadata.get(path);
    if (saved?.hash === file.version.hash) file.version.savedAt = saved.savedAt;
    else if (metadataFound)
      throw new Error('远端资料与同步记录不一致；未覆盖本机资料。');
  }
  for (const [path, info] of metadata) {
    if (info.hash !== null && !files.has(path))
      throw new Error('Git 同步记录引用了缺失的远端资料。');
  }
  return { files, metadata };
}

async function materialize(root: string, files: Files): Promise<void> {
  await mkdir(join(root, 'projects'), { recursive: true, mode: 0o700 });
  for (const [path, file] of files) {
    const destination = join(root, path);
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    await writeFile(destination, file.bytes, { flag: 'wx', mode: 0o600 });
    if (file.version.savedAt)
      await utimes(
        destination,
        file.version.savedAt / 1000,
        file.version.savedAt / 1000,
      );
  }
}

function sameFiles(left: Files, right: Files): boolean {
  return (
    left.size === right.size &&
    [...left].every(([path, file]) =>
      hasSameVersion(file.version, right.get(path)?.version),
    )
  );
}

export async function pushSnapshot(
  bare: string,
  remote: string,
  parent: string,
  previous: Files,
  merged: Files,
  metadata: Buffer,
  beforePush?: () => Promise<void>,
): Promise<boolean> {
  await runGit(bare, ['read-tree', parent]);
  // Feed exact paths and binary blobs to the temporary index; do not check out any repository files or honor their attributes.
  const index: string[] = [];
  for (const path of previous.keys()) {
    if (!merged.has(path))
      index.push(`0 ${'0'.repeat(parent.length)}\t${prefix}${path}\0`);
  }
  for (const [path, item] of merged) {
    if (!hasSameVersion(item.version, previous.get(path)?.version)) {
      const hash = (
        await runGit(bare, ['hash-object', '-w', '--stdin'], {
          input: item.bytes,
        })
      )
        .toString('ascii')
        .trim();
      index.push(`100644 ${hash}\t${prefix}${path}\0`);
    }
  }
  const metadataHash = (
    await runGit(bare, ['hash-object', '-w', '--stdin'], { input: metadata })
  )
    .toString('ascii')
    .trim();
  index.push(`100644 ${metadataHash}\t${metadataPath}\0`);
  await runGit(bare, ['update-index', '-z', '--index-info'], {
    input: index.join(''),
  });
  const tree = (await runGit(bare, ['write-tree'])).toString('ascii').trim();
  const before = (await runGit(bare, ['rev-parse', `${parent}^{tree}`]))
    .toString('ascii')
    .trim();
  if (tree === before) return false;
  const commit = (
    await runGit(bare, ['commit-tree', tree, '-p', parent], {
      input: 'chore: sync product workbench data\n',
    })
  )
    .toString('ascii')
    .trim();
  if (beforePush) await beforePush();
  await runGit(
    bare,
    [
      '-c',
      'http.followRedirects=false',
      'push',
      '--no-verify',
      remote,
      `${commit}:refs/heads/main`,
    ],
    { authenticated: true },
  );
  return true;
}

async function swapLocal(
  root: string,
  stage: string,
  local: Files,
  merged: Files,
): Promise<void> {
  if (sameFiles(local, merged)) return;
  const current = join(root, 'projects');
  const backup = join(stage, 'previous');
  await rename(current, backup).catch((error) => {
    if (!absent(error)) throw error;
  });
  try {
    await rename(join(stage, 'projects'), current);
  } catch (error) {
    await rename(backup, current).catch(() => {});
    throw error;
  }
}

export async function syncGit(
  root: string,
  validate?: (stagedRoot: string) => Promise<void>,
): Promise<{ message: string }> {
  if (!gitConfigured())
    throw new Error(
      '尚未配置 Git 同步。需要绝对路径 PM_WORKBENCH_GIT_REPO、明确允许同步的 PM_WORKBENCH_GITHUB_REPOSITORY 和有目标仓库权限的 PM_WORKBENCH_GITHUB_TOKEN。',
    );
  const checkout = process.env.PM_WORKBENCH_GIT_REPO?.trim() ?? '';
  const workRoot = await realpath(root);
  const [origin, worktree] = await Promise.all([
    runGit(checkout, [
      'config',
      '--local',
      '--no-includes',
      '--get-all',
      'remote.origin.url',
    ]),
    runGit(checkout, ['rev-parse', '--show-toplevel']),
  ]);
  if (
    (await realpath(checkout)) !==
    (await realpath(worktree.toString('utf8').trim()))
  )
    throw new Error('Git 配置必须指向仓库根目录。');
  const { slug, remote } = githubRepository(origin.toString('utf8').trim());
  if (
    slug.toLowerCase() === policyBlockedRepository ||
    slug.toLowerCase().endsWith('/pm-copilot')
  )
    throw new Error(
      'pm-copilot 自身仓库不允许同步项目资料；请配置其它私有仓库。',
    );
  if (slug.toLowerCase() !== allowlistedRepository())
    throw new Error('GitHub 远端与本机明确允许的仓库不一致，未同步任何资料。');
  const repository = await verifyPrivate(slug);
  const local = await scanLocal(workRoot);
  const statePath = join(workRoot, localState);
  const base = await (async () => {
    try {
      const stat = await lstat(statePath);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > limitFile)
        throw new Error('Git 同步记录不是可读普通文件。');
      return decode(await readFile(statePath), repository).entries;
    } catch (error) {
      if (!absent(error)) throw error;
      return new Map<string, Version>();
    }
  })();
  const bare = await mkdtemp(join(tmpdir(), 'pm-workbench-git-'));
  const stage = await mkdtemp(join(workRoot, '.sync-stage-'));
  let keepStage = false;
  try {
    await runGit(bare, ['-c', 'init.templateDir=', 'init', '--bare']);
    await runGit(
      bare,
      [
        '-c',
        'http.followRedirects=false',
        'fetch',
        '--no-tags',
        '--depth=1',
        remote,
        'refs/heads/main:refs/remotes/origin/main',
      ],
      { authenticated: true },
    );
    const parent = (
      await runGit(bare, ['rev-parse', 'refs/remotes/origin/main'])
    )
      .toString('ascii')
      .trim();
    const remoteData = await resources(bare, parent, repository);
    const merged = reconcileWorkspace(
      local,
      remoteData.files,
      base,
      remoteData.metadata,
    );
    await materialize(stage, merged.files);
    if (validate) await validate(stage);
    if (!sameFiles(local, await scanLocal(workRoot)))
      throw new Error('同步期间本机文件发生变化，未覆盖；请重新发起。');
    const metadata = encode({ repository, entries: merged.entries });
    const pushed = await pushSnapshot(
      bare,
      remote,
      parent,
      remoteData.files,
      merged.files,
      metadata,
      async () => {
        if ((await verifyPrivate(slug)) !== repository)
          throw new Error('GitHub 目标仓库身份已变化，未推送资料。');
        if (!sameFiles(local, await scanLocal(workRoot)))
          throw new Error('同步期间本机文件发生变化，未推送资料；请重新发起。');
      },
    );
    if (!sameFiles(local, await scanLocal(workRoot)))
      throw new Error('同步期间本机文件发生变化，未覆盖本机文件；请重新发起。');
    await writeFile(join(stage, localState), metadata, {
      flag: 'wx',
      mode: 0o600,
    });
    try {
      await swapLocal(workRoot, stage, local, merged.files);
      await rename(join(stage, localState), statePath);
    } catch (error) {
      keepStage = true;
      throw new Error(
        '同步结果未完整写回本机，保留了本机恢复副本；请检查工作区磁盘后重试。',
        { cause: error },
      );
    }
    return {
      message:
        pushed || !sameFiles(local, merged.files)
          ? '项目资料已同步到已核实的私有仓库；会话和本机配置未同步。'
          : '没有需要同步的项目资料。',
    };
  } finally {
    await rm(bare, { recursive: true, force: true });
    if (!keepStage) await rm(stage, { recursive: true, force: true });
  }
}
