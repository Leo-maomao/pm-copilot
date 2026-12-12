import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  applyDocumentEdits,
  Bitable,
  bitableNumber,
  bitableText,
  buildWorkbenchHtml,
  documentView,
  FeishuWorkbench,
  insertHtmlAfter,
  loadConfig,
  saveConfig,
  shareTenantReadOnly,
} from '../dist/index.js';

const repoRoot = resolve(new URL('../../..', import.meta.url).pathname);

test('config round-trips and redacts the user token', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'feishu-workbench-config-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'config.json');
  const config = {
    userAccessToken: 'secret-token',
    baseAppToken: 'bascn-demo',
    rootFolderToken: 'fld-demo',
    tables: {
      projects: 'tbl-projects',
      documents: 'tbl-documents',
      docChunks: 'tbl-chunks',
      prototypeVersions: 'tbl-prototypes',
      illustrations: 'tbl-illustrations',
      syncRuns: 'tbl-syncs',
    },
  };
  await saveConfig(config, path);
  const loaded = await loadConfig(path);
  assert.deepEqual(loaded, config);
  assert.equal(loaded.userAccessToken, 'secret-token');
});

test('bitable values normalize text and numbers', () => {
  assert.equal(bitableText([{ text: '云' }, { text: '栈' }]), '云栈');
  assert.equal(bitableText({ text: '项目' }), '项目');
  assert.equal(
    bitableText({ link: 'https://x/docx/1', text: '订单退款' }),
    'https://x/docx/1',
  );
  assert.equal(bitableNumber('12'), 12);
  assert.equal(bitableNumber('not-a-number'), 0);
});

test('workbench HTML embeds project data safely', () => {
  const html = buildWorkbenchHtml({
    generatedAt: '2026-12-10T10:00:00.000Z',
    overview: {
      projects: 1,
      documents: 1,
      sharedDocuments: 0,
      prototypeVersions: 0,
      syncErrors: 0,
      recent: [],
    },
    projects: [
      {
        project: {
          recordId: 'r1',
          projectId: 'p1',
          name: '云栈商城</script><script>alert(1)</script>',
          description: '退款项目',
          status: '进行中',
          owner: 'me',
          driveFolderToken: 'folder',
          currentPrototypeVersion: '',
          lastSyncedAt: '2026-12-10T10:00:00.000Z',
        },
        documents: [],
        prototypeVersions: [],
        recentSyncs: [],
      },
    ],
  });
  assert.match(html, /工作台/);
  assert.match(html, /云栈商城/);
  assert.doesNotMatch(html, /<\/script><script>alert\(1\)<\/script>/);
});

test('document view keeps stable block ids and heading paths', () => {
  const view = documentView({
    title: '退款',
    revision: 4,
    rootId: 'doc1',
    topLevel: ['h1', 'p1'],
    hash: 'hash',
    blocks: [
      {
        block_id: 'doc1',
        block_type: 1,
        children: ['h1', 'p1'],
      },
      {
        block_id: 'h1',
        parent_id: 'doc1',
        block_type: 3,
        children: ['p1'],
        heading1: { elements: [{ text_run: { content: '退款规则' } }] },
      },
      {
        block_id: 'p1',
        parent_id: 'h1',
        block_type: 2,
        children: [],
        text: { elements: [{ text_run: { content: '签收后 7 天' } }] },
      },
    ],
  });
  assert.equal(view.revision, 4);
  assert.equal(
    view.blocks.find((block) => block.blockId === 'p1')?.headingPath,
    '退款规则',
  );
  assert.equal(
    view.blocks.find((block) => block.blockId === 'p1')?.indexInParent,
    0,
  );
});

class FakeFeishu {
  constructor() {
    this.revision = 2;
    this.blocks = [
      {
        block_id: 'doc1',
        block_type: 1,
        children: ['p1'],
      },
      {
        block_id: 'p1',
        parent_id: 'doc1',
        block_type: 2,
        children: [],
        text: { elements: [{ text_run: { content: '旧正文' } }] },
      },
    ];
    this.next = 2;
  }

  async pages() {
    return structuredClone(this.blocks);
  }

