import { expect, type Locator, type Page, test } from '@playwright/test';

function documentPane(page: Page) {
  const doc = page.getByRole('region', { name: '文档', exact: true });
  const header = doc.locator('.pane-header');
  return {
    doc,
    header,
    title: doc.getByRole('textbox', { name: '文档标题', exact: true }),
    editor: doc.getByRole('textbox', { name: '正文', exact: true }),
    publish: header.locator('.doc-publish-button'),
    saveStatus: header.getByRole('status'),
    publishDialog: page.getByRole('dialog', { name: '发布到飞书' }),
  };
}

async function openBusinessDoc(page: Page) {
  await page.getByRole('button', { name: '商业化方案 1' }).click();
  await page
    .getByRole('button', { name: '会员商业化方案', exact: true })
    .click();
}

async function replaceRefundBody(
  page: Page,
  body: string,
  jumpHeading?: string,
) {
  await page.route('**/api/workspace', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const project = data.projects.find(
      (item: { id: string }) => item.id === 'shop',
    );
    const document = project.documents.find(
      (item: { id: string }) => item.id === 'refund',
    );
    document.body = body;
    if (jumpHeading) {
      project.conversations[0].messages[0].links = [
        {
          documentId: 'refund',
          title: '跳转到目标章节',
          heading: jumpHeading,
        },
      ];
    }
    await route.fulfill({ response, json: data });
  });
}

async function interceptRefundSave(page: Page) {
  await page.route('**/api/projects/shop/documents/refund', (route) =>
    route.fulfill({ status: 409, json: { error: '截获写入，不改动样例。' } }),
  );
  return {
    request: page.waitForRequest(
      (request) =>
        request.method() === 'PUT' &&
        request.url().endsWith('/documents/refund'),
    ),
  };
}

async function moveToEnd(editor: Locator) {
  await editor.focus();
  await editor.press(
    process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End',
  );
}

async function appendParagraph(editor: Locator, value: string) {
  await moveToEnd(editor);
  await editor.press('Enter');
  await editor.page().keyboard.insertText(value);
}

test('文档编辑后自动保存，切换文档再返回内容仍保留', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/');
  const initialWorkspace = await page.request
    .get('/api/workspace')
    .then((r) => r.json());
  const initialConversationCount = initialWorkspace.projects.find(
    (item: { id: string }) => item.id === 'shop',
  ).conversations.length;
  const { header, title, editor, publish, publishDialog, saveStatus } =
    documentPane(page);
  await expect(publish).toBeVisible();
  await expect(
    header.getByRole('button', { name: /^(编辑|更多文档操作)$/ }),
  ).toHaveCount(0);
  await expect(title).toHaveValue('订单退款 · 一期');
  await expect(title).toBeEditable();
  expect(
    await title.evaluate((input) =>
      parseFloat(getComputedStyle(input).fontSize),
    ),
  ).toBeGreaterThanOrEqual(24);
  await expect(editor).toBeEditable();
  await expect(
    editor.getByRole('heading', { level: 2, name: '背景与范围' }),
  ).toBeVisible();
  await expect(
    editor.getByRole('heading', { name: '订单退款 · 一期', exact: true }),
  ).toHaveCount(0);
  await expect(editor.locator('ol').first()).toBeVisible();
  await expect(saveStatus).toHaveText('已保存');

  const path = header.getByRole('navigation', { name: '文档路径' });
  await expect(path.locator('li')).toHaveText([
    '资料',
    '需求文档',
    '订单退款 · 一期',
  ]);
  await expect(path.locator('[aria-current="page"]')).toHaveText(
    '订单退款 · 一期',
  );
  await expect(header.getByRole('combobox')).toHaveCount(0);

  const editedText = '一段未保存的正文';
  await appendParagraph(editor, editedText);
  await expect(editor.getByText(editedText, { exact: true })).toBeVisible();
  await expect(saveStatus).toHaveText('未保存');
  await expect(publish).toBeDisabled();
  await expect(saveStatus).toHaveText('已保存', { timeout: 5000 });
  await expect(publish).toBeEnabled();
  await publish.click();
  await expect(publishDialog.locator('.publication-save-state')).toContainText(
    '已自动保存',
    { timeout: 5000 },
  );
  await expect(
    publishDialog.getByRole('region', { name: '正文发布预览' }),
  ).toContainText(editedText);
  await publishDialog.getByText('关闭', { exact: true }).click();
  await expect(publish).toBeVisible();
  const savedWorkspace = await page.request
    .get('/api/workspace')
    .then((r) => r.json());
  expect(
    savedWorkspace.projects.find((item: { id: string }) => item.id === 'shop')
      .conversations,
  ).toHaveLength(initialConversationCount);

  await openBusinessDoc(page);
  await expect(editor.getByText(editedText)).toHaveCount(0);
  await expect(publish).toBeVisible();
  await page
    .getByRole('button', { name: '订单退款 · 一期', exact: true })
    .click();
  await expect(editor.getByText(editedText, { exact: true })).toBeVisible();
  await expect(publish).toBeVisible();
  await page.reload();
  await expect(editor.getByText(editedText, { exact: true })).toBeVisible();
  await expect(editor).toBeEditable();
});

