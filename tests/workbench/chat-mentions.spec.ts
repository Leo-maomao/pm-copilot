import { expect, test } from '@playwright/test';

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
