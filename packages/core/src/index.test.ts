import { describe, expect, it } from 'vitest';

import {
  createEmptyRequirementSnapshot,
  createRequirementClipboardMarkdown,
  createRequirementMarkdown,
  normalizeRequirementDescription,
  parseRequirementMarkdown,
  requirementStatuses,
  updateRequirementMarkdown,
  validateRequirementSections,
} from './index.js';

describe('normalizeRequirementDescription', () => {
  it('restores structure from legacy continuous numbering', () => {
    expect(
      normalizeRequirementDescription(
        '一、入口、展示与检索1.入口与任务队列可见。2.支持实时筛选。',
      ),
    ).toBe(
      '### 一、入口、展示与检索\n1. 入口与任务队列可见。\n2. 支持实时筛选。',
    );
  });

  it('keeps a heading on its own line and separates it from the block above', () => {
    expect(
      normalizeRequirementDescription(
        '### 一、素材识别\n\n1. 类型标识可见。\n2. 名称可见。\n### 二、卡片操作\n\n1. 卡片可预览。',
      ),
    ).toBe(
      '### 一、素材识别\n1. 类型标识可见。\n2. 名称可见。\n\n### 二、卡片操作\n1. 卡片可预览。',
    );
  });

  it('collapses the blank lines that would render a loose ordered list', () => {
    expect(
      normalizeRequirementDescription(
        '### 一、列表\n\n1. 第一条。\n\n\n2. 第二条。\n\n3. 第三条。',
      ),
    ).toBe('### 一、列表\n1. 第一条。\n2. 第二条。\n3. 第三条。');
  });

  it('keeps exactly one blank line between prose blocks', () => {
    expect(normalizeRequirementDescription('第一段。\n\n\n\n第二段。')).toBe(
      '第一段。\n\n第二段。',
    );
  });

  it('restarts ordered items under every heading', () => {
    expect(
      normalizeRequirementDescription(
        '### 一、核心内容\n1. 查看类型与关键信息。\n### 二、状态与边界\n2. 可添加到画布。\n### 三、反馈与恢复\n3. 保留原因提示。',
      ),
    ).toBe(
      '### 一、核心内容\n1. 查看类型与关键信息。\n\n### 二、状态与边界\n1. 可添加到画布。\n\n### 三、反馈与恢复\n1. 保留原因提示。',
    );
  });

  it('numbers an unnumbered topic outline and normalizes nested items', () => {
    expect(
      normalizeRequirementDescription(
        '### 核心内容\n1. 进入编辑流程。\n1.1 校验输入。\n1.2 保存结果。\n2. 显示反馈。\n### 边界处理\n1. 保留错误提示。',
      ),
    ).toBe(
      '### 一、核心内容\n1. 进入编辑流程。\n   1. 校验输入。\n   2. 保存结果。\n2. 显示反馈。\n\n### 二、边界处理\n1. 保留错误提示。',
    );
  });

  it('is stable when it runs again', () => {
    const once = normalizeRequirementDescription(
      '一、范围\n\n1. 第一项。\n### 二、状态\n\n1. 第二项。',
    );
    expect(normalizeRequirementDescription(once)).toBe(once);
  });
});

describe('createEmptyRequirementSnapshot', () => {
  it('provides the front-end requirement board with no persisted items', () => {
    expect(createEmptyRequirementSnapshot()).toEqual({
      statuses: requirementStatuses,
      items: [],
    });
  });
});

describe('createRequirementClipboardMarkdown', () => {
  it('copies only the title and section text without metadata or image paths', () => {
    const markdown = createRequirementClipboardMarkdown({
      id: 'clipboard-copy',
      title: '可复制需求',
      status: 'defined',
      createdAt: '2026-09-10T10:00:00.000Z',
      updatedAt: '2026-09-10T10:00:00.000Z',
      updatedAtTimestamp: 1_789_034_400_000,
      sections: [
        {
          title: '需求说明',
          description: '一、需求说明\n\n开发时保留这个行为。',
          images: [{ alt: '参考图', path: 'assets/reference.png' }],
        },
      ],
    });

    expect(markdown).toBe(
      '# 可复制需求\n\n### 一、需求说明\n\n开发时保留这个行为。\n',
    );
    expect(markdown).toContain('开发时保留这个行为。');
    expect(markdown).not.toContain('assets/reference.png');
    expect(markdown).not.toContain('![参考图]');
    expect(markdown).not.toContain('id:');
    expect(markdown).not.toContain('status:');
    expect(markdown).not.toContain('## 需求说明');
  });
});

