import { expect, type Page, test } from '@playwright/test';

async function unlockEditing(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.navigator-heading').click();
  await page.getByLabel('编辑口令', { exact: true }).fill('9527');
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
}

async function createRequirement(
  page: Page,
  title: string,
): Promise<Readonly<{ id: string; path: string }>> {
  const response = await page.request.post('/api/requirements', {
    data: { projectName: 'demo-project', title },
  });
  expect(response.status()).toBe(201);
  const { created: record } = await response.json();
  return {
    id: record.id,
    path: `/r/${encodeURIComponent(record.projectName)}/${encodeURIComponent(record.id)}`,
  };
}

async function removeRequirements(
  page: Page,
  created: readonly Readonly<{ id: string }>[],
): Promise<void> {
  for (const item of created) {
    const removed = await page.request.delete(
      `/api/requirements/${encodeURIComponent(`demo-project:${item.id}`)}`,
    );
    expect(removed.ok()).toBeTruthy();
  }
}

async function expectSelected(page: Page, title: string): Promise<void> {
  await expect(
    page.locator('.tree-item[aria-current="true"] .tree-item-title'),
  ).toHaveText(title);
}

test('opens the requirement a link points at', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await unlockEditing(page);
  // The linked requirement sits in the middle of a list longer than the pane,
  // so reaching it means the pane scrolled rather than started there.
  const below: Awaited<ReturnType<typeof createRequirement>>[] = [];
  for (let index = 0; index < 4; index += 1) {
    below.push(await createRequirement(page, `链接用例 下方 ${index}`));
  }
  const target = await createRequirement(page, '链接用例 目标');
  const above: Awaited<ReturnType<typeof createRequirement>>[] = [];
  for (let index = 0; index < 4; index += 1) {
    above.push(await createRequirement(page, `链接用例 上方 ${index}`));
  }

  try {
    await page.goto(target.path);

    const card = page
      .locator('.requirement-card')
      .filter({ hasText: '链接用例 目标' });
    await expect(card).toBeVisible();
    // The linked card is the one the pane opens on, not merely present.
    const paneBox = await page.locator('.detail-pane').boundingBox();
    const cardBox = await card.boundingBox();
    expect((cardBox?.y ?? 0) - (paneBox?.y ?? 0)).toBeLessThan(60);
    await expectSelected(page, '链接用例 目标');

    // The address bar keeps the link, so it can be copied from the browser.
    expect(new URL(page.url()).pathname).toBe(target.path);

    // The copy button writes the same link, on an address others can open.
    await card.getByRole('button', { name: '链接用例 目标 复制链接' }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toMatch(/^https?:\/\//u);
    const shareUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(new URL(shareUrl).pathname).toBe(target.path);

    // Browsing on keeps the address bar truthful.
    await page
      .locator('.tree-item')
      .filter({ hasText: '链接用例 上方 0' })
      .click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(above[0]?.path);
  } finally {
    await removeRequirements(page, [target, ...below, ...above]);
  }
});

test('keeps a linked requirement selected when the list cannot scroll', async ({
  page,
}) => {
  await unlockEditing(page);
  const target = await createRequirement(page, '链接用例 短列表');

  try {
    // A handful of short cards leave nothing to scroll, so the linked card can
    // never become the topmost one and the link has to select it itself.
    await page.goto(target.path);

    await expectSelected(page, '链接用例 短列表');
    expect(new URL(page.url()).pathname).toBe(target.path);
  } finally {
    await removeRequirements(page, [target]);
  }
});

test('reports a link whose requirement is gone', async ({ page }) => {
  await page.goto('/r/demo-project/deleted-requirement');

  await expect(page.getByRole('alert')).toContainText(
    '链接中的需求不存在，可能已被重命名或删除。',
  );
  await expect(page.locator('.requirement-card').first()).toBeVisible();
});

test('opens a shared target through a persisted conflicting filter', async ({
  page,
}) => {
  await page.addInitScript(() => {
    sessionStorage.setItem(
      'pm-copilot:view',
      JSON.stringify({ statusFilter: 'scheduled' }),
    );
  });
  await page.goto('/r/demo-project/demo-requirement');
  await expect(
    page.getByRole('button', { name: '筛选状态', exact: true }),
  ).toContainText('全部');
  await expectSelected(page, '演示需求');
  await expect(
    page.locator('[data-requirement-key="demo-project:demo-requirement"]'),
  ).toContainText('测试正文。');
});

test('opens a directory target hidden by the status filter', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '筛选状态', exact: true }).click();
  await page.getByRole('menuitemradio', { name: '已排期' }).click();
  await expect(page.locator('.requirement-card')).toHaveCount(0);
  await page
    .getByRole('navigation', { name: '需求目录' })
    .getByRole('link', { name: '演示需求' })
    .press('Enter');
  await expect(
    page.getByRole('button', { name: '筛选状态', exact: true }),
  ).toHaveText('全部');
  await expect(page.locator('.requirement-card')).toContainText('演示需求');
  await expectSelected(page, '演示需求');
  await expect
    .poll(() => new URL(page.url()).pathname)
    .toBe('/r/demo-project/demo-requirement');
});

