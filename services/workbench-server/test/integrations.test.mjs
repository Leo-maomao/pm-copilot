import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  githubRepository,
  pushSnapshot,
  reconcileWorkspace,
} from '../dist/integration-git.js';
import {
  importFeishu,
  publishFeishu,
  readFeishuComments,
  readPublishedFeishu,
  syncGit,
  updateIndex,
} from '../dist/integrations.js';

const documentId = 'doxcnExample';
const documentUrl = `https://pm-account.feishu.cn/docx/${documentId}`;
const png = Buffer.from('89504e470d0a1a0a010203', 'hex');
const digest = (value) => createHash('sha256').update(value).digest('hex');
const docPath = `/open-apis/docx/v1/documents/${documentId}`;

function env(t, key, value) {
  const old = process.env[key];
  process.env[key] = value;
  t.after(() => {
    if (old === undefined) delete process.env[key];
    else process.env[key] = old;
  });
}

function feishu(
  t,
  {
    owner = 'ou_self',
    allowEdit = true,
    initial = [textBlock('old-block', '旧正文')],
    rejectShare = false,
    rejectUpload = false,
  } = {},
) {
  env(t, 'PM_WORKBENCH_FEISHU_USER_TOKEN', 'example-user-token');
  let currentRevision = 7;
  let title = '原始标题';
  let blocks = initial;
  const calls = [];
  const writes = [];
  const json = (data) => Response.json({ code: 0, data });
  const root = () => ({
    block_id: documentId,
    block_type: 1,
    children: blocks.map((block) => block.block_id),
    page: { elements: [{ text_run: { content: title } }] },
  });
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    const method = init.method;
    const body =
      typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({ url, method, body });
    assert.equal(url.origin, 'https://open.feishu.cn');
    assert.equal(init.headers.Authorization, 'Bearer example-user-token');
    assert.equal(init.redirect, 'error');
    const path = url.pathname;
    if (path === '/open-apis/authen/v1/user_info')
      return json({ open_id: 'ou_self' });
    if (path === '/open-apis/wiki/v2/spaces/get_node') {
      assert.equal(url.searchParams.get('token'), 'wikcnExample');
      return json({ node: { obj_type: 'docx', obj_token: documentId } });
    }
    if (path === '/open-apis/drive/v1/metas/batch_query') {
      assert.equal(url.searchParams.get('user_id_type'), 'open_id');
      return json({
        metas: [
          {
            doc_token: documentId,
            doc_type: 'docx',
            url: documentUrl,
            owner_id: owner,
          },
        ],
      });
    }
    if (path.endsWith('/members/auth')) return json({ auth_result: allowEdit });
    if (path === docPath)
      return json({
        document: {
          document_id: documentId,
          revision_id: currentRevision,
          title,
        },
      });
    if (path === `${docPath}/blocks`) {
      assert.equal(
        Number(url.searchParams.get('document_revision_id')),
        currentRevision,
      );
      return json({ items: [root(), ...blocks], has_more: false });
    }
    if (path === '/open-apis/docx/v1/documents/blocks/convert') {
      const media = /https:\/\/pm-workbench\.invalid\/\d+/.exec(body.content);
      return media
        ? json({
            first_level_block_ids: ['draft-text', 'draft-image'],
            blocks: [
              textBlock('draft-text', '新正文'),
              { block_id: 'draft-image', block_type: 27, image: {} },
            ],
            block_id_to_image_urls: [
              { block_id: 'draft-image', image_url: media[0] },
            ],
          })
        : json({
            first_level_block_ids: ['draft-text'],
            blocks: [textBlock('draft-text', body.content)],
          });
    }
    if (path === '/open-apis/docx/v1/documents' && method === 'POST') {
      writes.push({ method, path });
      title = body.title;
      blocks = [];
      currentRevision = 1;
      return json({
        document: {
          document_id: documentId,
          revision_id: currentRevision,
          title,
        },
      });
    }
    if (path.endsWith('/descendant') && method === 'POST') {
      writes.push({ method, path });
      assert.equal(body.index, blocks.length);
      assert.equal(
        Number(url.searchParams.get('document_revision_id')),
        currentRevision,
      );
      const converted = body.descendants.map((block) => ({
        ...block,
        block_id: `final-${block.block_id}`,
      }));
      blocks.push(...converted);
      return json({
        document_revision_id: ++currentRevision,
        block_id_relations: body.descendants.map((block, index) => ({
          temporary_block_id: block.block_id,
          block_id: converted[index].block_id,
        })),
      });
    }
    if (path === '/open-apis/drive/v1/medias/upload_all') {
      writes.push({ method, path });
      assert.equal(body.get('parent_node'), 'final-draft-image');
      assert.equal(body.get('parent_type'), 'docx_image');
      assert.deepEqual(Buffer.from(await body.get('file').arrayBuffer()), png);
      if (rejectUpload) return Response.json({ code: 222001 }, { status: 400 });
      return json({ file_token: 'image-file' });
    }
    if (path.startsWith(`${docPath}/blocks/`) && method === 'PATCH') {
      writes.push({ method, path, body });
      assert.equal(
        Number(url.searchParams.get('document_revision_id')),
        currentRevision,
      );
      if (body.update_text_elements)
        title = body.update_text_elements.elements[0].text_run.content;
      else {
        assert.equal(path, `${docPath}/blocks/final-draft-image`);
        assert.equal(body.replace_image.token, 'image-file');
        const image = blocks.find(
          (block) => block.block_id === 'final-draft-image',
        );
        image.image = body.replace_image;
      }
      return json({ document_revision_id: ++currentRevision });
    }
    if (path.endsWith('/children/batch_delete') && method === 'DELETE') {
      writes.push({ method, path, body });
      assert.equal(
        Number(url.searchParams.get('document_revision_id')),
        currentRevision,
      );
      blocks.splice(body.start_index, body.end_index - body.start_index);
      return json({ document_revision_id: ++currentRevision });
    }
    if (path === '/open-apis/drive/v1/medias/image-file/download')
      return new Response(png);
    if (path.endsWith('/public')) {
      if (method === 'PATCH') {
        writes.push({ method, path, body });
        assert.equal(body.link_share_entity, 'anyone_readable');
        if (rejectShare)
          return Response.json({ code: 1063002 }, { status: 403 });
      }
      return json({
        permission_public: {
          link_share_entity: 'anyone_readable',
          external_access_entity: 'open',
        },
      });
    }
    if (path.endsWith('/comments/thread-1/replies')) {
      assert.equal(url.searchParams.get('page_token'), 'next-reply');
      return json({ items: [reply('reply-2', '补充说明')], has_more: false });
    }
    if (path.endsWith('/comments')) {
      return json({
        items:
          url.searchParams.get('is_whole') === 'true'
            ? [
                {
                  comment_id: 'thread-1',
                  user_id: 'ou_tester',
                  reply_list: { replies: [reply('reply-1', '需验证异常')] },
                  has_more: true,
                  page_token: 'next-reply',
                },
              ]
            : [
                {
                  comment_id: 'thread-2',
                  reply_list: { replies: [reply('reply-3', '局部意见')] },
                },
              ],
        has_more: false,
      });
    }
    throw new Error(`Unexpected Feishu request ${method} ${path}`);
  });
  return {
    calls,
    writes,
    change: (replacement) => {
      blocks = replacement;
      currentRevision++;
    },
  };
}

