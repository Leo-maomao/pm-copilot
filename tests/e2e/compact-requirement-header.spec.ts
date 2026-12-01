import { expect, test } from '@playwright/test';

test('keeps a short desktop requirement compact without hiding editing and copy actions', async ({
  context,
  page,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.goto('/r/demo-project/demo-requirement');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  await page.getByLabel('编辑口令', { exact: true }).fill('9527');
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );

  const card = page.locator(
    '[data-requirement-key="demo-project:demo-requirement"]',
  );
  const header = card.locator('.requirement-card-header');
  const statusGroup = card.getByRole('group', { name: '演示需求 的需求状态' });
  await expect(statusGroup.getByRole('button')).toHaveCount(4);
  const body = card.getByText('测试正文。', { exact: true });
  const headerBounds = await header.boundingBox();
  const cardBounds = await card.boundingBox();
  const bodyBounds = await body.boundingBox();
  if (!headerBounds || !cardBounds || !bodyBounds) {
    throw new Error('The short requirement is not laid out.');
  }
  expect(headerBounds.height).toBeLessThanOrEqual(34);
  expect(bodyBounds.y - cardBounds.y).toBeLessThanOrEqual(58);

  const hierarchy = await header.evaluate((element) => {
    const title = element.querySelector('h2');
    const date = element.querySelector('time');
    if (!title || !date) throw new Error('Missing requirement title or date.');
    return {
      titleSize: Number.parseFloat(getComputedStyle(title).fontSize),
      dateSize: Number.parseFloat(getComputedStyle(date).fontSize),
      titleCenter: title.getBoundingClientRect().top + title.offsetHeight / 2,
      dateCenter: date.getBoundingClientRect().top + date.offsetHeight / 2,
    };
  });
  const bodySize = await body.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  );
  expect(hierarchy.titleSize).toBeGreaterThanOrEqual(hierarchy.dateSize * 1.75);
  expect(hierarchy.titleSize).toBeGreaterThanOrEqual(bodySize * 1.35);
  expect(Math.abs(hierarchy.titleCenter - hierarchy.dateCenter)).toBeLessThan(
    2,
  );

  // Icon-only controls remain separate, named targets on one optical row.
  for (const name of [
    '编辑需求标题',
    '复制 Markdown',
    '复制链接',
    '编辑正文',
    '添加图示',
    '删除需求',
  ]) {
    const action = header.getByRole('button', { name: `演示需求 ${name}` });
    const bounds = await action.boundingBox();
    if (!bounds) throw new Error(`Missing action: ${name}`);
    expect(bounds.width).toBeGreaterThanOrEqual(24);
    expect(bounds.height).toBeGreaterThanOrEqual(24);
    expect(
      Math.abs(bounds.y + bounds.height / 2 - hierarchy.titleCenter),
    ).toBeLessThan(2);
  }

  const copy = card.getByRole('button', { name: '演示需求 复制 Markdown' });
  const copyBounds = await copy.boundingBox();
  await copy.click();
  await expect(copy).toHaveAccessibleName('演示需求 复制 Markdown，已复制');
  expect((await copy.boundingBox())?.width).toBe(copyBounds?.width);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    '测试正文。',
  );
});

test('keeps a wrapped title and its actions inside the existing desktop reading pane', async ({
  page,
}) => {
  const title =
    '长标题用于验证桌面工作台的状态、复制和编辑操作不会被正文挤出阅读区'.repeat(
      3,
    );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    const index = await response.json();
    const requirement = index.projects
      .find(
        (project: { projectName: string }) =>
          project.projectName === 'demo-project',
      )
      .requirements.find(
        (item: { assetKey: string }) =>
          item.assetKey === 'demo-project:demo-requirement',
      );
    requirement.document.title = title;
    requirement.document.sections[0].description =
      '先阅读这段没有标题的正文。\n\n### 播放规则\n\n继续从暂停的位置播放。\n\n### 裁剪规则\n\n裁切后保留当前位置。';
    await route.fulfill({ response, json: index });
  });
  await page.goto('/r/demo-project/demo-requirement');

  const card = page.locator(
    '[data-requirement-key="demo-project:demo-requirement"]',
  );
  const header = card.locator('.requirement-card-header');
  const heading = header.getByRole('heading', { name: title });
  const copy = header.getByRole('button', { name: `${title} 复制 Markdown` });
  const share = header.getByRole('button', { name: `${title} 复制链接` });
  const statusGroup = header.getByRole('group', {
    name: `${title} 的需求状态`,
  });
  const topicEdit = card.getByRole('button', { name: /编辑.*播放规则/ });
  const intro = card.getByText('先阅读这段没有标题的正文。', { exact: true });
  const introTopic = card.locator('.requirement-topic').filter({
    has: page.getByText('先阅读这段没有标题的正文。', { exact: true }),
  });
  const expectPaneFits = async () => {
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(copy).toBeInViewport({ ratio: 1 });
    await expect(share).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() =>
        header.evaluate((element) => {
          const pane = element.closest('.detail-pane');
          return (
            element.scrollWidth <= element.clientWidth &&
            pane !== null &&
            pane.scrollWidth <= pane.clientWidth
          );
        }),
      )
      .toBe(true);
  };

  expect(
    await heading.evaluate((element) => {
      const lineHeight = Number.parseFloat(
        getComputedStyle(element).lineHeight,
      );
      return element.getBoundingClientRect().height > lineHeight + 1;
    }),
  ).toBe(true);
  await expect(statusGroup).toHaveCount(0);
  await expect(topicEdit).toHaveCount(0);
  await expect(introTopic.locator('h3')).toHaveCount(0);
  await expect(
    header.getByRole('button', { name: /编辑需求标题/ }),
  ).toHaveCount(0);
  await expectPaneFits();
  await copy.press('Tab');
  await expect(share).toBeFocused();
  await expect
    .poll(() =>
      share.evaluate((element) => {
        const style = getComputedStyle(element);
        return (
          style.outlineStyle !== 'none' &&
          Number.parseFloat(style.outlineWidth) >= 1
        );
      }),
    )
    .toBe(true);

  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  await page.getByLabel('编辑口令', { exact: true }).fill('9527');
  await expect(statusGroup.getByRole('button')).toHaveCount(4);
  await expect(statusGroup).toBeInViewport({ ratio: 1 });
  await expect(topicEdit).toBeEnabled();
  expect((await topicEdit.boundingBox())?.height).toBeGreaterThanOrEqual(24);
  const introAction = await introTopic
    .getByRole('button', { name: '编辑正文', exact: true })
    .boundingBox();
  const introText = await intro.boundingBox();
  if (!introAction || !introText)
    throw new Error('Missing intro or edit action.');
  expect(Math.abs(introAction.y - introText.y)).toBeLessThan(4);
  await expectPaneFits();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectPaneFits();
});
