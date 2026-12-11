import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { FeishuTableConfig, FeishuWorkbenchConfig } from './types.js';

const tableKeys: (keyof FeishuTableConfig)[] = [
  'projects',
  'documents',
  'docChunks',
  'prototypeVersions',
  'illustrations',
  'syncRuns',
];

function string(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim())
    throw new Error(`${field} 未配置`);
  return value.trim();
}

export function defaultConfigPath(): string {
  return (
    process.env.FEISHU_WORKBENCH_CONFIG_PATH?.trim() ||
    join(homedir(), '.config', 'pm-copilot', 'feishu-workbench.json')
  );
}

function tables(value: unknown): FeishuTableConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Feishu Workbench tables 未配置');
  const source = value as Record<string, unknown>;
  return {
    projects: string(source.projects, 'tables.projects'),
    documents: string(source.documents, 'tables.documents'),
    docChunks: string(source.docChunks, 'tables.docChunks'),
    prototypeVersions: string(
      source.prototypeVersions,
      'tables.prototypeVersions',
    ),
    illustrations: string(source.illustrations, 'tables.illustrations'),
    syncRuns: string(source.syncRuns, 'tables.syncRuns'),
  };
}

function stringOr(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function withEnvironment(value: unknown): FeishuWorkbenchConfig {
  const source =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const rawTables =
    source.tables && typeof source.tables === 'object'
      ? { ...(source.tables as Record<string, unknown>) }
      : {};
  for (const key of tableKeys) {
    const env = process.env[`FEISHU_WORKBENCH_${key.toUpperCase()}_TABLE_ID`];
    if (env?.trim()) rawTables[key] = env.trim();
  }
  const refreshToken = stringOr(
    process.env.FEISHU_WORKBENCH_REFRESH_TOKEN ?? source.userRefreshToken,
  );
  const appId = stringOr(process.env.FEISHU_WORKBENCH_APP_ID ?? source.appId);
  const appSecret = stringOr(
    process.env.FEISHU_WORKBENCH_APP_SECRET ?? source.appSecret,
  );
  return {
    userAccessToken: string(
      process.env.FEISHU_WORKBENCH_USER_TOKEN ?? source.userAccessToken,
      'userAccessToken',
    ),
    baseAppToken: string(
      process.env.FEISHU_WORKBENCH_BASE_APP_TOKEN ?? source.baseAppToken,
      'baseAppToken',
    ),
    ...(process.env.FEISHU_WORKBENCH_ROOT_FOLDER_TOKEN?.trim() ||
    typeof source.rootFolderToken === 'string'
      ? {
          rootFolderToken: string(
            process.env.FEISHU_WORKBENCH_ROOT_FOLDER_TOKEN ??
              source.rootFolderToken,
            'rootFolderToken',
          ),
        }
      : {}),
    ...(typeof source.workbenchDocumentId === 'string' &&
    source.workbenchDocumentId.trim()
      ? { workbenchDocumentId: source.workbenchDocumentId.trim() }
      : {}),
    ...(typeof source.workbenchBlockId === 'string' &&
    source.workbenchBlockId.trim()
      ? { workbenchBlockId: source.workbenchBlockId.trim() }
      : {}),
    ...(refreshToken ? { userRefreshToken: refreshToken } : {}),
    ...(typeof source.tokenExpiresAt === 'number'
      ? { tokenExpiresAt: source.tokenExpiresAt }
      : {}),
    ...(appId ? { appId } : {}),
    ...(appSecret ? { appSecret } : {}),
    tables: tables(rawTables),
  };
}

export async function loadConfig(
  path = defaultConfigPath(),
): Promise<FeishuWorkbenchConfig> {
  let file: unknown;
  try {
    file = JSON.parse(await readFile(resolve(path), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return withEnvironment(file);
}

export async function saveConfig(
  config: FeishuWorkbenchConfig,
  path = defaultConfigPath(),
): Promise<string> {
  const target = resolve(path);
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`, {
    mode: 0o600,
    flag: 'wx',
  });
  await rename(temporary, target);
  await chmod(target, 0o600);
  return target;
}

export function redactedConfig(config: FeishuWorkbenchConfig) {
  return {
    baseAppToken: config.baseAppToken,
    rootFolderToken: config.rootFolderToken ?? null,
    workbenchDocumentId: config.workbenchDocumentId ?? null,
    workbenchBlockId: config.workbenchBlockId ?? null,
    tables: config.tables,
    userAccessToken: '[configured]',
    tokenExpiresAt: config.tokenExpiresAt ?? null,
    canRefresh: Boolean(config.userRefreshToken && config.appId && config.appSecret),
  };
}
