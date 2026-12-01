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

  const copy = card.getByRole('button', { name: '演示需求 复制 Markdown' });
  const copyBounds = await copy.boundingBox();
  await copy.click();
  await expect(copy).toHaveAccessibleName('演示需求 复制 Markdown，已复制');
  expect((await copy.boundingBox())?.width).toBe(copyBounds?.width);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    '测试正文。',
  );
});
