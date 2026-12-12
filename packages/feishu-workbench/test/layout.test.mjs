import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectImageSources,
  fitImageSize,
  normalizeHeading,
  normalizeRequirementMarkdown,
  splitRequirementSections,
  summarizeMarkdown,
} from '../dist/index.js';

test('heading normalization removes numbering', () => {
  assert.equal(normalizeHeading('一、账户范围与页面结构'), '账户范围与页面结构');
  assert.equal(normalizeHeading('1. 启动与登录'), '启动与登录');
  assert.equal(normalizeHeading(' 2.1 异常恢复 '), '异常恢复');
});

test('sections split by H2 and dedupe identical H3 headings', () => {
  const markdown = `---
title: "示例"
---

## 账户范围

![图](assets/a.png)

### 一、账户范围
1. 规则一

### 二、补充
1. 规则二

## 计费说明

文字。
`;
  const { intro, sections } = splitRequirementSections(markdown);
  assert.equal(intro, '');
  assert.equal(sections.length, 2);
  assert.equal(sections[0].heading, '账户范围');
  assert.ok(!sections[0].body.includes('### 一、账户范围'));
  assert.ok(sections[0].body.includes('### 二、补充'));
  assert.equal(sections[1].heading, '计费说明');
});

test('normalized markdown keeps images and removes duplicate heading only once', () => {
  const markdown = `## 账户范围

![图](assets/a.png)

### 一、账户范围
1. 规则
`;
  const normalized = normalizeRequirementMarkdown(markdown);
  assert.ok(normalized.includes('![图](assets/a.png)'));
  assert.equal(normalized.match(/账户范围/g)?.length, 1);
  assert.ok(normalized.includes('1. 规则'));
});

test('image sources decode URL encoded paths', () => {
  const images = collectImageSources(
    '![积分](assets/%E7%A7%AF%E5%88%86.png)',
  );
  assert.deepEqual(images, [{ src: 'assets/积分.png', alt: '积分' }]);
});

test('image sizes keep aspect ratio inside the column', () => {
  assert.deepEqual(fitImageSize(1600, 900), { width: 520, height: 293 });
  assert.deepEqual(fitImageSize(900, 1600), { width: 506, height: 900 });
  assert.deepEqual(fitImageSize(0, 0), { width: 520, height: 900 });
});

test('summary takes the first non-heading sentence', () => {
  const markdown = `## 账户范围

![图](assets/a.png)

### 一、账户范围
1. “账户中心”为侧栏主标题。
2. 第二条。
`;
  assert.equal(summarizeMarkdown(markdown), '“账户中心”为侧栏主标题。');
});
