import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createDocumentSaveQueue } from '../../apps/workbench-web/src/document-save-queue.ts';

const document = (id) => ({
  id,
  title: '示例文档',
  category: '需求文档',
  body: '原始正文',
  revision: 'initial',
  status: '规划中',
  priority: '普通',
});
const change = (markdown, validate = () => true) => ({
  richBody: { markdown, validate },
});

function setup(save, autoSaveMs = 5) {
  return createDocumentSaveQueue({
    save,
    renameHeading: (body) => body,
    showError: (error) => error.message,
    autoSaveMs,
  });
}

test('不同项目和资料的自动保存各自按目标执行，不依赖当前编辑器', async () => {
  const writes = [];
  const queue = setup(async (projectId, id, draft) => {
    writes.push({ projectId, id, draft });
    return { id, ...draft, revision: `saved-${id}` };
  });
  queue.edit('one', document('intro'), change('第一份改动'));
  queue.edit('two', document('intro'), change('第二份改动'));
  await wait(30);
  assert.deepEqual(
    writes.map(({ projectId, draft }) => [projectId, draft.body]),
    [
      ['one', '第一份改动'],
      ['two', '第二份改动'],
    ],
  );
  assert.deepEqual(queue.getSnapshot(), {});
});

test('新正文与侧栏重命名等候同一写入，下一次提交采用响应中的修订值', async () => {
  const writes = [];
  const gate = Promise.withResolvers();
  const queue = setup(async (_projectId, id, draft) => {
    writes.push(draft);
    if (writes.length === 1) await gate.promise;
    return { id, ...draft, revision: `saved-${writes.length}` };
  }, 1000);
  const doc = document('intro');
  queue.edit('one', doc, change('第一段'));
  const first = queue.flush('one', doc.id);
  await Promise.resolve();
  queue.edit('one', doc, change('第一段，继续输入'));
  const rename = queue.updateMetadata('one', doc, {
    title: '新的标题',
    category: '商业化方案',
  });
  assert.equal(writes.length, 1);
  gate.resolve();
  await first;
  await rename;
  assert.equal(writes.length, 2);
  assert.equal(writes[0].revision, 'initial');
  assert.equal(writes[1].revision, 'saved-1');
  assert.equal(writes[1].title, '新的标题');
  assert.equal(writes[1].category, '商业化方案');
  assert.equal(writes[1].body, '第一段，继续输入');
  assert.deepEqual(queue.getSnapshot(), {});
});

test('修订冲突保留原修订与最新草稿，后续重试不覆盖远端', async () => {
  const writes = [];
  const gate = Promise.withResolvers();
  const queue = setup(async (_projectId, _id, draft) => {
    writes.push(draft);
    await gate.promise;
    throw new Error('文档已有更新');
  }, 1000);
  const doc = document('intro');
  queue.edit('one', doc, change('首次改动'));
  const saving = queue.flush('one', doc.id);
  await Promise.resolve();
  queue.edit('one', doc, change('保存期间继续改动'));
  gate.resolve();
  await assert.rejects(saving, /已有更新/);
  const view = queue.getSnapshot()['one/intro'];
  assert.equal(view.draft.body, '保存期间继续改动');
  assert.equal(view.draft.revision, 'initial');
  assert.equal(view.error, '文档已有更新');
  await assert.rejects(queue.flush('one', doc.id), /已有更新/);
  assert.equal(writes[1].body, '保存期间继续改动');
  assert.equal(writes[1].revision, 'initial');
  queue.clear(() => true);
});

test('空标题或无法无损往返的正文保留草稿，不调用写入', async () => {
  const writes = [];
  const queue = setup(async (...args) => {
    writes.push(args);
  }, 1000);
  const doc = document('intro');
  queue.edit('one', doc, { metadata: { title: '   ' } });
  await assert.rejects(queue.flush('one', doc.id), /请输入文档标题/);
  queue.edit('one', doc, { metadata: { title: '新标题' } });
  queue.edit(
    'one',
    doc,
    change('不支持的 Markdown', () => false),
  );
  await assert.rejects(queue.flush('one', doc.id), /无法完整保存/);
  assert.equal(
    queue.getSnapshot()['one/intro'].draft.body,
    '不支持的 Markdown',
  );
  assert.deepEqual(writes, []);
  queue.clear(() => true);
});

test('仅更新资料分类，保留逐字原文；删除前取消尚未提交的写入', async () => {
  const writes = [];
  const queue = setup(async (_projectId, id, draft) => {
    writes.push(draft);
    return { id, ...draft, revision: 'saved' };
  });
  const doc = {
    ...document('intro'),
    body: '<details>原始块</details>\r\n\n[]: 不可改原文\n  ',
  };
  await queue.updateMetadata('one', doc, { category: '商业化方案' });
  assert.equal(writes[0].body, doc.body);
  queue.edit('one', document('removed'), change('删除后不可再保存'));
  queue.clear((key) => key === 'one/removed');
  await wait(25);
  assert.equal(writes.length, 1);
  assert.deepEqual(queue.getSnapshot(), {});
});

test('中文组字期间不持久化临时文字，结束后只保存最终输入', async () => {
  const writes = [];
  const queue = setup(async (_projectId, id, draft) => {
    writes.push(draft.body);
    return { id, ...draft, revision: 'saved' };
  });
  const doc = document('intro');
  queue.pauseAutoSave('one', doc.id);
  queue.edit('one', doc, change('lin'));
  await wait(25);
  assert.deepEqual(writes, []);
  await assert.rejects(queue.flush('one', doc.id), /完成正在输入/);
  queue.edit('one', doc, change('临时标题'));
  queue.resumeAutoSave('one', doc.id);
  await wait(25);
  assert.deepEqual(writes, ['临时标题']);
});

test('在一次写入期间撤销正文，会用同一队列保存撤销而不是丢失它', async () => {
  const writes = [];
  const gate = Promise.withResolvers();
  const queue = setup(async (_projectId, id, draft) => {
    writes.push(draft);
    if (writes.length === 1) await gate.promise;
    return { id, ...draft, revision: `saved-${writes.length}` };
  }, 1000);
  const doc = document('intro');
  queue.edit('one', doc, change('将被撤销的正文'));
  const saving = queue.flush('one', doc.id);
  await Promise.resolve();
  queue.edit('one', doc, { richBody: undefined });
  gate.resolve();
  await saving;
  assert.equal(queue.getSnapshot()['one/intro'].draft.body, doc.body);
  await queue.flush('one', doc.id);
  assert.equal(writes[1].body, doc.body);
  assert.equal(writes[1].revision, 'saved-1');
  assert.deepEqual(queue.getSnapshot(), {});
});
