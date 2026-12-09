import { expect, test } from '@playwright/test';

test('输入框直接选择模型，发送携带选择并继续沿用', async ({ page }) => {
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.connections.agent = true;
    data.models = {
      available: ['fixture-model-a', 'fixture-model-b'],
      default: 'fixture-model-a',
    };
    await route.fulfill({ response, json: data });
  });
  await page.route('**/conversations/*/messages', async (route) => {
    const response = await page.request.get('/api/workspace');
    const data = await response.json();
    data.connections.agent = true;
    data.models = {
      available: ['fixture-model-a', 'fixture-model-b'],
      default: 'fixture-model-a',
    };
    await route.fulfill({ json: data });
  });
  await page.goto('/');
  const chat = page.getByRole('region', { name: 'AI 会话' });
  const model = chat.getByRole('combobox', { name: '选择模型' });
  await expect(model).toHaveText('fixture-model-a');
  await model.click();
  await expect(page.getByRole('listbox', { name: '选择模型' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: '连接设置' })).toHaveCount(0);
  await model.press('ArrowDown');
  await model.press('Enter');
  await expect(model).toHaveText('fixture-model-b');
  const input = chat.getByRole('textbox', { name: '会话消息' });
  await input.fill('使用选中的模型');
  const sent = page.waitForRequest(
    (request) =>
      request.url().endsWith('/messages') && request.method() === 'POST',
  );
  await chat.getByRole('button', { name: '发送消息', exact: true }).click();
  expect((await sent).postDataJSON().model).toBe('fixture-model-b');
  await expect(input).toHaveValue('');
  await expect(model).toHaveText('fixture-model-b');
  await model.click();
  await model.press('Escape');
  await expect(model).toHaveAttribute('aria-expanded', 'false');
  await expect(model).toBeFocused();
});

test('运行中的会话禁用模型切换', async ({ page }) => {
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.connections.agent = true;
    data.models = {
      available: ['fixture-model-a'],
      default: 'fixture-model-a',
    };
    const conversation = data.projects
      .find((project: { id: string }) => project.id === 'shop')
      .conversations.find((chat: { id: string }) => chat.id === 'shop-initial');
    if (conversation) conversation.status = 'running';
    else data.projects[0].conversations[0].status = 'running';
    await route.fulfill({ response, json: data });
  });
  await page.goto('/');
  await expect(page.getByRole('combobox', { name: '选择模型' })).toBeDisabled();
});
