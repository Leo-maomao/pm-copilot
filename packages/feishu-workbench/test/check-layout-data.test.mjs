import assert from 'node:assert/strict';
import test from 'node:test';
import { auditLayout } from '../scripts/check-layout-data.mjs';

const project = (id, name = `项目-${id}`) => ({
  record_id: `rec-${id}`,
  fields: { 项目标识: id, 项目名称: name },
});
const doc = (title, projectId, extra = {}) => ({
  record_id: `rec-${title}`,
  fields: { 标题: title, 所属项目: projectId, 项目名称: `项目-${projectId}`, 状态: '进行中', ...extra },
});
const proto = (projectId, date = 1796898420000) => ({
  record_id: `proto-${projectId}-${date}`,
  fields: { 所属项目: projectId, 版本说明: `原型-${projectId}`, 创建日期: date },
});

test('auditLayout 在数据齐顿时通过', () => {
  const result = auditLayout({
    projects: [project('p1')],
    documents: [doc('需求一', 'p1')],
    prototypes: [proto('p1')],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.issues, []);
  assert.equal(result.stats.documentsWithProjectName, 1);
});

test('auditLayout 报告缺原型、缺项目名、未知状态与无日期', () => {
  const result = auditLayout({
    projects: [project('p1'), project('p2')],
    documents: [
      doc('需求一', 'p9'),
      doc('需求二', 'p1', { 项目名称: '', 状态: '待定' }),
    ],
    prototypes: [proto('p1', 0)],
  });
  const kinds = result.issues.map((issue) => issue.kind).sort();
  assert.equal(result.ok, false);
  assert.deepEqual(kinds, [
    'document-missing-project-name',
    'document-unknown-project',
    'document-unknown-status',
    'project-without-prototype',
    'prototype-missing-date',
  ]);
  assert.equal(result.stats.projects, 2);
});

test('auditLayout 校验字段类型：状态必须单选、创建日期必须是日期', () => {
  const base = {
    projects: [project('p1')],
    documents: [doc('需求一', 'p1')],
    prototypes: [proto('p1')],
  };
  const ok = auditLayout({
    ...base,
    fieldTypes: { documents: { 状态: 3, 项目名称: 1 }, prototypes: { 创建日期: 5 } },
  });
  assert.equal(ok.ok, true);

  const bad = auditLayout({
    ...base,
    fieldTypes: { documents: { 状态: 1 }, prototypes: { 创建日期: 1 } },
  });
  const kinds = bad.issues.map((issue) => issue.kind).sort();
  assert.deepEqual(kinds, [
    'created-date-not-date',
    'project-name-field-missing',
    'status-not-single-select',
  ]);
});