function textBlock(id, content) {
  return {
    block_id: id,
    block_type: 2,
    text: { elements: [{ text_run: { content } }] },
  };
}

function reply(id, text) {
  return {
    reply_id: id,
    user_id: 'ou_tester',
    content: { elements: [{ text_run: { text } }] },
  };
}

test('Feishu imports supported blocks and image assets; comment metadata does not change the review hash', async (t) => {
  const text = textBlock('old-block', '开发说明');
  const image = {
    block_id: 'pic',
    block_type: 27,
    image: { token: 'image-file', caption: { content: '配图' } },
  };
  const mock = feishu(t, { initial: [text, image] });
  const snapshot = await importFeishu(`${documentUrl}?from=copy#section`);
  assert.equal(snapshot.source.url, documentUrl);
  assert.equal(snapshot.source.owned, true);
  const assetName = `feishu-${digest(png).slice(0, 32)}.png`;
  assert.deepEqual(snapshot.assets, [{ name: assetName, bytes: png }]);
  assert.equal(snapshot.body, `开发说明\n\n![配图](assets/${assetName})`);
  mock.change([{ ...text, revision_id: 8, comment_ids: ['comment-a'] }, image]);
  assert.equal(
    (await importFeishu(documentUrl)).source.reviewHash,
    snapshot.source.reviewHash,
  );
});

