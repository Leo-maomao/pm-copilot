import { expect, type Locator, type Page, test } from '@playwright/test';

/**
 * Pasting into a visual group used to fire the dialog handler and the tile
 * handler, uploading the same image twice and leaving an orphan file behind.
 */
async function unlockEditing(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.navigator-heading').click();
  await page.getByLabel('编辑口令', { exact: true }).fill('9527');
  await page.getByRole('button', { name: '解锁', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
}

async function pasteIntoPasteTarget(target: Locator): Promise<void> {
  await target.evaluate((tile) => {
    const base64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([bytes], 'paste-probe.png', { type: 'image/png' }),
    );
    tile.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
  });
}

test('pastes an image into the selected untitled section exactly once', async ({
  page,
}) => {
  await unlockEditing(page);

  const created = await page.request.post('/api/requirements', {
    data: { projectName: 'demo-project', title: '粘贴用例' },
  });
  expect(created.status()).toBe(201);
  const { created: record } = await created.json();
  const assetKey = `${record.projectName}:${record.id}`;

  try {
    const uploads: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/visuals')) {
        uploads.push(request.url());
      }
    });

    await page.reload();
    const card = page
      .locator('.requirement-card')
      .filter({ hasText: '粘贴用例' });
    await card.getByRole('button', { name: '粘贴用例 添加图示' }).click();
    const dialog = page.getByRole('dialog', { name: '编辑图示' });
    await expect(dialog).toBeVisible();
    const tiles = dialog.getByLabel('向此图示层粘贴图片');
    await expect(tiles).toHaveCount(1);
    await dialog.getByRole('button', { name: '添加分割线' }).click();
    const secondTile = tiles.nth(1);
    await expect(tiles).toHaveCount(2);
    await secondTile.click();
    await expect(dialog.getByRole('status')).toHaveCount(0);

    let releaseUpload: (() => void) | undefined;
    const uploadGate = new Promise<void>((resolve) => {
      releaseUpload = resolve;
    });
    await page.route('**/visuals', async (route) => {
      await uploadGate;
      await route.continue();
    });
    await pasteIntoPasteTarget(secondTile);
    await expect(dialog.getByRole('status')).toHaveText('正在保存图示修改…');
    await expect(
      dialog.getByRole('button', { name: '关闭编辑图示' }),
    ).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    releaseUpload?.();
    await expect
      .poll(async () => {
        const payload = await (await page.request.get('/api/index')).json();
        return payload.projects
          .flatMap(
            (project: { requirements: readonly unknown[] }) =>
              project.requirements,
          )
          .find(
            (requirement: { assetKey: string }) =>
              requirement.assetKey === assetKey,
          )
          .document.sections.map(
            (section: { images: readonly unknown[] }) => section.images.length,
          );
      })
      .toEqual([0, 1]);

    expect(uploads).toHaveLength(1);

    const move = dialog.getByRole('combobox', { name: /移动图示/ });
    await move.focus();
    await move.selectOption('0:0');
    await expect
      .poll(async () => {
        const payload = await (await page.request.get('/api/index')).json();
        return payload.projects
          .flatMap(
            (project: { requirements: readonly unknown[] }) =>
              project.requirements,
          )
          .find(
            (requirement: { assetKey: string }) =>
              requirement.assetKey === assetKey,
          )
          .document.sections.map(
            (section: { images: readonly unknown[] }) => section.images.length,
          );
      })
      .toEqual([1, 0]);
    await expect(move).toBeFocused();
    await dialog.getByRole('button', { name: /查看图示/ }).click();
    const preview = page.getByRole('dialog', { name: /图示预览/ });
    await expect(preview).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await expect(dialog).toBeVisible();
  } finally {
    const removed = await page.request.delete(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
    );
    expect(removed.ok()).toBeTruthy();
  }
});
