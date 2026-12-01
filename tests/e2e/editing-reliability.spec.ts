import { expect, type Page, test } from '@playwright/test';

async function unlock(page: Page): Promise<void> {
  const response = await page.request.post('/api/edit-session', {
    data: { passcode: '9527' },
  });
  expect(response.ok()).toBeTruthy();
}

async function create(page: Page, title: string) {
  const response = await page.request.post('/api/requirements', {
    data: { projectName: 'demo-project', title },
  });
  expect(response.status()).toBe(201);
  const { created } = await response.json();
  return {
    assetKey: `${created.projectName}:${created.id}`,
    path: `/r/${encodeURIComponent(created.projectName)}/${encodeURIComponent(created.id)}`,
  };
}

async function remove(page: Page, assetKey: string): Promise<void> {
  expect(
    (
      await page.request.delete(
        `/api/requirements/${encodeURIComponent(assetKey)}`,
      )
    ).ok(),
  ).toBeTruthy();
}

async function filter(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: '筛选状态', exact: true }).click();
  await page.getByRole('menuitemradio', { name, exact: true }).click();
}

test('retains body and title drafts through filters, project changes and refresh', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '页面级草稿');
  const project = '草稿临时项目';
  expect(
    (
      await page.request.post('/api/projects', {
        data: { projectName: project },
      })
    ).ok(),
  ).toBeTruthy();
  try {
    await page.goto(created.path);
    const card = page.locator(`[data-requirement-key="${created.assetKey}"]`);
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await card.getByLabel('需求正文').fill('筛选和刷新后仍在的草稿。');
    await card.getByRole('button', { name: / 编辑需求标题$/ }).click();
    await card.getByLabel('需求标题').fill('尚未保存的标题');
    await filter(page, '已排期');
    await expect(card).toHaveCount(0);
    await filter(page, '全部');
    await expect(card.getByLabel('需求正文')).toHaveValue(
      '筛选和刷新后仍在的草稿。',
    );
    await expect(card.getByLabel('需求标题')).toHaveValue('尚未保存的标题');
    await page
      .locator('.tree-project summary')
      .filter({ hasText: project })
      .click();
    await expect(card).toHaveCount(0);
    await page
      .locator('.tree-project summary')
      .filter({ hasText: 'demo-project' })
      .click();
    await page.getByRole('button', { name: '刷新扫描', exact: true }).click();
    await expect(card.getByLabel('需求正文')).toHaveValue(
      '筛选和刷新后仍在的草稿。',
    );
    await expect(card.getByLabel('需求标题')).toHaveValue('尚未保存的标题');
    // Explicit cancellation removes the unload guard as well as both drafts.
    await card
      .getByRole('button', { name: '取消', exact: true })
      .first()
      .click();
    await card
      .getByRole('button', { name: '取消', exact: true })
      .first()
      .click();
    await expect(card.getByLabel('需求正文')).toHaveCount(0);
  } finally {
    await remove(page, created.assetKey);
    expect(
      (
        await page.request.delete(
          `/api/projects/${encodeURIComponent(project)}`,
        )
      ).ok(),
    ).toBeTruthy();
  }
});

test('opens body and title editors when secure-context randomUUID is unavailable', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '局域网编辑草稿');
  await page.addInitScript(() => {
    Object.defineProperty(window.crypto, 'randomUUID', { value: undefined });
  });
  try {
    await page.goto(created.path);
    const card = page.locator(`[data-requirement-key="${created.assetKey}"]`);
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await card.getByLabel('需求正文').fill('局域网正文草稿。');
    await card.getByRole('button', { name: / 编辑需求标题$/ }).click();
    await card.getByLabel('需求标题').fill('局域网标题草稿');
    await expect(card.getByLabel('需求正文')).toHaveValue('局域网正文草稿。');
    await expect(card.getByLabel('需求标题')).toHaveValue('局域网标题草稿');
  } finally {
    await remove(page, created.assetKey);
  }
});