test('Feishu existing document fails closed if owner or edit permission is not verified', async (t) => {
  for (const [label, settings] of [
    ['not owner', { owner: 'ou_other' }],
    ['not editor', { allowEdit: false }],
  ]) {
    await t.test(label, async (sub) => {
      const mock = feishu(sub, settings);
      await assert.rejects(
        publishFeishu({
          title: '更新',
          body: '正文',
          existingId: documentId,
          publicRead: true,
          loadAsset: () => {
            throw new Error('Unexpected asset');
          },
        }),
        /原文不属于|编辑权限/,
      );
      assert.deepEqual(mock.writes, []);
      assert.equal(
        mock.calls.some((request) =>
          request.url.pathname.endsWith('/blocks/convert'),
        ),
        false,
      );
    });
  }
});

test('external Feishu content changes win before conversion or any write', async (t) => {
  const mock = feishu(t);
  const imported = await importFeishu(documentUrl);
  mock.change([textBlock('edited-block', '飞书里的新口径')]);
  const result = await publishFeishu({
    title: '草稿',
    body: '过期稿',
    existingId: documentId,
    expectedRemoteHash: imported.source.reviewHash,
    publicRead: true,
    loadAsset: async () => png,
  });
  assert.equal(result.remote.body, '飞书里的新口径');
  assert.deepEqual(mock.writes, []);
});

test('Feishu wiki publication keeps the original wiki URL after resolving the same document', async (t) => {
  const mock = feishu(t);
  const wikiUrl = 'https://pm-account.feishu.cn/wiki/wikcnExample';
  const imported = await importFeishu(wikiUrl);
  const result = await publishFeishu({
    title: imported.title,
    body: imported.body,
    existingId: imported.source.documentId,
    existingUrl: imported.source.url,
    expectedRemoteHash: imported.source.reviewHash,
    publicRead: false,
    loadAsset: async () => png,
  });
  assert.equal(result.url, wikiUrl);
  assert.equal(result.remote, undefined);
  assert.deepEqual(
    mock.writes.map(({ method }) => method),
    ['POST', 'DELETE'],
  );
});

test('cleans only staged blocks after an image upload failure and preserves original content', async (t) => {
  const fixture = feishu(t, { rejectUpload: true });
  const original = await readPublishedFeishu(documentId);
  await assert.rejects(
    publishFeishu({
      title: '新正文',
      body: '新正文\n\n![图片](assets/screenshot.png)',
      existingId: documentId,
      expectedRemoteHash: original.source.reviewHash,
      publicRead: false,
      loadAsset: async () => png,
    }),
  );
  const after = await readPublishedFeishu(documentId);
  assert.equal(after.body, original.body);
  assert.equal(after.source.reviewHash, original.source.reviewHash);
  assert.deepEqual(fixture.writes.find((w) => w.method === 'DELETE')?.body, {
    start_index: 1,
    end_index: 3,
  });
});

