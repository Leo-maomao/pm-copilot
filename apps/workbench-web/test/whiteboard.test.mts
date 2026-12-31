import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Doc, Project } from '@pm-copilot/workbench-domain';
import {
  boardGeometry,
  chooseBoardLayout,
  maxRuleColumns,
  minRuleColumnWidth,
  narrowVisual,
  ruleCardPadding,
  ruleCardWidth,
  statePageWidth,
  stateRuleCardWidth,
} from '../src/whiteboard-layout.ts';
import {
  boardHeadingsEditable,
  boardRuleColumns,
  boardRulesContent,
  boardStateHeading,
  groupWhiteboardPages,
  joinWhiteboardPages,
  pageRulesMarkdown,
  replaceBoardHeading,
  whiteboardPages,
} from '../src/whiteboard-pages.ts';
import { clampZoom, newestDocumentsFirst } from '../src/whiteboard-view.ts';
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
  // The workspace is the user's own data, so only check the walk covered it.
  assert.ok(count > 0);
  assert.ok(ids.size > 0);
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

test('hierarchical PRD groups arbitrary business sections and retains source order', () => {
  const body =
    '# Requirement\n\n## 客户侧\n\n### 下单\n\n#### 订单 / 待确认\n\n![待确认](assets/order.png)\n\n##### 一、提交\n1. 核对后提交。\n   1. 金额必须一致。\n\n#### 订单 / 失败\n\n![失败](assets/failed.png)\n\n##### 一、重试\n1. 保留内容。\n\n## 运营侧\n\n### 审核\n\n#### 申请 / 待审核\n\n[原型](/api/projects/example/prototype?route=%2Freview)\n\n##### 一、核对\n1. 查看记录。\n';
  const pages = whiteboardPages(project, document(body));
  assert.equal(pages.length, 3);
  assert.deepEqual(
    pages.map((page) => [page.title, page.state]),
    [
      ['订单', '待确认'],
      ['订单', '失败'],
      ['申请', '待审核'],
    ],
  );
  const groups = groupWhiteboardPages(pages);
  assert.deepEqual(
    groups.map((section) => [
      section.title,
      section.modules.map((module) => [module.title, module.pages.length]),
    ]),
    [
      ['客户侧', [['下单', 2]]],
      ['运营侧', [['审核', 1]]],
    ],
  );
  assert.equal(joinWhiteboardPages(pages), body);
  const first = pages[0];
  assert.ok(first);
  const edited = [
    {
      ...first,
      body: pageRulesMarkdown(first, '##### 一、提交\n\n1. 更新这一项。'),
    },
    ...pages.slice(1),
  ];
  const output = joinWhiteboardPages(edited);
  assert.ok(
    output.endsWith(
      pages
        .slice(1)
        .map((page) => page.prefix + page.body + page.suffix)
        .join(''),
    ),
  );
  assert.deepEqual(
    groupWhiteboardPages(whiteboardPages(project, document(output))).map(
      (section) => section.title,
    ),
    ['客户侧', '运营侧'],
  );
  assert.equal(whiteboardPages(project, document(output)).length, 3);
});

test('hierarchical PRD preserves intro, trailing and empty group headings without data loss', () => {
  for (const body of [
    '# Requirement\n\n目标与范围。\n\n## 前端\n\n### 用户侧\n\n#### 登录 / 默认\n\n![登录](assets/login.png)\n\n##### 一、规则\n1. 登录。\n\n### 尚未展开的模块\n\n保留待决策内容。\n',
    '## 前端\n\n### 功能\n\n#### 详情 / 空内容\n\n##### 一、规则\n1. 空态。\n',
  ])
    assert.equal(
      joinWhiteboardPages(whiteboardPages(project, document(body))),
      body,
    );
});

test('legacy deep rule headings do not enable the hierarchical PRD format without a second level', () => {
  const body =
    '## 页面 / 正常\n\n![正常](assets/normal.png)\n\n#### 一、深层主题\n1. 原格式保持可读。\n';
  const pages = whiteboardPages(project, document(body));
  assert.equal(pages[0]?.group, undefined);
  assert.equal(joinWhiteboardPages(pages), body);
});