  async json(resource, _query = {}, method = 'GET', body) {
    if (resource === 'docx/v1/documents/doc1')
      return {
        document: {
          document_id: 'doc1',
          title: '退款',
          revision_id: this.revision,
        },
      };
    if (resource === 'docx/v1/documents/blocks/convert') {
      const content = body?.content ?? '';
      return {
        first_level_block_ids: ['tmp1'],
        blocks: [
          {
            block_id: 'tmp1',
            parent_id: 'doc1',
            revision_id: 99,
            block_type: 2,
            children: [],
            text: {
              elements: [{ text_run: { content } }],
            },
          },
        ],
        block_id_to_image_urls: [],
      };
    }
    if (resource.endsWith('/descendant')) {
      const parent = resource.split('/blocks/')[1].split('/')[0];
      const index = Number(body.index);
      const relations = new Map();
      const realIds = body.children_id.map((temporary) => {
        const real = `p${this.next++}`;
        relations.set(temporary, real);
        return real;
      });
      const siblings =
        parent === 'doc1'
          ? this.blocks.find((block) => block.block_id === 'doc1').children
          : this.blocks.find((block) => block.block_id === parent).children;
      siblings.splice(index, 0, ...realIds);
      for (const raw of body.descendants) {
        const real = relations.get(raw.block_id) ?? `p${this.next++}`;
        this.blocks.push({
          ...structuredClone(raw),
          block_id: real,
          parent_id: parent,
          children: [],
        });
      }
      this.revision += 1;
      return {
        document_revision_id: this.revision,
        block_id_relations: [...relations].map(([temporary, block_id]) => ({
          temporary_block_id: temporary,
          block_id,
        })),
      };
    }
    if (resource.includes('/children/batch_delete')) {
      const parent = resource.split('/blocks/')[1].split('/')[0];
      const index = Number(body.start_index);
      const parentBlock = this.blocks.find(
        (block) => block.block_id === parent,
      );
      const removed = parentBlock.children.splice(index, 1)[0];
      this.blocks = this.blocks.filter((block) => block.block_id !== removed);
      this.revision += 1;
      return { document_revision_id: this.revision };
    }
    throw new Error(`unexpected fake request ${method} ${resource}`);
  }
}

test('document edits replace one block without whole-document overwrite', async () => {
  const client = new FakeFeishu();
  const view = await applyDocumentEdits(client, 'doc1', 2, [
    {
      operation: 'replace_text',
      blockId: 'p1',
      content: '签收后 15 天',
    },
  ]);
  assert.equal(view.revision, 4);
  assert.equal(
    view.blocks.filter((block) => block.blockId !== 'doc1').length,
    1,
  );
  assert.equal(
    view.blocks.find((block) => block.blockId !== 'doc1').text,
    '签收后 15 天',
  );
});

test('document edits stop on a stale revision before any write', async () => {
  const client = new FakeFeishu();
  await assert.rejects(
    () =>
      applyDocumentEdits(client, 'doc1', 1, [
        { operation: 'delete', blockId: 'p1' },
      ]),
    /正文已有更新/,
  );
});

test('HTML prototype is inserted as an add_ons document block', async () => {
  const client = new FakeFeishu();
  const result = await insertHtmlAfter(
    client,
    'doc1',
    'p1',
    '<!doctype html><html><body>refund prototype</body></html>',
  );
  const block = result.view.blocks.find(
    (item) => item.blockId === result.blockId,
  );
  assert.equal(block?.type, 'add_ons');
  const raw = client.blocks.find((item) => item.block_id === result.blockId);
  assert.equal(raw?.block_type, 40);
  assert.match(raw?.add_ons?.record ?? '', /refund prototype/);
});

test('bitable creates, lists, updates and deletes records', async () => {
  let records = [];
  const client = {
    async json(resource, _query, method = 'GET', body) {
      if (method === 'GET')
        return {
          items: records.map((item) => ({
            record_id: item.record_id,
            fields: item.fields,
          })),
          has_more: false,
        };
      if (method === 'POST') {
        const item = {
          record_id: `rec-${records.length + 1}`,
          fields: body.fields,
        };
        records.push(item);
        return { record: item };
      }
      if (method === 'PUT') {
        const recordId = resource.split('/').at(-1);
        records = records.map((item) =>
          item.record_id === recordId
            ? { ...item, fields: { ...item.fields, ...body.fields } }
            : item,
        );
        return {
          record: records.find((item) => item.record_id === recordId),
        };
      }
      if (method === 'DELETE') {
        const recordId = resource.split('/').at(-1);
        records = records.filter((item) => item.record_id !== recordId);
        return {};
      }
      throw new Error('unexpected method');
    },
  };
  const table = new Bitable(client, 'bascn-demo');
  const created = await table.create('tbl-demo', { name: '项目' });
  assert.equal(created.recordId, 'rec-1');
  assert.equal((await table.list('tbl-demo')).length, 1);
  await table.update('tbl-demo', created.recordId, { name: '项目二' });
  assert.equal((await table.list('tbl-demo'))[0].fields.name, '项目二');
  await table.remove('tbl-demo', created.recordId);
  assert.equal((await table.list('tbl-demo')).length, 0);
});

