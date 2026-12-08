import { expect, test } from '@playwright/test';

test('文档操作集中在标题栏；跨文档保留草稿且编辑中不可发布', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/');
  const doc = page.getByRole('region', { name: '文档', exact: true });
  const header = doc.locator('.pane-header');
  const edit = header.getByRole('button', { name: '编辑', exact: true });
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

  await edit.click();
  const editor = doc.getByRole('textbox', { name: '文档正文（Markdown）' });
  await expect(editor).toBeFocused();
  const editedText = '一段未保存的正文';
  await editor.fill(editedText);
  await expect(publish).toHaveCount(0);
  await expect(more).toHaveCount(0);
  await expect(header.getByRole('button', { name: '保存正文' })).toBeVisible();

  await page.getByRole('button', { name: '商业化方案 1' }).click();
  await page.getByRole('button', { name: '会员商业化方案' }).click();
  await expect(editor).toHaveCount(0);
  await expect(publish).toBeVisible();
  await page.getByRole('button', { name: '订单退款 · 一期' }).click();
  await expect(editor).toHaveValue(editedText);
  await expect(publish).toHaveCount(0);

  await header.getByRole('button', { name: '取消' }).click();
  await expect(edit).toBeFocused();
  await expect(publish).toBeVisible();
  await edit.click();
  await expect(editor).not.toHaveValue(editedText);
});

test('保存失败时保留草稿，成功后恢复发布入口', async ({ page }) => {
  await page.goto('/');
  const doc = page.getByRole('region', { name: '文档', exact: true });
  const header = doc.locator('.pane-header');
  await page.getByRole('button', { name: '商业化方案 1' }).click();
  await page.getByRole('button', { name: '会员商业化方案' }).click();
  const path = '**/api/projects/shop/documents/shop-business';
  await page.route(path, async (route) => {
    await route.fulfill({ status: 409, json: { error: '保存失败，请重试。' } });
  });

  await header.getByRole('button', { name: '编辑', exact: true }).click();
  const editor = doc.getByRole('textbox', { name: '文档正文（Markdown）' });
  const original = await editor.inputValue();
  const draft = `${original.trimEnd()}\n\n保存后的补充文字。\n`;
  await editor.fill(draft);
  const save = header.getByRole('button', { name: '保存正文' });
  await save.click();
  await expect(doc.getByRole('alert')).toHaveText('保存失败，请重试。');
  await expect(editor).toHaveValue(draft);
  await expect(header.getByRole('button', { name: '发布预览' })).toHaveCount(0);

  await page.unroute(path);
  await save.click();
  await expect(editor).toHaveCount(0);
  await expect(
    doc.getByText('保存后的补充文字。', { exact: true }),
  ).toBeVisible();
  await expect(header.getByRole('button', { name: '发布预览' })).toBeVisible();
  // Restore the isolated fixture so the remaining workbench specs start unchanged.
  await header.getByRole('button', { name: '编辑', exact: true }).click();
  await editor.fill(original);
  await save.click();
  await expect(editor).toHaveCount(0);
});
