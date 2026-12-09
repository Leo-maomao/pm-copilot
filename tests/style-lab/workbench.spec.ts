import { expect, type Locator, type Page, test } from '@playwright/test';

const variants = [
  { id: 'editorial', name: '文档纸面' },
  { id: 'console', name: '深林工作台' },
  { id: 'studio', name: '蓝图界面' },
] as const;

function editor(page: Page) {
  return page
    .getByRole('region', { name: '文档编辑区' })
    .locator('[contenteditable="true"]');
}

async function selectChoice(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function appendText(body: Locator, text: string) {
  await body.click();
  await body.press('ControlOrMeta+End');
  await body.press('Enter');
  await body.pressSequentially(text);
  await expect(body).toContainText(text);
}

async function initialScene(page: Page) {
  await expect(
    page.getByRole('complementary', { name: '项目资料' }),
  ).toBeVisible();
  await expect(editor(page)).toContainText('订单结算体验优化');
  await expect(page.getByRole('region', { name: '会话区' })).toBeVisible();
  await expect(page.getByRole('region', { name: '原型预览区' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^保\s*存$/ })).toBeDisabled();
}

for (const variant of variants) {
  test(`${variant.name} 保留编辑与完整工作台交互`, async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`/?style=${variant.id}`);
    await initialScene(page);
    await page.screenshot({
      path: testInfo.outputPath(`${variant.id}-initial.png`),
    });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);

    const body = editor(page);
    await appendText(body, '风格回归未保存草稿');
    await expect(page.getByText('待保存', { exact: true })).toBeVisible();
    await page
      .getByRole('button', { name: '结算流程用户访谈', exact: true })
      .click();
    await expect(editor(page)).toContainText('共同反馈');
    await page
      .getByRole('button', { name: '订单结算体验优化', exact: true })
      .click();
    await expect(editor(page)).toContainText('风格回归未保存草稿');
    await page.getByRole('button', { name: /^取\s*消$/ }).click();
    await expect(editor(page)).not.toContainText('风格回归未保存草稿');

    await appendText(editor(page), '风格回归已保存内容');
    await page.getByRole('button', { name: /^保\s*存$/ }).click();
    await expect(
      page.getByText('已保存至内存，刷新页面恢复初始内容。', { exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: '优惠选择规则', exact: true })
      .click();
    await page
      .getByRole('button', { name: '订单结算体验优化', exact: true })
      .click();
    await expect(editor(page)).toContainText('风格回归已保存内容');
    await expect(
      page.getByRole('button', { name: /^保\s*存$/ }),
    ).toBeDisabled();

    const expectProgress = async (value: string) => {
      await expect(
        page.getByRole('combobox', { name: '文档进展', exact: true }),
      ).toHaveValue(value);
    };
    await selectChoice(page, '文档进展', '已确认');
    await expectProgress('已确认');
    await expect(page.getByText('待保存', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^保\s*存$/ })).toBeEnabled();
    await page.getByRole('button', { name: /^取\s*消$/ }).click();
    await expectProgress('评审中');
    await expect(
      page.getByRole('button', { name: /^保\s*存$/ }),
    ).toBeDisabled();
    await selectChoice(page, '文档进展', '已确认');
    await page.getByRole('button', { name: /^保\s*存$/ }).click();
    await expect(
      page.getByRole('button', { name: /^保\s*存$/ }),
    ).toBeDisabled();
    await page
      .getByRole('button', { name: '结算流程用户访谈', exact: true })
      .click();
    await expectProgress('评审中');
    await page
      .getByRole('button', { name: '订单结算体验优化', exact: true })
      .click();
    await expectProgress('已确认');
    await expect(
      page.getByRole('button', { name: /^保\s*存$/ }),
    ).toBeDisabled();

    await page.getByRole('button', { name: '文档操作', exact: true }).click();
    await expect(
      page.getByRole('menuitem', { name: '恢复本文内容', exact: true }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('menuitem', { name: '恢复本文内容', exact: true }),
    ).not.toBeVisible();
    const settings = page
      .getByRole('button', { name: '连接设置', exact: true })
      .last();
    await settings.click();
    await expect(
      page.getByRole('dialog', { name: '连接设置', exact: true }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('dialog', { name: '连接设置', exact: true }),
    ).not.toBeVisible();
    await expect(settings).toBeFocused();

    await page
      .getByLabel('会话输入', { exact: true })
      .fill('请补充优惠失效后的处理。');
    await page
      .getByRole('button', { name: '发送模拟消息', exact: true })
      .click();
    await expect(page.getByRole('region', { name: '会话区' })).toContainText(
      '请补充优惠失效后的处理。',
    );
    await expect(page.getByRole('region', { name: '会话区' })).toContainText(
      '优惠失效时保留收货地址与订单备注，在优惠位置说明原因，并提供重新选择入口。',
    );
    await expect(page.getByRole('region', { name: '会话区' })).toContainText(
      '真实 AI 尚未接入',
    );
    await expect(page.getByLabel('会话输入', { exact: true })).toHaveValue('');

    const prototype = page.getByRole('region', { name: '原型预览区' });
    await prototype
      .getByRole('textbox', { name: '订单备注' })
      .fill('请保留备注');
    await selectChoice(page, '原型状态', '优惠失效');
    await expect(prototype).toContainText(
      '优惠券已失效，请重新选择。已填写的信息为你保留。',
    );
    await expect(
      prototype.getByRole('textbox', { name: '订单备注' }),
    ).toHaveValue('请保留备注');
    await prototype
      .getByRole('button', { name: '重新选择', exact: true })
      .click();
    await expect(prototype).toContainText('已为你选择当前最优优惠');
    await selectChoice(page, '原型状态', '价格变化');
    await expect(prototype).toContainText(
      '收货地址发生变化，运费已更新，请确认。',
    );
    await prototype
      .getByRole('button', { name: '提交订单', exact: true })
      .click();
    await expect(prototype).toContainText('演示订单已提交，未创建真实订单。');
    await expect(
      prototype.getByRole('button', { name: '已模拟提交', exact: true }),
    ).toBeDisabled();

    const sidebar = page.getByRole('complementary', { name: '项目资料' });
    const before = await sidebar.boundingBox();
    expect(before).not.toBeNull();
    const separators = await page.getByRole('separator').all();
    let dragged = false;
    for (const separator of separators) {
      const box = await separator.boundingBox();
      if (
        !box ||
        !before ||
        box.height < 100 ||
        Math.abs(box.x - before.x - before.width) > 20
      )
        continue;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 60, y, { steps: 12 });
      await page.mouse.up();
      dragged = true;
      break;
    }
    expect(dragged).toBe(true);
    await expect
      .poll(async () => {
        const after = await sidebar.boundingBox();
        return after && before ? after.width - before.width : 0;
      })
      .toBeGreaterThan(20);

    const editorNode = await editor(page).elementHandle();
    expect(editorNode).not.toBeNull();
    const scrollContainer = await editor(page).evaluateHandle((element) => {
      let parent: HTMLElement | null = element;
      while (parent) {
        if (
          ['auto', 'scroll'].includes(getComputedStyle(parent).overflowY) &&
          parent.scrollHeight > parent.clientHeight
        ) {
          parent.scrollTop = 120;
          return parent;
        }
        parent = parent.parentElement;
      }
      throw new Error('Missing scrollable editor container');
    });
    const scrollTop = await scrollContainer.evaluate(
      (element) => element.scrollTop,
    );
    expect(scrollTop).toBeGreaterThan(0);

    await page.getByRole('button', { name: '折叠资料', exact: true }).click();
    await expect(sidebar).not.toBeVisible();
    await page.getByRole('button', { name: '展开资料', exact: true }).click();
    await expect(sidebar).toBeVisible();
    await expect(
      prototype.getByRole('textbox', { name: '订单备注' }),
    ).toHaveValue('请保留备注');
    expect(
      await editor(page).evaluate(
        (element, previous) => element === previous,
        editorNode,
      ),
    ).toBe(true);
    await expect
      .poll(() => scrollContainer.evaluate((element) => element.scrollTop))
      .toBe(scrollTop);
    await page.getByRole('button', { name: '折叠原型', exact: true }).click();
    await expect(prototype).not.toBeVisible();
    await page.getByRole('button', { name: '展开原型', exact: true }).click();
    await expect(prototype).toBeVisible();
    await expect(
      prototype.getByRole('textbox', { name: '订单备注' }),
    ).toHaveValue('请保留备注');
    expect(
      await editor(page).evaluate(
        (element, previous) => element === previous,
        editorNode,
      ),
    ).toBe(true);
    await expect
      .poll(() => scrollContainer.evaluate((element) => element.scrollTop))
      .toBe(scrollTop);
    await expect(editor(page)).toContainText('风格回归已保存内容');

    await page
      .getByRole('button', { name: '恢复初始状态', exact: true })
      .click();
    await initialScene(page);
    await expect(editor(page)).not.toContainText('风格回归已保存内容');
    await expect(
      page.getByRole('region', { name: '会话区' }),
    ).not.toContainText('请补充优惠失效后的处理。');
    await expect(prototype).toContainText('已为你选择当前最优优惠');
    await expect(
      prototype.getByRole('textbox', { name: '订单备注' }),
    ).toHaveValue('');
    expect(errors).toEqual([]);
  });

  test(`${variant.name} 风格往返保持样式隔离`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`/?style=${variant.id}`);
    await initialScene(page);
    const readStyles = () =>
      page
        .locator(
          '.workbench-header, .document-meta, .composer textarea, .document-panel [contenteditable="true"]',
        )
        .evaluateAll((elements) =>
          elements.map((element) => {
            const style = getComputedStyle(element);
            return {
              fontFamily: style.fontFamily,
              fontSize: style.fontSize,
              lineHeight: style.lineHeight,
              color: style.color,
              backgroundColor: style.backgroundColor,
              borderRadius: style.borderRadius,
            };
          }),
        );
    const original = await readStyles();
    for (const next of variants.filter((item) => item.id !== variant.id)) {
      await page
        .getByRole('navigation', { name: 'UI 方案' })
        .getByRole('button', { name: new RegExp(`^${next.name}`) })
        .click();
      await expect(page.locator(`.variant-${next.id}`)).toBeVisible();
      await initialScene(page);
      await expect(page).toHaveURL(new RegExp(`style=${next.id}`));
    }
    await page
      .getByRole('navigation', { name: 'UI 方案' })
      .getByRole('button', { name: new RegExp(`^${variant.name}`) })
      .click();
    await expect(page.locator(`.variant-${variant.id}`)).toBeVisible();
    await initialScene(page);
    await expect.poll(readStyles).toEqual(original);
    expect(errors).toEqual([]);
  });
}

