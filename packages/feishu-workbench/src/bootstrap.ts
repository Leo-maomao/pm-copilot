import { Bitable } from './bitable.js';
import { saveConfig } from './config.js';
import { createFolder } from './drive.js';
import { Feishu } from './legacy/feishu.js';
import type { FeishuWorkbenchConfig, TableKey } from './types.js';
import {
  chunkFields,
  documentFields,
  fieldLabels,
  illustrationFields,
  projectFields,
  prototypeFields,
  syncRunFields,
  tableLabels,
} from './types.js';

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * 少数字段不能是文本：原型版本的「创建日期」要给飞书原生图表的趋势轴用，
 * 必须是日期类型，否则折线图无法按时间聚合。
 */
const fieldTypeOverrides: Partial<
  Record<TableKey, Record<string, { type: number; property?: unknown }>>
> = {
  prototypeVersions: {
    createdAtDate: {
      type: 5,
      property: { date_formatter: 'yyyy/MM/dd HH:mm', auto_fill: false },
    },
  },
};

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
  const table = async (key: TableKey, fields: readonly string[]) => {
    const tableId = existing.get(tableLabels[key]);
    const labels = fields.map((field) => fieldLabels[key][field] ?? field);
    if (!tableId) return db.createTable(tableLabels[key], labels);
    // 已有的库可能缺后来新增的字段（负责人姓名、最近需求等），补上不重排
    const present = new Set(
      (await db.listFields(tableId)).map((field) => field.name),
    );
    for (const field of fields) {
      const label = fieldLabels[key][field] ?? field;
      if (present.has(label)) continue;
      await db.createField(tableId, label, fieldTypeOverrides[key]?.[field]);
    }
    return tableId;
  };
  const tables = {
    projects: await table('projects', projectFields),
    documents: await table('documents', documentFields),
    docChunks: await table('docChunks', chunkFields),
    prototypeVersions: await table('prototypeVersions', prototypeFields),
    illustrations: await table('illustrations', illustrationFields),
    syncRuns: await table('syncRuns', syncRunFields),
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