test('duplicate business labels retain independent hierarchy positions and page bindings', () => {
  const body =
    '# Requirement\n\n## 前端\n\n### 列表\n\n#### 列表 / 正常\n\n![用户列表](assets/users.png)\n\n##### 一、展示\n1. 用户可见。\n\n## 后台\n\n### 列表\n\n#### 列表 / 正常\n\n![管理列表](assets/admin.png)\n\n##### 一、权限\n1. 运营可见。\n';
  const pages = whiteboardPages(project, document(body));
  assert.equal(pages.length, 2);
  const groups = groupWhiteboardPages(pages);
  assert.deepEqual(
    groups.map((section) => section.title),
    ['前端', '后台'],
  );
  assert.equal(
    groups[0]?.modules[0]?.pages[0]?.visual?.src,
    'assets/users.png',
  );
  assert.equal(
    groups[1]?.modules[0]?.pages[0]?.visual?.src,
    'assets/admin.png',
  );
  assert.equal(joinWhiteboardPages(pages), body);
});

test('new state rule headings, code and adjacent images keep their source boundaries', () => {
  const body =
    '## 前端\n\n### 画布\n\n#### 配置 / 正常\n\n[原型](/api/projects/example/prototype?route=%2Fconfig)\n\n##### 一、配置\n1. 必填。\n\n```md\n## 不能成为分组\n#### 不能成为页面\n```\n\n![规则配图](assets/reference.png)\n\n#### 配置 / 失败\n\n![失败](assets/failed.png)\n\n##### 一、反馈\n1. 保留内容。\n';
  const pages = whiteboardPages(project, document(body));
  assert.equal(pages.length, 2);
  assert.ok(pages[0]?.body.includes('![规则配图]'));
  assert.ok(pages[0]?.body.includes('不能成为页面'));
  assert.equal(joinWhiteboardPages(pages), body);
});

test('a leading global section is editable and does not inherit a default prototype', () => {
  const body =
    '# Requirement\n\n## 全局规范\n\n##### 一、权限\n\n1. 仅管理员。\n\n## 前端\n\n### 画布\n\n#### 配置 / 默认\n\n![状态](assets/state.png)\n\n1. 保留内容。\n';
  const pages = whiteboardPages(project, document(body));
  const first = pages[0];
  assert.ok(first?.logicOnly);
  assert.equal(first.title, '');
  assert.equal(first.visual, undefined);
  assert.match(first.body, /仅管理员/);
  assert.deepEqual(
    groupWhiteboardPages(pages).map(({ title }) => title),
    ['全局规范', '前端'],
  );
  const updated = joinWhiteboardPages([
    {
      ...first,
      body: pageRulesMarkdown(first, '##### 一、权限\n\n1. 已授权成员。'),
    },
    ...pages.slice(1),
  ]);
  assert.equal(updated, body.replace('仅管理员', '已授权成员'));
});

test('a standalone PRD with one section can have only logic', () => {
  const body = '# Requirement\n\n## 命名规则\n\n1. 名称不得为空。\n';
  const pages = whiteboardPages(project, document(body));
  assert.equal(pages.length, 1);
  assert.equal(pages[0]?.logicOnly, true);
  assert.equal(pages[0]?.visual, undefined);
  assert.equal(groupWhiteboardPages(pages)[0]?.title, '命名规则');
  assert.equal(joinWhiteboardPages(pages), body);
});

