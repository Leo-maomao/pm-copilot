import { expect, test } from '@playwright/test';

test('文档操作集中在标题栏；跨文档保留草稿且编辑中不可发布', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/');
  const doc = page.getByRole('region', { name: '文档', exact: true });
  const header = doc.locator('.pane-header');
  const publish = header.getByRole('button', { name: '发布预览' });
  await expect(publish).toBeVisible();
  const more = header.getByRole('button', { name: '更多文档操作' });
  await more.press('Enter');
  const actions = header.getByRole('group', { name: '更多文档操作' });
  await expect(
    actions.getByRole('button', { name: '引用到当前会话' }),
  ).toBeVisible();
  const triggerBox = await more.boundingBox();
  const actionsBox = await actions.boundingBox();
  if (!triggerBox || !actionsBox) throw new Error('文档操作菜单没有显示');
  expect(actionsBox.x + actionsBox.width).toBeCloseTo(
    triggerBox.x + triggerBox.width,
    0,
  );
  await page.keyboard.press('Escape');
  await expect(actions).toBeHidden();
  await expect(more).toBeFocused();

  const editor = doc.getByRole('textbox', { name: '文档正文（Markdown）' });
  await expect(editor).toBeVisible();
  const editedText = '一段未保存的正文';
  await editor.fill(editedText);
  await expect(publish).toHaveCount(0);
  await expect(more).toHaveCount(0);
  await expect(header.getByRole('button', { name: '保存' })).toBeVisible();

  await page.getByRole('button', { name: '商业化方案 1' }).click();
  await page
    .getByRole('button', { name: '会员商业化方案', exact: true })
    .click();
  await expect(editor).not.toHaveValue(editedText);
  await expect(publish).toBeVisible();
  await page
    .getByRole('button', { name: '订单退款 · 一期', exact: true })
    .click();
  await expect(editor).toHaveValue(editedText);
  await expect(publish).toHaveCount(0);

  await header.getByRole('button', { name: '取消' }).click();
  await expect(publish).toBeVisible();
  await expect(editor).not.toHaveValue(editedText);
});

test('保存失败时保留草稿，成功后恢复发布入口', async ({ page }) => {
  await page.goto('/');
  const doc = page.getByRole('region', { name: '文档', exact: true });
  const header = doc.locator('.pane-header');
  await page.getByRole('button', { name: '商业化方案 1' }).click();
  await page
    .getByRole('button', { name: '会员商业化方案', exact: true })
    .click();
  const path = '**/api/projects/shop/documents/shop-business';
  await page.route(path, async (route) => {
    await route.fulfill({ status: 409, json: { error: '保存失败，请重试。' } });
  });

  const editor = doc.getByRole('textbox', { name: '文档正文（Markdown）' });
  const original = await editor.inputValue();
  const draft = `${original.trimEnd()}\n\n保存后的补充文字。\n`;
  await editor.fill(draft);
  const save = header.getByRole('button', { name: '保存' });
  await save.click();
  await expect(doc.getByRole('alert')).toHaveText('保存失败，请重试。');
  await expect(editor).toHaveValue(draft);
  await expect(header.getByRole('button', { name: '发布预览' })).toHaveCount(0);

  await page.unroute(path);
  await save.click();
  await expect(editor).toHaveValue(draft);
  await expect(header.getByRole('button', { name: '发布预览' })).toBeVisible();
  // Restore the isolated fixture so the remaining workbench specs start unchanged.
  await editor.fill(original);
  await save.click();
  await expect(editor).toHaveValue(original);
});

test('从会话跳转到长文档的章节时滚动到正文对应位置', async ({ page }) => {
  const heading = '目标章节';
  const body = `# 需求文档\n\n${'很长的一行文字，用于验证窄栏中文字自动换行。'.repeat(40)}\n\n## ${heading}\n\n${'后续正文\n\n'.repeat(50)}`;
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
    project.conversations[0].messages[0].links = [
      { documentId: 'refund', title: '跳转到目标章节', heading },
    ];
    await route.fulfill({ response, json: data });
  });
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/');
  const doc = page.getByRole('region', { name: '文档', exact: true });
  const editor = doc.getByRole('textbox', { name: '文档正文（Markdown）' });
  const scroll = doc.locator('.document-scroll');
  await page.getByRole('button', { name: '跳转到目标章节' }).click();
  await expect(editor).toBeFocused();
  await expect
    .poll(() => scroll.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(300);
  await expect
    .poll(() =>
      editor.evaluate((element: HTMLTextAreaElement) => element.selectionStart),
    )
    .toBe(body.indexOf(heading));
});

test('新建文档直接打开，标题和分类可编辑并保存', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '新建文档', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '新建文档' })).toHaveCount(0);
  const doc = page.getByRole('region', { name: '文档', exact: true });
  const title = doc.getByRole('textbox', { name: '文档标题' });
  await expect(title).toHaveValue('未命名文档');
  await expect(title).toHaveAttribute('autocomplete', 'off');
  await title.focus();
  expect(
    await title.evaluate((element) => getComputedStyle(element).boxShadow),
  ).toContain('inset');
  await title.click();
  expect(
    await title.evaluate((element) => getComputedStyle(element).boxShadow),
  ).toContain('inset');
  await title.fill('新的商业化方案');
  await doc.getByRole('combobox', { name: '文件类型' }).click();
  await page.getByRole('option', { name: '产品规划' }).click();
  await doc
    .getByRole('textbox', { name: '文档正文（Markdown）' })
    .fill('方案正文');
  const body = doc.getByRole('textbox', { name: '文档正文（Markdown）' });
  await body.focus();
  expect(
    await body.evaluate((element) => getComputedStyle(element).boxShadow),
  ).toContain('inset');
  await body.click();
  expect(
    await body.evaluate((element) => getComputedStyle(element).boxShadow),
  ).toContain('inset');
  await doc.getByRole('button', { name: '保存' }).click();
  await expect(doc.getByRole('button', { name: '保存' })).toHaveCount(0);
  await page.reload();
  await expect(title).toHaveValue('新的商业化方案');
  await expect(doc.getByRole('combobox', { name: '文件类型' })).toHaveText(
    '产品规划',
  );
  await expect(
    doc.getByRole('textbox', { name: '文档正文（Markdown）' }),
  ).toHaveValue('方案正文');
});
