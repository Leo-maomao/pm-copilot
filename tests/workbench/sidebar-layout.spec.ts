import { expect, test } from '@playwright/test';

test('侧栏内容放得下时不产生滚动', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const project = data.projects[0];
    project.conversations.push(
      ...Array.from({ length: 5 }, (_, index) => ({
        ...project.conversations[0],
        id: `extra-chat-${index}`,
        title: `新会话 ${index + 1}`,
      })),
    );
    await route.fulfill({ response, json: data });
  });
  await page.goto('/');
  const sidebar = page.getByRole('complementary', { name: '项目与资料' });
  const scroll = sidebar.locator('.sidebar-sections');
  const lastChat = sidebar.getByRole('button', {
    name: '新会话 5',
    exact: true,
  });

  await expect(lastChat).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      scroll.evaluate((node) => node.scrollHeight - node.clientHeight),
    )
    .toBe(0);
  await expect(
    sidebar.getByRole('button', { name: '连接设置' }),
  ).toBeInViewport({ ratio: 1 });
});

test('项目、资料和会话共用滚动区域，连接设置固定在底部', async ({ page }) => {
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
  const scroll = sidebar.locator('.sidebar-sections');
  const lastProject = scroll.getByRole('button', {
    name: '测试项目 23',
    exact: true,
  });
  const lastDocument = scroll.getByRole('button', {
    name: '测试资料 23',
    exact: true,
  });
  const firstChat = scroll.getByRole('button', {
    name: '退款流程改版',
    exact: true,
  });
  const lastChat = scroll.getByRole('button', {
    name: '测试会话 23',
    exact: true,
  });
  const settings = sidebar.getByRole('button', { name: '连接设置' });
  await expect(lastProject).toBeAttached();
  await expect(lastDocument).toBeAttached();
  await expect(lastChat).not.toBeInViewport();
  await expect(settings).toBeInViewport({ ratio: 1 });
  const settingsPosition = await settings.boundingBox();

  const overflowing = () =>
    sidebar.evaluate((node) =>
      [node, ...node.querySelectorAll('*')]
        .filter(
          (element) =>
            /^(auto|scroll|overlay)$/.test(
              getComputedStyle(element).overflowY,
            ) && element.scrollHeight > element.clientHeight,
        )
        .map((element) => element.getAttribute('class')),
    );
  await expect.poll(overflowing).toEqual(['sidebar-sections']);

  const sectionsBottom = await scroll.evaluate(
    (node) => node.getBoundingClientRect().bottom,
  );
  const footerTop = await sidebar
    .locator('.side-footer')
    .evaluate((node) => node.getBoundingClientRect().top);
  expect(sectionsBottom).toBeCloseTo(footerTop);

  await firstChat.hover({ position: { x: 6, y: 8 } });
  const scrollTop = () => scroll.evaluate((node) => node.scrollTop);
  const before = await scrollTop();
  await page.mouse.wheel(0, 120);
  await expect.poll(scrollTop).toBeGreaterThan(before);
  await page.mouse.wheel(0, 1600);
  await expect(lastChat).toBeInViewport({ ratio: 1 });
  await expect(settings).toBeInViewport({ ratio: 1 });
  expect(await settings.boundingBox()).toEqual(settingsPosition);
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
