import { expect, test } from '@playwright/test';

test('图标操作在悬停和键盘聚焦时显示说明', async ({ page }) => {
  await page.goto('/');
  const fullscreen = page
    .getByRole('region', { name: 'AI 会话' })
    .getByRole('button', { name: '全屏', exact: true });
  await fullscreen.hover();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toHaveText('全屏');
  await expect(fullscreen).toHaveAttribute(
    'aria-describedby',
    'workbench-action-tooltip',
  );
  await page.mouse.move(0, 0);
  await expect(tooltip).toHaveCount(0);
  await page.keyboard.press('Tab');
  await fullscreen.focus();
  await expect(tooltip).toHaveText('全屏');
  await page.keyboard.press('Escape');
  await expect(tooltip).toHaveCount(0);
  await expect(fullscreen).not.toHaveAttribute(
    'aria-describedby',
    'workbench-action-tooltip',
  );
});
