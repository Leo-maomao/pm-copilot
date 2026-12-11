#!/usr/bin/env node
/**
 * 让多维表格字段能被飞书原生组件正确使用。
 *
 * 原生「折线图」的趋势轴只认日期字段，「看板」按状态分列需要单选字段；
 * 这两类字段此前都是以文本写入的，所以这里做一次幂等升级：
 *   1. 原型版本表补「创建日期」（日期类型），并用「创建时间」文本回填；
 *   2. 项目表、需求表的「状态」由文本改成单选，选项取现有值。
 *   3. 需求表补「项目名称」，按「所属项目」的 projectId 从项目表回填。
 *
 * 用法：
 *   node packages/feishu-workbench/scripts/migrate-view-fields.mjs --dry-run
 *   node packages/feishu-workbench/scripts/migrate-view-fields.mjs --yes
 */
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run') || !args.has('--yes');

const DATE_FIELD = '创建日期';
const SOURCE_FIELD = '创建时间';
const DATE_FORMATTER = 'yyyy/MM/dd HH:mm';
const STATUS_TABLES = ['projects', 'documents'];
const STATUS_FIELD = '状态';
const DOC_PROJECT_FIELD = '所属项目';
const DOC_PROJECT_NAME_FIELD = '项目名称';

function configPath() {
  return (
    process.env.FEISHU_WORKBENCH_CONFIG ??
    join(homedir(), '.config', 'pm-copilot', 'feishu-workbench.json')
  );
}

async function loadConfig() {
  return JSON.parse(await readFile(configPath(), 'utf8'));
}

