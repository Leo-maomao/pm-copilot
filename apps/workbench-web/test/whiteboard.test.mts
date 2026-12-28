import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Doc, Project } from '@pm-copilot/workbench-domain';
import {
  joinWhiteboardPages,
  pageRulesMarkdown,
  whiteboardPages,
} from '../src/whiteboard-pages.ts';
import { clampZoom } from '../src/whiteboard-view.ts';
import { wheelMovement, wheelZoom } from '../src/whiteboard-wheel.ts';

const project: Project = {
  id: 'example',
  name: 'Example',
  description: '',
  documents: [],
  prototype: { revision: 'v1', surfaces: [] },
  history: [],
  htmlPrototype: { width: 1280, height: 800, label: 'Web', revision: 'v1' },
};
const document = (body: string): Doc => ({
  id: 'doc',
  title: 'Requirement',
  body,
  revision: 'v1',
  category: '需求文档',
  status: '进行中',
  priority: '普通',
});
const wheel = (extra = {}) => ({
  deltaX: 0,
  deltaY: 40,
  deltaMode: 0,
  shiftKey: false,
  ctrlKey: false,
  ...extra,
});

test('wheel pans vertically and Shift pans horizontally without double translating deltaX', () => {
  assert.deepEqual(wheelMovement(wheel(), 800), { x: 0, y: -40, zoom: 0 });
  assert.deepEqual(wheelMovement(wheel({ shiftKey: true }), 800), {
    x: -40,
    y: 0,
    zoom: 0,
  });
  assert.deepEqual(
    wheelMovement(wheel({ shiftKey: true, deltaX: 40, deltaY: 0 }), 800),
    { x: -40, y: 0, zoom: 0 },
  );
  assert.deepEqual(wheelMovement(wheel({ deltaX: 10 }), 800), {
    x: -10,
    y: -40,
    zoom: 0,
  });
  assert.equal(wheelMovement(wheel({ deltaMode: 1 }), 800).y, -640);
  assert.equal(wheelMovement(wheel({ deltaMode: 2, deltaY: 1 }), 800).y, -800);
});
test('held Control state enables zoom when wheel events omit ctrlKey', () => {
  assert.deepEqual(wheelMovement(wheel({ ctrlKey: false }), 800, true), {
    x: 0,
    y: 0,
    zoom: -0.08,
  });
});
test('Ctrl zooms around the cursor and takes precedence over Shift', () => {
  assert.deepEqual(wheelMovement(wheel({ metaKey: true }), 800), {
    x: 0,
    y: 0,
    zoom: -0.08,
  });
  assert.deepEqual(
    wheelMovement(wheel({ ctrlKey: true, shiftKey: true }), 800),
    { x: 0, y: 0, zoom: -0.08 },
  );
  assert.ok(wheelMovement(wheel({ ctrlKey: true, deltaY: -40 }), 800).zoom > 0);
});
test('page states appear simultaneously and editing one preserves other states and bindings', () => {
  const body =
    '## 登录 / 正常\n\n![正常](assets/normal.png)\n\n### 一、登录\n1. 输入手机号。\n\n## 登录 / 错误\n\n![错误](assets/error.png)\n\n### 一、反馈\n1. 保留输入。\n';
  const pages = whiteboardPages(project, document(body));
  assert.equal(pages.length, 2);
  assert.deepEqual(
    pages.map((page) => page.state),
    ['正常', '错误'],
  );
  assert.ok(pages.every((page) => page.visual?.kind === 'image'));
  assert.equal(joinWhiteboardPages(pages), body);
  const first = pages[0];
  assert.ok(first);
  assert.equal(
    joinWhiteboardPages([
      { ...first, body: first.body.replace('手机号', '邮箱') },
      ...pages.slice(1),
    ]),
    body.replace('手机号', '邮箱'),
  );
});
test('legacy illustrations, tables, reference links and code retain all source text', () => {
  for (const body of [
    '# Requirement\n\n## 页面\n\n规则先于图。\n\n![页面](assets/image.png)\n\n后续规则。\n\n![状态](assets/state.png)\n',
    '## 页面\n\n```md\n## 嵌套文本\n![a](assets/image.png)\n```\n\n| 字段 | 说明 |\n|---|---|\n| a | b |\n',
    '## 页面\n\n![状态][figure]\n\n说明。\n\n[figure]: assets/image.png\n',
    '## 页面\r\n\r\n![状态](assets/image.png)\r\n\r\n规则。\r\n',
    '',
  ])
    assert.equal(
      joinWhiteboardPages(whiteboardPages(project, document(body))),
      body,
    );
});
test('harness state bindings accept only the existing project sandbox and internal routes', () => {
  const valid = whiteboardPages(
    project,
    document(
      '## 登录 / 过期\n\n[原型](/api/projects/example/prototype?route=%2Flogin%3Fstate%3Dexpired)\n\n### 一、反馈\n1. 显示过期。\n',
    ),
  );
  assert.equal(valid[0]?.visual?.kind, 'frame');
  assert.match(valid[0]?.visual?.src ?? '', /route=%2Flogin%3Fstate%3Dexpired/);
  for (const path of [
    'https://outside.test/a',
    '/api/projects/other/prototype',
    '/api/projects/example/prototype?route=https://outside.test',
    '/api/projects/example/prototype?surface=undeclared',
  ]) {
    const body = `## 页面\n\n[原型](${path})\n\n规则。\n`;
    const pages = whiteboardPages(project, document(body));
    assert.equal(joinWhiteboardPages(pages), body);
    assert.ok(pages[0]?.body.includes('[原型]'));
  }
});

