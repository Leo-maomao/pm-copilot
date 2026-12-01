import { expect, test } from '@playwright/test';

test('marks literal search matches while keeping their original text and truncation', async ({
  page,
}) => {
  const phrase = '边界 QA (v2.1)+ [回归]';
  const projectName = `项目—${phrase}—${'较长的项目路径'.repeat(30)}`;
  const title = `İ ${phrase} 验证要求`;
  const tag = '<em data-preview="plain">';
  await page.route('**/api/index', async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    const original = payload.projects[0].requirements[0];
    const requirement = (id: string, title: string, description: string) => ({
      ...original,
      assetKey: `search-highlight:${id}`,
      revision: id,
      document: {
        ...original.document,
        id,
        title,
        sections: [{ title: '', description, images: [] }],
      },
    });
    payload.projects.push({
      projectName,
      requirements: [
        requirement('matched-title', title, '这是正文。'),
        requirement(
          'matched-body',
          '只有正文包含短语',
          `${'背景说明'.repeat(22)}${phrase}：示例 ${tag}原样展示</em>。${'后续约束'.repeat(22)}`,
        ),
        requirement('matched-project', '只有项目名包含短语', '这是正文。'),
      ],
    });
    await route.fulfill({ response, json: payload });
  });

  await page.goto('/');
  const search = page.getByRole('combobox', { name: '搜索需求' });
  await search.fill(` ${phrase.toLowerCase()} `);
  const results = page.getByRole('option');
  await expect(results.locator('.search-result-title')).toHaveText([
    title,
    '只有正文包含短语',
    '只有项目名包含短语',
  ]);
  await expect(results.first().locator('.search-result-title mark')).toHaveText(
    phrase,
  );
  const snippet = results.nth(1).locator('.search-result-context');
  await expect(snippet).toHaveText(/^….*…$/u);
  await expect(snippet.locator('mark')).toHaveText(phrase);
  const project = results.last().locator('.search-result-project');
  await expect(project).toHaveText(projectName);
  await expect(project.locator('mark')).toHaveText(phrase);
  await expect(project).toHaveCSS('text-overflow', 'ellipsis');
  expect(
    await project.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);

  await search.fill(tag);
  await expect(results).toHaveCount(1);
  await expect(results.locator('.search-result-context mark')).toHaveText(tag);
  await expect(results.locator('em')).toHaveCount(0);
});
