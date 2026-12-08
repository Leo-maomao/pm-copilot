import { expect, type Page, test } from '@playwright/test';

function preview(page: Page) {
  return page.getByRole('region', { name: '交互原型' });
}

async function choose(page: Page, name: string, option: string | RegExp) {
  await preview(page).getByRole('combobox', { name, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

test('切换原型端时保留各端页面和设备尺寸，始终显示最新版本', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'pm-copilot.workbench.view.v1',
      JSON.stringify({
        projects: {
          shop: { historyId: 'baseline', comparingSurface: 'miniapp' },
        },
      }),
    );
  });
  await page.goto('/');
  const prototype = preview(page);
  await expect(
    prototype.getByRole('button', { name: '原型版本历史' }),
  ).toHaveCount(0);
  await expect(
    prototype.getByRole('button', { name: '并排比较不同端' }),
  ).toHaveCount(0);
  await expect(prototype.locator('iframe')).toHaveCount(1);
  await choose(page, '原型页面', '退款审核');
  await prototype
    .getByRole('button', { name: '微信小程序', exact: true })
    .click();
  await choose(page, '原型页面', '订单详情');
  await choose(page, '演示状态', '超出申请期限');
  await choose(page, '设备分辨率', /iPhone SE/);
  await expect(
    page
      .frameLocator('iframe[title="微信小程序交互原型"]')
      .getByRole('heading', { name: '订单详情' }),
  ).toBeVisible();
  await prototype
    .getByRole('button', { name: '运营后台', exact: true })
    .click();
  await expect(
    prototype.getByRole('combobox', { name: '原型页面' }),
  ).toHaveAttribute('data-value', 'refund-review');
  await prototype
    .getByRole('button', { name: '微信小程序', exact: true })
    .click();
  await expect(
    prototype.getByRole('combobox', { name: '原型页面' }),
  ).toHaveAttribute('data-value', 'order-detail');
  await expect(
    prototype.getByRole('combobox', { name: '演示状态' }),
  ).toHaveAttribute('data-value', '超出申请期限');
  await expect(
    prototype.getByRole('combobox', { name: '设备分辨率' }),
  ).toHaveAttribute('data-value', 'iphone-se');
  await expect(
    prototype.getByRole('link', { name: '在新标签页打开原型' }),
  ).toHaveAttribute('href', /page=order-detail&state=/);
});
