#!/usr/bin/env node
/**
 * 把「项目」「原型版本」两张表的主字段从 uuid 换成人类可读的名称。
 *
 * 飞书多维表格的主字段（第一列）不能隐藏、不能删除、不能在界面上换位，
 * 只能通过 OpenAPI 做一次原子迁移：
 *   1. 新建临时字段，保存原来的 uuid；
 *   2. 把主字段的值改写成名称；
 *   3. 删除原来的名称字段；
 *   4. 主字段改名为「项目名称 / 版本说明」，临时字段改名为「项目标识 / 版本标识」。
 *
 * 用法：
 *   node packages/feishu-workbench/scripts/migrate-primary-fields.mjs --dry-run
 *   node packages/feishu-workbench/scripts/migrate-primary-fields.mjs --yes
 *
 * 令牌读取顺序：FEISHU_WORKBENCH_USER_TOKEN > 配置文件里的 userAccessToken。
 * 迁移前先做 dry-run，确认计划无误再加 --yes。
 */
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run') || !args.has('--yes');

const SPECS = [
  { table: 'projects', nameField: '项目名称', idField: '项目标识' },
  { table: 'prototypeVersions', nameField: '版本说明', idField: '版本标识' },
];

function configPath() {
  return (
    process.env.FEISHU_WORKBENCH_CONFIG ??
    join(homedir(), '.config', 'pm-copilot', 'feishu-workbench.json')
  );
}

async function loadConfig() {
  const raw = await readFile(configPath(), 'utf8');
  return JSON.parse(raw);
}

export function planMigration(fields, spec) {
  const primary = fields[0];
  if (!primary) return { status: 'skip', reason: '没有字段' };
  if (primary.field_name === spec.nameField)
    return { status: 'skip', reason: `主字段已经是「${spec.nameField}」` };
  const nameField = fields.find((f) => f.field_name === spec.nameField);
  if (!nameField)
    return {
      status: 'skip',
      reason: `找不到「${spec.nameField}」，主字段是「${primary.field_name}」`,
    };
  const existingId = fields.find((f) => f.field_name === spec.idField);
  if (existingId && existingId.field_id !== primary.field_id)
    return {
      status: 'skip',
      reason: `「${spec.idField}」已经是独立字段，疑似已迁移`,
    };
  return { status: 'run', primary, nameField };
}

export async function migrateTable(api, spec, { dryRun = true } = {}) {
  const fields = await api.listFields(spec.tableId);
  const planResult = planMigration(fields, spec);
  if (planResult.status === 'skip')
    return { table: spec.table, skipped: planResult.reason };
  const { primary, nameField } = planResult;
  const records = await api.listRecords(spec.tableId);
  const tempName = `__${spec.idField}_migrate`;
  if (dryRun)
    return {
      table: spec.table,
      dryRun: true,
      primary: primary.field_name,
      nameField: spec.nameField,
      records: records.length,
      sample: records.slice(0, 3).map((record) => ({
        recordId: record.record_id,
        from: record.fields?.[primary.field_name],
        to: record.fields?.[spec.nameField],
      })),
    };
  const temp = await api.createField(spec.tableId, tempName);
  for (const record of records) {
    await api.updateRecord(spec.tableId, record.record_id, {
      [tempName]: record.fields?.[primary.field_name] ?? '',
      [primary.field_name]: record.fields?.[spec.nameField] ?? '',
    });
  }
  await api.deleteField(spec.tableId, nameField.field_id);
  await api.renameField(spec.tableId, primary.field_id, spec.nameField);
  await api.renameField(spec.tableId, temp.field_id, spec.idField);
  const after = await api.listFields(spec.tableId);
  const migrated = await api.listRecords(spec.tableId);
  return {
    table: spec.table,
    primary: after[0]?.field_name,
    primaryValue: migrated[0]?.fields?.[after[0]?.field_name ?? ''],
    idValue: migrated[0]?.fields?.[spec.idField],
    records: migrated.length,
  };
}

async function main() {
  const config = await loadConfig();
  const token =
     process.env.FEISHU_WORKBENCH_USER_TOKEN?.trim() ||
     config.userAccessToken?.trim();
  if (!token) throw new Error('缺少飞书 user token');

  const app = config.baseAppToken;
  const headers = {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
  };

  const call = async (path, init = {}) => {
    const response = await fetch(`https://open.feishu.cn/open-apis/${path}`, {
      ...init,
      headers,
    });
    const data = await response.json();
    if (data.code !== 0) {
      throw new Error(`${path} -> ${data.code} ${data.msg}`);
    }
    return data.data;
  };

  const base = (tableId) => `bitable/v1/apps/${app}/tables/${tableId}`;

  const api = {
    listFields: async (tableId) =>
      (await call(`${base(tableId)}/fields?page_size=100`)).items ?? [],
    createField: async (tableId, name) =>
      (await call(`${base(tableId)}/fields`, {
        method: 'POST',
        body: JSON.stringify({ field_name: name, type: 1 }),
      })).field,
    renameField: async (tableId, fieldId, name) =>
      call(`${base(tableId)}/fields/${fieldId}`, {
        method: 'PUT',
        body: JSON.stringify({ field_name: name, type: 1 }),
      }),
    deleteField: async (tableId, fieldId) =>
      call(`${base(tableId)}/fields/${fieldId}`, { method: 'DELETE' }),
    listRecords: async (tableId) =>
      (await call(`${base(tableId)}/records?page_size=500`)).items ?? [],
    updateRecord: async (tableId, recordId, fields) =>
      call(`${base(tableId)}/records/${recordId}`, {
        method: 'PUT',
        body: JSON.stringify({ fields }),
      }),
  };

  const results = [];
  for (const spec of SPECS) {
    const tableId = config.tables?.[spec.table];
    if (!tableId) {
      results.push({ table: spec.table, skipped: '配置里没有表 id' });
      continue;
    }
    results.push(
      await migrateTable(api, { ...spec, tableId }, { dryRun }),
    );
  }
  console.log(JSON.stringify(results, null, 2));
  if (dryRun) console.log('\n以上为 dry-run，未写入。确认后加 --yes 执行。');
}

if (process.argv[1] && process.argv[1].endsWith('migrate-primary-fields.mjs')) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