test('保存失败时保留草稿；保存与发布预览有独立入口', async ({ page }) => {
  await page.goto('/');
  const { doc, editor, publish, publishDialog, saveStatus } =
    documentPane(page);
  await openBusinessDoc(page);
  const path = '**/api/projects/shop/documents/shop-business';
  const workspace = async () =>
    (await page.request.get('/api/workspace')).json();
  const original = (await workspace()).projects[0].documents.find(
    (item: { id: string }) => item.id === 'shop-business',
  );
  await page.route(path, async (route) => {
    await route.fulfill({ status: 409, json: { error: '保存失败，请重试。' } });
  });

  const editedText = '保存后的补充文字。';
  await appendParagraph(editor, editedText);
  await expect(saveStatus).toHaveText('保存失败', { timeout: 5000 });
  await expect(doc.getByRole('alert')).toContainText('保存失败，请重试。');
  await expect(publish).toBeDisabled();
  await expect(editor.getByText(editedText, { exact: true })).toBeVisible();
  await page.unroute(path);
  await doc.getByRole('button', { name: '重试保存' }).click();
  await expect(publish).toBeEnabled({ timeout: 5000 });
  await publish.click();
  await expect(
    publishDialog.getByRole('region', { name: '正文发布预览' }),
  ).toContainText(editedText);
  await publishDialog.getByText('关闭', { exact: true }).click();
  await expect(publish).toBeVisible();
  await page.reload();
  await expect(editor.getByText(editedText, { exact: true })).toBeVisible();
  await expect(editor).toBeEditable();

  // Restore the isolated fixture so the remaining workbench specs start unchanged.
  const persisted = (await workspace()).projects[0].documents.find(
    (item: { id: string }) => item.id === 'shop-business',
  );
  const restored = await page.request.put(
    '/api/projects/shop/documents/shop-business',
    {
      headers: { Origin: new URL(page.url()).origin },
      data: { ...original, revision: persisted.revision },
    },
  );
  expect(restored.ok()).toBe(true);
});

