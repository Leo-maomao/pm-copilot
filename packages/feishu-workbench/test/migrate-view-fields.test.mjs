import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseStamp,
  planDateField,
  statusOptions,
} from '../scripts/migrate-view-fields.mjs';

test('parseStamp 按东八区解析界面时间', () => {
  assert.equal(parseStamp('2026-12-11 20:42'), Date.UTC(2026, 11, 11, 12, 42));
  assert.equal(parseStamp('2026-12-11 20:42:30'), Date.UTC(2026, 11, 11, 12, 42, 30));
  assert.equal(parseStamp('2026-12-11T20:42'), Date.UTC(2026, 11, 11, 12, 42));
});

test('parseStamp 对非法输入返回 null', () => {
  assert.equal(parseStamp(''), null);
  assert.equal(parseStamp('昨天'), null);
  assert.equal(parseStamp(undefined), null);
});

test('planDateField 区分新建、转换和已就绪', () => {
  assert.deepEqual(planDateField([]), { status: 'create' });
  const text = { field_id: 'fld-1', field_name: '创建日期', type: 1 };
  assert.deepEqual(planDateField([text]), { status: 'convert', field: text });
  const date = { field_id: 'fld-2', field_name: '创建日期', type: 5 };
  assert.equal(planDateField([date]).status, 'skip');
});

test('statusOptions 汇总去重后的状态值', () => {
  const records = [
    { fields: { 状态: '进行中' } },
    { fields: { 状态: '已上线' } },
    { fields: { 状态: '进行中' } },
    { fields: { 状态: [{ text: '规划中' }] } },
    { fields: {} },
  ];
  assert.deepEqual(statusOptions(records), ['已上线', '规划中', '进行中'].sort());
});