test('updates owned Feishu doc at same link, uploads images, renames title, and verifies readonly external link', async (t) => {
  const mock = feishu(t);
  const imported = await importFeishu(documentUrl);
  const result = await publishFeishu({
    title: '更新后的标题',
    body: '新正文\n\n![原型](assets/example.png)',
    existingId: documentId,
    expectedRemoteHash: imported.source.reviewHash,
    publicRead: true,
    loadAsset: async (path) => {
      assert.equal(path, 'assets/example.png');
      return png;
    },
  });
  assert.equal(result.url, documentUrl);
  assert.equal(result.publicReadVerified, true);
  assert.equal(result.remote, undefined);
  assert.deepEqual(
    mock.writes.map(({ method }) => method),
    ['POST', 'POST', 'PATCH', 'PATCH', 'DELETE', 'PATCH'],
  );
  const refreshed = await importFeishu(documentUrl);
  assert.equal(refreshed.title, '更新后的标题');
  assert.match(refreshed.body, /^新正文\n\n!\[原型\]/);
  assert.equal(refreshed.source.reviewHash, result.reviewHash);
});

test('new document keeps its binding if public sharing is rejected; comments include reply pagination', async (t) => {
  feishu(t, { rejectShare: true });
  const result = await publishFeishu({
    title: '新需求',
    body: '新稿',
    publicRead: true,
    loadAsset: async () => png,
  });
  assert.equal(result.url, documentUrl);
  assert.equal(result.publicReadVerified, false);
  assert.deepEqual(
    (await readFeishuComments(documentId)).map((comment) => comment.text),
    ['需验证异常', '补充说明', '局部意见'],
  );
});

test('untrusted Feishu URLs never reach fetch', async (t) => {
  const mock = feishu(t);
  for (const url of [
    'https://evil.example/docx/doxcnExample',
    'https://feishu.cn@evil.example/docx/doxcnExample',
    'http://pm-account.feishu.cn/docx/doxcnExample',
    'https://pm-account.feishu.cn/docx/a%2Fb',
  ]) {
    await assert.rejects(importFeishu(url), /请输入飞书新版文档/);
  }
  assert.deepEqual(mock.calls, []);
});

test('project share directory updates its existing body without changing permissions', async (t) => {
  const mock = feishu(t);
  const result = await updateIndex({
    projectName: '云栈商城',
    existingId: documentId,
    docs: [{ title: '评审文档', url: documentUrl }],
    publicRead: true,
  });
  assert.equal(result.url, documentUrl);
  assert.equal(result.publicReadVerified, undefined);
  assert.equal(
    mock.calls.some(({ url }) => url.pathname.endsWith('/public')),
    false,
  );
});

const entry = (name, savedAt) => {
  const bytes = Buffer.from(name);
  return { bytes, version: { hash: digest(bytes), savedAt } };
};
const pathA = 'projects/demo/docs/a.md';
const pathB = 'projects/demo/docs/b.md';
const pathC = 'projects/demo/docs/c.md';

test('Git reconciliation retains nonconflicting paths and takes the most recently saved edited path', () => {
  const before = entry('before', 1000);
  const base = new Map([[pathA, before.version]]);
  const localA = entry('local', 4000);
  const remoteA = entry('remote', 5500);
  const local = new Map([
    [pathA, localA],
    [pathB, entry('other local', 9000)],
  ]);
  const remote = new Map([
    [pathA, remoteA],
    [pathC, entry('other remote', 10000)],
  ]);
  assert.deepEqual(
    [...reconcileWorkspace(local, remote, base, new Map()).files].map(
      ([path, file]) => [path, file.bytes.toString()],
    ),
    [
      [pathA, 'remote'],
      [pathB, 'other local'],
      [pathC, 'other remote'],
    ],
  );
  assert.throws(
    () =>
      reconcileWorkspace(
        new Map([[pathA, entry('local unknown', 0)]]),
        remote,
        base,
        new Map(),
      ),
    /无法可靠判定/,
  );
  assert.throws(
    () => reconcileWorkspace(new Map(), remote, base, new Map()),
    /无法可靠判定/,
  );
});

