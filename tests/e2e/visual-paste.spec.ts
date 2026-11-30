import { expect, type Locator, type Page, test } from '@playwright/test';

/**
 * Pasting into a visual group used to fire the dialog handler and the tile
 * handler, uploading the same image twice and leaving an orphan file behind.
 */
async function unlockEditing(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.navigator-heading').click();
  const digits = ['9', '5', '2', '7'];
  for (const [index, digit] of digits.entries()) {
    await page.getByLabel(`第 ${index + 1} 位编辑口令`).fill(digit);
  }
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
    await card.getByRole('button', { name: '添加子需求', exact: true }).click();
    await expect(card.locator('.requirement-body--child')).toHaveCount(2);
    await card.locator('.add-visual').dispatchEvent('click');
    const dialog = page.getByRole('dialog', { name: '编辑图示' });
    await expect(dialog).toBeVisible();
    const tiles = dialog.getByLabel('向此图示层粘贴图片');
    const secondTile = tiles.nth(1);
    await expect(tiles).toHaveCount(2);
    await secondTile.click();

    await pasteIntoPasteTarget(secondTile);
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
  } finally {
    const removed = await page.request.delete(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
    );
    expect(removed.ok()).toBeTruthy();
  }
});
