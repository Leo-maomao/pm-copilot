import { expect, test } from '@playwright/test';

test('项目、资料、会话各自滚动，标题和连接设置保持可见', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const project = data.projects[0];
    const documents = Array.from({ length: 24 }, (_, index) => ({
      ...project.documents[0],
      id: `long-doc-${index}`,
      category: '需求文档',
      title: `测试资料 ${index}`,
    }));
    const conversations = Array.from({ length: 24 }, (_, index) => ({
      ...project.conversations[0],
      id: `long-chat-${index}`,
      title: `测试会话 ${index}`,
    }));
    project.documents = [...project.documents, ...documents];
    project.conversations = [...project.conversations, ...conversations];
    data.projects.push(
      ...Array.from({ length: 24 }, (_, index) => ({
        ...project,
        id: `long-project-${index}`,
        name: `测试项目 ${index}`,
        documents: [],
        conversations: [],
      })),
    );
    await route.fulfill({ response, json: data });
  });
  await page.goto('/');
  const sidebar = page.getByRole('complementary', { name: '项目与资料' });
  const sections = ['项目', '项目资料', '项目会话'].map((name) =>
    sidebar.getByRole('region', { name, exact: true }),
  );
  const lists = sections.map((section) => section.locator('.side-list'));
  const offsets = () =>
    Promise.all(lists.map((list) => list.evaluate((node) => node.scrollTop)));

  for (const [index, list] of lists.entries()) {
    const before = await offsets();
    expect(await list.evaluate((node) => node.scrollHeight)).toBeGreaterThan(
      await list.evaluate((node) => node.clientHeight),
    );
    await list.hover({ position: { x: 6, y: 8 } });
    await page.mouse.wheel(0, 100);
    await expect
      .poll(async () => (await offsets())[index] as number)
      .toBeGreaterThan(before[index] as number);
    const after = await offsets();
    expect(after.filter((_, i) => i !== index)).toEqual(
      before.filter((_, i) => i !== index),
    );
  }

  for (const section of sections) {
    await expect(section.getByRole('heading')).toBeInViewport();
  }
  await expect(
    sidebar.getByRole('button', { name: '连接设置' }),
  ).toBeInViewport();
});

test('侧栏只在鼠标悬停或键盘聚焦时显示行操作', async ({ page }) => {
  await page.goto('/');
  const sidebar = page.getByRole('complementary', { name: '项目与资料' });
  const project = sidebar.getByRole('button', {
    name: '云栈商城',
    exact: true,
  });
  const projectActions = project.locator('..').locator('.side-item-actions');
  const edit = sidebar.getByRole('button', { name: '编辑项目：云栈商城' });
  const doc = sidebar.getByRole('button', {
    name: '订单退款 · 一期',
    exact: true,
  });
  const docActions = doc.locator('..').locator('.side-item-actions');
  const chat = sidebar.getByRole('button', {
    name: '退款流程改版',
    exact: true,
  });
  const chatActions = chat.locator('..').locator('.side-item-actions');
  const rename = sidebar.getByRole('button', {
    name: '重命名会话：退款流程改版',
  });

  for (const actions of [projectActions, docActions, chatActions]) {
    await expect(actions).toHaveCSS('opacity', '0');
  }

  await project.hover();
  await expect(projectActions).toHaveCSS('opacity', '1');
  await expect(docActions).toHaveCSS('opacity', '0');
  await expect(chatActions).toHaveCSS('opacity', '0');
  await doc.hover();
  await expect(projectActions).toHaveCSS('opacity', '0');
  await expect(docActions).toHaveCSS('opacity', '1');
  await chat.hover();
  await expect(docActions).toHaveCSS('opacity', '0');
  await expect(chatActions).toHaveCSS('opacity', '1');
  await page.mouse.move(500, 64);
  await expect(chatActions).toHaveCSS('opacity', '0');

  await project.press('Tab');
  await expect(edit).toBeFocused();
  await expect(projectActions).toHaveCSS('opacity', '1');
  await chat.press('Tab');
  await expect(rename).toBeFocused();
  await expect(chatActions).toHaveCSS('opacity', '1');
  await expect(projectActions).toHaveCSS('opacity', '0');
  await page.keyboard.press('Enter');
  const name = sidebar.getByRole('textbox', { name: '会话名称' });
  await expect(name).toBeFocused();
  await name.fill('取消这次改名');
  await name.press('Escape');
  await expect(name).toBeHidden();
  await expect(chat).toBeFocused();
});
