import { expect, type Page, test } from '@playwright/test';

async function openEditableDocument(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '新建文档', exact: true }).click();
  const doc = page.getByRole('region', { name: '文档', exact: true });
  const body = doc.getByRole('textbox', { name: '正文', exact: true });
  const title = doc.getByRole('textbox', { name: '文档标题', exact: true });
  await expect(title).toHaveValue('未命名文档');
  return {
    doc,
    body,
    title,
    tools: doc.getByRole('group', { name: '正文格式工具' }),
    saved: doc.getByRole('button', { name: /发布预览|发布到飞书|更新飞书/ }),
  };
}

test('顶部工具能手动设置标题、加粗和链接，无需连接 AI', async ({ page }) => {
  const { body, title, tools, saved } = await openEditableDocument(page);
  await title.fill('工具栏排版测试');
  await expect(tools).toBeVisible();
  await body.click({ position: { x: 5, y: 6 } });
  await tools.getByRole('combobox', { name: '段落格式' }).click();
  await page.getByRole('option', { name: '二级标题', exact: true }).click();
  await expect(body).toBeFocused();
  await page.keyboard.insertText('操作说明');
  await expect(body.getByRole('heading', { level: 2 })).toHaveText('操作说明');

  await body.press('Enter');
  await tools.getByRole('button', { name: '加粗', exact: true }).click();
  await expect(body).toBeFocused();
  await page.keyboard.insertText('重点提示');
  await expect(body.getByText('重点提示', { exact: true })).toHaveJSProperty(
    'tagName',
    'STRONG',
  );

  await body.press('Enter');
  await page.keyboard.insertText('参考资料');
  for (const _char of '参考资料') await body.press('Shift+ArrowLeft');
  await tools.getByRole('button', { name: '链接', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '插入链接' });
  const address = dialog.getByRole('textbox', { name: '链接地址' });
  await address.fill('javascript:alert(1)');
  await dialog.getByRole('button', { name: '插入链接' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await address.fill('https://example.test/guide)');
  await dialog.getByRole('button', { name: '插入链接' }).click();
  await expect(dialog).toBeHidden();
  await expect(body.getByRole('link', { name: '参考资料' })).toHaveAttribute(
    'href',
    'https://example.test/guide%29',
  );

  await body.click();
  await page.keyboard.insertText(' 临时文字');
  await tools.getByRole('button', { name: '撤销' }).click();
  await expect(body.getByText(/临时文字/)).toHaveCount(0);
  await tools.getByRole('button', { name: '重做' }).click();
  await expect(body.getByText(/临时文字/)).toBeVisible();

  await expect(saved).toBeVisible({ timeout: 5000 });
  await page.reload();
  await expect(title).toHaveValue('工具栏排版测试');
  await expect(
    body.getByRole('heading', { name: '操作说明', level: 2 }),
  ).toBeVisible();
  await expect(
    body.locator('strong').filter({ hasText: '重点提示' }),
  ).toBeVisible();
  await expect(body.getByRole('link', { name: '参考资料' })).toHaveAttribute(
    'href',
    'https://example.test/guide%29',
  );
});

test('插入表格后可编辑单元格、添加行列并保存', async ({ page }) => {
  const { body, title, tools, saved } = await openEditableDocument(page);
  await title.fill('手动表格测试');
  await body.click({ position: { x: 5, y: 6 } });
  const insertTable = tools.getByRole('button', { name: '插入表格' });
  await expect(insertTable).toBeVisible();
  await expect(tools.getByRole('combobox', { name: '插入内容' })).toHaveCount(
    0,
  );
  await insertTable.hover();
  const sizePicker = page.getByRole('group', { name: '选择表格大小' });
  await expect(sizePicker).toBeVisible();
  await expect(page.getByText('选择后立即插入，首行为表头')).toHaveCount(0);
  const tableCell = page.getByRole('button', { name: '3 列 × 3 行' });
  const buttonBox = await insertTable.boundingBox();
  const cellBox = await tableCell.boundingBox();
  if (!buttonBox || !cellBox) throw new Error('表格网格未显示');
  await page.mouse.move(
    buttonBox.x + buttonBox.width / 2,
    buttonBox.y + buttonBox.height / 2,
  );
  await page.mouse.move(
    cellBox.x + cellBox.width / 2,
    cellBox.y + cellBox.height / 2,
    { steps: 12 },
  );
  await expect(sizePicker).toBeVisible();
  await tableCell.click();
  await expect(body).toBeFocused();
  const table = body.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(3);
  await page.keyboard.insertText('条件');
  await expect(table.getByRole('columnheader').first()).toHaveText('条件');
  await expect(tools.getByRole('button', { name: '插入行' })).toBeVisible();
  await expect(tools.getByRole('button', { name: '插入列' })).toBeVisible();
  await expect(tools.getByRole('button', { name: '删除表格' })).toBeVisible();
  await body.press('Enter');
  await page.keyboard.insertText('处理方式');
  await expect(table.getByRole('columnheader').nth(1)).toHaveText('处理方式');
  await tools.getByRole('button', { name: '插入行' }).click();
  await expect(table.getByRole('row')).toHaveCount(4);
  await table.getByRole('row').nth(1).getByRole('cell').first().click();
  await expect(tools.getByRole('button', { name: '删除当前行' })).toBeEnabled();
  await tools.getByRole('button', { name: '删除当前行' }).click();
  await expect(table.getByRole('row')).toHaveCount(3);
  await tools.getByRole('button', { name: '插入列' }).click();
  await expect(table.getByRole('columnheader')).toHaveCount(4);
  await expect(tools.getByRole('button', { name: '删除当前列' })).toBeEnabled();
  await tools.getByRole('button', { name: '删除当前列' }).click();
  await expect(table.getByRole('columnheader')).toHaveCount(3);

  await table.getByRole('cell').first().click();
  await page.keyboard.insertText('已签收');
  await expect(saved).toBeVisible({ timeout: 5000 });
  await page.reload();
  await expect(title).toHaveValue('手动表格测试');
  await expect(
    table.getByRole('columnheader', { name: '处理方式' }),
  ).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table.getByRole('columnheader')).toHaveCount(3);
  await expect(table.getByRole('cell', { name: '已签收' })).toBeVisible();
  await table.getByRole('cell').first().click();
  await expect(tools.getByRole('button', { name: '删除表格' })).toBeVisible();
  await tools.getByRole('button', { name: '删除表格' }).click();
  await expect(body.getByRole('table')).toHaveCount(0);
});

test('可上传图片并插入文档，保存后通过项目附件地址读取', async ({ page }) => {
  const { doc, body, title, tools } = await openEditableDocument(page);
  await title.fill('图片插入测试');
  const fileChooserPromise = page.waitForEvent('filechooser');
  await tools.getByRole('button', { name: '插入图片' }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles({
    name: 'clipboard.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOMD8ZkAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  const image = body.getByRole('img', { name: 'clipboard' });
  await expect(image).toHaveAttribute('src', /\/api\/assets\/shop\//);
  await expect(image).toHaveJSProperty('complete', true);
  await expect(
    page.getByRole('status').filter({ hasText: '图片已插入文档' }),
  ).toBeVisible();
  await expect(doc.getByRole('button', { name: '发布预览' })).toBeVisible({
    timeout: 5000,
  });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.reload();
  const savedImage = body.getByRole('img', { name: 'clipboard' });
  await expect(savedImage).toBeVisible();
  await savedImage.click();
  await expect(doc.getByRole('group', { name: '图片操作' })).toBeVisible();
  await expect(doc.getByRole('group', { name: '文字格式' })).toBeHidden();
  await doc
    .getByRole('group', { name: '图片操作' })
    .getByRole('button', { name: '删除图片' })
    .click();
  await expect(body.getByRole('img', { name: 'clipboard' })).toHaveCount(0);
  const document = await page.request
    .get('/api/workspace')
    .then((r) => r.json());
  const persisted = document.projects[0].documents.find(
    (item: { title: string }) => item.title === '图片插入测试',
  );
  expect(persisted.body).toMatch(/!\[clipboard\]\(assets\/[a-z0-9-]+\.png\)/);
});

test('粘贴剪贴板图片会上传并插入到光标位置', async ({ page }) => {
  const { body } = await openEditableDocument(page);
  await body.focus();
  await page.evaluate(() => {
    const bytes = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOMD8ZkAAAAASUVORK5CYII=',
      ),
      (character) => character.charCodeAt(0),
    );
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'pasted.png', { type: 'image/png' }));
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }),
    );
  });
  await expect(body.getByRole('img', { name: 'pasted' })).toHaveAttribute(
    'src',
    /\/api\/assets\/shop\//,
  );
  await expect(
    page.getByRole('status').filter({ hasText: '图片已插入文档' }),
  ).toBeVisible();
});