test('each second-level page heading starts its own independent page state', () => {
  const body =
    '## 页面一 / 正常\n\n![正常](assets/normal.png)\n\n### 一、规则\n1. A。\n\n## 页面二 / 错误\n\n![错误](assets/error.png)\n\n### 一、规则\n1. B。\n';
  const pages = whiteboardPages(project, document(body));
  assert.deepEqual(
    pages.map(({ title, state }) => [title, state]),
    [
      ['页面一', '正常'],
      ['页面二', '错误'],
    ],
  );
  assert.equal(joinWhiteboardPages(pages), body);
});

test('editor serialization preserves separators between adjacent states', () => {
  const body =
    '## 页面 / 正常\n\n![正常](assets/ok.png)\n\n1. 原规则。\n\n## 页面 / 失败\n\n![失败](assets/error.png)\n\n1. 保留输入。\n';
  const pages = whiteboardPages(project, document(body));
  const first = pages[0];
  assert.ok(first);
  const edited = { ...first, body: pageRulesMarkdown(first, '1. 新规则。') };
  assert.equal(
    joinWhiteboardPages([edited, ...pages.slice(1)]),
    body.replace('原规则', '新规则'),
  );
  assert.equal(
    whiteboardPages(
      project,
      document(joinWhiteboardPages([edited, ...pages.slice(1)])),
    ).length,
    2,
  );
});

test('each design image after a state heading gets its own standalone state unit', () => {
  const body =
    '## 会员入口 / 初始状态\n\n![会员状态-基础](assets/member-basic.png)\n\n### 一、入口\n1. 展示当前订阅。\n\n## 会员入口 / 可升级状态\n\n![会员状态-可升级](assets/member-upgrade.png)\n\n### 一、升级\n1. 展示升级价格。\n';
  const pages = whiteboardPages(project, document(body));
  assert.equal(pages.length, 2);
  assert.equal(pages[1]?.title, '会员入口');
  assert.equal(pages[1]?.state, '可升级状态');
  assert.equal(pages[1]?.visual?.src, 'assets/member-upgrade.png');
  assert.match(pages[1]?.body ?? '', /展示升级价格/);
  assert.equal(joinWhiteboardPages(pages), body);
  const first = pages[0];
  const second = pages[1];
  assert.ok(first && second);
  const editedFirst = {
    ...first,
    body: pageRulesMarkdown(first, '1. 修改第一个状态。'),
  };
  const saved = joinWhiteboardPages([editedFirst, second]);
  const reparsed = whiteboardPages(project, document(saved));
  assert.equal(reparsed.length, 2);
  assert.match(reparsed[1]?.body ?? '', /展示升级价格/);
  assert.equal(reparsed[1]?.visual?.src, 'assets/member-upgrade.png');
});

test('all workbench Markdown remains exactly reconstructable after state grouping', async () => {
  const root = join(
    homedir(),
    '.local/share/pm-copilot-workbench/workspace/projects',
  );
  const entries = await (await import('node:fs/promises')).readdir(root, {
    withFileTypes: true,
  });
  const ids = new Set();
  let count = 0;
  for (const entry of entries.filter((item) => item.isDirectory())) {
    const project = JSON.parse(
      await readFile(join(root, entry.name, 'project.json'), 'utf8'),
    );
    for (const item of project.documents as {
      id: string;
      title: string;
      category: string;
      status: string;
      priority: string;
      prototypeRoute?: Doc['prototypeRoute'];
    }[]) {
      const body = await readFile(
        join(root, entry.name, 'docs', `${item.id}.md`),
        'utf8',
      );
      assert.equal(
        joinWhiteboardPages(
          whiteboardPages(
            {
              ...project,
              prototype: project.prototype ?? {
                revision: 'empty',
                surfaces: [],
              },
            },
            { ...item, body, revision: 'test' },
          ),
        ),
        body,
        `${entry.name}/${item.id}`,
      );
      if (item.prototypeRoute) ids.add(entry.name);
      count += 1;
    }
  }
  assert.equal(count, 134);
  assert.equal(ids.size, 3);
});

test('existing image captions provide the state name while generated asset labels do not', () => {
  const pages = whiteboardPages(
    project,
    document(
      '## 登录\n\n![登录失败](assets/login-failed.png)\n\n1. 保留登录信息。\n\n![8f7c493a0b6c5e22](assets/another.png)\n\n1. 更新验证码。\n',
    ),
  );
  assert.deepEqual(
    pages.map((page) => page.state),
    ['登录失败', ''],
  );
});

test('small Ctrl wheel steps change zoom instead of disappearing through integer rounding', () => {
  for (const current of [10, 25, 80, 100, 200, 499]) {
    const movement = wheelMovement(wheel({ ctrlKey: true, deltaY: -1 }), 800);
    const next = clampZoom(wheelZoom(current, movement.zoom));
    assert.ok(
      next > current,
      `${current}% must zoom in for a small wheel step`,
    );
  }
  for (const current of [11, 25, 80, 100, 200, 500]) {
    assert.ok(clampZoom(wheelZoom(current, -0.002)) < current);
  }
  assert.equal(clampZoom(wheelZoom(10, -0.002)), 10);
  assert.equal(clampZoom(wheelZoom(500, 0.002)), 500);
  assert.equal(clampZoom(wheelZoom(10, 0.000001)), 10.01);
  assert.equal(clampZoom(100.2), 100.2);
  assert.equal(wheelZoom(100, 0), 100);
});
