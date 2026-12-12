#!/usr/bin/env node
/**
 * 检查飞书工作台依赖的数据是否齐全。
 *
 * 总览页与项目页是手工搭的原生组件，它们依赖几项约定：
 *   - 每个项目都有当前原型，否则项目页右侧会是空的；
 *   - 每条需求都有「项目名称」，否则卡片上只能显示 uuid；
 *   - 需求状态在 规划中 / 进行中 / 已上线 之内，看板才分列正确；
 *   - 每个原型版本都有日期型「创建日期」，趋势图才有横轴。
 *
 * 用法：
 *   node packages/feishu-workbench/scripts/check-layout-data.mjs
 *   node packages/feishu-workbench/scripts/check-layout-data.mjs --json
 *
 * 只读：不修改任何飞书数据；发现问题时以退出码 1 结束。
 */
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Bitable, Feishu, ensureFreshToken, saveConfig } from '../dist/index.js';

const STATUSES = ['规划中', '进行中', '已上线'];
const args = new Set(process.argv.slice(2));
const asJson = args.has('--json');

function configPath() {
  return (
    process.env.FEISHU_WORKBENCH_CONFIG ??
    join(homedir(), '.config', 'pm-copilot', 'feishu-workbench.json')
  );
}

/** 把「2026-12-12 09:43」或 ISO 串转成可比较的毫秒值，无法解析按 0 处理。 */
export function timeValue(value) {
  const text = String(value ?? '').trim();
  if (!text) return 0;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) {
    const iso = Date.parse(text);
    return Number.isFinite(iso) ? iso : 0;
  }
  const local = Date.parse(`${text.replace(' ', 'T')}:00+08:00`);
  return Number.isFinite(local) ? local : 0;
}

/**
 * 纯函数：输入三张表的字段对象，输出统计与问题清单。
 * `fieldTypes` 可选，形如 `{ documents: { 状态: 3, 项目名称: 1 }, prototypes: { 创建日期: 5 } }`，
 * 用来确认组件依赖的字段类型没有被改回文本。
 */