/** 「2026-12-11 20:42」按东八区解析成毫秒时间戳。 */
export function parseStamp(value) {
  if (typeof value !== 'string') return null;
  const match = value
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const [, y, mo, d, h, mi, s = '00'] = match;
  const ms = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}+08:00`);
  return Number.isFinite(ms) ? ms : null;
}

export function statusOptions(records) {
  const seen = new Set();
  for (const record of records) {
    const raw = record.fields?.[STATUS_FIELD];
    const text =
      typeof raw === 'string'
        ? raw
        : Array.isArray(raw)
          ? raw.map((item) => (typeof item === 'string' ? item : item?.text ?? '')).join('')
          : typeof raw?.text === 'string'
            ? raw.text
            : '';
    const value = text.trim();
    if (value) seen.add(value);
  }
  return [...seen].sort();
}

export function planDateField(fields) {
  const existing = fields.find((field) => field.field_name === DATE_FIELD);
  if (existing) {
    return existing.type === 5
      ? { status: 'skip', reason: '「创建日期」已是日期字段' }
      : { status: 'convert', field: existing };
  }
  return { status: 'create' };
}

/** 项目标识 → 项目名称，供需求表回填使用。 */
export function projectNameMap(projects) {
  const map = new Map();
  for (const record of projects) {
    const id = String(record.fields?.['项目标识'] ?? '').trim();
    const name = String(record.fields?.['项目名称'] ?? '').trim();
    if (id && name) map.set(id, name);
  }
  return map;
}

/** 需要回填「项目名称」的需求记录。 */
export function planDocumentBackfill(documents, names) {
  return documents.flatMap((record) => {
    const projectId = String(record.fields?.[DOC_PROJECT_FIELD] ?? '').trim();
    const name = names.get(projectId);
    const current = String(record.fields?.[DOC_PROJECT_NAME_FIELD] ?? '').trim();
    return name && current !== name
      ? [{ recordId: record.record_id, projectId, name }]
      : [];
  });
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
    if (data.code !== 0) throw new Error(`${path} -> ${data.code} ${data.msg}`);
    return data.data;
  };
  const base = (tableId) => `bitable/v1/apps/${app}/tables/${tableId}`;
  const listFields = async (tableId) =>
    (await call(`${base(tableId)}/fields?page_size=100`)).items ?? [];
  const listRecords = async (tableId) => {
    const out = [];
    let pageToken = '';
    for (let page = 0; page < 100; page++) {
      const query = `page_size=500${pageToken ? `&page_token=${pageToken}` : ''}`;
      const data = await call(`${base(tableId)}/records?${query}`);
      out.push(...(data.items ?? []));
      if (!data.has_more) return out;
      pageToken = data.page_token ?? '';
      if (!pageToken) return out;
    }
    return out;
  };
  const results = [];

  // 1. 原型版本：补「创建日期」并回填
  const protoTable = config.tables?.prototypeVersions;
  if (protoTable) {
    const fields = await listFields(protoTable);
    const plan = planDateField(fields);
    const records = await listRecords(protoTable);
    const pending = records.filter((record) => {
      const value = record.fields?.[DATE_FIELD];
      return !(typeof value === 'number' && value > 0);
    });
    const updates = pending
      .map((record) => ({
        record,
        at: parseStamp(record.fields?.[SOURCE_FIELD]),
      }))
      .filter((item) => item.at !== null);
    if (dryRun) {
      results.push({
        table: 'prototypeVersions',
        plan: plan.status,
        records: records.length,
        pending: pending.length,
        updatable: updates.length,
        sample: updates.slice(0, 3).map((item) => ({
          recordId: item.record.record_id,
          at: new Date(item.at).toISOString(),
        })),
      });
    } else {
      if (plan.status === 'create') {
        await call(`${base(protoTable)}/fields`, {
          method: 'POST',
          body: JSON.stringify({
            field_name: DATE_FIELD,
            type: 5,
            property: { date_formatter: DATE_FORMATTER, auto_fill: false },
          }),
        });
      } else if (plan.status === 'convert') {
        await call(`${base(protoTable)}/fields/${plan.field.field_id}`, {
          method: 'PUT',
          body: JSON.stringify({
            field_name: DATE_FIELD,
            type: 5,
            property: { date_formatter: DATE_FORMATTER, auto_fill: false },
          }),
        });
      }
      for (const item of updates) {
        await call(`${base(protoTable)}/records/${item.record.record_id}`, {
          method: 'PUT',
          body: JSON.stringify({ fields: { [DATE_FIELD]: item.at } }),
        });
      }
      results.push({
        table: 'prototypeVersions',
        plan: plan.status,
        records: records.length,
        updated: updates.length,
      });
    }
  }

  // 2. 项目表、需求表：「状态」升级为单选
  for (const key of STATUS_TABLES) {
    const tableId = config.tables?.[key];
    if (!tableId) continue;
    const fields = await listFields(tableId);
    const field = fields.find((item) => item.field_name === STATUS_FIELD);
    if (!field) {
      results.push({ table: key, status: 'skip', reason: '没有状态字段' });
      continue;
    }
    if (field.type === 3) {
      results.push({ table: key, status: 'skip', reason: '状态已是单选' });
      continue;
    }
    const records = await listRecords(tableId);
    const options = statusOptions(records);
    if (options.length === 0) {
      results.push({ table: key, status: 'skip', reason: '状态没有值' });
      continue;
    }
    if (dryRun) {
      results.push({ table: key, status: 'convert', options });
      continue;
    }
    await call(`${base(tableId)}/fields/${field.field_id}`, {
      method: 'PUT',
      body: JSON.stringify({
        field_name: STATUS_FIELD,
        type: 3,
        property: { options: options.map((name) => ({ name })) },
      }),
    });
    results.push({ table: key, status: 'converted', options });
  }

  // 3. 需求表：补「项目名称」并按所属项目回填
  const docTable = config.tables?.documents;
  const projectTable = config.tables?.projects;
  if (docTable && projectTable) {
    const docFields = await listFields(docTable);
    const hasName = docFields.some(
      (field) => field.field_name === DOC_PROJECT_NAME_FIELD,
    );
    const projects = await listRecords(projectTable);
    const names = projectNameMap(projects);
    const documents = await listRecords(docTable);
    const pending = planDocumentBackfill(documents, names);
    if (dryRun) {
      results.push({
        table: 'documents',
        plan: hasName ? 'backfill' : 'create+backfill',
        records: documents.length,
        updatable: pending.length,
        sample: pending.slice(0, 3),
      });
    } else {
      if (!hasName) {
        await call(`${base(docTable)}/fields`, {
          method: 'POST',
          body: JSON.stringify({
            field_name: DOC_PROJECT_NAME_FIELD,
            type: 1,
          }),
        });
      }
      for (const item of pending) {
        await call(`${base(docTable)}/records/${item.recordId}`, {
          method: 'PUT',
          body: JSON.stringify({
            fields: { [DOC_PROJECT_NAME_FIELD]: item.name },
          }),
        });
      }
      results.push({
        table: 'documents',
        plan: hasName ? 'backfill' : 'create+backfill',
        records: documents.length,
        updated: pending.length,
      });
    }
  }

  console.log(JSON.stringify(results, null, 2));
  if (dryRun) console.log('\n以上为 dry-run，未写入。确认后加 --yes 执行。');
}

if (
  process.argv[1] &&
  process.argv[1].endsWith('migrate-view-fields.mjs')
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
