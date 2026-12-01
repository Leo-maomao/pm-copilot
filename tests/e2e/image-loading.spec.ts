import { expect, test } from '@playwright/test';

test('loads nearby figures only, reserves their space and reaches distant figures when needed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  const fixtureCount = 32;
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    const index = await response.json();
    const project = index.projects[0];
    const baseline = project.requirements[0];
    project.requirements = Array.from({ length: fixtureCount }, (_, i) => ({
      ...baseline,
      assetKey: `demo-project:lazy-figure-${i}`,
      document: {
        ...baseline.document,
        id: `lazy-figure-${i}`,
        title: `加载图示 ${i}`,
        sections: [
          {
            title: '',
            description: '图示下方的正文。',
            images: [
              {
                alt: `图示 ${i}`,
                path: `assets/image-${i}.svg`,
                width: 320,
                height: 240,
              },
            ],
          },
        ],
      },
    }));
    await route.fulfill({ response, json: index });
  });
  const requests: string[] = [];
  let releaseFirstImage: () => void = () => {};
  const firstImageGate = new Promise<void>((resolve) => {
    releaseFirstImage = resolve;
  });
  await page.route('**/api/assets/**', async (route) => {
    const path = new URL(route.request().url()).searchParams.get('path') ?? '';
    requests.push(path);
    if (path.endsWith('image-0.svg')) await firstImageGate;
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240"/></svg>',
    });
  });
  try {
    await page.goto('/');
    const firstImage = page
      .getByRole('button', { name: '查看图示：图示 0', exact: true })
      .locator('img');
    await expect(firstImage).toBeVisible();
    const readingPane = page.locator('.detail-pane');
    await expect.poll(() => requests.length).toBeGreaterThan(1);
    expect(requests.length).toBeLessThan(fixtureCount / 2);
    expect(requests).not.toContain('assets/image-31.svg');
    const before = await firstImage.boundingBox();
    if (!before) throw new Error('Figure did not reserve space.');
    expect(before.height / before.width).toBeCloseTo(240 / 320, 2);
    const nextCard = page.locator('.requirement-card').nth(1);
    const nextBefore = await nextCard.boundingBox();
    releaseFirstImage();
    await expect
      .poll(() =>
        firstImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBe(320);
    const nextAfter = await nextCard.boundingBox();
    expect(nextAfter?.y).toBe(nextBefore?.y);

    const farTitle = page
      .locator('.tree-item')
      .filter({ hasText: '加载图示 31' });
    await farTitle.click();
    const distantImage = page
      .getByRole('button', { name: '查看图示：图示 31', exact: true })
      .locator('img');
    await expect
      .poll(() =>
        distantImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBe(320);
    await expect(farTitle).toHaveAttribute('aria-current', 'true');
    await expect(
      readingPane.getByRole('heading', { name: '加载图示 31', exact: true }),
    ).toBeInViewport();
  } finally {
    releaseFirstImage();
  }
});
