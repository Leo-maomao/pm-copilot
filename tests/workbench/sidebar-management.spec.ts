import { expect, test } from '@playwright/test';

test('侧栏编辑非当前项目，不切换选中项；删除当前项目后回到可用项目', async ({
  page,
}) => {
  await page.goto('/');
  const sidebar = page.getByRole('complementary', { name: '项目与资料' });
  const project = (name: string) =>
    sidebar.getByRole('button', { name, exact: true });
  const original = '侧栏管理测试项目';
  const renamed = '改名后的侧栏管理项目';
  await project('新建项目').click();
  const create = page.getByRole('dialog', { name: '新建项目' });
  await create.getByLabel('项目名称').fill(original);
  await create.getByLabel('项目链接').fill('https://example.com/original');
  await create.getByRole('button', { name: '创建项目' }).click();
  await expect(create).toBeHidden();
  await project('云栈商城').click();

  await project(original).hover();
  await project(`编辑项目：${original}`).click();
  const edit = page.getByRole('dialog', { name: '编辑项目' });
  await expect(edit.getByLabel('项目名称')).toHaveValue(original);
  const links = edit.getByLabel('项目链接');
  await expect(links).toHaveValue('https://example.com/original');
  await edit.getByLabel('项目名称').fill(renamed);
  await links.fill('https://example.com/notes\nhttps://example.com/design');
  await edit.getByRole('button', { name: '保存项目' }).click();
  await expect(project(renamed)).toBeVisible();
  await expect(project('云栈商城')).toHaveAttribute('aria-current', 'true');
  await page.reload();
  await project(renamed).click();
  for (const path of ['notes', 'design']) {
    await expect(
      sidebar.getByRole('link', { name: `https://example.com/${path}` }),
    ).toBeVisible();
  }

  await project(renamed).hover();
  await project(`删除项目：${renamed}`).click();
  const remove = page.getByRole('dialog', { name: '删除项目' });
  await expect(remove.getByRole('button', { name: '取消' })).toBeFocused();
  await remove.getByRole('button', { name: '取消' }).click();
  await expect(project(renamed)).toHaveAttribute('aria-current', 'true');
  await project(renamed).hover();
  await project(`删除项目：${renamed}`).click();
  await remove.getByRole('button', { name: '删除项目' }).click();
  await expect(project(renamed)).toHaveCount(0);
  await expect(project('云栈商城')).toHaveAttribute('aria-current', 'true');
  await page.reload();
  await expect(project('云栈商城')).toHaveAttribute('aria-current', 'true');
  await expect(project(renamed)).toHaveCount(0);
});

test('文档标题即时同步，取消回退，保存后移动到新分类并可删除', async ({
  page,
}) => {
  await page.goto('/');
  const sidebar = page.getByRole('complementary', { name: '项目与资料' });
  const project = (name: string) =>
    sidebar.getByRole('button', { name, exact: true });
  const pane = page.getByRole('region', { name: '文档', exact: true });
  await project('新建文档').click();
  const title = pane.getByRole('textbox', { name: '文档标题' });
  const renamed = '可以从侧栏删除的文档';
  const selectedRow = sidebar.locator('button[aria-current="true"]');
  await expect(project('未命名文档').and(selectedRow)).toBeVisible();
  await title.fill(renamed);
  await expect(project(renamed)).toHaveAttribute('aria-current', 'true');
  await pane.getByRole('button', { name: '取消', exact: true }).click();
  await expect(project('未命名文档').and(selectedRow)).toBeVisible();

  await title.fill(renamed);
  await pane.getByRole('button', { name: '文档属性' }).click();
  const properties = page.getByRole('dialog', { name: '文档属性' });
  await properties.getByRole('combobox', { name: '文件类型' }).click();
  await properties.getByRole('option', { name: '调研与参考' }).click();
  await properties.getByRole('button', { name: '完成' }).click();
  await pane.getByRole('button', { name: '保存', exact: true }).click();
  await expect(
    pane.getByRole('button', { name: '保存', exact: true }),
  ).toHaveCount(0);
  await expect(project(renamed)).toHaveAttribute('aria-current', 'true');
  await page.reload();
  await expect(title).toHaveValue(renamed);

  await project(renamed).hover();
  await project(`删除文档：${renamed}`).click();
  const remove = page.getByRole('dialog', { name: '删除文档' });
  await expect(remove.getByText(renamed, { exact: false })).toBeVisible();
  await remove.getByRole('button', { name: '删除文档' }).click();
  await expect(project(renamed)).toHaveCount(0);
  await expect(title).toHaveValue('订单退款 · 一期');
  await page.reload();
  await expect(title).toHaveValue('订单退款 · 一期');
  await expect(project(renamed)).toHaveCount(0);
});

test('标题可直接编辑且无焦点外框，项目属性移出正文并随文档保存', async ({
  page,
}) => {
  await page.goto('/');
  const sidebar = page.getByRole('complementary', { name: '项目与资料' });
  const pane = page.getByRole('region', { name: '文档', exact: true });
  const title = pane.getByRole('textbox', { name: '文档标题' });
  const canvas = pane.locator('article');
  const properties = page.getByRole('dialog', { name: '文档属性' });
  const openProperties = pane.getByRole('button', { name: '文档属性' });
  const status = properties.getByRole('combobox', { name: '进展' });
  const priority = properties.getByRole('combobox', { name: '优先级' });
  const documentTitle = '文档属性保存测试';
  await sidebar.getByRole('button', { name: '新建文档', exact: true }).click();
  await expect(title).toHaveValue('未命名文档');
  await title.click();
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS('box-shadow', 'none');
  await expect(title).toHaveCSS('outline-style', 'none');
  await expect(title).toHaveCSS('border-top-width', '0px');
  await title.fill(documentTitle);
  await expect(
    canvas.getByRole('combobox', { name: /^(文件类型|进展|优先级)$/ }),
  ).toHaveCount(0);

  await openProperties.click();
  const fileType = properties.getByRole('combobox', { name: '文件类型' });
  await expect(fileType).toHaveText('需求文档');
  await expect(status).toHaveText('规划中');
  await expect(priority).toHaveText('普通');
  await status.click();
  await properties.getByRole('option', { name: '待评审', exact: true }).click();
  await priority.click();
  await properties.getByRole('option', { name: '高', exact: true }).click();
  await properties.getByRole('button', { name: '完成' }).click();
  await expect(properties).toBeHidden();
  const save = pane.getByRole('button', { name: '保存', exact: true });
  await save.click();
  await expect(save).toBeHidden();

  await page.reload();
  await expect(title).toHaveValue(documentTitle);
  await openProperties.click();
  await expect(fileType).toHaveText('需求文档');
  await expect(status).toHaveText('待评审');
  await expect(priority).toHaveText('高');
  await properties.getByRole('button', { name: '完成' }).click();

  await sidebar
    .getByRole('button', { name: documentTitle, exact: true })
    .hover();
  await sidebar
    .getByRole('button', { name: `删除文档：${documentTitle}` })
    .click();
  await page
    .getByRole('dialog', { name: '删除文档' })
    .getByRole('button', { name: '删除文档' })
    .click();
  await expect(
    sidebar.getByRole('button', { name: documentTitle, exact: true }),
  ).toHaveCount(0);
});
