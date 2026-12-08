import { expect, test } from '@playwright/test';

test('图标操作在悬停和键盘聚焦时显示说明', async ({ page }) => {
  await page.goto('/');
  const addImage = page.getByRole('button', { name: '添加截图' });
  await addImage.hover();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toHaveText('添加截图，也可在消息框粘贴截图');
  await expect(addImage).toHaveAttribute(
    'aria-describedby',
    'workbench-action-tooltip',
  );
  await page.mouse.move(0, 0);
  await expect(tooltip).toHaveCount(0);
  await page.keyboard.press('Tab');
  await addImage.focus();
  await expect(tooltip).toHaveText('添加截图，也可在消息框粘贴截图');
  await page.keyboard.press('Escape');
  await expect(tooltip).toHaveCount(0);
  await expect(addImage).not.toHaveAttribute(
    'aria-describedby',
    'workbench-action-tooltip',
  );
  await page.getByRole('button', { name: '讨论此文档' }).hover();
  await expect(tooltip).toHaveText('新建 AI 会话，默认参考此文档');
});