test('保存期间继续输入时焦点与选区保持，后续保存基于新版本且不丢字', async ({
  page,
}) => {
  await page.goto('/');
  await openBusinessDoc(page);
  const { editor, publish, saveStatus } = documentPane(page);
  let releaseFirstSave: (() => void) | undefined;
  const firstSaveGate = new Promise<void>((resolve) => {
    releaseFirstSave = resolve;
  });
  const firstSaveStarted = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      request.url().endsWith('/documents/shop-business'),
  );
  let firstSavePayload: { body: string; revision: string } | undefined;
  await page.route(
    '**/api/projects/shop/documents/shop-business',
    async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      firstSavePayload = route.request().postDataJSON();
      const response = await route.fetch();
      await firstSaveGate;
      await route.fulfill({ response });
    },
  );

  const firstEdit = '保存请求期间先输入';
  await appendParagraph(editor, firstEdit);
  await firstSaveStarted;
  await expect(saveStatus).toHaveText('保存中…');
  await expect(publish).toBeDisabled();
  const selectionBefore = await editor.evaluate(() => {
    const selection = window.getSelection();
    return selection?.anchorOffset ?? -1;
  });
  const secondEdit = '随后继续输入';
  await page.keyboard.insertText(secondEdit);
  await expect(
    editor.getByText(`${firstEdit}${secondEdit}`, { exact: true }),
  ).toBeVisible();
  await expect(editor).toBeFocused();
  expect(
    await editor.evaluate(() => window.getSelection()?.anchorOffset ?? -1),
  ).toBeGreaterThanOrEqual(selectionBefore);
  releaseFirstSave?.();

  await expect
    .poll(async () => {
      const body = firstSavePayload?.body ?? '';
      return body.includes(firstEdit) && !body.includes(secondEdit);
    })
    .toBe(true);
  const secondSave = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      request.url().endsWith('/documents/shop-business') &&
      request.postDataJSON().body.includes(secondEdit),
  );
  const request = await secondSave;
  const payload = request.postDataJSON() as { body: string; revision: string };
  expect(payload.body).toContain(firstEdit);
  expect(payload.body).toContain(secondEdit);
  expect(payload.revision).not.toBe(firstSavePayload?.revision);
  await expect(
    editor.getByText(`${firstEdit}${secondEdit}`, { exact: true }),
  ).toBeVisible();
});

test('在排版中设置文字加粗，保存时保留原有文档结构和图片地址', async ({
  page,
}) => {
  const fixture = [
    '# 订单退款 · 一期',
    '## 核对范围',
    '这是**重点**，也可以打开[项目参考](https://example.test/reference)。',
    '1. 检查状态\n2. 核对订单',
    '| 场景 | 结果 |\n| --- | --- |\n| 签收 | 可退款 |',
    '![本机截图](assets/local-fixture.png)',
    '![外部示意图](https://example.test/external.png)',
    '备注：补充内容',
  ].join('\n\n');
  await replaceRefundBody(page, fixture);
  await page.route('**/api/assets/shop/local-fixture.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOMD8ZkAAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
  await page.goto('/');
  const { editor } = documentPane(page);
  await expect(
    editor.getByRole('heading', { name: '核对范围', level: 2 }),
  ).toBeVisible();
  await expect(editor.locator('strong')).toHaveText('重点');
  await expect(editor.getByRole('link', { name: '项目参考' })).toHaveAttribute(
    'href',
    'https://example.test/reference',
  );
  await expect(editor.getByRole('listitem')).toHaveCount(2);
  await expect(editor.getByRole('cell', { name: '可退款' })).toBeVisible();
  await expect(editor.getByRole('img', { name: '本机截图' })).toHaveAttribute(
    'src',
    /\/api\/assets\/shop\/local-fixture\.png$/,
  );
  await expect(editor.locator('img[src*="example.test"]')).toHaveCount(0);
  await expect(editor.getByText('外部示意图', { exact: false })).toBeVisible();
  await moveToEnd(editor);
  await editor.press('Enter');
  await editor.press('ControlOrMeta+b');
  await page.keyboard.insertText('新增说明。');
  await expect(
    editor.locator('strong').filter({ hasText: '新增说明。' }),
  ).toBeVisible();
  const { request } = await interceptRefundSave(page);
  await editor.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
  const { body } = (await request).postDataJSON() as { body: string };
  expect(body).toContain('## 核对范围');
  expect(body).toContain('**重点**');
  expect(body).toContain('[项目参考](https://example.test/reference)');
  expect(body).toMatch(/^\d+\. 检查状态\n\s*\d+\. 核对订单/m);
  expect(body).toMatch(/^\|\s*签收\s*\|\s*可退款\s*\|/m);
  expect(body).toContain('![本机截图](assets/local-fixture.png)');
  expect(body).toContain('![外部示意图](https://example.test/external.png)');
  expect(body).toContain('**新增说明。**');
});

test('不能安全往返的正文不开放编辑，改标题仍逐字保留原 Markdown', async ({
  page,
}) => {
  const body =
    '# 订单退款 · 一期\n\n段落与原样空白。  \n\n<details>\n<summary>折叠明细</summary>\n保留这段 HTML\n</details>\n';
  await replaceRefundBody(page, body);
  await page.goto('/');
  const { doc, title } = documentPane(page);
  await expect(doc.getByRole('note')).toContainText('正文暂不可编辑');
  await expect(doc.locator('[contenteditable="true"]')).toHaveCount(0);
  await expect(title).toBeEditable();
  await title.fill('退款需求（新版）');
  const { request } = await interceptRefundSave(page);
  await title.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
  expect((await request).postDataJSON()).toMatchObject({
    body,
    title: '退款需求（新版）',
  });
});

test('从会话跳转到长文档的章节时滚动到可编辑正文对应位置', async ({ page }) => {
  const heading = '加粗目标章节';
  const formattedHeading = '**加粗**目标章节';
  const body = `# 需求文档\n\n${'很长的一行文字，用于验证窄栏中文字自动换行。'.repeat(40)}\n\n## ${formattedHeading}\n\n${'后续正文\n\n'.repeat(50)}`;
  await replaceRefundBody(page, body, formattedHeading);
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/');
  const { doc, editor } = documentPane(page);
  const section = editor.getByRole('heading', { name: heading, exact: true });
  const scroll = doc.locator('.document-scroll');
  await page.getByRole('button', { name: '跳转到目标章节' }).click();
  await expect(section).toBeInViewport();
  expect(await scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(
    300,
  );
});

test('新建文档直接打开，标题、文档分类面包屑和正文保存后仍可编辑', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '新建文档', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '新建文档' })).toHaveCount(0);
  const { doc, title, editor } = documentPane(page);
  await expect(title).toHaveValue('未命名文档');
  await expect(title).toHaveAttribute('autocomplete', 'off');
  await expect(title).toBeFocused();
  const saveRequest = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      request.url().includes('/api/projects/') &&
      request.url().includes('/documents/'),
  );
  await title.fill('新的商业化方案');
  await editor.focus();
  await page.keyboard.insertText('方案正文');
  await saveRequest;
  await expect(doc.getByRole('button', { name: '发布预览' })).toBeVisible({
    timeout: 5000,
  });
  await page.reload();
  await expect(title).toHaveValue('新的商业化方案');
  await expect(
    doc.getByRole('navigation', { name: '文档路径' }).locator('li'),
  ).toHaveText(['资料', '需求文档', '新的商业化方案']);
  await expect(editor.getByText('方案正文', { exact: true })).toBeVisible();
  await expect(editor).toBeEditable();
});