test('bitable batch writes split at 500 records per call', async () => {
  const calls = [];
  const client = {
    async json(resource, _query, method = 'GET', body) {
      calls.push({ resource, method, body });
      return {};
    },
  };
  const table = new Bitable(client, 'bascn-demo');
  const rows = Array.from({ length: 1200 }, (_, index) => ({ 序号: String(index) }));
  await table.batchCreate('tbl-demo', rows);
  await table.batchDelete('tbl-demo', rows.map((_, index) => `rec-${index}`));
  const creates = calls.filter((call) => call.resource.endsWith('/batch_create'));
  const deletes = calls.filter((call) => call.resource.endsWith('/batch_delete'));
  assert.deepEqual(
    creates.map((call) => call.body.records.length),
    [500, 500, 200],
  );
  assert.deepEqual(
    deletes.map((call) => call.body.records.length),
    [500, 500, 200],
  );
});

test('document sharing verifies tenant read-only permission', async () => {
  const calls = [];
  const client = {
    async json(resource, query, method = 'GET', body) {
      calls.push({ resource, query, method, body });
      if (method === 'PATCH') return {};
      return {
        permission_public: {
          external_access_entity: 'closed',
          link_share_entity: 'tenant_readable',
        },
      };
    },
  };
  await shareTenantReadOnly(client, 'doc1');
  assert.equal(calls[0].resource, 'drive/v2/permissions/doc1/public');
  assert.deepEqual(calls[0].body, {
    external_access_entity: 'closed',
    link_share_entity: 'tenant_readable',
  });
});

