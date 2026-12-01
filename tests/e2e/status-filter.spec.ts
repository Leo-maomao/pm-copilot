import { expect, test } from '@playwright/test';

test('Tab and Shift+Tab close the status menu and leave it in reading order', async ({
  page,
}) => {
  await page.goto('/');
  const filter = page.getByRole('button', { name: '筛选状态', exact: true });
  const menu = page.getByRole('menu', { name: '按状态筛选需求' });
  const search = page.getByRole('combobox', { name: '搜索需求' });
  const firstCardAction = page.getByRole('button', {
    name: '演示需求 复制 Markdown',
  });
  await expect(firstCardAction).toBeVisible();

  await filter.press('Enter');
  await expect(menu.getByRole('menuitemradio')).toHaveText([
    '全部',
    '待规划',
    '需求中',
    '已排期',
    '已上线',
  ]);
  await expect(menu.getByRole('menuitemradio', { name: '全部' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(
    menu.getByRole('menuitemradio', { name: '待规划' }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(firstCardAction).toBeFocused();
  await expect(menu).toHaveCount(0);
  await expect(filter).toHaveAttribute('aria-expanded', 'false');

  await filter.press('Space');
  await expect(menu.getByRole('menuitemradio', { name: '全部' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(search).toBeFocused();
  await expect(menu).toHaveCount(0);
  await search.press('Tab');
  await expect(filter).toBeFocused();
});

test('announces the current filter and can recover from a filtered empty list', async ({
  page,
}) => {
  await page.goto('/');
  const filter = page.getByRole('button', { name: '筛选状态', exact: true });
  const card = page.getByRole('heading', { name: '演示需求', exact: true });
  const reset = page.getByRole('button', { name: '查看全部', exact: true });
  await expect(card).toBeVisible();
  await expect(filter).toHaveAccessibleDescription('当前筛选：全部');
  await expect(reset).toHaveCount(0);

  await filter.click();
  await page.getByRole('menuitemradio', { name: '已上线' }).click();
  await expect(filter).toHaveAccessibleDescription('当前筛选：已上线');
  await expect(filter).toBeFocused();
  await expect(card).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: '当前状态下没有需求' }),
  ).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(reset).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toBeVisible();
  await expect(reset).toHaveCount(0);
  await expect(filter).toHaveAccessibleDescription('当前筛选：全部');
  await expect(filter).toBeFocused();
});