describe('createRequirementMarkdown', () => {
  it('separates every block with exactly one blank line', () => {
    const markdown = createRequirementMarkdown({
      id: 'file-shape',
      title: '文件形态',
      status: 'defined',
      createdAt: '2026-09-10T10:00:00.000Z',
      updatedAt: '2026-09-10T10:00:00.000Z',
      updatedAtTimestamp: 1_789_034_400_000,
      sections: [
        {
          title: '素材识别',
          description: '### 一、素材识别\n1. 类型标识可见。',
          images: [{ alt: '卡片', path: 'assets/card.png' }],
        },
        {
          title: '卡片操作',
          description: '### 一、卡片操作\n1. 卡片可预览。',
          images: [],
        },
      ],
    });

    expect(markdown).toBe(
      '---\nid: "file-shape"\ntitle: "文件形态"\nstatus: "defined"\ncreatedAt: "2026-09-10T10:00:00.000Z"\nupdatedAt: "2026-09-10T10:00:00.000Z"\n---\n\n## 素材识别\n\n![卡片](assets/card.png)\n\n### 一、素材识别\n1. 类型标识可见。\n\n## 卡片操作\n\n### 一、卡片操作\n1. 卡片可预览。\n',
    );
    expect(markdown).not.toMatch(/\n{3,}/);
  });

  it('round-trips untitled sections, including empty sections', () => {
    const document = {
      id: 'text-sections',
      title: '多个纯文本子需求',
      status: 'defined' as const,
      createdAt: '2026-09-10T10:00:00.000Z',
      updatedAt: '2026-09-10T10:00:00.000Z',
      updatedAtTimestamp: Date.parse('2026-09-10T10:00:00.000Z'),
      sections: [
        { title: '', description: '', images: [] },
        { title: '', description: '第一段正文。', images: [] },
        { title: '已命名章节', description: '第二段正文。', images: [] },
        { title: '', description: '', images: [] },
      ],
    };

    const markdown = createRequirementMarkdown(document);
    expect(markdown).toContain(
      '\n---\n\n##\n\n##\n\n第一段正文。\n\n## 已命名章节\n\n第二段正文。\n\n##\n',
    );
    expect(parseRequirementMarkdown(markdown)).toEqual(document);
  });

  it('keeps populated leading content before the first section heading', () => {
    const document = {
      id: 'leading-section',
      title: '带开头正文的需求',
      status: 'defined' as const,
      createdAt: '2026-09-10T10:00:00.000Z',
      updatedAt: '2026-09-10T10:00:00.000Z',
      updatedAtTimestamp: Date.parse('2026-09-10T10:00:00.000Z'),
      sections: [
        { title: '', description: '开头正文。', images: [] },
        { title: '', description: '独立正文。', images: [] },
      ],
    };

    const markdown = createRequirementMarkdown(document);
    expect(markdown).toContain('\n---\n\n开头正文。\n\n##\n\n独立正文。\n');
    expect(parseRequirementMarkdown(markdown)).toEqual(document);
  });
});