test('retains and saves body and title drafts after renaming their project', async ({
  page,
}) => {
  await unlock(page);
  const originalName = 'draft-rename-project';
  const renamed = 'draft-renamed-project';
  const otherProjectName = `${originalName}:related`;
  expect(
    (
      await page.request.post('/api/projects', {
        data: { projectName: originalName },
      })
    ).ok(),
  ).toBeTruthy();
  let currentName = originalName;
  try {
    expect(
      (
        await page.request.post('/api/projects', {
          data: { projectName: otherProjectName },
        })
      ).ok(),
    ).toBeTruthy();
    const otherResponse = await page.request.post('/api/requirements', {
      data: { projectName: otherProjectName, title: '另一项目草稿' },
    });
    expect(otherResponse.status()).toBe(201);
    const { created: otherCreated } = await otherResponse.json();
    const response = await page.request.post('/api/requirements', {
      data: { projectName: originalName, title: '改名中的草稿' },
    });
    expect(response.status()).toBe(201);
    const { created } = await response.json();
    await page.goto(
      `/r/${encodeURIComponent(otherProjectName)}/${otherCreated.id}`,
    );
    const otherCard = page.locator(
      `[data-requirement-key="${otherProjectName}:${otherCreated.id}"]`,
    );
    await otherCard.getByRole('button', { name: / 编辑正文$/ }).click();
    await otherCard.getByLabel('需求正文').fill('另一项目的未保存正文。');
    await page.getByRole('link', { name: /^改名中的草稿 / }).click();
    const originalCard = page.locator(
      `[data-requirement-key="${originalName}:${created.id}"]`,
    );
    await originalCard.getByRole('button', { name: / 编辑正文$/ }).click();
    await originalCard.getByLabel('需求正文').fill('项目改名后保存的正文。');
    await originalCard.getByRole('button', { name: / 编辑需求标题$/ }).click();
    await originalCard.getByLabel('需求标题').fill('项目改名后保存的标题');
    await page
      .getByRole('button', {
        name: `${originalName} 更多操作`,
        exact: true,
      })
      .click();
    await page.getByRole('menuitem', { name: '重命名', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '重命名项目' });
    await dialog.getByLabel('项目名称').fill(renamed);
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    currentName = renamed;
    const card = page.locator(
      `[data-requirement-key="${renamed}:${created.id}"]`,
    );
    await expect(card.getByLabel('需求正文')).toHaveValue(
      '项目改名后保存的正文。',
    );
    await expect(card.getByLabel('需求标题')).toHaveValue(
      '项目改名后保存的标题',
    );
    await card
      .locator('.requirement-title-actions')
      .getByRole('button', {
        name: '保存',
        exact: true,
      })
      .click();
    await expect(card.getByLabel('需求标题', { exact: true })).toHaveCount(0);
    await card
      .locator('.body-editor-actions')
      .getByRole('button', {
        name: '保存',
        exact: true,
      })
      .click();
    await expect(card.getByLabel('需求正文')).toHaveCount(0);
    const index = await (await page.request.get('/api/index')).json();
    const saved = index.projects.find(
      (project: { projectName: string }) => project.projectName === renamed,
    ).requirements[0].document;
    expect(saved.title).toBe('项目改名后保存的标题');
    expect(saved.sections[0].description).toContain('项目改名后保存的正文。');
    await page.getByRole('link', { name: /^另一项目草稿 / }).click();
    await expect(otherCard.getByLabel('需求正文')).toHaveValue(
      '另一项目的未保存正文。',
    );
  } finally {
    expect(
      (await page.request.delete(`/api/projects/${currentName}`)).ok(),
    ).toBeTruthy();
    expect(
      (
        await page.request.delete(
          `/api/projects/${encodeURIComponent(otherProjectName)}`,
        )
      ).ok(),
    ).toBeTruthy();
  }
});

