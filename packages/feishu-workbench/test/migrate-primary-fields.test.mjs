import assert from 'node:assert/strict';
import test from 'node:test';
import {
  migrateTable,
  planMigration,
} from '../scripts/migrate-primary-fields.mjs';

function fakeApi(initialFields, initialRecords) {
  let fields = initialFields.map((field) => ({ ...field }));
  const records = initialRecords.map((record) => ({
    record_id: record.record_id,
    fields: { ...record.fields },
  }));
  let sequence = 0;
  return {
    writes: [],
    async listFields() {
      return fields.map((field) => ({ ...field }));
    },
    async listRecords() {
      return records.map((record) => ({
        record_id: record.record_id,
        fields: { ...record.fields },
      }));
    },
    async createField(_tableId, name) {
      const field = { field_id: `fld-new-${++sequence}`, field_name: name };
      fields.push(field);
      this.writes.push(['create', name]);
      return field;
    },
    async renameField(_tableId, fieldId, name) {
      const field = fields.find((item) => item.field_id === fieldId);
      const previous = field.field_name;
      field.field_name = name;
      for (const record of records) {
        if (!(previous in record.fields)) continue;
        record.fields[name] = record.fields[previous];
        delete record.fields[previous];
      }
      this.writes.push(['rename', fieldId, name]);
    },
    async deleteField(_tableId, fieldId) {
      const field = fields.find((item) => item.field_id === fieldId);
      fields = fields.filter((item) => item.field_id !== fieldId);
      if (field) {
        for (const record of records) delete record.fields[field.field_name];
      }
      this.writes.push(['delete', fieldId]);
    },
    async updateRecord(_tableId, recordId, patch) {
      const record = records.find((item) => item.record_id === recordId);
      Object.assign(record.fields, patch);
      this.writes.push(['update', recordId, patch]);
    },
  };
}

const spec = {
  table: 'projects',
  tableId: 'tbl-projects',
  nameField: '项目名称',
  idField: '项目标识',
};

test('主字段迁移把 uuid 落到独立字段、名称升为主字段', async () => {
  const api = fakeApi(
    [
      { field_id: 'f1', field_name: '项目标识' },
      { field_id: 'f2', field_name: '项目名称' },
      { field_id: 'f3', field_name: '状态' },
    ],
    [
      {
        record_id: 'r1',
        fields: { 项目标识: 'uuid-1', 项目名称: '云栈商城', 状态: '进行中' },
      },
    ],
  );
  const result = await migrateTable(api, spec, { dryRun: false });
  assert.equal(result.primary, '项目名称');
  assert.equal(result.primaryValue, '云栈商城');
  assert.equal(result.idValue, 'uuid-1');
  assert.equal(result.records, 1);
});

test('迁移是幂等的：主字段已是名称时跳过', async () => {
  const fields = [
    { field_id: 'f1', field_name: '项目名称' },
    { field_id: 'f2', field_name: '项目标识' },
  ];
  assert.equal(planMigration(fields, spec).status, 'skip');
  const api = fakeApi(fields, []);
  const result = await migrateTable(api, spec, { dryRun: false });
  assert.match(result.skipped, /已经是/);
  assert.equal(api.writes.length, 0);
});

test('dry-run 只读不写', async () => {
  const api = fakeApi(
    [
      { field_id: 'f1', field_name: '版本标识' },
      { field_id: 'f2', field_name: '版本说明' },
    ],
    [{ record_id: 'r1', fields: { 版本标识: 'uuid-2', 版本说明: '退款原型 v1' } }],
  );
  const result = await migrateTable(
    api,
    {
      table: 'prototypeVersions',
      tableId: 'tbl-prototypes',
      nameField: '版本说明',
      idField: '版本标识',
    },
    { dryRun: true },
  );
  assert.equal(result.dryRun, true);
  assert.equal(result.sample[0].to, '退款原型 v1');
  assert.equal(api.writes.length, 0);
});

test('新装库的表结构把名称放在第一列当主字段', async () => {
  const { projectFields, prototypeFields, documentFields } =
    await import('../dist/types.js');
  assert.equal(projectFields[0], 'name');
  assert.equal(prototypeFields[0], 'label');
  assert.equal(documentFields[0], 'title');
  assert.ok(projectFields.includes('recentRequirement'));
  assert.ok(projectFields.includes('ownerName'));
});