test('directory links preserve native new-tab and context-menu actions', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.addEventListener('contextmenu', (event) => {
      if (
        event.target instanceof Element &&
        event.target.closest('.tree-item')
      ) {
        document.documentElement.dataset.linkContextMenu =
          event.defaultPrevented ? 'prevented' : 'native';
      }
    });
  });
  await page.goto('/');
  const filter = page.getByRole('button', { name: '筛选状态', exact: true });
  await filter.click();
  await page.getByRole('menuitemradio', { name: '已排期' }).click();
  const entry = page
    .getByRole('navigation', { name: '需求目录' })
    .getByRole('link', { name: '演示需求' });
  const path = '/r/demo-project/demo-requirement';
  await expect(entry).toHaveAttribute('href', path);

  for (const clickOptions of [
    { modifiers: ['ControlOrMeta'] },
    { button: 'middle' },
  ] satisfies NonNullable<Parameters<typeof entry.click>[0]>[]) {
    const [opened] = await Promise.all([
      page.context().waitForEvent('page'),
      entry.click(clickOptions),
    ]);
    await expect(opened).toHaveURL(new URL(path, page.url()).href);
    await expectSelected(opened, '演示需求');
    await opened.close();
    await expect(filter).toHaveText('已排期');
    await expect(page.locator('.requirement-card')).toHaveCount(0);
  }

  await entry.click({ button: 'right' });
  await expect(page.locator('html')).toHaveAttribute(
    'data-link-context-menu',
    'native',
  );
  await expect(filter).toHaveText('已排期');
});

test('resolves a shared target after the initial index request fails', async ({
  page,
}) => {
  await page.route(
    '**/api/index',
    async (route) => {
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.goto('/r/demo-project/demo-requirement');
  await expect(page.getByRole('alert')).toContainText('无法读取本机需求索引');
  await page.getByRole('button', { name: '刷新扫描', exact: true }).click();
  await expectSelected(page, '演示需求');
  expect(new URL(page.url()).pathname).toBe('/r/demo-project/demo-requirement');
});

test('opens an unresolved shared target after a browser reload', async ({
  page,
}) => {
  await page.addInitScript(() => {
    sessionStorage.setItem(
      'pm-copilot:view',
      JSON.stringify({ statusFilter: 'scheduled' }),
    );
  });
  await page.route('**/api/index', (route) => route.abort('failed'), {
    times: 1,
  });
  await page.goto('/r/demo-project/demo-requirement');
  await expect(page.getByRole('alert')).toContainText('无法读取本机需求索引');
  await page.reload();
  await expect(
    page.getByRole('button', { name: '筛选状态', exact: true }),
  ).toContainText('全部');
  await expectSelected(page, '演示需求');
  expect(new URL(page.url()).pathname).toBe('/r/demo-project/demo-requirement');
});
