import { expect, type Locator, test } from '@playwright/test';

async function titleTextPosition(locator: Locator) {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      x:
        box.x +
        Number.parseFloat(style.borderLeftWidth) +
        Number.parseFloat(style.paddingLeft),
      centerY: box.y + box.height / 2,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
    };
  });
}

async function position(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Requirement header control is not visible.');
  return { x: box.x, y: box.y };
}

test('edits the desktop requirement title in place without moving the other header controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const title = '原地编辑标题';
  const savedTitle = '已原地更新标题';
  const projectName = 'demo-project';
  const session = await page.request.post('/api/edit-session', {
    data: { passcode: '9527' },
  });
  expect(session.ok()).toBeTruthy();
  const response = await page.request.post('/api/requirements', {
    data: { projectName, title },
  });
  expect(response.status()).toBe(201);
  const { created } = await response.json();
  const assetKey = `${projectName}:${created.id}`;
  const endpoint = `/api/requirements/${encodeURIComponent(assetKey)}`;

  try {
    await page.goto(`/r/${projectName}/${encodeURIComponent(created.id)}`);
    const card = page.locator(`[data-requirement-key="${assetKey}"]`);
    const header = card.locator('.requirement-card-header');
    const heading = header.getByRole('heading', { name: title, exact: true });
    const edit = header.getByRole('button', {
      name: `${title} 编辑需求标题`,
    });
    const editor = header.getByRole('textbox', { name: '需求标题' });
    const status = header.getByRole('group', { name: `${title} 的需求状态` });
    const stableControls = [
      status,
      header.getByRole('button', { name: `${title} 复制 Markdown` }),
      header.getByRole('button', { name: `${title} 复制链接` }),
      header.getByRole('button', { name: `${title} 添加图示` }),
      header.getByRole('button', { name: `${title} 删除需求` }),
    ];
    await expect(edit).toBeVisible();
    const titleBefore = await titleTextPosition(heading);
    const controlsBefore = await Promise.all(stableControls.map(position));
    await edit.click();
    await expect(editor).toBeFocused();
    expect(
      await editor.evaluate((element) => getComputedStyle(element).boxShadow),
    ).toContain('inset');
    await editor.click();
    expect(
      await editor.evaluate((element) => getComputedStyle(element).boxShadow),
    ).toContain('inset');
    await expect(editor).toHaveValue(title);
    const titleDuring = await titleTextPosition(editor);
    expect(Math.abs(titleDuring.x - titleBefore.x)).toBeLessThanOrEqual(2);
    expect(
      Math.abs(titleDuring.centerY - titleBefore.centerY),
    ).toBeLessThanOrEqual(2);
    expect(titleDuring.fontSize).toBe(titleBefore.fontSize);
    expect(titleDuring.fontWeight).toBe(titleBefore.fontWeight);

    const statusPosition = await position(status);
    const cancel = header.getByRole('button', { name: '取消', exact: true });
    const save = header.getByRole('button', { name: '保存', exact: true });
    for (const control of [editor, cancel, save]) {
      const bounds = await control.boundingBox();
      if (!bounds) throw new Error('The inline title editor is not visible.');
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(statusPosition.x);
    }

    for (const [index, control] of stableControls.entries()) {
      const before = controlsBefore[index];
      if (!before) throw new Error('Missing initial header control position.');
      const after = await position(control);
      expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(2);
    }

    await editor.fill('应丢弃的标题');
    await cancel.click();
    await expect(editor).toHaveCount(0);
    await expect(heading).toBeVisible();
    await expect(edit).toBeFocused();

    await edit.click();
    await editor.fill('按退出键丢弃的标题');
    await editor.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(heading).toBeVisible();
    await expect(edit).toBeFocused();

    await edit.click();
    await editor.fill(savedTitle);
    await editor.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await expect(editor).toBeEnabled();
    await expect(editor).toHaveValue(savedTitle);
    await editor.press('Enter');
    await expect(editor).toHaveCount(0);
    const updatedHeading = header.getByRole('heading', {
      name: savedTitle,
      exact: true,
    });
    await expect(updatedHeading).toBeVisible();
    await expect(
      header.getByRole('button', { name: `${savedTitle} 编辑需求标题` }),
    ).toBeFocused();
    await page.reload();
    await expect(updatedHeading).toBeVisible();
  } finally {
    expect((await page.request.delete(endpoint)).ok()).toBeTruthy();
  }
});