test('acknowledges a delayed body save after its project is renamed', async ({
  page,
}) => {
  await unlock(page);
  const original = 'delayed-save-project';
  const renamed = 'delayed-save-renamed';
  expect(
    (
      await page.request.post('/api/projects', {
        data: { projectName: original },
      })
    ).ok(),
  ).toBeTruthy();
  let currentName = original;
  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let captured = () => {};
  const ready = new Promise<void>((resolve) => {
    captured = resolve;
  });
  try {
    const response = await page.request.post('/api/requirements', {
      data: { projectName: original, title: '延迟保存重命名' },
    });
    const { created } = await response.json();
    await page.goto(`/r/${original}/${created.id}`);
    const card = page.locator(
      `[data-requirement-key="${original}:${created.id}"]`,
    );
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await card.getByLabel('需求正文').fill('已提交的正文。');
    await page.route(
      `**/api/requirements/${encodeURIComponent(`${original}:${created.id}`)}`,
      async (route) => {
        const result = await route.fetch();
        captured();
        await delayed;
        await route.fulfill({ response: result });
      },
      { times: 1 },
    );
    await card.getByRole('button', { name: '保存', exact: true }).click();
    await ready;
    await page
      .getByRole('button', { name: `${original} 更多操作`, exact: true })
      .click();
    await page.getByRole('menuitem', { name: '重命名', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '重命名项目' });
    await dialog.getByLabel('项目名称').fill(renamed);
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    currentName = renamed;
    const movedCard = page.locator(
      `[data-requirement-key="${renamed}:${created.id}"]`,
    );
    await movedCard.getByLabel('需求正文').fill('保存后继续输入的正文。');
    release();
    await expect(movedCard.getByLabel('需求正文')).toHaveValue(
      '保存后继续输入的正文。',
    );
    await movedCard.getByRole('button', { name: '保存', exact: true }).click();
    await expect(movedCard.getByLabel('需求正文')).toHaveCount(0);
    await expect(movedCard).toContainText('保存后继续输入的正文。');
  } finally {
    release();
    expect(
      (await page.request.delete(`/api/projects/${currentName}`)).ok(),
    ).toBeTruthy();
  }
});

test('does not apply a delayed save response to a recreated same-name project', async ({
  page,
}) => {
  await unlock(page);
  const projectName = 'delayed-save-recreated-project';
  expect(
    (
      await page.request.post('/api/projects', {
        data: { projectName },
      })
    ).ok(),
  ).toBeTruthy();
  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let captured = () => {};
  const ready = new Promise<void>((resolve) => {
    captured = resolve;
  });
  try {
    const response = await page.request.post('/api/requirements', {
      data: { projectName, title: '旧项目需求' },
    });
    const { created } = await response.json();
    const oldAssetKey = `${projectName}:${created.id}`;
    await page.goto(`/r/${projectName}/${created.id}`);
    const oldCard = page.locator(`[data-requirement-key="${oldAssetKey}"]`);
    await oldCard.getByRole('button', { name: / 编辑正文$/ }).click();
    await oldCard.getByLabel('需求正文').fill('旧项目提交的正文。');
    await page.route(
      `**/api/requirements/${encodeURIComponent(oldAssetKey)}`,
      async (route) => {
        const result = await route.fetch();
        captured();
        await delayed;
        await route.fulfill({ response: result });
      },
      { times: 1 },
    );
    await oldCard.getByRole('button', { name: '保存', exact: true }).click();
    await ready;

    expect(
      (await page.request.delete(`/api/projects/${projectName}`)).ok(),
    ).toBeTruthy();
    expect(
      (
        await page.request.post('/api/projects', {
          data: { projectName },
        })
      ).ok(),
    ).toBeTruthy();
    const recreatedResponse = await page.request.post('/api/requirements', {
      data: { projectName, title: '新项目需求' },
    });
    expect(recreatedResponse.status()).toBe(201);
    const { created: recreated } = await recreatedResponse.json();
    const recreatedAssetKey = `${projectName}:${recreated.id}`;
    expect(recreatedAssetKey).not.toBe(oldAssetKey);

    await page.getByRole('button', { name: '刷新扫描', exact: true }).click();
    const newCard = page.locator(
      `[data-requirement-key="${recreatedAssetKey}"]`,
    );
    await expect(newCard).toBeVisible();
    await newCard.getByRole('button', { name: / 编辑正文$/ }).click();
    await newCard.getByLabel('需求正文').fill('新项目未保存的草稿。');

    const oldResponse = page.waitForResponse((response) =>
      response
        .url()
        .endsWith(`/api/requirements/${encodeURIComponent(oldAssetKey)}`),
    );
    release();
    await (await oldResponse).finished();
    await expect(newCard.getByLabel('需求正文')).toHaveValue(
      '新项目未保存的草稿。',
    );
    await expect(newCard).toContainText('新项目需求');
    await expect(
      newCard.getByRole('button', { name: '保存', exact: true }),
    ).toBeEnabled();
    await newCard.getByRole('button', { name: '保存', exact: true }).click();
    await expect(newCard.getByLabel('需求正文')).toHaveCount(0);
    await expect(newCard).toContainText('新项目未保存的草稿。');
  } finally {
    release();
    expect(
      (await page.request.delete(`/api/projects/${projectName}`)).ok(),
    ).toBeTruthy();
  }
});

