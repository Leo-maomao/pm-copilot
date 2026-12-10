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
  baseName?: string;
  rootFolderToken?: string;
  configPath?: string;
}): Promise<FeishuWorkbenchConfig> {
  const token = input.userAccessToken.trim();
  if (!token) throw new Error('userAccessToken 不能为空');
  const client = new Feishu(token);
  const name = input.baseName?.trim() || 'PM Copilot 飞书工作台';
  const data = await client.json('bitable/v1/apps', {}, 'POST', {
    name,
    ...(input.rootFolderToken ? { folder_token: input.rootFolderToken } : {}),
  });
  const app = object(data.app);
  const baseAppToken =
    typeof app.app_token === 'string' ? app.app_token.trim() : '';
  if (!baseAppToken) throw new Error('飞书未返回多维表格 app_token');
  const db = new Bitable(client, baseAppToken);
  const tables = {
    projects: await db.createTable('Projects', [...projectFields]),
    documents: await db.createTable('Documents', [...documentFields]),
    docChunks: await db.createTable('DocChunks', [...chunkFields]),
    prototypeVersions: await db.createTable('PrototypeVersions', [
      ...prototypeFields,
    ]),
    illustrations: await db.createTable('Illustrations', [
      ...illustrationFields,
    ]),
    syncRuns: await db.createTable('SyncRuns', [...syncRunFields]),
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
