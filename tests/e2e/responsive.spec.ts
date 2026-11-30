import { expect, test } from '@playwright/test';

test('keeps the detail pane scrollable and controls within a narrow viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/');
  await page.locator('.navigator-heading').click();
  await page.getByLabel('编辑口令', { exact: true }).fill('9527');
  await page.getByRole('button', { name: '解锁', exact: true }).click();
  const response = await page.request.post('/api/requirements', {
    data: { projectName: 'demo-project', title: '窄屏滚动测试' },
  });
  const { created } = await response.json();
  const assetKey = `${created.projectName}:${created.id}`;
  try {
    await page.request.put(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
      {
        data: { sections: [{ description: '正文。'.repeat(2000) }] },
      },
    );
    await page.reload();
    const pane = page.locator('.detail-pane');
    await expect
      .poll(() =>
        pane.evaluate((element) => element.scrollHeight > element.clientHeight),
      )
      .toBe(true);
    const picker = page.locator('.status-picker').first();
    await expect
      .poll(() =>
        picker.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      )
      .toBe(true);
    await pane.evaluate((element) => {
      element.scrollTop = 200;
    });
    await expect
      .poll(() => pane.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
  } finally {
    await page.request.delete(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
    );
  }
});
