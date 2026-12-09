import { expect, type Page, test } from '@playwright/test';

async function openNewDocument(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '新建文档', exact: true }).click();
  const doc = page.getByRole('region', { name: '文档', exact: true });
  await expect(
    doc.getByRole('textbox', { name: '文档标题', exact: true }),
  ).toHaveValue('未命名文档');
  return {
    doc,
    body: doc.getByRole('textbox', { name: '正文', exact: true }),
    add: doc.getByRole('combobox', { name: '添加内容块', exact: true }),
    options: page.getByRole('listbox', { name: '添加内容块', exact: true }),
  };
}

test('正文空行才显示添加按钮，选标题后光标留在新块', async ({ page }) => {
  const { doc, body, add, options } = await openNewDocument(page);
  const title = doc.getByRole('textbox', { name: '文档标题', exact: true });
  await expect(add).toBeHidden();
  await body.click({ position: { x: 5, y: 6 } });
  await expect(add).toBeVisible();
  await add.click();
  await expect(options.getByRole('option', { name: '待办列表' })).toBeVisible();
  await title.focus();
  await expect(options).toBeHidden();
  await expect(add).toBeHidden();

  await body.click({ position: { x: 5, y: 6 } });
  await add.click();
  await options.getByRole('option', { name: '二级标题' }).click();
  await expect(body).toBeFocused();
  await page.keyboard.insertText('新章节');
  await expect(
    body.getByRole('heading', { name: '新章节', level: 2 }),
  ).toBeVisible();
  await expect(add).toBeHidden();
});

test('空行输入半角或全角斜杠打开内容块，正文中的斜杠正常输入', async ({
  page,
}) => {
  const { body, add, options } = await openNewDocument(page);
  await body.click({ position: { x: 5, y: 6 } });
  await expect(add).toBeVisible();
  await page.keyboard.insertText('/');
  await expect(options).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(body).toBeFocused();
  await expect(options).toBeHidden();
  await expect(body).not.toContainText('/');

  await page.keyboard.insertText('A');
  await page.keyboard.insertText('/');
  await page.keyboard.insertText('B');
  await expect(body).toContainText('A/B');
  await expect(options).toBeHidden();
  await body.press('Enter');
  await expect(add).toBeVisible();
  await page.keyboard.insertText('／');
  await expect(options).toBeVisible();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '2 列 × 2 行' }).click();
  await expect(body).toBeFocused();
  const table = body.getByRole('table');
  await expect(table).toBeVisible();
  await expect(table.getByRole('row')).toHaveCount(2);
  await page.keyboard.insertText('表头');
  await expect(table.getByRole('columnheader').first()).toHaveText('表头');
  await expect(body).not.toContainText('／');
});