describe('parseRequirementMarkdown', () => {
  it('serializes front matter safely and rejects multiline metadata', () => {
    const document = {
      id: 'quoted-title',
      title: '标题: "含引号"',
      status: 'defined' as const,
      createdAt: '2026-09-10T10:00:00.000Z',
      updatedAt: '2026-09-10T10:00:00.000Z',
      updatedAtTimestamp: 1_789_034_400_000,
      sections: [{ title: '', description: '正文。', images: [] }],
    };
    expect(
      parseRequirementMarkdown(createRequirementMarkdown(document)),
    ).toMatchObject({
      title: document.title,
    });
    expect(() =>
      createRequirementMarkdown({ ...document, title: '第一行\n第二行' }),
    ).toThrow('single-line');
  });

  it('uses image filenames when image alt text is generic', () => {
    const document = parseRequirementMarkdown(
      '---\nid: image-names\ntitle: 图片名称\nstatus: defined\ncreatedAt: 2026-09-10T10:00:00.000Z\nupdatedAt: 2026-09-10T10:00:00.000Z\n---\n\n![需求图示](assets/节点搜索清单.png)',
    );

    expect(document.sections[0]?.images).toEqual([
      { alt: '节点搜索清单', path: 'assets/节点搜索清单.png' },
    ]);
  });

  it('preserves semantic visual groups without splitting by image count', () => {
    const markdown = createRequirementMarkdown({
      id: 'subtitle-removal',
      title: '字幕擦除',
      status: 'defined',
      createdAt: '2026-09-10T10:00:00.000Z',
      updatedAt: '2026-09-10T10:00:00.000Z',
      updatedAtTimestamp: 1_789_034_400_000,
      sections: [
        {
          title: '工具入口',
          description: '显示处理入口。',
          images: [{ alt: '需求图示', path: 'assets/entry.png' }],
        },
        {
          title: '智能擦除',
          description: '确认后执行智能擦除。',
          images: [
            { alt: '需求图示', path: 'assets/smart.png' },
            { alt: '需求图示', path: 'assets/select.png' },
          ],
        },
      ],
    });

    expect(parseRequirementMarkdown(markdown).sections).toHaveLength(2);
    expect(
      parseRequirementMarkdown(markdown).sections.map(
        (section) => section.title,
      ),
    ).toEqual(['工具入口', '智能擦除']);
    expect(parseRequirementMarkdown(markdown).sections[1]?.images).toHaveLength(
      2,
    );
  });

  it('parses requirement metadata, text-only sections, and image sections', () => {
    const document = parseRequirementMarkdown(`---
id: profile-editor
title: 个人资料编辑
status: defined
updatedAt: 2026-09-09T18:00:00+08:00
---

## 基础信息

用户可以修改昵称。

## 编辑态

![编辑表单](assets/profile-editor.png)

保存前校验昵称。`);

    expect(document).toMatchObject({
      id: 'profile-editor',
      title: '个人资料编辑',
      status: 'defined',
    });
    expect(document.sections).toEqual([
      { title: '基础信息', description: '用户可以修改昵称。', images: [] },
      {
        title: '编辑态',
        description: '保存前校验昵称。',
        images: [{ alt: '编辑表单', path: 'assets/profile-editor.png' }],
      },
    ]);
  });

  it('keeps body content on the top-level requirement without subheadings', () => {
    const document = parseRequirementMarkdown(`---
id: profile-editor
title: 个人资料编辑
status: defined
updatedAt: 2026-09-10T10:30:00+08:00
---

用户可以修改昵称。

![编辑表单](assets/profile-editor.png)`);

    expect(document.sections).toEqual([
      {
        title: '',
        description: '用户可以修改昵称。',
        images: [{ alt: '编辑表单', path: 'assets/profile-editor.png' }],
      },
    ]);
  });

  it('keeps top-level content when visual groups are added', () => {
    const document = parseRequirementMarkdown(`---
id: profile-editor
title: 个人资料编辑
status: defined
updatedAt: 2026-09-10T10:30:00+08:00
---

顶部说明。

![顶部图示](assets/top-level.png)

## 图示 1

![二级图示](assets/second-level.png)`);

    expect(document.sections).toEqual([
      {
        title: '',
        description: '顶部说明。',
        images: [{ alt: '顶部图示', path: 'assets/top-level.png' }],
      },
      {
        title: '图示 1',
        description: '',
        images: [{ alt: '二级图示', path: 'assets/second-level.png' }],
      },
    ]);
  });

  it('rejects documents without the required front matter', () => {
    expect(() => parseRequirementMarkdown('# Missing metadata')).toThrow(
      'Requirement Markdown must start with front matter.',
    );
  });
});

