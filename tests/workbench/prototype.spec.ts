import { expect, type Page, test } from '@playwright/test';

function preview(page: Page) {
  return page.getByRole('region', { name: '交互原型' });
}

async function choose(page: Page, name: string, option: string | RegExp) {
  await preview(page).getByRole('combobox', { name, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

test('对比两端时，两边的页面、状态与设备尺寸独立切换', async ({ page }) => {
  await page.goto('/');
  const prototype = preview(page);
  const compare = prototype.getByRole('button', { name: '并排比较不同端' });
  await compare.click();
  await prototype
    .getByRole('dialog', { name: '并排比较' })
    .getByRole('button', { name: '微信小程序' })
    .click();
  await expect(compare).toBeFocused();

  const mobile = page.frameLocator('iframe[title="微信小程序交互原型"]');
  await choose(page, '微信小程序原型页面', '订单详情');
  await choose(page, '微信小程序演示状态', '超出申请期限');
  await choose(page, '微信小程序设备分辨率', /iPhone SE/);
  await expect(mobile.getByRole('heading', { name: '订单详情' })).toBeVisible();
  await expect(mobile.getByRole('link', { name: '申请退款' })).toHaveCount(0);
  await expect(
    prototype.getByRole('combobox', { name: '原型页面', exact: true }),
  ).toHaveAttribute('data-value', 'orders');

  await choose(page, '原型页面', '退款审核');
  await expect(mobile.getByRole('heading', { name: '订单详情' })).toBeVisible();
  await expect(
    prototype.getByRole('combobox', {
      name: '微信小程序演示状态',
      exact: true,
    }),
  ).toHaveAttribute('data-value', '超出申请期限');
  await prototype
    .getByRole('button', { name: '微信小程序', exact: true })
    .click();
  await expect(prototype.locator('iframe')).toHaveCount(2);
  await expect(
    prototype.getByRole('combobox', { name: '设备分辨率', exact: true }),
  ).toHaveAttribute('data-value', 'iphone-se');
  await expect(
    prototype.getByRole('combobox', { name: '运营后台原型页面', exact: true }),
  ).toHaveAttribute('data-value', 'refund-review');
  await expect(
    prototype.getByRole('link', { name: '在新标签页打开原型', exact: true }),
  ).toHaveAttribute('href', /page=order-detail&state=/);
});

test('版本面板能退出，历史浏览不会改变最新版本的所在页', async ({ page }) => {
  await page.goto('/');
  const prototype = preview(page);
  const history = prototype.getByRole('button', { name: '原型版本历史' });
  const latest = prototype.getByRole('button', { name: '最新版本' });
  const list = prototype.getByRole('dialog', { name: '原型版本' });
  await history.press('Enter');
  await expect(list).toBeVisible();
  await expect(latest).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(history).toBeFocused();
  await history.click();
  await prototype.getByRole('heading', { name: '交互原型' }).click();
  await expect(list).toHaveCount(0);
  await history.click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(list).toHaveCount(0);
  await expect(
    prototype.getByRole('button', { name: '聚焦原型' }),
  ).toBeFocused();

  const frame = prototype.locator('iframe');
  await history.click();
  await expect(
    frame.contentFrame().getByRole('heading', { name: '订单管理' }),
  ).toBeVisible();
  const frameBox = await frame.boundingBox();
  if (!frameBox) throw new Error('找不到原型画面');
  await page.mouse.click(frameBox.x + 5, frameBox.y + frameBox.height / 2);
  await expect(list).toHaveCount(0);

  await choose(page, '原型页面', '退款审核');
  await history.click();
  await list.getByRole('button', { name: /现状基线/ }).click();
  await choose(page, '原型页面', '订单详情');
  await prototype.getByRole('button', { name: '返回最新' }).click();
  await expect(history).toBeFocused();
  await expect(
    prototype.getByRole('combobox', { name: '原型页面', exact: true }),
  ).toHaveAttribute('data-value', 'refund-review');
  await page.getByRole('button', { name: '拾光预约', exact: true }).click();
  await expect(history).toHaveCount(0);
  await expect(
    prototype.getByRole('button', { name: '并排比较不同端' }),
  ).toHaveCount(0);
});