test('GitHub canonical remote refuses embedded credentials and unverified public repository never runs Git fetch', async (t) => {
  assert.deepEqual(githubRepository('git@github.com:sample/workbench.git'), {
    slug: 'sample/workbench',
    remote: 'https://github.com/sample/workbench.git',
  });
  assert.throws(
    () => githubRepository('https://token@github.com/sample/workbench.git'),
    /无内嵌凭据/,
  );
  const base = await mkdtemp(join(tmpdir(), 'pm-workbench-test-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const checkout = join(base, 'checkout');
  const local = join(base, 'local');
  await mkdir(checkout);
  await mkdir(local);
  git(checkout, ['init', '-b', 'main']);
  git(checkout, [
    'remote',
    'add',
    'origin',
    'https://github.com/sample/workbench.git',
  ]);
  env(t, 'PM_WORKBENCH_GIT_REPO', checkout);
  env(t, 'PM_WORKBENCH_GITHUB_REPOSITORY', 'sample/workbench');
  env(t, 'PM_WORKBENCH_GITHUB_TOKEN', 'example');
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'https://api.github.com/repos/sample/workbench');
    return Response.json({
      id: 1,
      full_name: 'sample/workbench',
      private: false,
      visibility: 'public',
    });
  });
  await assert.rejects(syncGit(local), /未通过 GitHub 私有仓库验证/);
  assert.equal(fetch.mock.callCount(), 1);
  git(checkout, [
    'remote',
    'set-url',
    'origin',
    'https://github.com/sample/not-allowlisted.git',
  ]);
  await assert.rejects(syncGit(local), /本机明确允许的仓库不一致/);
  assert.equal(fetch.mock.callCount(), 1);
  git(checkout, [
    'remote',
    'set-url',
    'origin',
    'https://github.com/Leo-maomao/pm-copilot.git',
  ]);
  env(t, 'PM_WORKBENCH_GITHUB_REPOSITORY', 'leo-maomao/pm-copilot');
  await assert.rejects(syncGit(local), /现有 pm-copilot 仓库规则禁止/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(git(checkout, ['status', '--short']), '');
});

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

test('Git isolated bare index commits only allowlisted workspace data to a local mock remote', async (t) => {
  const base = await mkdtemp(join(tmpdir(), 'pm-workbench-git-flow-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const checkout = join(base, 'checkout');
  const bare = join(base, 'bare');
  const remote = join(base, 'private-dummy');
  for (const path of [checkout, bare, remote]) await mkdir(path);
  git(checkout, ['init', '-b', 'main']);
  await writeFile(
    join(checkout, 'product-source.js'),
    'application code before sync',
  );
  await mkdir(join(checkout, 'workspace-data/projects/demo/docs'), {
    recursive: true,
  });
  await writeFile(join(checkout, 'workspace-data', pathA), 'old');
  git(checkout, ['add', '.']);
  git(checkout, [
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'fixture',
  ]);
  const parent = git(checkout, ['rev-parse', 'HEAD']);
  git(remote, ['init', '--bare']);
  git(checkout, ['push', remote, 'main']);
  git(bare, ['init', '--bare']);
  git(bare, ['fetch', remote, 'refs/heads/main']);
  const previous = new Map([[pathA, entry('old', 1000)]]);
  const merged = new Map([[pathB, entry('new markdown', 10000)]]);
  assert.equal(
    await pushSnapshot(
      bare,
      remote,
      parent,
      previous,
      merged,
      Buffer.from('fixture sync metadata'),
    ),
    true,
  );
  const listing = git(remote, [
    'ls-tree',
    '-r',
    '--name-only',
    'refs/heads/main',
  ]);
  assert.deepEqual(listing.split('\n'), [
    'product-source.js',
    'workspace-data/.sync-meta.json',
    `workspace-data/${pathB}`,
  ]);
  assert.equal(
    git(remote, ['show', 'main:product-source.js']),
    'application code before sync',
  );
  assert.equal(
    git(remote, ['show', `main:workspace-data/${pathB}`]),
    'new markdown',
  );
  assert.equal(git(checkout, ['rev-parse', 'HEAD']), parent);
  assert.equal(
    await readFile(join(checkout, 'workspace-data', pathA), 'utf8'),
    'old',
  );
});