test('retains another topic draft when saving removes a preceding topic', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '主题位移草稿');
  try {
    expect(
      (
        await page.request.put(
          `/api/requirements/${encodeURIComponent(created.assetKey)}`,
          {
            data: {
              sections: [
                { description: '### A\n\nOriginal A\n\n### B\n\nOriginal B' },
              ],
            },
          },
        )
      ).ok(),
    ).toBeTruthy();
    await page.goto(created.path);
    const card = page.locator(`[data-requirement-key="${created.assetKey}"]`);
    await card.getByRole('button', { name: /编辑.*A$/ }).click();
    await card.getByRole('button', { name: /编辑.*B$/ }).click();
    await card.getByLabel(/^需求正文：.*B$/).fill('### B\n\nUnsaved B');
    await card.getByLabel(/^需求正文：.*A$/).fill('');
    await card
      .getByRole('button', { name: '保存', exact: true })
      .first()
      .click();
    await expect(card.getByLabel(/^需求正文：.*A$/)).toHaveCount(0);
    await expect(card.getByLabel(/^需求正文：.*B$/)).toHaveValue(
      '### B\n\nUnsaved B',
    );
    await expect(card.getByRole('status')).toContainText('保留编辑前');
    await card.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('草稿已保留');
    await expect(card.getByLabel(/^需求正文：.*B$/)).toHaveValue(
      '### B\n\nUnsaved B',
    );
  } finally {
    await remove(page, created.assetKey);
  }
});

test('retains a stale body draft after another window inserts a section', async ({
  page,
  context,
}) => {
  await unlock(page);
  const created = await create(page, '跨窗口冲突草稿');
  const other = await context.newPage();
  try {
    await page.goto(created.path);
    const card = page
      .locator('.requirement-card')
      .filter({ hasText: '跨窗口冲突草稿' });
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await card.getByLabel('需求正文').fill('旧版本的本地草稿。');
    await other.goto(created.path);
    await other
      .locator(`[data-requirement-key="${created.assetKey}"]`)
      .getByRole('button', { name: / 添加图示$/ })
      .click();
    await other
      .getByRole('button', { name: '添加分割线', exact: true })
      .click();
    await expect(other.locator('.visual-group')).toHaveCount(2);
    await other.getByRole('button', { name: '关闭编辑图示' }).click();
    // Refresh must preserve both the draft and the revision it began with.
    await page.getByRole('button', { name: '刷新扫描', exact: true }).click();
    await expect(card.getByRole('status')).toContainText('保留编辑前');
    await expect(card.locator('.requirement-body')).toHaveCount(1);
    await card.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('草稿已保留');
    await expect(card.getByLabel('需求正文')).toHaveValue('旧版本的本地草稿。');
    await card.getByRole('button', { name: '取消', exact: true }).click();
  } finally {
    await other.close();
    await remove(page, created.assetKey);
  }
});

test('keeps a draft visible when another window removes its section', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '区块删除后的草稿');
  const groupsPath = `/api/requirements/${encodeURIComponent(created.assetKey)}/visual-groups`;
  expect(
    (await page.request.post(groupsPath, { data: { action: 'add' } })).ok(),
  ).toBeTruthy();
  try {
    await page.goto(created.path);
    const card = page.locator(`[data-requirement-key="${created.assetKey}"]`);
    await card
      .getByRole('button', { name: '编辑内容', exact: true })
      .last()
      .click();
    await card.getByLabel('需求正文').fill('被删除区块里仍需保留的草稿。');
    expect(
      (
        await page.request.post(groupsPath, {
          data: { action: 'remove', sectionIndex: 1 },
        })
      ).ok(),
    ).toBeTruthy();
    await page.getByRole('button', { name: '刷新扫描', exact: true }).click();
    await expect(card.getByRole('status')).toContainText('保留编辑前');
    await expect(card.getByLabel('需求正文')).toHaveValue(
      '被删除区块里仍需保留的草稿。',
    );
    await card.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('草稿已保留');
    await card.getByRole('button', { name: '取消', exact: true }).click();
    await expect(card.locator('.requirement-body')).toHaveCount(1);
    await expect(card.getByRole('status')).toHaveCount(0);
  } finally {
    await remove(page, created.assetKey);
  }
});

