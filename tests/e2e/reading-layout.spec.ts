import { expect, test } from '@playwright/test';

test('returns to the first requirement without scrolling the app shell', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1244, height: 629 });
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  await page.getByLabel('编辑口令', { exact: true }).fill('9527');
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: '收起目录' }).click();

  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    const index = await response.json();
    const project = index.projects[0];
    const baseline = project.requirements[0];
    project.requirements = Array.from({ length: 24 }, (_, i) => {
      const id = `scroll-card-${i}`;
      return {
        ...baseline,
        assetKey: `demo-project:${id}`,
        document: {
          ...baseline.document,
          id,
          title: `滚动测试 ${i}`,
          updatedAtTimestamp: 24 - i,
        },
      };
    });
    await route.fulfill({ response, json: index });
  });

  await page.goto('/r/demo-project/scroll-card-12');
  const pane = page.locator('.detail-pane');
  const search = page.getByRole('combobox', { name: '搜索需求' });
  await expect
    .poll(() => pane.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  await expect(search).toBeInViewport({ ratio: 1 });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await pane.hover();
  await page.mouse.wheel(0, -5000);
  await expect
    .poll(() => pane.evaluate((element) => element.scrollTop))
    .toBe(0);
  await expect(
    page.getByRole('heading', { name: '滚动测试 0' }),
  ).toBeInViewport();
  await expect(search).toBeInViewport({ ratio: 1 });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('keeps the tools visible and wide content contained in a desktop reading pane', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1050, height: 700 });
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    const index = await response.json();
    const project = index.projects[0];
    const baseline = project.requirements[0];
    for (let i = 0; i < 18; i += 1) {
      project.requirements.push({
        ...baseline,
        assetKey: `demo-project:other-${i}`,
        document: { ...baseline.document, id: `other-${i}` },
      });
    }
    project.requirements.push({
      ...baseline,
      assetKey: 'demo-project:reading-layout',
      document: {
        ...baseline.document,
        id: 'reading-layout',
        title: '多轨剪辑工作台与时间轴字幕快捷操作的一项很长的需求标题',
        updatedAtTimestamp: 0,
        sections: [
          {
            title: '',
            description: [
              '### 阅读布局',
              `一段有长单词的正文 ${'longidentifier'.repeat(24)} 仍可阅读。`,
              [
                '| 场景 | 动作 | 结果 | 附加说明 | 状态 | 备注 |',
                '| --- | --- | --- | --- | --- | --- |',
                '| 时间轴 | 播放 | 成功 | 保留现有阅读位置 | 正常 | 无 |',
              ].join('\n'),
              `\`\`\`text\n${'longidentifier'.repeat(24)}\n\`\`\``,
              '连续正文。'.repeat(320),
            ].join('\n\n'),
            images: [],
          },
        ],
      },
    });
    await route.fulfill({ response, json: index });
  });
  await page.goto('/r/demo-project/reading-layout');
  const currentLink = page.locator('.tree-item[aria-current="true"]');
  await expect(currentLink).toHaveAttribute(
    'href',
    '/r/demo-project/reading-layout',
  );
  await expect
    .poll(() =>
      page.locator('.tree-groups').evaluate((tree) => {
        const list = tree.getBoundingClientRect();
        const entry = tree
          .querySelector('[aria-current="true"]')
          ?.getBoundingClientRect();
        return Boolean(
          entry && entry.top >= list.top - 1 && entry.bottom <= list.bottom + 1,
        );
      }),
    )
    .toBe(true);

  const card = page.locator(
    '[data-requirement-key="demo-project:reading-layout"]',
  );
  const toolbar = page.locator('.detail-toolbar');
  await expect(toolbar).toBeInViewport({ ratio: 1 });
  const markdown = card.locator('.requirement-markdown');
  await expect
    .poll(() =>
      markdown.evaluate((node) => node.scrollWidth <= node.clientWidth),
    )
    .toBe(true);
  const pane = page.locator('.detail-pane');
  await expect
    .poll(() => pane.evaluate((node) => node.scrollWidth <= node.clientWidth))
    .toBe(true);
  for (const selector of ['.markdown-table-scroll', 'pre']) {
    await expect
      .poll(() =>
        markdown
          .locator(selector)
          .evaluate((node) => node.scrollWidth > node.clientWidth),
      )
      .toBe(true);
  }

  await page.getByRole('button', { name: '收起目录' }).click();
  await expect(currentLink).toBeHidden();
  await pane.evaluate((node) => {
    node.scrollTop += 280;
  });
  await expect(page.getByRole('combobox', { name: '搜索需求' })).toBeInViewport(
    { ratio: 1 },
  );
  await expect(page.getByRole('button', { name: '筛选状态' })).toBeInViewport({
    ratio: 1,
  });
});
