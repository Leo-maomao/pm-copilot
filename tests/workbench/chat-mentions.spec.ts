import { expect, test } from '@playwright/test';

test('输入框只保留模型与发送入口，粘贴截图可查看大图和独立移除', async ({
  page,
}) => {
  await page.goto('/');
  const chat = page.getByRole('region', { name: 'AI 会话' });
  const input = chat.getByRole('textbox', { name: '会话消息' });
  await expect(
    chat.locator('.composer-toolbar').getByRole('button'),
  ).toHaveCount(1);
  await expect(chat.getByRole('combobox', { name: '选择模型' })).toBeVisible();
  await expect(chat.getByRole('button', { name: '添加截图' })).toHaveCount(0);
  await expect(
    chat.getByRole('combobox', { name: '引用项目文档' }),
  ).toHaveCount(0);
  await input.fill('请分析截图');
  const source = await input.evaluate((element) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 800;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建测试图片');
    context.fillStyle = '#3478cf';
    context.fillRect(0, 0, 1200, 800);
    const source = canvas.toDataURL('image/png');
    const bytes = Uint8Array.from(
      atob(source.split(',')[1] ?? ''),
      (character) => character.charCodeAt(0),
    );
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([bytes], 'screenshot.png', { type: 'image/png' }),
    );
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }),
    );
    return source;
  });
  const preview = chat.getByRole('button', { name: '查看截图大图' });
  const thumbnail = preview.locator('img');
  await expect(thumbnail).toHaveAttribute('src', source);
  const thumbnailBox = await thumbnail.boundingBox();
  expect(thumbnailBox).not.toBeNull();
  const dialog = page.getByRole('dialog', { name: '截图预览' });
  await preview.click();
  await expect(dialog).toBeVisible();
  const image = dialog.getByRole('img', { name: '截图大图' });
  await expect(image).toHaveAttribute('src', source);
  await expect(image).toHaveJSProperty('naturalWidth', 1200);
  const imageBox = await image.boundingBox();
  expect(imageBox?.width).toBeGreaterThan(thumbnailBox?.width ?? 0);
  await image.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '关闭预览' }).click();
  await expect(dialog).toBeHidden();
  await expect(preview).toBeFocused();
  await expect(input).toHaveValue('请分析截图');
  await preview.click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(preview).toBeFocused();
  await preview.click();
  await page.mouse.click(2, 2);
  await expect(dialog).toBeHidden();
  await expect(preview).toBeVisible();

  await chat.getByRole('button', { name: '移除截图', exact: true }).click();
  await expect(preview).toHaveCount(0);
  await expect(input).toHaveValue('请分析截图');
  await input.evaluate((element, source) => {
    const bytes = Uint8Array.from(
      atob(source.split(',')[1] ?? ''),
      (character) => character.charCodeAt(0),
    );
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([bytes], 'screenshot.png', { type: 'image/png' }),
    );
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }),
    );
  }, source);
  await expect(preview).toBeVisible();
  const sent = page.waitForRequest(
    (request) =>
      request.method() === 'POST' && request.url().endsWith('/messages'),
  );
  await chat.getByRole('button', { name: '发送消息', exact: true }).click();
  expect((await sent).postDataJSON()).toEqual({
    text: '请分析截图',
    image: source,
  });
  await expect(preview).toHaveCount(0);
  await expect(input).toHaveAttribute('placeholder', '输入消息，@ 引用文档…');
});

test('在消息中输入 @，可按文档名称筛选并用键盘引用', async ({ page }) => {
  await page.goto('/');
  const chat = page.getByRole('region', { name: 'AI 会话' });
  const input = chat.getByRole('textbox', { name: '会话消息' });
  const suggestions = page.getByRole('listbox', { name: '引用文档候选' });

  await input.fill('请参考 ');
  await input.press('@');
  await expect(suggestions.getByRole('option')).toHaveCount(4);
  await page.keyboard.insertText('退款');
  await expect(suggestions.getByRole('option')).toHaveCount(2);
  await expect(
    suggestions.getByRole('option', { name: '订单退款 · 一期' }),
  ).toHaveAttribute('aria-selected', 'true');
  await input.press('ArrowDown');
  await expect(
    suggestions.getByRole('option', { name: '退款一期业务决策' }),
  ).toHaveAttribute('aria-selected', 'true');
  await input.press('Enter');

  await expect(suggestions).toBeHidden();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('请参考 ');
  await expect(
    chat.getByRole('button', { name: '移除文档引用：退款一期业务决策' }),
  ).toBeVisible();
  const sent = page.waitForRequest(
    (request) =>
      request.method() === 'POST' && request.url().endsWith('/messages'),
  );
  await input.press('Enter');
  expect((await sent).postDataJSON()).toEqual({
    text: '请参考',
    documentId: 'shop-decisions',
  });
});

test('@ 没有匹配项时可退出，中文输入确认不会选中或发送', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('button', { name: '产品规划与评审', exact: true })
    .click();
  const input = page.getByRole('textbox', { name: '会话消息' });
  const suggestions = page.getByRole('listbox', { name: '引用文档候选' });

  await input.fill('name@example.org');
  await expect(suggestions).toBeHidden();
  await input.fill('@不存在的文档');
  await expect(
    page.getByRole('status').filter({ hasText: '没有匹配的文档' }),
  ).toBeVisible();
  await input.press('Escape');
  await expect(page.getByText('没有匹配的文档')).toBeHidden();
  await input.press('Backspace');
  await expect(page.getByText('没有匹配的文档')).toBeHidden();

  await input.fill('');
  await input.fill('标记 @ 之后');
  await input.press('Home');
  for (let step = 0; step < 4; step++) await input.press('ArrowRight');
  await input.dispatchEvent('compositionstart', { data: '' });
  await page.keyboard.insertText('退款');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(input).toHaveValue('标记 @退款 之后');
  await expect(page.getByRole('button', { name: /移除文档引用/ })).toHaveCount(
    0,
  );
  await input.dispatchEvent('compositionend', { data: '退款' });
  await expect(suggestions.getByRole('option')).toHaveCount(2);
  await suggestions.getByRole('option', { name: '订单退款 · 一期' }).click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('标记 之后');
  await expect(
    page.getByRole('button', { name: '移除文档引用：订单退款 · 一期' }),
  ).toBeVisible();
});

test('当前项目没有文档时，@ 提供空状态且不会引用其他项目的资料', async ({
  page,
}) => {
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.projects[0].documents = [];
    await route.fulfill({ response, json: data });
  });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: '会话消息' });
  await input.fill('＠');
  await expect(page.getByText('当前项目还没有文档')).toBeVisible();
  await expect(
    page.getByRole('listbox', { name: '引用文档候选' }),
  ).toBeHidden();
  await input.press('Escape');
  await expect(page.getByText('当前项目还没有文档')).toBeHidden();
  await expect(input).toHaveValue('＠');
});
