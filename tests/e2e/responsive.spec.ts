import { expect, test } from '@playwright/test';

test('keeps the detail pane scrollable and controls within a narrow viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/');
  await page.locator('.navigator-heading').click();
  await page.getByLabel('编辑口令', { exact: true }).fill('9527');
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: '只读 · 解锁' })).toHaveCount(
    0,
  );
  const response = await page.request.post('/api/requirements', {
    data: { projectName: 'demo-project', title: '窄屏滚动测试' },
  });
  expect(response.ok()).toBeTruthy();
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

test('shows all unlock cells and selects an image for the chosen section on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  const cells = page.locator('.editor-unlock-cell');
  await expect(cells).toHaveCount(4);
  const dialog = page.getByRole('dialog', { name: '进入编辑状态' });
  await expect(dialog.locator('.editor-matrix-rain')).toBeVisible();
  const bounds = await cells.last().boundingBox();
  if (!bounds) throw new Error('Unlock cell is not visible');
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  await dialog.getByLabel('编辑口令', { exact: true }).fill('9527');
  await expect(dialog).toHaveCount(0);
  const card = page.locator('.requirement-card').first();
  await card.getByRole('button', { name: /添加图示/ }).click();
  const editor = page.getByRole('dialog', { name: '编辑图示' });
  await editor.getByRole('button', { name: '添加分割线' }).click();
  const chooser = page.waitForEvent('filechooser');
  await editor
    .getByRole('button', { name: '添加图片到此图示层' })
    .nth(1)
    .click();
  await (await chooser).setFiles({
    name: 'mobile.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(
    editor.locator('.visual-group').nth(1).getByRole('img'),
  ).toBeVisible();
  await expect(
    editor.locator('.visual-group').first().getByRole('img'),
  ).toHaveCount(0);
  await page.setViewportSize({ width: 568, height: 360 });
  for (const element of [editor, editor.locator('.visual-editor-content')]) {
    const bounds = await element.boundingBox();
    if (!bounds) throw new Error('Visual editor is not visible');
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(360);
  }
  await editor.getByRole('button', { name: /查看图示/ }).click();
  const preview = page.getByRole('dialog', { name: /图示预览/ });
  await expect(preview).toBeVisible();
  for (const control of [
    preview,
    preview.getByRole('button', { name: '关闭图示预览' }),
    preview.getByRole('button', { name: '缩小', exact: true }),
    preview.getByRole('button', { name: '放大', exact: true }),
    preview.getByRole('button', { name: '适应窗口' }),
  ]) {
    const bounds = await control.boundingBox();
    if (!bounds) throw new Error('Preview control is not visible');
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(568);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(360);
  }
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
});

test('keeps the unlock controls inside a short viewport', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 360 });
  await page.goto('/');
  await page.getByRole('button', { name: '只读 · 解锁' }).click();
  const dialog = page.getByRole('dialog', { name: '进入编辑状态' });
  const input = dialog.getByLabel('编辑口令');
  const bounds = await input.boundingBox();
  if (!bounds) throw new Error('Unlock control is not visible');
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(360);
  await input.fill('9527');
  await expect(dialog).toHaveCount(0);
});

test('centers the collapsed navigation control in its narrow sidebar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  const sidebar = page.locator('.navigator');
  await page.getByRole('button', { name: '收起目录' }).click();
  await expect(sidebar).toHaveClass(/navigator--collapsed/);
  await expect.poll(async () => (await sidebar.boundingBox())?.width).toBe(48);
  await expect(sidebar).toHaveCSS('width', '48px');
  const toggle = page.getByRole('button', { name: '展开目录' });
  await expect
    .poll(async () => {
      const sidebarBox = await sidebar.boundingBox();
      const controlBox = await toggle.boundingBox();
      if (!sidebarBox || !controlBox) return Number.POSITIVE_INFINITY;
      return Math.abs(
        sidebarBox.x +
          sidebarBox.width / 2 -
          (controlBox.x + controlBox.width / 2),
      );
    })
    .toBeLessThanOrEqual(1);
});
