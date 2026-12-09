import { expect, test } from '@playwright/test';

test('会话可重命名并持久化，手动标题不会被首条消息覆盖', async ({ page }) => {
  await page.goto('/');
  const sidebar = page.getByRole('complementary', { name: '项目与资料' });
  await sidebar.getByRole('button', { name: '拾光预约', exact: true }).click();
  await sidebar.getByRole('button', { name: '新建会话' }).click();
  await sidebar.getByRole('button', { name: '新会话', exact: true }).hover();
  await sidebar.getByRole('button', { name: '重命名会话：新会话' }).click();
  const name = sidebar.getByRole('textbox', { name: '会话名称' });
  await name.fill('新会话');
  await sidebar.getByRole('button', { name: '保存', exact: true }).click();
  await expect(name).toBeHidden();
  await page.reload();
  await sidebar.getByRole('button', { name: '新会话', exact: true }).click();
  const input = page.getByRole('textbox', { name: '会话消息' });
  await input.fill('手动名称不应被覆盖');
  await input.press('Enter');
  await expect(
    sidebar.getByRole('button', { name: '新会话', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    sidebar.getByRole('button', { name: '新会话', exact: true }),
  ).toBeVisible();

  await sidebar.getByRole('button', { name: '新会话', exact: true }).hover();
  await sidebar.getByRole('button', { name: '重命名会话：新会话' }).click();
  await name.fill('需求讨论');
  await sidebar.getByRole('button', { name: '保存', exact: true }).click();
  await page.reload();
  await expect(
    sidebar.getByRole('button', { name: '需求讨论', exact: true }),
  ).toBeVisible();

  await sidebar.getByRole('button', { name: '新建会话' }).click();
  await expect(input).toBeFocused();
  await input.fill('自动生成的会话标题');
  await input.press('Enter');
  await expect(
    sidebar.getByRole('button', { name: '自动生成的会话标题', exact: true }),
  ).toBeVisible();
});

test('新建会话打开并聚焦输入框，原会话草稿不受影响', async ({ page }) => {
  await page.goto('/');
  const chat = page.getByRole('region', { name: 'AI 会话' });
  const input = chat.getByRole('textbox', { name: '会话消息' });
  const sidebar = page.getByRole('complementary', { name: '项目与资料' });
  await input.fill('原会话还没发送的内容');
  await chat.getByRole('button', { name: '折叠会话栏' }).click();
  await expect(chat).toBeHidden();
  await sidebar.getByRole('button', { name: '新建会话' }).click();
  await expect(chat.getByRole('heading', { name: '新会话' })).toBeVisible();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await sidebar
    .getByRole('button', { name: '退款流程改版', exact: true })
    .click();
  await expect(input).toHaveValue('原会话还没发送的内容');
});

test('无模型时可保留输入，连接与 Git 同步入口按用途收在一起', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '新建项目' }).click();
  const create = page.getByRole('dialog', { name: '新建项目' });
  const projectName = create.getByLabel('项目名称');
  await expect(projectName).toHaveAttribute('autocomplete', 'off');
  await projectName.fill('交互回归项目');
  await create.getByRole('button', { name: '创建项目' }).click();
  await expect(create).toBeHidden();
  const chat = page.getByRole('region', { name: 'AI 会话' });
  const input = chat.getByRole('textbox', { name: '会话消息' });
  await input.fill('配置模型后再发');
  await expect(chat.getByRole('button', { name: '发送消息' })).toBeDisabled();
  await input.press('Enter');
  await expect(input).toHaveValue('配置模型后再发');
  await chat.getByRole('combobox', { name: '选择模型' }).click();
  await expect(
    page.getByText('暂无可用模型，请先配置 SeaWork 模型连接'),
  ).toBeVisible();
  await expect(page.getByRole('dialog', { name: '连接设置' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '连接设置', exact: true }).click();
  const settings = page.getByRole('dialog', { name: '连接设置' });
  await expect(settings.getByText('SeaWork 模型')).toBeVisible();
  await settings.getByRole('button', { name: '同步资料…' }).click();
  const sync = page.getByRole('dialog', { name: '同步设计资料' });
  await expect(sync.getByRole('button', { name: '同步到 Git' })).toBeDisabled();
  await sync.press('Escape');
  await expect(input).toHaveValue('配置模型后再发');
});

test('飞书评论单独打开并带入新会话，不覆盖原会话草稿', async ({ page }) => {
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.connections.feishu = true;
    data.projects[0].documents[0].publication = {
      url: 'https://sample.feishu.cn/docx/reviewExample',
      indexed: false,
    };
    await route.fulfill({ response, json: data });
  });
  await page.route('**/api/projects/shop/documents/refund/comments', (route) =>
    route.fulfill({
      json: {
        comments: [
          { id: 'review-1', author: '测试', text: '超时后如何提示？' },
        ],
      },
    }),
  );

  await page.goto('/');
  const doc = page.getByRole('region', { name: '文档', exact: true });
  const chat = page.getByRole('region', { name: 'AI 会话' });
  const input = chat.getByRole('textbox', { name: '会话消息' });
  await input.fill('原来写到一半的消息');
  await doc.getByRole('button', { name: '飞书评论', exact: true }).click();
  const comments = page.getByRole('dialog', { name: '飞书评论' });
  await expect(comments.getByRole('button', { name: '确认发布' })).toHaveCount(
    0,
  );
  await comments.getByRole('button', { name: '读取飞书评论' }).click();
  await expect(comments.getByText('超时后如何提示？')).toBeVisible();
  await comments.getByRole('button', { name: '带入新会话' }).click();
  await expect(input).toHaveValue(/测试：超时后如何提示？/);
  await expect(input).toBeFocused();
  await page.getByRole('button', { name: '退款流程改版', exact: true }).click();
  await expect(input).toHaveValue('原来写到一半的消息');
});

test('文档不提供重复的新建会话入口，会话可通过 @ 引用文档', async ({
  page,
}) => {
  await page.goto('/');
  const doc = page.getByRole('region', { name: '文档', exact: true });
  const chat = page.getByRole('region', { name: 'AI 会话' });
  await expect(doc.getByRole('button', { name: '讨论此文档' })).toHaveCount(0);
  const input = chat.getByRole('textbox', { name: '会话消息' });
  await input.fill('@订单退款');
  await expect(
    page.getByRole('listbox', { name: '引用文档候选' }),
  ).toBeVisible();
});