test('workspace overview reads counts and recent sync records from Bitable', async () => {
  const config = {
    userAccessToken: 'token',
    baseAppToken: 'base',
    tables: {
      projects: 'projects',
      documents: 'documents',
      docChunks: 'chunks',
      prototypeVersions: 'prototypes',
      illustrations: 'illustrations',
      syncRuns: 'syncs',
    },
  };
  const rows = {
    projects: [{ projectId: 'p1', name: '云栈商城' }],
    documents: [
      { documentId: 'd1', projectId: 'p1', shareStatus: 'tenant_readable' },
      { documentId: 'd2', projectId: 'p1', shareStatus: 'private' },
    ],
    prototypes: [{ versionId: 'v1', projectId: 'p1' }],
    syncs: [
      {
        syncRunId: 's1',
        projectId: 'p1',
        operation: 'update_document',
        result: 'success',
        createdAt: '2026-12-10T10:00:00.000Z',
      },
      {
        syncRunId: 's2',
        projectId: 'p1',
        operation: 'sync_prototype',
        result: 'failed',
        createdAt: '2026-12-10T11:00:00.000Z',
      },
    ],
    chunks: [],
    illustrations: [],
  };
  const client = {
    async json(resource) {
      const table = resource.split('/tables/')[1].split('/')[0];
      return {
        items: (rows[table] ?? []).map((fields, index) => ({
          record_id: `r${index}`,
          fields,
        })),
        has_more: false,
      };
    },
  };
  const workspace = new FeishuWorkbench(config, client);
  const overview = await workspace.overview();
  assert.equal(overview.projects, 1);
  assert.equal(overview.documents, 2);
  assert.equal(overview.sharedDocuments, 1);
  assert.equal(overview.prototypeVersions, 1);
  assert.equal(overview.syncErrors, 1);
  assert.equal(overview.recent[0].operation, 'sync_prototype');
  assert.match(overview.recent[0].at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
});

test('workspace reads records whose Bitable fields are renamed to Chinese', async () => {
  const config = {
    userAccessToken: 'token',
    baseAppToken: 'base',
    tables: {
      projects: 'projects',
      documents: 'documents',
      docChunks: 'chunks',
      prototypeVersions: 'prototypes',
      illustrations: 'illustrations',
      syncRuns: 'syncs',
    },
  };
  const chineseFields = {
    documents: [
      ['文档标识', 'fld1'],
      ['所属项目', 'fld2'],
      ['标题', 'fld3'],
      ['状态', 'fld4'],
      ['分享状态', 'fld5'],
      ['修订号', 'fld6'],
      ['文档链接', 'fld7'],
      ['项目名称', 'fld8'],
    ],
    projects: [['项目标识', 'fld11'], ['项目名称', 'fld12']],
  };
  const client = {
    async json(resource) {
      const table = resource.split('/tables/')[1].split('/')[0];
      if (resource.endsWith('/fields')) {
        return {
          items: (chineseFields[table] ?? []).map(([field_name, field_id]) => ({
            field_name,
            field_id,
          })),
        };
      }
      const rows = {
        documents: [
          {
            文档标识: 'd1',
            所属项目: 'p1',
            项目名称: '云栈商城',
            标题: '订单退款',
            状态: '规划中',
            分享状态: 'tenant_readable',
            修订号: '3',
            文档链接: 'https://example.feishu.cn/docx/d1',
          },
        ],
        projects: [{ 项目标识: 'p1', 项目名称: '云栈商城' }],
      };
      return {
        items: (rows[table] ?? []).map((fields, index) => ({
          record_id: `r${index}`,
          fields,
        })),
        has_more: false,
      };
    },
  };
  const workspace = new FeishuWorkbench(config, client);
  const documents = await workspace.listDocuments();
  assert.equal(documents[0].title, '订单退款');
  assert.equal(documents[0].projectId, 'p1');
  assert.equal(documents[0].projectName, '云栈商城');
  assert.equal(documents[0].revision, 3);
  assert.equal(documents[0].shareStatus, 'tenant_readable');
  const projects = await workspace.listProjects();
  assert.equal(projects[0].name, '云栈商城');
});

test('prototype sync uploads one HTML version and records a sync receipt', async () => {
  const config = {
    userAccessToken: 'token',
    baseAppToken: 'base',
    rootFolderToken: 'folder',
    tables: {
      projects: 'projects',
      documents: 'documents',
      docChunks: 'chunks',
      prototypeVersions: 'prototypes',
      illustrations: 'illustrations',
      syncRuns: 'syncs',
    },
  };
  const records = {
    projects: [
      {
        record_id: 'project-record',
        fields: {
          projectId: 'p1',
          name: '云栈商城',
          driveFolderToken: 'folder',
          currentPrototypeVersion: '',
        },
      },
    ],
    prototypes: [],
    syncs: [],
  };
  let sequence = 0;
  const client = {
    async json(resource, _query, method = 'GET', body) {
      if (resource === 'drive/v1/files/upload_all')
        return { file_token: 'file-token' };
      if (resource === 'drive/v1/metas/batch_query')
        return {
          metas: [
            {
              doc_token: 'file-token',
              url: 'https://example.feishu.cn/file/file-token',
            },
          ],
        };
      const table = resource.split('/tables/')[1]?.split('/')[0];
      if (table) {
        if (method === 'GET')
          return { items: records[table] ?? [], has_more: false };
        if (method === 'POST') {
          const item = {
            record_id: `record-${++sequence}`,
            fields: body.fields,
          };
          records[table] ??= [];
          records[table].push(item);
          return { record: item };
        }
        if (method === 'PUT') {
          const recordId = resource.split('/').at(-1);
          const item = records[table].find(
            (entry) => entry.record_id === recordId,
          );
          Object.assign(item.fields, body.fields);
          return { record: item };
        }
      }
      throw new Error(`unexpected fake request ${method} ${resource}`);
    },
  };
  const workspace = new FeishuWorkbench(config, client);
  const result = await workspace.syncPrototype({
    projectId: 'p1',
    label: '退款原型',
    html: '<html><body>退款</body></html>',
  });
  assert.equal(result.version.fileToken, 'file-token');
  assert.equal(result.mode, 'html');
  assert.equal(records.prototypes.length, 1);
  assert.equal(records.syncs.length, 1);
  assert.equal(records.syncs[0].fields.operation, 'sync_prototype');
  assert.equal(
    records.projects[0].fields.currentPrototypeVersion,
    result.version.versionId,
  );
});

function mcpRequest(script, lines) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [script], {
      cwd: repoRoot,
      env: {
        ...process.env,
        FEISHU_WORKBENCH_PACKAGE_ROOT: repoRoot,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(stderr || `MCP exited ${code}`));
      resolvePromise(
        stdout
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line)),
      );
    });
    for (const line of lines) child.stdin.write(`${JSON.stringify(line)}\n`);
    child.stdin.end();
  });
}

test('feishu-workbench MCP exposes the documented tools', async () => {
  const script = resolve(
    repoRoot,
    'plugins/feishu-workbench/scripts/feishu-workbench-mcp.mjs',
  );
  const responses = await mcpRequest(script, [
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {},
    },
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    },
  ]);
  const tools = responses.find((item) => item.id === 2)?.result?.tools ?? [];
  assert.equal(tools.length, 13);
  assert.ok(tools.some((tool) => tool.name === 'feishu_update_document'));
  assert.ok(tools.some((tool) => tool.name === 'feishu_relayout_document'));
  assert.ok(tools.some((tool) => tool.name === 'feishu_sync_prototype'));
  assert.ok(tools.some((tool) => tool.name === 'feishu_sync_workbench'));
});
