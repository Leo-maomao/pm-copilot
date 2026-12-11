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

  const base = (tableId) =>
    `bitable/v1/apps/${app}/tables/${tableId}`;
  const listFields = async (tableId) =>
    (await call(`${base(tableId)}/fields?page_size=100`)).items ?? [];
  const createField = async (tableId, name) =>
    (await call(`${base(tableId)}/fields`, {
      method: 'POST',
      body: JSON.stringify({ field_name: name, type: 1 }),
    })).field;
  const renameField = async (tableId, fieldId, name) =>
    call(`${base(tableId)}/fields/${fieldId}`, {
      method: 'PUT',
      body: JSON.stringify({ field_name: name, type: 1 }),
    });
  const deleteField = async (tableId, fieldId) =>
    call(`${base(tableId)}/fields/${fieldId}`, { method: 'DELETE' });
  const listRecords = async (tableId) =>
    (await call(`${base(tableId)}/records?page_size=500`)).items ?? [];
  const updateRecord = async (tableId, recordId, fields) =>
    call(`${base(tableId)}/records/${recordId}`, {
      method: 'PUT',
      body: JSON.stringify({ fields }),
    });

  for (const spec of SPECS) {
    const tableId = config.tables?.[spec.table];
    if (!tableId) {
      console.log(`跳过 ${spec.table}：配置里没有表 id`);
      continue;
    }
    const fields = await listFields(tableId);
    const primary = fields[0];
    if (!primary) {
      console.log(`跳过 ${spec.table}：没有字段`);
      continue;
    }
    if (primary.field_name === spec.nameField) {
      console.log(`跳过 ${spec.table}：主字段已经是「${spec.nameField}」`);
      continue;
    }
    const nameField = fields.find((f) => f.field_name === spec.nameField);
    if (!nameField) {
      console.log(
        `跳过 ${spec.table}：找不到「${spec.nameField}」，主字段是「${primary.field_name}」`,
      );
      continue;
    }
    const existingId = fields.find((f) => f.field_name === spec.idField);
    if (existingId && existingId.field_id !== primary.field_id) {
      console.log(
        `跳过 ${spec.table}：「${spec.idField}」已经是独立字段，疑似已迁移`,
      );
      continue;
    }
    const records = await listRecords(tableId);
    const tempName = `__${spec.idField}_migrate`;
    console.log(
      `\n${spec.table}：主字段「${primary.field_name}」->「${spec.nameField}」，` +
        `名称来源「${spec.nameField}」，共 ${records.length} 条记录`,
    );
    if (dryRun) {
      for (const record of records.slice(0, 3)) {
        console.log(
          `  dry-run ${record.record_id}: ` +
            `${primary.field_name}=${JSON.stringify(record.fields?.[primary.field_name])} ` +
            `-> ${spec.nameField}=${JSON.stringify(record.fields?.[spec.nameField])}`,
        );
      }
      continue;
    }

    const temp = await createField(tableId, tempName);
    for (const record of records) {
      const idValue = record.fields?.[primary.field_name] ?? '';
      const nameValue = record.fields?.[spec.nameField] ?? '';
      await updateRecord(tableId, record.record_id, {
        [tempName]: idValue,
        [primary.field_name]: nameValue,
      });
    }
    await deleteField(tableId, nameField.field_id);
    await renameField(tableId, primary.field_id, spec.nameField);
    await renameField(tableId, temp.field_id, spec.idField);
    console.log(`${spec.table}：完成`);
  }

  const verify = [];
  for (const spec of SPECS) {
    const tableId = config.tables?.[spec.table];
    if (!tableId) continue;
    const fields = await listFields(tableId);
    const records = await listRecords(tableId);
    const first = records[0]?.fields ?? {};
    verify.push({
      table: spec.table,
      primary: fields[0]?.field_name,
      primaryValue: first[fields[0]?.field_name ?? ''],
      idValue: first[spec.idField],
      records: records.length,
    });
  }
  console.log('\n校验：');
  console.log(JSON.stringify(verify, null, 2));
  if (dryRun) console.log('\n以上为 dry-run，未写入。确认后加 --yes 执行。');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
