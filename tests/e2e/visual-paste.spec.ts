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

    const writes: string[] = [];
    page.on('request', (request) => {
      if (
        request.method() === 'PUT' &&
        request.url().includes(encodeURIComponent(assetKey))
      ) {
        writes.push(request.url());
      }
    });
    const titleEditor = dialog.getByRole('button', { name: '编辑需求名称' });
    await titleEditor.click();
    const titleInput = dialog.getByRole('textbox', { name: '需求名称' });
    await titleInput.fill('不应保存的名称');
    await titleInput.press('Escape');
    await expect(titleEditor).toHaveText('粘贴用例');
    expect(writes).toHaveLength(0);

    const imageNameButton = dialog.getByRole('button', {
      name: /编辑图片名称/,
    });
    const originalImageName = await imageNameButton.textContent();
    if (!originalImageName) throw new Error('Image name is missing');
    await imageNameButton.click();
    const cancelledImageName = dialog.getByRole('textbox', {
      name: /图片名称/,
    });
    await cancelledImageName.fill('不应保存的图片名称');
    await cancelledImageName.press('Escape');
    await expect(
      dialog.getByRole('button', {
        name: `编辑图片名称：${originalImageName}`,
      }),
    ).toBeVisible();
    expect(writes).toHaveLength(0);

    await dialog.getByRole('button', { name: /编辑图片名称/ }).click();
    const imageName = dialog.getByRole('textbox', { name: /图片名称/ });
    await imageName.fill('保留的图片名称');
    await page.route('**/visuals', (route) =>
      route.fulfill({ status: 500, body: 'write failed' }),
    );
    await imageName.press('Enter');
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(imageName).toHaveValue('保留的图片名称');
    await page.unroute('**/visuals');
    await imageName.press('Enter');
    await expect(
      dialog.getByRole('button', { name: '编辑图片名称：保留的图片名称' }),
    ).toBeVisible();

    await dialog.getByRole('button', { name: /编辑图片名称/ }).click();
    const expiredName = dialog.getByRole('textbox', { name: /图片名称/ });
    await expiredName.fill('解锁后保留的名称');
    await page.route('**/visuals', (route) =>
      route.fulfill({ status: 403, json: { error: 'Local-only write.' } }),
    );
    await expiredName.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText(
      '编辑权限已失效，请重新解锁后重试。',
    );
    await expect(expiredName).toHaveValue('解锁后保留的名称');
    await page.unroute('**/visuals');
    await dialog.getByRole('button', { name: '重新解锁' }).click();
    const unlockDialog = page.getByRole('dialog', { name: '进入编辑状态' });
    await unlockDialog.getByLabel('编辑口令').fill('9527');
    await unlockDialog
      .getByRole('button', { name: '解锁', exact: true })
      .click();
    await expect(unlockDialog).toHaveCount(0);
    await expect(expiredName).toHaveValue('解锁后保留的名称');
    await expiredName.press('Enter');
    await expect(
      dialog.getByRole('button', { name: '编辑图片名称：解锁后保留的名称' }),
    ).toBeVisible();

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

test('renders an SVG chosen from a device', async ({ page }) => {
  await unlockEditing(page);
  const response = await page.request.post('/api/requirements', {
    data: { projectName: 'demo-project', title: 'SVG 选图用例' },
  });
  expect(response.status()).toBe(201);
  const { created } = await response.json();
  const assetKey = `${created.projectName}:${created.id}`;
  try {
    await page.reload();
    const card = page
      .locator('.requirement-card')
      .filter({ hasText: 'SVG 选图用例' });
    await card.getByRole('button', { name: 'SVG 选图用例 添加图示' }).click();
    const dialog = page.getByRole('dialog', { name: '编辑图示' });
    const chooser = page.waitForEvent('filechooser');
    await dialog.getByRole('button', { name: '选择图片' }).click();
    await (await chooser).setFiles({
      name: 'example.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="red"/></svg>',
      ),
    });
    const image = dialog.getByRole('img');
    await expect(image).toBeVisible();
    await expect
      .poll(() =>
        image.evaluate((element: HTMLImageElement) => element.naturalWidth),
      )
      .toBe(20);
    expect(await image.getAttribute('src')).toContain('.svg');
  } finally {
    await page.request.delete(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
    );
  }
});

test('renders a BMP with an empty MIME type and reports unsupported images', async ({
  page,
}) => {
  await unlockEditing(page);
  const response = await page.request.post('/api/requirements', {
    data: { projectName: 'demo-project', title: '图片格式用例' },
  });
  expect(response.status()).toBe(201);
  const { created } = await response.json();
  const assetKey = `${created.projectName}:${created.id}`;
  try {
    await page.reload();
    const card = page
      .locator('.requirement-card')
      .filter({ hasText: '图片格式用例' });
    await card.getByRole('button', { name: '图片格式用例 添加图示' }).click();
    const dialog = page.getByRole('dialog', { name: '编辑图示' });
    let chooser = page.waitForEvent('filechooser');
    await dialog.getByRole('button', { name: '选择图片' }).click();
    await (await chooser).setFiles({
      name: 'pixel.bmp',
      mimeType: '',
      buffer: Buffer.from(
        'Qk06AAAAAAAAADYAAAAoAAAAAQAAAAEAAAABABgAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAP8AAA==',
        'base64',
      ),
    });
    const image = dialog.getByRole('img');
    await expect
      .poll(() =>
        image.evaluate((element: HTMLImageElement) => element.naturalWidth),
      )
      .toBe(1);
    chooser = page.waitForEvent('filechooser');
    await dialog.getByRole('button', { name: '选择图片' }).click();
    await (await chooser).setFiles({
      name: 'unknown.xyz',
      mimeType: 'image/unknown',
      buffer: Buffer.from('invalid'),
    });
    await expect(dialog.getByRole('alert')).toContainText('不支持此图片格式');
    await expect(dialog.getByRole('img')).toHaveCount(1);
  } finally {
    await page.request.delete(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
    );
  }
});
