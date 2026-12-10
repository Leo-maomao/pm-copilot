import { Bitable } from './bitable.js';
import { saveConfig } from './config.js';
import { createFolder } from './drive.js';
import { Feishu } from './legacy/feishu.js';
import type { FeishuWorkbenchConfig } from './types.js';
import {
  chunkFields,
  documentFields,
  illustrationFields,
  projectFields,
  prototypeFields,
  syncRunFields,
} from './types.js';

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export async function bootstrapWorkspace(input: {
  userAccessToken: string;
  baseAppToken?: string;
  baseName?: string;
  rootFolderToken?: string;
  configPath?: string;
}): Promise<FeishuWorkbenchConfig> {
  const token = input.userAccessToken.trim();
  if (!token) throw new Error('userAccessToken 不能为空');
  const client = new Feishu(token);
  let baseAppToken = input.baseAppToken?.trim() ?? '';
  if (!baseAppToken) {
    const name = input.baseName?.trim() || 'PM Copilot 飞书工作台';
    const data = await client.json('bitable/v1/apps', {}, 'POST', {
      name,
      ...(input.rootFolderToken ? { folder_token: input.rootFolderToken } : {}),
    });
    const app = object(data.app);
    baseAppToken =
      typeof app.app_token === 'string' ? app.app_token.trim() : '';
  }
  if (!baseAppToken) throw new Error('飞书未返回多维表格 app_token');
  const db = new Bitable(client, baseAppToken);
  const existing = new Map(
    (await db.listTables()).map((table) => [table.name, table.tableId]),
  );
  const table = async (name: string, fields: string[]) =>
    existing.get(name) ?? (await db.createTable(name, fields));
  const tables = {
    projects: await table('Projects', [...projectFields]),
    documents: await table('Documents', [...documentFields]),
    docChunks: await table('DocChunks', [...chunkFields]),
    prototypeVersions: await table('PrototypeVersions', [...prototypeFields]),
    illustrations: await table('Illustrations', [...illustrationFields]),
    syncRuns: await table('SyncRuns', [...syncRunFields]),
  };
  let rootFolderToken = input.rootFolderToken?.trim();
  if (!rootFolderToken) {
    rootFolderToken = await createFolder(client, 'PM Copilot');
  }
  const config: FeishuWorkbenchConfig = {
    userAccessToken: token,
    baseAppToken,
    rootFolderToken,
    tables,
  };
  if (input.configPath) await saveConfig(config, input.configPath);
  else await saveConfig(config);
  return config;
}