test('sections accept states directly and group consecutive states without empty module labels', () => {
  const body =
    '# Requirement\n\n## 全局规范\n\n### 一、权限\n\n1. 仅管理员。\n\n## 创作端\n\n### 画布 / 默认\n\n![默认](assets/default.png)\n\n#### 进入条件\n\n1. 授权后访问。\n\n### 画布 / 失败\n\n1. 保留内容。\n\n### 应用管理\n\n#### 列表 / 默认\n\n1. 展示列表。\n\n### 申请 / 完成\n\n1. 反馈完成。\n';
  const pages = whiteboardPages(project, document(body));
  assert.equal(joinWhiteboardPages(pages), body);
  assert.deepEqual(
    groupWhiteboardPages(pages).map(({ title, modules }) => [
      title,
      modules.map(({ title, pages }) => [
        title,
        pages.map(({ state }) => state),
      ]),
    ]),
    [
      ['全局规范', [['', ['']]]],
      [
        '创作端',
        [
          ['', ['默认', '失败']],
          ['应用管理', ['默认']],
          ['', ['完成']],
        ],
      ],
    ],
  );
  assert.ok(pages[0]?.logicOnly);
  assert.equal(pages[0]?.visual, undefined);
  assert.match(pages[1]?.body ?? '', /#### 进入条件/);
  assert.equal(pages[2]?.visual, undefined);
});

test('whiteboard rule editors exclude source separators without dropping internal spacing or indentation', () => {
  const body = '\r\n\r\n    缩进代码\r\n\r\n\r\n保留换行  \r\n下一行\r\n\r\n';
  const content = '    缩进代码\r\n\r\n\r\n保留换行  \r\n下一行';
  assert.equal(boardRulesContent(body), content);
  const page = { id: '0', title: '', state: '', prefix: '', body, suffix: '' };
  assert.equal(pageRulesMarkdown(page, content), body);
  assert.equal(
    pageRulesMarkdown(page, '\n\n新规则\n\n'),
    '\r\n\r\n新规则\r\n\r\n',
  );
});

test('a titled existing page with its own image still uses legacy state rendering', () => {
  const body =
    '# Requirement\n\n## 登录\n\n![默认](assets/login.png)\n\n### 一、规则\n\n1. 登录。\n';
  const [page] = whiteboardPages(project, document(body));
  assert.equal(page?.group, undefined);
  assert.equal(page?.visual?.src, 'assets/login.png');
});

test('long logic-only rules keep adding columns instead of a fixed cap', () => {
  assert.equal(boardRuleColumns('1. 短规则。\n', 'logic'), 1);
  assert.equal(boardRuleColumns('1. 状态规则。\n', 'below'), 1);
  const medium = `1. ${'规则'.repeat(700)}\n`;
  const long = `1. ${'规则'.repeat(1400)}\n`;
  const huge = `1. ${'规则'.repeat(4000)}\n`;
  assert.equal(boardRuleColumns(medium, 'logic'), 2);
  assert.equal(boardRuleColumns(long, 'logic'), 3);
  assert.equal(boardRuleColumns(huge, 'logic'), 7);
});

test('state rule cards below a wide prototype add columns only within its width', () => {
  const huge = `1. ${'规则'.repeat(4000)}\n`;
  const medium = `1. ${'规则'.repeat(560)}\n`;
  // 1280px prototypes leave room for two 560px columns, not three.
  assert.equal(maxRuleColumns(1280), 2);
  assert.equal(boardRuleColumns(huge, 'below', maxRuleColumns(1280)), 2);
  // 720px prototypes keep a single 720px reading column.
  assert.equal(maxRuleColumns(720), 1);
  assert.equal(boardRuleColumns(huge, 'below', maxRuleColumns(720)), 1);
  // Each column keeps the minimum readable width inside the prototype width.
  for (const prototypeWidth of [720, 1280, 1920]) {
    const columns = maxRuleColumns(prototypeWidth);
    const content = prototypeWidth - ruleCardPadding;
    const columnWidth =
      (content - (columns - 1) * boardGeometry.ruleGap) / columns;
    assert.ok(columnWidth >= minRuleColumnWidth);
    assert.ok(columnWidth <= prototypeWidth);
  }
  assert.equal(maxRuleColumns(1920), 3);
  assert.equal(boardRuleColumns(huge, 'below', 1), 1);
  // A long state rule card widens at 650 visible chars so its height stays
  // close to the prototype above it instead of stretching the whole row.
  assert.equal(boardRuleColumns(medium, 'below', maxRuleColumns(1280)), 2);
});

test('narrow phone prototypes put their rule card beside the visual', () => {
  assert.equal(narrowVisual(375), true);
  assert.equal(narrowVisual(719), true);
  assert.equal(narrowVisual(720), false);
  assert.equal(narrowVisual(1280), false);
  assert.equal(narrowVisual(undefined), false);
  // Beside a 375px phone shot the card uses the free canvas on the right, so
  // long rules widen past the 720px measure instead of making a tall column,
  // and keep adding columns without a cap like a logic-only card does.
  assert.equal(stateRuleCardWidth(2, 375), ruleCardWidth(2));
  assert.equal(
    statePageWidth(2, 375),
    375 + boardGeometry.sceneGap + ruleCardWidth(2),
  );
  assert.equal(stateRuleCardWidth(4, 375), ruleCardWidth(4));
  const long = `1. ${'规则'.repeat(4000)}\n`;
  assert.equal(
    boardRuleColumns(long, 'beside'),
    boardRuleColumns(long, 'logic'),
  );
  assert.equal(boardRuleColumns(long, 'beside'), 7);
  // The same rules below a 1280px web prototype stay capped at its width.
  assert.equal(stateRuleCardWidth(3, 1280), 1280);
  assert.equal(statePageWidth(3, 1280), 1280);
  assert.equal(stateRuleCardWidth(1, 1280), boardGeometry.measure);
  assert.equal(statePageWidth(1, 1280), 1280);
  // A state without a visual is uncapped like a logic-only card.
  assert.equal(stateRuleCardWidth(1, undefined), boardGeometry.measure);
  assert.equal(statePageWidth(1, undefined), boardGeometry.measure);
  assert.equal(stateRuleCardWidth(3, undefined), ruleCardWidth(3));
  assert.equal(statePageWidth(3, undefined), ruleCardWidth(3));
});

test('text-only requirements become rule cards instead of borrowing a default prototype', () => {
  const body =
    '# Requirement\n\n## 框选状态保持\n\n### 一、规则\n\n1. 框选期间不中断。\n\n### 二、边界\n\n1. 松开后结束。\n';
  const pages = whiteboardPages(project, document(body));
  assert.equal(pages.length, 1);
  assert.equal(pages[0]?.logicOnly, true);
  assert.equal(pages[0]?.visual, undefined);
  assert.equal(groupWhiteboardPages(pages)[0]?.title, '框选状态保持');
  assert.equal(joinWhiteboardPages(pages), body);
});

test('a text-only state keeps its own card without a visual or a borrowed frame', () => {
  const body =
    '# Requirement\n\n## 创作端\n\n### 画布 / 默认\n\n1. 进入画布。\n\n### 画布 / 失败\n\n1. 保留内容。\n';
  const pages = whiteboardPages(project, document(body));
  assert.equal(joinWhiteboardPages(pages), body);
  assert.deepEqual(
    pages.map((page) => [page.state, page.visual, page.logicOnly]),
    [
      ['默认', undefined, undefined],
      ['失败', undefined, undefined],
    ],
  );
  // Long rules in such a state use the free canvas instead of one tall column.
  assert.equal(stateRuleCardWidth(3, undefined), ruleCardWidth(3));
  assert.equal(boardRuleColumns(`1. ${'规则'.repeat(2000)}\n`, 'logic'), 4);
});

test('rule columns count readable text without markdown markers or whitespace', () => {
  const short = '1. **粗体** 说明。\n\n#### 二、主题\n';
  assert.equal(boardRuleColumns(short, 'logic'), 1);
  const filler = '   '.repeat(500);
  assert.equal(boardRuleColumns(`1. 短规则。${filler}\n`, 'logic'), 1);
});

test('the board picks the row count that lands closest to a square', () => {
  const states = Array.from({ length: 12 }, () => ({
    width: 1280,
    height: 1100,
  }));
  const layout = chooseBoardLayout([{ modules: [{ states, rules: [] }] }]);
  assert.equal(layout.columns, 3);
  assert.ok(layout.width >= layout.height * 0.6);
  assert.ok(layout.height >= layout.width * 0.6);
});

test('a short requirement stays one card wide', () => {
  const layout = chooseBoardLayout([
    {
      modules: [
        { states: [{ width: 1280, height: 1100 }], rules: [] },
        { states: [{ width: 1280, height: 1100 }], rules: [] },
      ],
    },
  ]);
  assert.equal(layout.columns, 1);
  assert.equal(layout.width, 1280);
  assert.ok(layout.width >= boardGeometry.measure);
});

test('rule-only sections widen with their reading columns', () => {
  const layout = chooseBoardLayout([
    {
      modules: [
        { states: [], rules: [{ width: ruleCardWidth(4), height: 1100 }] },
      ],
    },
  ]);
  assert.equal(layout.columns, 1);
  assert.equal(layout.width, ruleCardWidth(4));
  assert.equal(
    layout.height,
    1100 + boardGeometry.headingBlock + boardGeometry.sectionGap,
  );
});

test('an unchanged column count keeps the board from reflowing on small edits', () => {
  const states = Array.from({ length: 12 }, () => ({
    width: 1280,
    height: 1100,
  }));
  const before = chooseBoardLayout([{ modules: [{ states, rules: [] }] }]);
  assert.equal(
    chooseBoardLayout([{ modules: [{ states, rules: [] }] }], before.columns)
      .columns,
    before.columns,
  );
  const taller = states.map((state) => ({ ...state, height: 1200 }));
  assert.equal(
    chooseBoardLayout(
      [{ modules: [{ states: taller, rules: [] }] }],
      before.columns,
    ).columns,
    before.columns,
  );
});

const hierarchyBody = `# Flow 工作流发布为 SeaVideo 快应用

## 快应用全局规范

### 一、目标与范围

1. 规则一。

## 发布快应用

### 画布顶栏 / 分享入口

[原型](/api/projects/example/prototype?surface=quick&route=%2Fentry)

#### 一、入口

1. 展示。

### 画布顶栏 / 发布下拉弹窗

#### 一、选择

1. 选项。
`;

const hierarchyProject: Project = {
  ...project,
  htmlPrototype: {
    width: 1280,
    height: 800,
    label: 'Web',
    revision: 'v1',
    surfaces: [{ id: 'quick', label: '快应用', revision: 'v1' }],
  },
};

test('a board heading can be renamed without touching the rest of the document', () => {
  const title = 'Flow 工作流发布为 SeaVideo 快应用';
  const hierarchyDoc = { ...document(hierarchyBody), title };
  const sections = groupWhiteboardPages(
    whiteboardPages(hierarchyProject, hierarchyDoc),
  );
  assert.deepEqual(
    sections.map(({ id, title }) => [id, title]),
    [
      [0, '快应用全局规范'],
      [1, '发布快应用'],
    ],
  );

  const section = replaceBoardHeading(
    hierarchyBody,
    title,
    { kind: 'section', id: 1 },
    '发布到快应用',
  );
  assert.match(section, /^## 发布到快应用$/m);
  assert.equal(
    replaceBoardHeading(
      section,
      title,
      { kind: 'section', id: 1 },
      '发布快应用',
    ),
    hierarchyBody,
  );

  // A real `### 模块` heading (with `#### 页面 / 状态` inside) is renamed too.
  const moduleBody = hierarchyBody.replace(
    '### 画布顶栏 / 分享入口\n\n[原型](/api/projects/example/prototype?surface=quick&route=%2Fentry)\n\n#### 一、入口\n\n1. 展示。\n\n### 画布顶栏 / 发布下拉弹窗\n\n#### 一、选择\n\n1. 选项。',
    '### 画布顶栏\n\n#### 分享入口 / 默认\n\n[原型](/api/projects/example/prototype?surface=quick&route=%2Fentry)\n\n##### 一、入口\n\n1. 展示。\n\n#### 发布下拉弹窗 / 默认\n\n##### 一、选择\n\n1. 选项。',
  );
  const moduleTarget = groupWhiteboardPages(
    whiteboardPages(hierarchyProject, { ...hierarchyDoc, body: moduleBody }),
  )[1]?.modules.find((module) => module.title);
  assert.ok(moduleTarget);
  const module = replaceBoardHeading(
    moduleBody,
    title,
    { kind: 'module', id: moduleTarget.id },
    '画布分享',
  );
  assert.match(module, /^### 画布分享$/m);
  assert.equal(module.replace('### 画布分享', '### 画布顶栏'), moduleBody);

  const state = replaceBoardHeading(
    hierarchyBody,
    title,
    { kind: 'page', id: '2' },
    '画布顶栏 / 发布确认弹窗',
  );
  assert.match(state, /^### 画布顶栏 \/ 发布确认弹窗$/m);
  assert.match(state, /^### 画布顶栏 \/ 分享入口$/m);

  const afterRename = groupWhiteboardPages(
    whiteboardPages(hierarchyProject, { ...hierarchyDoc, body: state }),
  );
  assert.equal(afterRename[1]?.modules[0]?.pages[1]?.state, '发布确认弹窗');
  assert.equal(
    boardStateHeading(afterRename[1]!.modules[0]!.pages[1]!),
    '画布顶栏 / 发布确认弹窗',
  );
});

test('a heading rename keeps rule text, visuals and line endings intact', () => {
  const title = 'Flow 工作流发布为 SeaVideo 快应用';
  const renamed = replaceBoardHeading(
    hierarchyBody,
    title,
    { kind: 'section', id: 0 },
    '全局规则',
  );
  assert.equal(
    renamed.replace('## 全局规则', '## 快应用全局规范'),
    hierarchyBody,
  );
  // Unchanged target text returns the original body byte for byte.
  assert.equal(
    replaceBoardHeading(
      hierarchyBody,
      title,
      { kind: 'page', id: '2' },
      '画布顶栏 / 发布下拉弹窗',
    ),
    hierarchyBody,
  );
  assert.equal(
    replaceBoardHeading(
      hierarchyBody,
      title,
      { kind: 'section', id: 7 },
      '不存在',
    ),
    hierarchyBody,
  );
});

test('unknown heading targets and empty text leave the document alone', () => {
  const title = 'Flow 工作流发布为 SeaVideo 快应用';
  assert.equal(
    replaceBoardHeading(
      hierarchyBody,
      title,
      { kind: 'section', id: 9 },
      '不存在',
    ),
    hierarchyBody,
  );
  assert.equal(
    replaceBoardHeading(hierarchyBody, title, { kind: 'page', id: '1' }, '   '),
    hierarchyBody,
  );
});

test('requirements list newest first so a freshly written one sits on top', () => {
  const docs = [
    { ...document('a'), id: 'old', updatedAt: '2026-12-29T08:13:57.361Z' },
    { ...document('b'), id: 'new', updatedAt: '2026-12-31T08:52:17.241Z' },
    { ...document('c'), id: 'mid', updatedAt: '2026-12-31T08:36:56.543Z' },
  ];
  assert.deepEqual(
    newestDocumentsFirst(docs).map((doc) => doc.id),
    ['new', 'mid', 'old'],
  );
  // Documents without a timestamp fall back to the end, keeping stored order.
  const untimed = [
    { ...document('x'), id: 'first' },
    { ...document('y'), id: 'second' },
    { ...document('z'), id: 'dated', updatedAt: '2026-12-30T00:00:00.000Z' },
  ];
  assert.deepEqual(
    newestDocumentsFirst(untimed).map((doc) => doc.id),
    ['dated', 'first', 'second'],
  );
  // The original array is never mutated.
  assert.equal(docs[0]?.id, 'old');
});
