import { expect, test } from '@playwright/test';

test('shows loading before the index arrives and supports filter keyboard navigation', async ({
  page,
}) => {
  let releaseIndex: () => void = () => {};
  const indexGate = new Promise<void>((resolve) => {
    releaseIndex = resolve;
  });
  await page.route('**/api/index', async (route) => {
    await indexGate;
    await route.continue();
  });
  await page.goto('/');
  await expect(page.getByText('正在加载需求…')).toBeVisible();
  await expect(page.getByText('未找到需求')).toHaveCount(0);
  releaseIndex();
  await expect(page.locator('.requirement-card').first()).toBeVisible();

  const filter = page.getByRole('button', { name: '筛选状态' });
  await filter.click();
  const menu = page.getByRole('menu', { name: '按状态筛选需求' });
  await expect(
    menu.getByRole('menuitemradio', { checked: true }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitemradio').nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(filter).toBeFocused();
  await filter.click();
  await page.locator('.navigator-heading').click();
  await expect(menu).toHaveCount(0);
});

test('keeps a failed image visible and allows retry', async ({ page }) => {
  await page.route(/\/api\/(index|refresh)$/, async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    payload.projects[0].requirements[0].document.sections[0].images = [
      { alt: '测试图示', path: 'test.png' },
    ];
    await route.fulfill({ response, json: payload });
  });
  let failuresRemaining = 2;
  const imageRequests: string[] = [];
  await page.route('**/api/assets/**', async (route) => {
    imageRequests.push(route.request().url());
    if (failuresRemaining > 0) {
      failuresRemaining -= 1;
      await route.abort();
    } else {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          'base64',
        ),
      });
    }
  });
  await page.goto('/');
  const failure = page.locator('.requirement-image-error').first();
  await expect(failure).toBeVisible();
  await failure.getByRole('button', { name: '重试' }).click();
  await expect(failure).toBeVisible();
  await page.getByRole('button', { name: '刷新扫描' }).click();
  await expect(failure).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: '查看图示：测试图示' }),
  ).toBeVisible();
  const firstRefreshUrl = imageRequests.at(-1);
  await page.getByRole('button', { name: '刷新扫描' }).click();
  await expect.poll(() => imageRequests.at(-1)).not.toBe(firstRefreshUrl);
});

test('searches requirements by project name and status', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.requirement-card').first()).toBeVisible();
  const search = page.getByLabel('搜索需求', { exact: true });
  await search.fill('demo-project');
  await expect(page.getByRole('option').first()).toBeVisible();
  await expect(page.getByRole('option').first()).toContainText('演示需求');
  await search.fill('需求中');
  await expect(page.getByRole('option').first()).toContainText('演示需求');
  await search.fill('已上线');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(page.getByText('未找到需求')).toBeVisible();
});

test('keeps search selection on the listbox option', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.requirement-card').first()).toBeVisible();
  const search = page.getByLabel('搜索需求', { exact: true });
  await search.fill('演示需求');
  const option = page.getByRole('option').first();
  await expect(option).toHaveJSProperty('tagName', 'BUTTON');
  await expect(option.locator('button')).toHaveCount(0);
  await search.press('ArrowDown');
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute(
    'aria-activedescendant',
    'requirement-search-result-0',
  );
  await search.press('Enter');
  await expect(search).toHaveValue('');
  await expect(page.getByRole('listbox', { name: '搜索结果' })).toHaveCount(0);
});

test('ignores a stale failed index request after a newer refresh succeeds', async ({
  page,
}) => {
  let failInitialIndex: () => void = () => {};
  const initialIndexGate = new Promise<void>((resolve) => {
    failInitialIndex = resolve;
  });
  let initialIndexStarted: () => void = () => {};
  const initialIndexRequest = new Promise<void>((resolve) => {
    initialIndexStarted = resolve;
  });
  let shouldHoldInitialIndex = true;
  await page.route('**/api/index', async (route) => {
    if (!shouldHoldInitialIndex) {
      await route.continue();
      return;
    }
    shouldHoldInitialIndex = false;
    initialIndexStarted();
    await initialIndexGate;
    await route.fulfill({ status: 503, body: 'stale index failure' });
  });
  await page.route('**/api/edit-session', async (route) => {
    await route.fulfill({ status: 204 });
  });

  await page.goto('/');
  await initialIndexRequest;
  await page.locator('.navigator-heading').click();
  await page.getByLabel('编辑口令').fill('9527');
  await expect(page.getByRole('dialog', { name: '进入编辑状态' })).toHaveCount(
    0,
  );
  const refresh = page.getByRole('button', { name: '刷新扫描', exact: true });
  await expect(page.locator('.requirement-card').first()).toBeVisible();
  await expect(refresh).toBeEnabled();
  failInitialIndex();
  await expect(page.getByText('无法读取本机需求索引。')).toHaveCount(0);
  await expect(refresh).toBeEnabled();
});