test('saves a body draft after this window updates its title and status', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '同窗口编辑');
  try {
    await page.goto(created.path);
    const card = page.locator(`[data-requirement-key="${created.assetKey}"]`);
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await card.getByLabel('需求正文').fill('标题和状态更新后保存正文。');
    await card.getByRole('button', { name: / 编辑需求标题$/ }).click();
    await card.getByLabel('需求标题').fill('同窗口更新后的标题');
    await card.getByLabel('需求标题').press('Enter');
    await expect(card.getByRole('heading', { level: 2 })).toHaveText(
      '同窗口更新后的标题',
    );
    await card.getByRole('button', { name: '已排期', exact: true }).click();
    await expect(
      card.getByRole('button', { name: '已排期', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await card.getByRole('button', { name: '保存', exact: true }).click();
    await expect(card.getByLabel('需求正文')).toHaveCount(0);
    await expect(card).toContainText('标题和状态更新后保存正文。');
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally {
    await remove(page, created.assetKey);
  }
});

test('ignores an old index response that arrives after a status write', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '乱序索引');
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  let captured!: () => void;
  const ready = new Promise<void>((resolve) => {
    captured = resolve;
  });
  try {
    await page.goto(created.path);
    const card = page
      .locator('.requirement-card')
      .filter({ hasText: '乱序索引' });
    await page.route('**/api/refresh', async (route) => {
      const response = await route.fetch();
      const body = await response.body();
      captured();
      await blocked;
      await route.fulfill({ response, body });
    });
    await page.getByRole('button', { name: '刷新扫描', exact: true }).click();
    await ready;
    await card.getByRole('button', { name: '已排期', exact: true }).click();
    await expect(
      card.getByRole('button', { name: '已排期', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    // The confirmed status should also already be visible on disk.
    await expect
      .poll(async () => {
        const payload = await (await page.request.get('/api/index')).json();
        return payload.projects
          .flatMap(
            (project: {
              requirements: {
                assetKey: string;
                document: { status: string };
              }[];
            }) => project.requirements,
          )
          .find(
            (item: { assetKey: string }) => item.assetKey === created.assetKey,
          ).document.status;
      })
      .toBe('scheduled');
    release();
    await expect(
      page.getByRole('button', { name: '刷新扫描', exact: true }),
    ).toBeEnabled();
    await expect(
      card.getByRole('button', { name: '已排期', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
  } finally {
    release();
    await remove(page, created.assetKey);
  }
});

test('retains a filtered card until its status save is confirmed', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '筛选中的状态保存');
  const path = `/api/requirements/${encodeURIComponent(created.assetKey)}`;
  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await page.goto(created.path);
    const card = page.locator(`[data-requirement-key="${created.assetKey}"]`);
    await filter(page, '待规划');
    const nextStatus = card.getByRole('button', {
      name: '已排期',
      exact: true,
    });
    await page.route(
      `**${path}`,
      async (route) => {
        await delayed;
        await route.fulfill({ status: 409, json: { error: 'Conflict' } });
      },
      { times: 1 },
    );
    await nextStatus.click();
    await expect(card).toBeVisible();
    await expect(nextStatus).toBeDisabled();
    await expect(nextStatus).toHaveAttribute('aria-pressed', 'false');
    release();
    await expect(card.getByRole('alert')).toContainText('需求已被其他窗口');
    await expect(card).toBeVisible();

    const receipt = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' && response.url().endsWith(path),
    );
    await nextStatus.click();
    const response = await receipt;
    expect(response.ok()).toBeTruthy();
    await expect(card).toHaveCount(0);
    await filter(page, '已排期');
    await expect(card).toBeVisible();
  } finally {
    release();
    await remove(page, created.assetKey);
  }
});

test('preserves typing made while a body save response is delayed', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '保存中继续输入');
  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let captured = () => {};
  const ready = new Promise<void>((resolve) => {
    captured = resolve;
  });
  try {
    await page.goto(created.path);
    const card = page.locator(`[data-requirement-key="${created.assetKey}"]`);
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await card.getByLabel('需求正文').fill('本次提交的内容。');
    await page.route(
      `**/api/requirements/${encodeURIComponent(created.assetKey)}`,
      async (route) => {
        const response = await route.fetch();
        captured();
        await delayed;
        await route.fulfill({ response });
      },
      { times: 1 },
    );
    await card.getByRole('button', { name: '保存', exact: true }).click();
    await ready;
    await card.getByLabel('需求正文').fill('提交后继续输入的内容。');
    release();
    await expect(
      card.getByRole('button', { name: '保存', exact: true }),
    ).toBeEnabled();
    await expect(card.getByLabel('需求正文')).toHaveValue(
      '提交后继续输入的内容。',
    );
    await card.getByRole('button', { name: '保存', exact: true }).click();
    await expect(card.getByLabel('需求正文')).toHaveCount(0);
    await expect(card).toContainText('提交后继续输入的内容。');
  } finally {
    release();
    await remove(page, created.assetKey);
  }
});

