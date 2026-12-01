import { expect, type Page, test } from '@playwright/test';

/** In-manager body editing must round-trip to requirement.md. */
async function unlockEditing(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.navigator-heading').click();
  await page.getByLabel('编辑口令', { exact: true }).fill('9527');
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
}

async function createRequirement(page: Page, title: string): Promise<string> {
  const response = await page.request.post('/api/requirements', {
    data: { projectName: 'demo-project', title },
  });
  expect(response.status()).toBe(201);
  const { created: record } = await response.json();
  return `${record.projectName}:${record.id}`;
}

async function readStored(
  page: Page,
  assetKey: string,
): Promise<Record<string, unknown>> {
  const payload = await (await page.request.get('/api/index')).json();
  return payload.projects
    .flatMap((project: { requirements: unknown[] }) => project.requirements)
    .find(
      (requirement: { assetKey: string }) => requirement.assetKey === assetKey,
    );
}

test('edits a requirement body and writes it back to requirement.md', async ({
  page,
}) => {
  await unlockEditing(page);
  const assetKey = await createRequirement(page, '正文编辑用例');

  try {
    await page.reload();
    await page
      .locator('.tree-project summary')
      .filter({ hasText: 'demo-project' })
      .click();
    const card = page
      .locator('.requirement-card')
      .filter({ hasText: '正文编辑用例' });
    await expect(card).toHaveCount(1);

    // Reading is the default; the pencil opens the editor without moving the
    // current reading position.
    await expect(card.getByLabel('需求正文')).toHaveCount(0);
    const detailPane = page.locator('.detail-pane');
    await detailPane.evaluate((element) => {
      element.scrollTo({ top: 240 });
    });
    const scrollTopBeforeEditing = await detailPane.evaluate(
      (element) => element.scrollTop,
    );
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    const editor = card.getByLabel('需求正文');
    await expect(editor).toBeVisible();
    await expect(editor).toBeFocused();
    await expect(detailPane).toHaveJSProperty(
      'scrollTop',
      scrollTopBeforeEditing,
    );
    await expect(editor).toHaveValue('');

    const before = await readStored(page, assetKey);
    const beforeTimestamp = before.document.updatedAtTimestamp;
    const beforeUpdatedAt = before.document.updatedAt;

    await editor.fill(
      '一、列表规则\n\n1. 编辑后的第一行。\n2. 编辑后的第二行。',
    );
    await card.getByRole('button', { name: '保存', exact: true }).click();

    await expect(card.getByLabel('需求正文')).toHaveCount(0);
    await expect(card.locator('.requirement-markdown')).toContainText(
      '编辑后的第二行',
    );

    const stored = await readStored(page, assetKey);
    expect(stored.document.sections[0].description).toContain('编辑后的第二行');
    // A body fix must not move the requirement in the updatedAt-sorted tree.
    expect(stored.document.updatedAtTimestamp).toBe(beforeTimestamp);
    expect(stored.document.updatedAt).toBe(beforeUpdatedAt);

    // Reopening shows what is stored, not the raw draft.
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await expect(card.getByLabel('需求正文')).toHaveValue(/### 一、列表规则/);
    await card.getByRole('button', { name: '取消', exact: true }).click();
    await expect(card.getByLabel('需求正文')).toHaveCount(0);

    // Every other manager write keeps the timeline too: the date and the tree
    // position belong to creation, not to editing.
    await page.request.put(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
      { data: { title: '正文编辑用例改名' } },
    );
    const renamed = await readStored(page, assetKey);
    expect(renamed.document.title).toBe('正文编辑用例改名');
    expect(renamed.document.updatedAtTimestamp).toBe(beforeTimestamp);
    expect(renamed.document.updatedAt).toBe(beforeUpdatedAt);
  } finally {
    const removed = await page.request.delete(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
    );
    expect(removed.ok()).toBeTruthy();
  }
});

test('opens a long body editor at the end without moving detail', async ({
  page,
}) => {
  await unlockEditing(page);
  const assetKey = await createRequirement(page, '长正文编辑位置用例');

  try {
    const longDescription = Array.from(
      { length: 40 },
      (_, index) => `第 ${index + 1} 行正文，用于验证编辑位置。`,
    ).join('\n\n');
    const updated = await page.request.put(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
      {
        data: {
          sections: [{ description: longDescription }],
        },
      },
    );
    expect(updated.ok()).toBeTruthy();

    const id = assetKey.slice('demo-project:'.length);
    await page.goto(`/r/demo-project/${encodeURIComponent(id)}`);
    const card = page
      .locator('.requirement-card')
      .filter({ hasText: '长正文编辑位置用例' });
    await expect(card).toHaveCount(1);
    await expect(card.locator('.requirement-markdown')).toContainText(
      '第 1 行正文',
    );
    await expect(card.locator('.requirement-topic-header')).toHaveCount(0);
    await expect(
      card.getByRole('button', { name: / 编辑正文$/ }),
    ).toBeVisible();

    const detailPane = page.locator('.detail-pane');
    const scrollTopBeforeEditing = await detailPane.evaluate(
      async (element) => {
        // The shared link scrolls on the next frame. Set the reading position
        // once the initial navigation has finished.
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        element.scrollTo({ top: 240 });
        return element.scrollTop;
      },
    );
    expect(scrollTopBeforeEditing).toBeGreaterThan(0);

    // Dispatching avoids Playwright scrolling the off-screen trigger into view
    // before the application receives the click.
    await card
      .getByRole('button', { name: / 编辑正文$/ })
      .dispatchEvent('click');
    const editor = card.getByLabel('需求正文');
    await expect(editor).toBeFocused();
    await expect(
      card.getByRole('button', { name: '保存', exact: true }),
    ).toBeVisible();
    await expect(detailPane).toHaveJSProperty(
      'scrollTop',
      scrollTopBeforeEditing,
    );
    await expect(editor).toHaveJSProperty(
      'selectionStart',
      longDescription.length,
    );
    await expect(editor).toHaveJSProperty(
      'selectionEnd',
      longDescription.length,
    );
    await page.keyboard.insertText('补充说明。');
    await expect(editor).toHaveValue(`${longDescription}补充说明。`);

    await card.getByRole('button', { name: '取消', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await expect(editor).toBeFocused();
    await expect(editor).toHaveJSProperty(
      'selectionStart',
      longDescription.length,
    );
    await expect(editor).toHaveJSProperty(
      'selectionEnd',
      longDescription.length,
    );
  } finally {
    const removed = await page.request.delete(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
    );
    expect(removed.ok()).toBeTruthy();
  }
});

test('edits the top-level requirement title from the card header', async ({
  page,
}) => {
  await unlockEditing(page);
  const assetKey = await createRequirement(page, '一级标题编辑用例');

  try {
    await page.reload();
    await page
      .locator('.tree-project summary')
      .filter({ hasText: 'demo-project' })
      .click();
    const card = page
      .locator('.requirement-card')
      .filter({ hasText: '一级标题编辑用例' });
    await expect(card).toHaveCount(1);
    await expect(
      card.getByRole('button', { name: '一级标题编辑用例 编辑需求标题' }),
    ).toBeVisible();

    await card
      .getByRole('button', { name: '一级标题编辑用例 编辑需求标题' })
      .click();
    const editingCard = page
      .locator('.requirement-card')
      .filter({ has: page.locator('input[aria-label="需求标题"]') });
    await editingCard
      .getByRole('textbox', { name: '需求标题' })
      .fill('一级标题编辑完成');
    // The card can remain outside the viewport while the async write finishes.
    await editingCard
      .getByRole('button', { name: '保存', exact: true })
      .dispatchEvent('click');

    const updatedCard = page
      .locator('.requirement-card')
      .filter({ hasText: '一级标题编辑完成' });
    await expect(
      updatedCard.getByRole('heading', {
        name: '一级标题编辑完成',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.locator('.tree-item-title').filter({ hasText: '一级标题编辑完成' }),
    ).toHaveCount(1);
    const stored = await readStored(page, assetKey);
    expect(stored.document.title).toBe('一级标题编辑完成');
  } finally {
    const removed = await page.request.delete(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
    );
    expect(removed.ok()).toBeTruthy();
  }
});

test('saves and cancels each body topic independently', async ({ page }) => {
  await unlockEditing(page);
  const assetKey = await createRequirement(page, '正文主题编辑用例');

  try {
    const updated = await page.request.put(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
      {
        data: {
          sections: [
            {
              description:
                '### 一、入口主题\n1. 第一个主题的原正文。\n\n### 二、流程主题\n1. 第二个主题的原正文。',
            },
          ],
        },
      },
    );
    expect(updated.ok()).toBeTruthy();

    await page.reload();
    await page
      .locator('.tree-project summary')
      .filter({ hasText: 'demo-project' })
      .click();
    const card = page
      .locator('.requirement-card')
      .filter({ hasText: '正文主题编辑用例' });
    await expect(
      card.getByRole('heading', { name: '一、入口主题', exact: true }),
    ).toHaveCount(1);
    await expect(
      card.getByRole('heading', { name: '二、流程主题', exact: true }),
    ).toHaveCount(1);
    await expect(
      card.getByRole('button', { name: '编辑一、入口主题' }),
    ).toBeVisible();
    await expect(
      card.getByRole('button', { name: '编辑二、流程主题' }),
    ).toBeVisible();

    await card.getByRole('button', { name: '编辑一、入口主题' }).click();
    await card
      .getByLabel('需求正文：一、入口主题')
      .fill('### 一、入口主题\n1. 第一个主题的未保存草稿。');

    await card.getByRole('button', { name: '编辑二、流程主题' }).click();
    await card
      .getByLabel('需求正文：二、流程主题')
      .fill('### 二、流程主题\n1. 第二个主题已保存。');
    await card
      .getByRole('button', { name: '保存', exact: true })
      .nth(1)
      .click();

    await expect(card.getByLabel('需求正文：二、流程主题')).toHaveCount(0);
    await expect(card.getByLabel('需求正文：一、入口主题')).toHaveValue(
      '### 一、入口主题\n1. 第一个主题的未保存草稿。',
    );
    await card.getByRole('button', { name: '取消', exact: true }).click();

    const stored = await readStored(page, assetKey);
    expect(stored.document.sections[0].description).toContain(
      '第一个主题的原正文。',
    );
    expect(stored.document.sections[0].description).toContain(
      '第二个主题已保存。',
    );
  } finally {
    const removed = await page.request.delete(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
    );
    expect(removed.ok()).toBeTruthy();
  }
});

test('adds and edits text-only child sections independently', async ({
  page,
}) => {
  await unlockEditing(page);
  const assetKey = await createRequirement(page, '分区正文编辑用例');

  try {
    const initial = await page.request.put(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
      {
        data: {
          sections: [{ description: '第一个子需求的原正文。' }],
        },
      },
    );
    expect(initial.ok()).toBeTruthy();

    await page.reload();
    await page
      .locator('.tree-project summary')
      .filter({ hasText: 'demo-project' })
      .click();
    const card = page
      .locator('.requirement-card')
      .filter({ hasText: '分区正文编辑用例' });
    await expect(card).toBeVisible();
    await expect(
      card.getByRole('button', { name: '添加子需求', exact: true }),
    ).toHaveCount(0);
    await card
      .getByRole('button', { name: '分区正文编辑用例 添加图示' })
      .click();
    const dialog = page.getByRole('dialog', { name: '编辑图示' });
    await dialog.getByRole('button', { name: '添加分割线' }).click();
    await expect(dialog.getByLabel('添加图片到此图示层')).toHaveCount(2);
    await dialog.getByRole('button', { name: '关闭编辑图示' }).click();
    const sections = card.locator('.requirement-body--child');
    const first = sections.nth(0);
    const second = sections.nth(1);
    await expect(sections).toHaveCount(2);
    await expect(first.locator('.requirement-markdown')).toHaveText(
      '第一个子需求的原正文。',
    );
    await expect(card.getByRole('heading', { level: 3 })).toHaveCount(0);

    await first.getByRole('button', { name: '编辑内容' }).click();
    await first.getByLabel('需求正文').fill('第一个子需求的未保存草稿。');

    await second.getByRole('button', { name: '编辑内容' }).click();
    await second.getByLabel('需求正文').fill('第二个子需求已保存。');
    await second.getByRole('button', { name: '保存', exact: true }).click();
    await expect(card.getByLabel('需求正文')).toHaveCount(1);
    await expect(first.getByLabel('需求正文')).toHaveValue(
      '第一个子需求的未保存草稿。',
    );
    await first.getByRole('button', { name: '取消', exact: true }).click();

    const stored = await readStored(page, assetKey);
    expect(stored.document.sections).toEqual([
      { title: '', description: '第一个子需求的原正文。', images: [] },
      { title: '', description: '第二个子需求已保存。', images: [] },
    ]);

    await page.reload();
    await expect(sections).toHaveCount(2);
    await expect(first.locator('.requirement-markdown')).toHaveText(
      '第一个子需求的原正文。',
    );
    await expect(second.locator('.requirement-markdown')).toHaveText(
      '第二个子需求已保存。',
    );
    await expect(card.getByRole('heading', { level: 3 })).toHaveCount(0);
  } finally {
    const removed = await page.request.delete(
      `/api/requirements/${encodeURIComponent(assetKey)}`,
    );
    expect(removed.ok()).toBeTruthy();
  }
});

test('hides the legacy figure label on a text-only section', async ({
  page,
}) => {
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    const demo = payload.projects[0].requirements[0].document;
    demo.sections.push(
      { title: '图示 1', description: '旧需求的纯文本正文。', images: [] },
      { title: '真实标题', description: '带标题的正文。', images: [] },
    );
    await route.fulfill({ response, json: payload });
  });

  await page.goto('/r/demo-project/demo-requirement');
  const card = page
    .locator('.requirement-card')
    .filter({ hasText: '演示需求' });
  await expect(card.getByText('旧需求的纯文本正文。')).toBeVisible();
  await expect(card.getByRole('heading', { name: '图示 1' })).toHaveCount(0);
  await expect(card.getByRole('heading', { name: '真实标题' })).toBeVisible();
});

test('keeps unsaved drafts while another requirement is saved', async ({
  page,
}) => {
  await unlockEditing(page);
  const assetKeys = [
    await createRequirement(page, '草稿保留用例 A'),
    await createRequirement(page, '草稿保留用例 B'),
  ];

  try {
    await page.reload();
    await page
      .locator('.tree-project summary')
      .filter({ hasText: 'demo-project' })
      .click();
    const cardA = page
      .locator('.requirement-card')
      .filter({ hasText: '草稿保留用例 A' });
    const cardB = page
      .locator('.requirement-card')
      .filter({ hasText: '草稿保留用例 B' });

    await cardA.getByRole('button', { name: / 编辑正文$/ }).click();
    await cardB.getByRole('button', { name: / 编辑正文$/ }).click();
    await cardA.getByLabel('需求正文').fill('A 的未保存草稿。');
    await cardB.getByLabel('需求正文').fill('B 的正文。');
    await cardB.getByRole('button', { name: '保存', exact: true }).click();
    await expect(cardB.getByLabel('需求正文')).toHaveCount(0);

    await expect(cardA.getByLabel('需求正文')).toHaveValue('A 的未保存草稿。');

    const stored = await readStored(page, assetKeys[0]);
    expect(stored.document.sections[0].description).not.toContain(
      'A 的未保存草稿',
    );
  } finally {
    for (const assetKey of assetKeys) {
      const removed = await page.request.delete(
        `/api/requirements/${encodeURIComponent(assetKey)}`,
      );
      expect(removed.ok()).toBeTruthy();
    }
  }
});

test('keeps the body read-only without an edit session', async ({ page }) => {
  await page.goto('/');
  await page
    .locator('.tree-project summary')
    .filter({ hasText: 'demo-project' })
    .click();
  const card = page
    .locator('.requirement-card')
    .filter({ hasText: '演示需求' });
  await expect(card.locator('.requirement-markdown')).toHaveText('测试正文。');
  await expect(card.locator('.requirement-topic-header')).toHaveCount(0);
  await expect(page.getByRole('button', { name: / 编辑正文$/ })).toHaveCount(0);
  await expect(
    page.locator('.edit-section-body, .edit-topic-body'),
  ).toHaveCount(0);
  await expect(page.getByLabel('需求正文')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: '保存', exact: true }),
  ).toHaveCount(0);
});