export function auditLayout({ projects, documents, prototypes, fieldTypes }) {
  const issues = [];
  if (fieldTypes) {
    const docTypes = fieldTypes.documents ?? {};
    const protoTypes = fieldTypes.prototypes ?? {};
    if (docTypes['状态'] !== undefined && docTypes['状态'] !== 3)
      issues.push({
        kind: 'status-not-single-select',
        detail: `需求表状态类型=${docTypes['状态']}，看板分组需要单选(3)`,
      });
    if (docTypes['项目名称'] === undefined)
      issues.push({ kind: 'project-name-field-missing', detail: '需求表缺少「项目名称」字段' });
    if (docTypes['摘要'] === undefined)
      issues.push({ kind: 'summary-field-missing', detail: '需求表缺少「摘要」字段' });
    if (protoTypes['创建日期'] !== undefined && protoTypes['创建日期'] !== 5)
      issues.push({
        kind: 'created-date-not-date',
        detail: `原型版本创建日期类型=${protoTypes['创建日期']}，趋势图需要日期(5)`,
      });
  }
  const projectIds = new Map();
  for (const record of projects) {
    const id = String(record.fields?.['项目标识'] ?? '').trim();
    const name = String(record.fields?.['项目名称'] ?? '').trim();
    if (!id) {
      issues.push({ kind: 'project-missing-id', detail: name || '(未命名项目)' });
      continue;
    }
    if (!name) issues.push({ kind: 'project-missing-name', detail: id });
    projectIds.set(id, name);
  }

  const prototypesByProject = new Map();
  const latestDocSync = new Map();
  for (const record of documents) {
    const projectId = String(record.fields?.['所属项目'] ?? '').trim();
    const at = timeValue(record.fields?.['最近同步']);
    if (projectId && at > (latestDocSync.get(projectId) ?? 0))
      latestDocSync.set(projectId, at);
  }
  for (const record of projects) {
    const id = String(record.fields?.['项目标识'] ?? '').trim();
    if (!id) continue;
    const projectAt = timeValue(record.fields?.['最近同步']);
    const docAt = latestDocSync.get(id) ?? 0;
    if (projectAt && docAt > projectAt)
      issues.push({
        kind: 'project-sync-stale',
        detail: `${String(record.fields?.['项目名称'] ?? id)}：需求已更新但项目同步时间没跟上`,
      });
  }

  for (const record of prototypes) {
    const projectId = String(record.fields?.['所属项目'] ?? '').trim();
    if (!projectId) {
      issues.push({ kind: 'prototype-missing-project', detail: record.record_id });
      continue;
    }
    prototypesByProject.set(
      projectId,
      (prototypesByProject.get(projectId) ?? 0) + 1,
    );
    const date = record.fields?.['创建日期'];
    if (typeof date !== 'number' || date <= 0)
      issues.push({
        kind: 'prototype-missing-date',
        detail: String(record.fields?.['版本说明'] ?? record.record_id),
      });
  }

  for (const [id, name] of projectIds) {
    if (!prototypesByProject.has(id))
      issues.push({ kind: 'project-without-prototype', detail: name || id });
  }

  for (const record of documents) {
    const title = String(record.fields?.['标题'] ?? '').trim();
    const projectId = String(record.fields?.['所属项目'] ?? '').trim();
    const projectName = String(record.fields?.['项目名称'] ?? '').trim();
    const summary = String(record.fields?.['摘要'] ?? '').trim();
    const status = String(record.fields?.['状态'] ?? '').trim();
    if (projectId && !projectIds.has(projectId))
      issues.push({ kind: 'document-unknown-project', detail: title || record.record_id });
    if (!projectName)
      issues.push({ kind: 'document-missing-project-name', detail: title || record.record_id });
    if (!summary)
      issues.push({ kind: 'document-missing-summary', detail: title || record.record_id });
    if (!STATUSES.includes(status))
      issues.push({ kind: 'document-unknown-status', detail: `${title}: ${status || '(空)'}` });
  }

  return {
    ok: issues.length === 0,
    stats: {
      projects: projects.length,
      documents: documents.length,
      prototypes: prototypes.length,
      documentsWithProjectName: documents.filter(
        (record) => String(record.fields?.['项目名称'] ?? '').trim(),
      ).length,
      documentsWithSummary: documents.filter(
        (record) => String(record.fields?.['摘要'] ?? '').trim(),
      ).length,
    },
    issues,
  };
}

async function main() {
  const config = JSON.parse(await readFile(configPath(), 'utf8'));
  if (await ensureFreshToken(config)) await saveConfig(config);
  const client = new Feishu(config.userAccessToken);
  const db = new Bitable(client, config.baseAppToken);
  const [projects, documents, prototypes, docFields, protoFields] = await Promise.all([
    db.list(config.tables.projects),
    db.list(config.tables.documents),
    db.list(config.tables.prototypeVersions),
    db.listFields(config.tables.documents),
    db.listFields(config.tables.prototypeVersions),
  ]);
  const toTypes = (fields) =>
    Object.fromEntries(fields.map((field) => [field.name, field.type]));
  const result = auditLayout({
    projects,
    documents,
    prototypes,
    fieldTypes: {
      documents: toTypes(docFields),
      prototypes: toTypes(protoFields),
    },
  });
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `项目 ${result.stats.projects} · 需求 ${result.stats.documents} · 原型版本 ${result.stats.prototypes} · 带项目名称 ${result.stats.documentsWithProjectName} · 带摘要 ${result.stats.documentsWithSummary}`,
    );
    if (result.ok) console.log('数据完整，工作台依赖的字段都齐了。');
    else for (const issue of result.issues) console.log(`- ${issue.kind}: ${issue.detail}`);
  }
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && process.argv[1].endsWith('check-layout-data.mjs')) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