test('三种 UI 方案共享工作区结构并呈现不同视觉系统', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const presentations = new Map<
    (typeof variants)[number]['id'],
    {
      panels: Record<
        'document' | 'conversation' | 'prototype',
        { x: number; y: number; width: number; height: number }
      >;
      background: string;
      accent: string;
      headingFont: string;
    }
  >();

  for (const variant of variants) {
    await page.goto(`/?style=${variant.id}`);
    await initialScene(page);
    await expect(
      page.getByRole('navigation', { name: 'UI 方案' }),
    ).toContainText(variant.name);

    const presentation = await page.evaluate(() => {
      const bounds = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`Missing panel: ${selector}`);
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      };
      const root = document.querySelector('.workbench');
      const heading = document.querySelector('.document-panel .tiptap h1');
      if (!root || !heading) throw new Error('Missing style measurement');
      const styles = getComputedStyle(root);
      return {
        panels: {
          document: bounds('.document-panel'),
          conversation: bounds('.conversation-panel'),
          prototype: bounds('.prototype-panel'),
        },
        background: styles.backgroundColor,
        accent: styles.getPropertyValue('--accent').trim(),
        headingFont: getComputedStyle(heading).fontFamily,
      };
    });
    presentations.set(variant.id, presentation);
  }

  const editorial = presentations.get('editorial');
  const console = presentations.get('console');
  const studio = presentations.get('studio');
  expect(editorial).toBeDefined();
  expect(console).toBeDefined();
  expect(studio).toBeDefined();
  if (!editorial || !console || !studio)
    throw new Error('Missing UI presentation');

  for (const variant of [console, studio]) {
    for (const panel of ['document', 'conversation', 'prototype'] as const) {
      expect(variant.panels[panel].x).toBeCloseTo(editorial.panels[panel].x, 0);
      expect(variant.panels[panel].y).toBeCloseTo(editorial.panels[panel].y, 0);
      expect(variant.panels[panel].width).toBeCloseTo(
        editorial.panels[panel].width,
        0,
      );
      expect(variant.panels[panel].height).toBeCloseTo(
        editorial.panels[panel].height,
        0,
      );
    }
  }
  expect(
    new Set([editorial.background, console.background, studio.background]).size,
  ).toBe(3);
  expect(new Set([editorial.accent, console.accent, studio.accent]).size).toBe(
    3,
  );
  expect(editorial.headingFont).not.toBe(console.headingFont);
  expect(errors).toEqual([]);
});