test('does not overwrite a newer scanned document with a delayed status receipt', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '状态响应中的外部更新');
  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  let captured!: (revision: string) => void;
  const ready = new Promise<string>((resolve) => {
    captured = resolve;
  });
  try {
    await page.goto(created.path);
    const card = page.locator(`[data-requirement-key="${created.assetKey}"]`);
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await card.getByLabel('需求正文').fill('旧版本草稿。');
    const path = `/api/requirements/${encodeURIComponent(created.assetKey)}`;
    await page.route(
      `**${path}`,
      async (route) => {
        const response = await route.fetch();
        const { requirement } = await response.json();
        captured(requirement.revision);
        await delayed;
        await route.fulfill({ response });
      },
      { times: 1 },
    );
    await card.getByRole('button', { name: '已排期', exact: true }).click();
    const revision = await ready;
    const external = await page.request.put(path, {
      data: {
        revision,
        sections: [{ description: '其他窗口刚保存的正文。' }],
      },
    });
    expect(external.ok()).toBeTruthy();
    await page.getByRole('button', { name: '刷新扫描', exact: true }).click();
    await expect(card.getByRole('status')).toContainText('保留编辑前');
    release();
    await expect(
      card.getByRole('button', { name: '已上线', exact: true }),
    ).toBeEnabled();
    await card.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('草稿已保留');
    await expect(card.getByLabel('需求正文')).toHaveValue('旧版本草稿。');
    await card.getByRole('button', { name: '取消', exact: true }).click();
    await expect(card).toContainText('其他窗口刚保存的正文。');
  } finally {
    release();
    await remove(page, created.assetKey);
  }
});

test('keeps the reload warning until drafts are cancelled', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '重载草稿保护');
  try {
    await page.goto(created.path);
    const card = page.locator(`[data-requirement-key="${created.assetKey}"]`);
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await card.getByLabel('需求正文').fill('页面重载前提醒我。');
    const dialogPromise = page.waitForEvent('dialog');
    const navigation = page.reload({ timeout: 2_000 }).catch(() => undefined);
    const dialog = await dialogPromise;
    expect(dialog.type()).toBe('beforeunload');
    await dialog.accept();
    await navigation;
    await expect(
      page.getByRole('status', { name: '恢复的编辑草稿' }),
    ).toHaveCount(0);
    await expect(card.getByLabel('需求正文')).toHaveValue('页面重载前提醒我。');
    await card.getByRole('button', { name: '取消', exact: true }).click();
    await page.reload();
    await expect(card.getByLabel('需求正文')).toHaveCount(0);
  } finally {
    await remove(page, created.assetKey);
  }
});