describe('Markdown fidelity', () => {
  const header =
    '---\r\nid: legacy\r\ntitle: 旧标题\r\nstatus: defined\r\nupdatedAt: 2026-09-10T10:00:00.000Z\r\ncustom: keep-me\r\n---\r\n';

  it('patches metadata while leaving the complete authored body unchanged', () => {
    const body =
      '\r\n## 第一部分  \r\n\r\n3. 未规范化的编号。\r\n\r\n\r\n##\r\n\r\n```md\r\n## 标题示例\r\n![示例](assets/example.png)\r\n```\r\n';
    const original = header + body;
    const updated = updateRequirementMarkdown(original, {
      ...parseRequirementMarkdown(original),
      title: '新标题',
      status: 'completed',
    });
    expect(updated).toBe(
      header
        .replace('title: 旧标题', 'title: "新标题"')
        .replace('status: defined', 'status: "completed"') + body,
    );
    expect(parseRequirementMarkdown(updated).sections).toHaveLength(2);
  });

  it('keeps a no-op update byte-for-byte identical', () => {
    const original = `${header}\r\n##\r\n\r\n1. 正文。\r\n\r\n##\r\n`;
    expect(
      updateRequirementMarkdown(original, parseRequirementMarkdown(original)),
    ).toBe(original);
  });

  it('normalizes the edited section and preserves other sections exactly', () => {
    const untouched = '## 不变的区块  \r\n\r\n7. 保留原始编号。\r\n\r\n\r\n';
    const original = `${header}\r\n${untouched}##\r\n\r\n旧正文。\r\n`;
    const document = parseRequirementMarkdown(original);
    const updated = updateRequirementMarkdown(original, {
      ...document,
      sections: document.sections.map((section, index) =>
        index === 1
          ? { ...section, description: '### 新主题\n\n3. 新正文。' }
          : section,
      ),
    });
    expect(updated).toContain(untouched);
    expect(updated).toContain('### 一、新主题\n1. 新正文。');
    expect(parseRequirementMarkdown(updated).createdAt).toBe(
      document.createdAt,
    );
    expect(parseRequirementMarkdown(updated).updatedAt).toBe(
      document.updatedAt,
    );
  });

  it('preserves prose bytes when only the section images change', () => {
    const prose =
      '7. 保留原始编号。\r\n\r\n\r\n```md\r\n![示例](assets/example.png)\r\n```';
    const original = `${header}\r\n## 保真图示\r\n\r\n![旧图](assets/old.png)\r\n\r\n${prose}\r\n`;
    const document = parseRequirementMarkdown(original);
    const updated = updateRequirementMarkdown(original, {
      ...document,
      sections: document.sections.map((section) => ({
        ...section,
        images: [{ alt: '新图', path: 'assets/new.png' }],
      })),
    });
    expect(updated).toBe(
      original.replace('![旧图](assets/old.png)', '![新图](assets/new.png)'),
    );
    expect(updated).toContain(prose);
  });

  it('preserves prose bytes when a section heading changes', () => {
    const original = `${header}\r\n## 旧区块  \r\n\r\n8. 保留原始编号。\r\n\r\n\r\n正文。\r\n`;
    const document = parseRequirementMarkdown(original);
    const updated = updateRequirementMarkdown(original, {
      ...document,
      sections: document.sections.map((section) => ({
        ...section,
        title: '新区块',
      })),
    });
    expect(updated).toBe(original.replace('## 旧区块  ', '## 新区块'));
  });

  it('adds a separator to an initially empty implicit section', () => {
    const original = `${header}\n`;
    const document = parseRequirementMarkdown(original);
    const sections = [
      ...document.sections,
      { title: '', description: '', images: [] },
    ];
    const updated = updateRequirementMarkdown(original, {
      ...document,
      sections,
    });
    expect(parseRequirementMarkdown(updated).sections).toEqual(sections);
  });

  it('keeps untouched legacy headings while editing another section or only its images', () => {
    const untouched =
      '## 旧区块\r\n\r\n#### 旧格式标题\r\n\r\n7. 保留原始编号。\r\n\r\n';
    const original = `${header}\r\n${untouched}## 正常区块\r\n\r\n旧正文。\r\n`;
    const document = parseRequirementMarkdown(original);
    const updated = updateRequirementMarkdown(original, {
      ...document,
      sections: document.sections.map((section, index) =>
        index === 1 ? { ...section, description: '新正文。' } : section,
      ),
    });
    expect(updated).toContain(untouched);
    const withImage = updateRequirementMarkdown(original, {
      ...document,
      sections: document.sections.map((section, index) =>
        index === 0
          ? { ...section, images: [{ alt: '图示', path: 'assets/new.png' }] }
          : section,
      ),
    });
    expect(withImage).toContain('#### 旧格式标题\r\n\r\n7. 保留原始编号。');
    expect(() =>
      updateRequirementMarkdown(original, {
        ...document,
        sections: document.sections.map((section, index) =>
          index === 1
            ? { ...section, description: '#### 新非法标题' }
            : section,
        ),
      }),
    ).toThrow('level-three');
  });

  it('reserves unchanged raw sections before matching repeated descriptions', () => {
    const first = '## 相同区块  \r\n\r\n重复正文。\r\n\r\n\r\n';
    const second = '## 相同区块\n\n重复正文。\n';
    const original = `${header}\r\n${first}${second}`;
    const document = parseRequirementMarkdown(original);
    const updated = updateRequirementMarkdown(original, {
      ...document,
      sections: document.sections.map((section, index) =>
        index === 0
          ? { ...section, images: [{ alt: '新图示', path: 'assets/new.png' }] }
          : section,
      ),
    });
    expect(updated.endsWith(second)).toBe(true);
    expect(updated).toContain('## 相同区块  \r\n');
    expect(parseRequirementMarkdown(updated).sections[0]?.images).toHaveLength(
      1,
    );
    expect(parseRequirementMarkdown(updated).sections[1]?.images).toEqual([]);
  });

  it('keeps section boundaries when appending, reordering and deleting untitled sections', () => {
    const original = `${header}\r\n开头正文。\r\n\r\n##\r\n\r\n第二段。\r\n`;
    const document = parseRequirementMarkdown(original);
    const sections = [...document.sections].reverse();
    const reordered = updateRequirementMarkdown(original, {
      ...document,
      sections,
    });
    expect(parseRequirementMarkdown(reordered).sections).toEqual(sections);
    const appended = [...sections, { title: '', description: '', images: [] }];
    const withEmpty = updateRequirementMarkdown(reordered, {
      ...document,
      sections: appended,
    });
    expect(parseRequirementMarkdown(withEmpty).sections).toEqual(appended);
    const onlyFirst = updateRequirementMarkdown(withEmpty, {
      ...document,
      sections: appended.slice(0, 1),
    });
    expect(parseRequirementMarkdown(onlyFirst).sections).toEqual([appended[0]]);
  });

  it.each(['```', '~~~~'])('treats %s code fences as opaque text', (marker) => {
    const code = `${marker}md\n## 不是子需求\n![不是图示](assets/example.png)\n\n\n### 不编号\n8. 不改编号\n${marker}`;
    const description = `### 实际主题\n3. 正文。\n\n${code}\n\n### 下一主题\n4. 结束。`;
    const normalized = normalizeRequirementDescription(description);
    expect(normalized).toContain(code);
    expect(normalized).toContain('### 一、实际主题\n1. 正文。');
    expect(normalized).toContain('### 二、下一主题\n1. 结束。');
    const markdown = `${header}\n${normalized}`;
    const document = parseRequirementMarkdown(markdown);
    expect(document.sections).toHaveLength(1);
    expect(document.sections[0]?.images).toEqual([]);
    expect(document.sections[0]?.description).toContain(code);
    expect(() => validateRequirementSections(document.sections)).not.toThrow();
  });

  it('handles longer closing fences and ignores mismatched fence markers', () => {
    const code = '```md\n~~~\n## 示例\n![示例](assets/example.png)\n````';
    const document = parseRequirementMarkdown(
      `${header}\n${code}\n\n## 实际区块\n\n正文。`,
    );
    expect(document.sections).toHaveLength(2);
    expect(document.sections[0]?.description).toBe(code);
    expect(document.sections[0]?.images).toEqual([]);
    expect(normalizeRequirementDescription(code)).toBe(code);
  });

  it('preserves offsets after non-BMP characters inside fenced examples', () => {
    const description = '```md\n😀😀\n## 示例\n```\n\n实际正文。';
    const markdown = `${header}\n${description}\n\n![真实图示](assets/real.png)\n\n## 第二部分\n\n下一段。`;
    const document = parseRequirementMarkdown(markdown);
    expect(document.sections).toHaveLength(2);
    expect(document.sections[0]?.description).toBe(description);
    expect(document.sections[0]?.images).toEqual([
      { alt: '真实图示', path: 'assets/real.png' },
    ]);
  });

  it('validates real section and image structure consistently', () => {
    const section = {
      title: '',
      description: '### 主题\n1. 正文。',
      images: [{ alt: '图示', path: 'assets/figure.png' }],
    };
    expect(() =>
      validateRequirementSections([section], {
        expectedImagePaths: ['assets/figure.png'],
      }),
    ).not.toThrow();
    expect(() =>
      validateRequirementSections([{ ...section, description: '## 意外区块' }]),
    ).toThrow('level-three');
    expect(() =>
      validateRequirementSections([
        { ...section, description: '![绕过归属](assets/figure.png)' },
      ]),
    ).toThrow('image collection');
    expect(() =>
      validateRequirementSections([section], { allowImages: false }),
    ).toThrow('Pure text');
    expect(() => validateRequirementSections([section, section])).toThrow(
      'only one section',
    );
    expect(() =>
      validateRequirementSections([section], {
        expectedImagePaths: ['assets/other.png'],
      }),
    ).toThrow('exactly one section');
    expect(() =>
      validateRequirementSections([
        { ...section, images: [{ alt: '图示', path: 'assets/../secret.txt' }] },
      ]),
    ).toThrow('Invalid');
  });
});