test('选中文字才显示格式工具，点标题或滚离选区就收起', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/');
  const { doc, title, editor } = documentPane(page);
  const tools = doc.getByRole('group', { name: '文字格式' });
  await expect(tools).toBeHidden();
  await editor.focus();
  await editor.press(
    process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home',
  );
  await editor.press('Shift+ArrowRight');
  await expect(tools).toBeVisible();
  await tools.getByRole('button', { name: '加粗', exact: true }).click();
  await expect(editor.locator('h2 strong').first()).toHaveText('背');
  await title.click();
  await expect(tools).toBeHidden();

  await editor.focus();
  await editor.press(
    process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home',
  );
  await editor.press('Shift+ArrowRight');
  await expect(tools).toBeVisible();
  await doc.locator('.document-scroll').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(tools).toBeHidden();
});

test('改名同步原本重复的首行标题，不重排其余正文', async ({ page }) => {
  const body = '# 订单退款 · 一期\n\n## 原有章节\n\n保留空格  \n下一行\n';
  await replaceRefundBody(page, body);
  const { request } = await interceptRefundSave(page);
  await page.goto('/');
  const { title, editor } = documentPane(page);
  await expect(editor.getByRole('heading', { level: 1 })).toHaveCount(0);
  await title.fill('退款需求（新版）');
  await title.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
  expect((await request).postDataJSON()).toMatchObject({
    title: '退款需求（新版）',
    body: body.replace('订单退款 · 一期', '退款需求（新版）'),
  });
});