test('本地图片上传失败时显示具体提示', async ({ page }) => {
  const { tools } = await openEditableDocument(page);
  const fileChooserPromise = page.waitForEvent('filechooser');
  await tools.getByRole('button', { name: '插入图片' }).click();
  const chooser = await fileChooserPromise;
  await chooser.setFiles({
    name: 'broken.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await expect(
    page.getByRole('status').filter({ hasText: '图片内容不符合声明格式' }),
  ).toBeVisible();
});

test('通过浏览器真实剪贴板粘贴图片会上传并插入文档', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { body } = await openEditableDocument(page);
  await body.focus();
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建测试图片');
    context.fillStyle = '#5b8def';
    context.fillRect(0, 0, 2, 2);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (image) => (image ? resolve(image) : reject(new Error('无法生成图片'))),
        'image/png',
      ),
    );
    await navigator.clipboard.write([
      new ClipboardItem({
        'image/png': blob,
      }),
    ]);
  });
  await page.keyboard.press('Meta+V');
  await expect(body.getByRole('img', { name: 'image' })).toHaveAttribute(
    'src',
    /\/api\/assets\/shop\//,
  );
});

test('粘贴 HTML 剪贴板中的内嵌图片会上传并插入文档', async ({ page }) => {
  const { body } = await openEditableDocument(page);
  await body.focus();
  await page.evaluate(() => {
    const image =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOMD8ZkAAAAASUVORK5CYII=';
    const transfer = new DataTransfer();
    transfer.setData(
      'text/html',
      `<html><body><img src="data:image/png;base64,${image}" alt="html-pasted"></body></html>`,
    );
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }),
    );
  });
  await expect(body.getByRole('img', { name: 'html-pasted' })).toHaveAttribute(
    'src',
    /\/api\/assets\/shop\//,
  );
});

test('可粘贴超过 4 MiB 的剪贴板图片', async ({ page }) => {
  const { body } = await openEditableDocument(page);
  await body.focus();
  await page.evaluate(() => {
    const bytes = new Uint8Array(5 * 1024 * 1024);
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([bytes], 'large-paste.png', { type: 'image/png' }),
    );
    document.activeElement?.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }),
    );
  });
  await expect(body.getByRole('img', { name: 'large-paste' })).toHaveAttribute(
    'src',
    /\/api\/assets\/shop\//,
    { timeout: 15000 },
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