test('retains recovered drafts when the requirement is missing from the index', async ({
  page,
}) => {
  const requirement = {
    assetKey: 'missing-project:missing-requirement',
    revision: 'old-revision',
    document: {
      id: 'missing-requirement',
      title: '暂时找不到的需求',
      status: 'pending',
      createdAt: '2026-11-30',
      updatedAtTimestamp: 1,
      sections: [{ description: '核心内容', images: [] }],
    },
  };
  await page.addInitScript((draftRequirement) => {
    sessionStorage.setItem(
      'pm-copilot:requirement-drafts:v1',
      JSON.stringify({
        drafts: {
          [draftRequirement.assetKey]: {
            topics: {
              0: {
                sessionId: 'recovered-session',
                content: '需求暂时不在索引里的用户草稿。',
                requirement: draftRequirement,
              },
            },
          },
        },
      }),
    );
  }, requirement);
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    const index = await response.json();
    await route.fulfill({
      response,
      json: { ...index, projects: [] },
    });
  });
  await page.goto('/');
  await expect(
    page.getByRole('status', { name: '恢复的编辑草稿' }),
  ).toHaveCount(0);
  const storedDrafts = await page.evaluate(() =>
    JSON.parse(
      sessionStorage.getItem('pm-copilot:requirement-drafts:v1') ?? '{}',
    ),
  );
  expect(storedDrafts.drafts[requirement.assetKey].topics['0'].content).toBe(
    '需求暂时不在索引里的用户草稿。',
  );
});

test('clears deleted requirement drafts only after a successful delete', async ({
  page,
}) => {
  await unlock(page);
  const created = await create(page, '删除草稿需求');
  let deleted = false;
  try {
    await page.goto(created.path);
    const card = page.locator(`[data-requirement-key="${created.assetKey}"]`);
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await card.getByLabel('需求正文').fill('需要保留的草稿');
    await card.getByRole('button', { name: / 删除需求$/ }).click();
    const dialog = page.getByRole('dialog', { name: '删除需求' });
    await expect(dialog).toContainText('未保存的草稿也会清除');
    await page.route('**/api/requirements/**', async (route) => {
      if (route.request().method() === 'DELETE') {
        await route.fulfill({ status: 500, body: '{}' });
      } else await route.continue();
    });
    await dialog.getByRole('button', { name: '删除需求', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByRole('button', { name: '取消' }).click();
    await expect(card.getByLabel('需求正文')).toHaveValue('需要保留的草稿');
    await page.unrouteAll();
    await card.getByRole('button', { name: / 删除需求$/ }).click();
    await dialog.getByRole('button', { name: '删除需求', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    deleted = true;
    expect(
      await page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      }),
    ).toBe(false);
  } finally {
    if (!deleted) await remove(page, created.assetKey);
  }
});

test('clears drafts in a deleted project after successful deletion', async ({
  page,
}) => {
  await unlock(page);
  const project = '删除草稿项目';
  expect(
    (
      await page.request.post('/api/projects', {
        data: { projectName: project },
      })
    ).ok(),
  ).toBeTruthy();
  const response = await page.request.post('/api/requirements', {
    data: { projectName: project, title: '项目草稿需求' },
  });
  const { created } = await response.json();
  let deleted = false;
  try {
    await page.goto(
      `/r/${encodeURIComponent(project)}/${encodeURIComponent(created.id)}`,
    );
    const card = page.locator(
      `[data-requirement-key="${project}:${created.id}"]`,
    );
    await card.getByRole('button', { name: / 编辑正文$/ }).click();
    await card.getByLabel('需求正文').fill('项目中的草稿');
    const treeProject = page
      .locator('.tree-project')
      .filter({ hasText: project });
    await treeProject.locator('.tree-project-more').click();
    await page.getByRole('menuitem', { name: '删除项目' }).click();
    const dialog = page.getByRole('dialog', { name: '删除项目' });
    await expect(dialog).toContainText('未保存的草稿也会清除');
    await dialog.getByRole('button', { name: '删除项目', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    deleted = true;
    expect(
      await page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      }),
    ).toBe(false);
  } finally {
    if (!deleted)
      await page.request.delete(`/api/projects/${encodeURIComponent(project)}`);
  }
});
