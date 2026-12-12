#!/usr/bin/env node
/**
 * 给需求表补「摘要」字段，并用原始 Markdown 回填。
 *
 * 用法：
 *   node packages/feishu-workbench/scripts/ensure-summary-field.mjs --dry-run
 *   node packages/feishu-workbench/scripts/ensure-summary-field.mjs --yes
 */
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import {
  Bitable,
  ensureFreshToken,
  Feishu,
  loadConfig,
  saveConfig,
  summarizeMarkdown,
} from '../dist/index.js';

const ROOT = new URL('../../../requirements/', import.meta.url).pathname;
const SUMMARY_FIELD = '摘要';
const TITLE_FIELD = '标题';
const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run') || !args.has('--yes');
const folders = ['Hyvo', 'sea-craft-next-cn-main', 'seaart-video-editor'];

async function sourceSummaries() {
  const map = new Map();
  for (const folder of folders) {
    const directory = `${ROOT}${folder}`;
    let entries = [];
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const file = `${directory}/${entry.name}/requirement.md`;
      if (!existsSync(file)) continue;
      const raw = await readFile(file, 'utf8');
      const title = raw.match(/^title:\s*"([^"]+)"/m)?.[1];
      if (title) map.set(title, summarizeMarkdown(raw));
    }
  }
  return map;
}

async function main() {
  const config = await loadConfig();
  if (await ensureFreshToken(config)) await saveConfig(config);
  const client = new Feishu(config.userAccessToken);
  const db = new Bitable(client, config.baseAppToken);
  const tableId = config.tables.documents;

  const fields = await db.listFields(tableId);
  const existing = fields.find((field) => field.name === SUMMARY_FIELD);
  if (!existing) {
    if (dryRun) {
      console.log(`将创建字段「${SUMMARY_FIELD}」（文本）`);
    } else {
      await client.json(
        `bitable/v1/apps/${config.baseAppToken}/tables/${tableId}/fields`,
        {},
        'POST',
        { field_name: SUMMARY_FIELD, type: 1 },
      );
      console.log(`已创建字段「${SUMMARY_FIELD}」`);
    }
  } else {
    console.log(`字段「${SUMMARY_FIELD}」已存在，跳过创建`);
  }

  const summaries = await sourceSummaries();
  const records = await db.list(tableId);
  let updated = 0;
  let missing = 0;
  for (const record of records) {
    const title = String(record.fields?.[TITLE_FIELD] ?? '').trim();
    const summary = summaries.get(title);
    if (!summary) {
      missing++;
      continue;
    }
    if (record.fields?.[SUMMARY_FIELD] === summary) continue;
    if (dryRun) {
      console.log(`将回填：${title} → ${summary}`);
    } else {
      await db.update(tableId, record.recordId, { [SUMMARY_FIELD]: summary });
    }
    updated++;
  }
  console.log(
    `${dryRun ? '计划' : '完成'}：${records.length} 条需求，回填 ${updated} 条，未匹配 ${missing} 条`,
  );
}

await main();
