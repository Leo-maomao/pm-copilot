import { createHash, randomBytes } from 'node:crypto';
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export function getConfigPath(env = process.env) {
  return (
    env.PM_COPILOT_CONFIG_PATH ??
    join(env.HOME ?? homedir(), '.config', 'pm-copilot', 'config.json')
  );
}

export async function readLocalConfig(configPath = getConfigPath()) {
  try {
    const value = JSON.parse(await readFile(configPath, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('PM Copilot local config must be an object.');
    }
    return value;
  } catch (caught) {
    if (caught?.code === 'ENOENT') return {};
    throw caught;
  }
}

export async function writeAtomic(filename, content) {
  await mkdir(dirname(filename), { recursive: true });
  const temporary = `${filename}.${process.pid}-${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, content, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await rename(temporary, filename);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function configureLocalConfig(
  patch,
  { configPath = getConfigPath() } = {},
) {
  const config = { ...(await readLocalConfig(configPath)), ...patch };
  await writeAtomic(configPath, `${JSON.stringify(config, null, 2)}\n`);
  return config;
}

export async function resolveLibraryRoot(
  repositoryRoot,
  { configPath, env = process.env } = {},
) {
  const config = await readLocalConfig(configPath ?? getConfigPath(env));
  const configured = env.PM_COPILOT_LIBRARY_ROOT ?? config.libraryRoot;
  if (
    configured !== undefined &&
    (typeof configured !== 'string' || !configured.trim())
  ) {
    throw new Error('PM Copilot libraryRoot must be a nonempty path.');
  }
  return resolve(configured ?? join(repositoryRoot, 'requirements'));
}

export function contentRevision(content) {
  return createHash('sha256').update(content).digest('hex');
}

export class RevisionConflictError extends Error {
  constructor() {
    super('需求已被其他窗口或插件修改。草稿已保留，请刷新后核对再保存。');
    this.name = 'RevisionConflictError';
  }
}

export function assertRevision(content, expected) {
  if (expected !== undefined && expected !== contentRevision(content)) {
    throw new RevisionConflictError();
  }
}

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (caught) {
    return caught?.code !== 'ESRCH';
  }
}

async function lockParticipants(directory) {
  const participants = [];
  for (const filename of await readdir(directory)) {
    if (!filename.endsWith('.json')) continue;
    const path = join(directory, filename);
    let participant;
    try {
      participant = JSON.parse(await readFile(path, 'utf8'));
    } catch (caught) {
      if (caught?.code === 'ENOENT') continue;
      throw caught;
    }
    if (!processIsAlive(participant.pid)) {
      await rm(path, { force: true });
      continue;
    }
    participants.push(participant);
  }
  return participants;
}

export async function withLibraryLock(
  libraryRoot,
  operation,
  { timeoutMs = 15000 } = {},
) {
  const directory = join(libraryRoot, '.manager', 'write-lock');
  await mkdir(directory, { recursive: true });
  const owner = {
    pid: process.pid,
    nonce: randomBytes(16).toString('hex'),
    ticket: 0,
  };
  const filename = join(directory, `${owner.pid}-${owner.nonce}.json`);
  const started = Date.now();
  try {
    // Lamport's bakery algorithm makes abandoned-owner recovery independent
    // from acquisition. Each contender only removes its own unique file.
    await writeAtomic(filename, JSON.stringify(owner));
    const participants = await lockParticipants(directory);
    owner.ticket =
      Math.max(0, ...participants.map((participant) => participant.ticket)) + 1;
    await writeAtomic(filename, JSON.stringify(owner));
    while (true) {
      const others = (await lockParticipants(directory)).filter(
        (participant) => participant.nonce !== owner.nonce,
      );
      const waiting = others.some(
        (participant) =>
          participant.ticket === 0 ||
          participant.ticket < owner.ticket ||
          (participant.ticket === owner.ticket &&
            participant.nonce < owner.nonce),
      );
      if (!waiting) break;
      if (Date.now() - started >= timeoutMs)
        throw new Error('需求库正在写入，请稍后重试。');
      await delay(20 + Math.floor(Math.random() * 30));
    }
    return await operation();
  } finally {
    await rm(filename, { force: true });
  }
}
