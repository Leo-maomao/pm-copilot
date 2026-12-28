#!/usr/bin/env node
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const target = process.argv[2];
if (!target) {
  console.error('用法: node validate-requirement-handoff.mjs <交接目录>');
  process.exit(2);
}

const root = resolve(target);
const errors = [];
const warnings = [];
const safeId = /^[a-z0-9][a-z0-9_-]{0,95}$/;
const safeAsset = /^[a-z0-9][a-z0-9_-]{0,124}\.(?:png|jpg|jpeg|webp|gif)$/;
const imageExt = /\.(?:png|jpg|jpeg|webp|gif)$/i;
const stateSeparator = /^(.+?)\s+\/\s+(.+?)$/;
const bannedThemes = new Set(['前端', '后台']);

function validRoute(value) {
  if (typeof value !== 'string' || !value || value.length > 500) return false;
  if (!/^[/#]/.test(value) || value.startsWith('//')) return false;
  return ![...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127 || character === '\\';
  });
}

function parsePrototypePlaceholder(href, line) {
  if (href.startsWith('/api/projects/')) {
    errors.push(
      `第 ${line} 行: 不要在业务仓库写工作台 API 地址，改写成 \`prototype:surface=<端ID>&route=<内部路径>\``,
    );
  } else if (!href.startsWith('prototype:')) {
    errors.push(
      `第 ${line} 行: 原型链接必须写成 \`prototype:surface=<端ID>&route=<内部路径>\``,
    );
  } else {
    const params = new URLSearchParams(
      href.slice('prototype:'.length).replace(/^\?/, ''),
    );
    const surface = params.get('surface');
    const route = params.get('route');
    if (surface !== null && !safeId.test(surface))
      errors.push(
        `第 ${line} 行: prototype 链接的 surface 不合法；使用项目默认原型时可省略 surface`,
      );
    if (!validRoute(route))
      errors.push(
        `第 ${line} 行: prototype 链接缺少合法 route（以 / 或 # 开头，不能是协议相对地址）`,
      );
    for (const key of params.keys()) {
      if (key !== 'surface' && key !== 'route')
        warnings.push(
          `第 ${line} 行: prototype 链接中的 \`${key}\` 参数不会被导入转换`,
        );
    }
    if (
      (surface === null || safeId.test(surface)) &&
      route &&
      validRoute(route)
    )
      return { ...(surface ? { surface } : {}), route };
  }
  return undefined;
}

function parseHeadings(lines) {
  const headings = [];
  let fence;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (opening) {
      if (!fence) {
        fence = { character: opening[1][0], length: opening[1].length };
      } else if (
        opening[1][0] === fence.character &&
        opening[1].length >= fence.length
      ) {
        fence = undefined;
      }
      continue;
    }
    if (fence) continue;
    const heading = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
    if (heading)
      headings.push({
        level: heading[1].length,
        text: heading[2],
        line: index + 1,
      });
  }
  return headings;
}

function codeMask(lines) {
  const masked = new Set();
  let fence;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (opening) {
      masked.add(index);
      if (!fence) {
        fence = { character: opening[1][0], length: opening[1].length };
      } else if (
        opening[1][0] === fence.character &&
        opening[1].length >= fence.length
      ) {
        fence = undefined;
      }
      continue;
    }
    if (fence) masked.add(index);
  }
  return masked;
}

const handoffPath = join(root, 'handoff.json');
const requirementPath = join(root, 'requirement.md');
let handoff;
try {
  handoff = JSON.parse(await readFile(handoffPath, 'utf8'));
} catch {
  errors.push('缺少可解析的 handoff.json');
}

if (handoff) {
  if (typeof handoff !== 'object' || Array.isArray(handoff)) {
    errors.push('handoff.json 必须是对象');
  } else {
    if (!safeId.test(handoff.id ?? ''))
      errors.push('handoff.json: id 必须是 1–96 位小写字母、数字、- 或 _');
    for (const [key, max] of [
      ['category', 80],
      ['status', 80],
      ['priority', 50],
    ]) {
      if (
        typeof handoff[key] !== 'string' ||
        !handoff[key].trim() ||
        handoff[key].length > max
      )
        errors.push(`handoff.json: ${key} 必须是不超过 ${max} 字的非空文本`);
    }
    if (handoff.prototypeRoute !== undefined) {
      const route = handoff.prototypeRoute;
      if (!route || typeof route !== 'object' || Array.isArray(route)) {
        errors.push('handoff.json: prototypeRoute 必须是对象');
      } else {
        for (const key of Object.keys(route)) {
          if (!['surfaceId', 'pageId', 'state', 'route'].includes(key))
            errors.push(`handoff.json: prototypeRoute 含未知字段 ${key}`);
        }
        if (route.surfaceId !== undefined && !safeId.test(route.surfaceId))
          errors.push('handoff.json: prototypeRoute.surfaceId 无效');
        if (route.pageId !== undefined && !safeId.test(route.pageId))
          errors.push('handoff.json: prototypeRoute.pageId 无效');
        if (
          route.state !== undefined &&
          (typeof route.state !== 'string' ||
            !route.state.trim() ||
            route.state.length > 80)
        )
          errors.push('handoff.json: prototypeRoute.state 无效');
        if (route.route !== undefined && !validRoute(route.route))
          errors.push('handoff.json: prototypeRoute.route 无效');
      }
    }
  }
}

let markdown = '';
try {
  markdown = await readFile(requirementPath, 'utf8');
} catch {
  errors.push('缺少 requirement.md');
}

let title = '';
let themeCount = 0;
let stateCount = 0;
let prototypeCount = 0;
let imageCount = 0;
const prototypeRefs = [];

if (markdown) {
  if (Buffer.byteLength(markdown) > 300_000)
    errors.push('requirement.md 超过 300 KB，工作台正文可能无法保存');
  const lines = markdown.split(/\r?\n/);
  const nonEmpty = lines
    .map((line, index) => ({ line, index: index + 1 }))
    .filter(({ line }) => line.trim());
  const first = nonEmpty[0];
  if (!first || !/^#\s+/.test(first.line)) {
    errors.push('requirement.md 第一段必须是唯一的 `# 需求标题`');
  } else {
    title = first.line.replace(/^#\s+/, '').trim();
  }
  const masked = codeMask(lines);
  const headings = parseHeadings(lines);
  const h1 = headings.filter((heading) => heading.level === 1);
  if (h1.length > 1) errors.push('正文只能有一个一级标题');
  if (first && h1[0] && h1[0].line !== first.index)
    errors.push('一级标题必须是正文的第一行（不能放在其他内容之后）');

  let section;
  let state;
  let themeIndex = 0;
  const states = [];
  for (const heading of headings) {
    if (heading.level === 1) continue;
    if (heading.level === 2) {
      if (/\s+\/\s+/.test(heading.text))
        errors.push(
          `第 ${heading.line} 行: 二级标题不要使用「A / B」状态写法，那是三级标题的格式`,
        );
      if (/全局规范$/.test(heading.text) && themeIndex > 0)
        errors.push(`第 ${heading.line} 行: 全局规范必须放在第一个二级主题`);
      if (bannedThemes.has(heading.text) || /端$/.test(heading.text)) {
        warnings.push(
          `第 ${heading.line} 行: 一级标题建议按动作或功能域命名，不要只写「${heading.text}」`,
        );
      }
      section = { title: heading.text, global: /全局规范$/.test(heading.text) };
      themeIndex += 1;
      themeCount += 1;
      state = undefined;
    } else if (heading.level === 3) {
      if (!section) {
        errors.push(`第 ${heading.line} 行: 三级标题必须属于某个二级主题`);
      } else if (section.global) {
        if (/\s+\/\s+/.test(heading.text))
          errors.push(
            `第 ${heading.line} 行: 全局规范下的三级标题应为规则主题，不要使用「界面对象 / 状态」`,
          );
      } else {
        const match = stateSeparator.exec(heading.text);
        if (!match) {
          errors.push(
            `第 ${heading.line} 行: 状态标题必须写成「界面对象 / 具体状态」，斜线两侧各留空格`,
          );
        } else {
          if (/^(工作流画布|生成任务|下架操作)$/.test(match[1].trim()))
            warnings.push(
              `第 ${heading.line} 行: 「${match[1].trim()}」范围偏大，建议换成页面上真实可定位的界面对象`,
            );
          stateCount += 1;
          state = { heading, line: heading.line, title: heading.text };
          states.push(state);
        }
      }
    } else if (heading.level === 4) {
      if (!section)
        errors.push(
          `第 ${heading.line} 行: 四级标题必须属于某个二级主题或三级状态`,
        );
    } else {
      errors.push(
        `第 ${heading.line} 行: 正文只使用 #、##、###、####，避免更深层标题`,
      );
    }
  }

  for (const current of states) {
    const after = lines.slice(current.line);
    const next = after.findIndex((line) => line.trim());
    if (next < 0) {
      warnings.push(`第 ${current.line} 行: 状态「${current.title}」没有内容`);
      continue;
    }
    const firstLine = after[next].trim();
    const isImage = /^!\[[^\]]*\]\(([^)]+)\)$/.test(firstLine);
    const isPrototype = /^\[原型\]\(([^)]+)\)$/.test(firstLine);
    if (!isImage && !isPrototype) {
      warnings.push(
        `第 ${current.line} 行: 状态「${current.title}」标题后的第一段不是原型或图片，白板会先显示文字；没有原型时忽略此提示`,
      );
    }
  }

  for (let index = 0; index < lines.length; index += 1) {
    if (masked.has(index)) continue;
    const lineNumber = index + 1;
    const line = lines[index] ?? '';
    if (/^\s*\[[^\]]+\]:\s*\S/.test(line))
      errors.push(
        `第 ${lineNumber} 行: 避免引用式链接定义，工作台编辑器需要保留原样时会只读`,
      );
    if (
      /<\/?(?:div|span|p|br|img|a|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6]|strong|em|section|article|header|footer|script|style|iframe|details|summary|input|button|form)\b[^>]*>/i.test(
        line,
      )
    )
      errors.push(
        `第 ${lineNumber} 行: 正文不要写原始 HTML，否则工作台正文会进入只读保护`,
      );

    for (const match of line.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
      imageCount += 1;
      const href = match[1].trim();
      if (!href.startsWith('assets/')) {
        errors.push(
          `第 ${lineNumber} 行: 图片必须放在本目录 assets/ 并使用相对路径`,
        );
        continue;
      }
      const filename = href.slice('assets/'.length);
      if (
        !filename ||
        filename.includes('..') ||
        filename.includes('\\') ||
        filename.includes('/') ||
        !imageExt.test(filename)
      ) {
        errors.push(
          `第 ${lineNumber} 行: 图片路径无效 ${href}（图片平铺在 assets/，不能带子目录）`,
        );
        continue;
      }
      if (!safeAsset.test(filename))
        warnings.push(
          `第 ${lineNumber} 行: 图片文件名 ${filename} 不是工作台安全命名，导入时会被规范化改写`,
        );
      try {
        const info = await stat(join(root, 'assets', filename));
        if (!info.isFile()) throw new Error('not file');
        if (info.size > 12 * 1024 * 1024)
          warnings.push(
            `第 ${lineNumber} 行: 图片 ${filename} 超过 12 MB，导入手工检查`,
          );
      } catch {
        errors.push(`第 ${lineNumber} 行: 找不到 assets/${filename}`);
      }
    }
    for (const match of line.matchAll(/\[原型\]\(([^)]+)\)/g)) {
      const ref = parsePrototypePlaceholder(match[1].trim(), lineNumber);
      if (ref) {
        prototypeCount += 1;
        prototypeRefs.push({ ...ref, line: lineNumber });
      }
    }
  }

  if (themeCount === 0) warnings.push('正文没有二级主题');
  if (
    stateCount === 0 &&
    themeCount > 0 &&
    !/全局规范$/.test(headings.find((h) => h.level === 2)?.text ?? '')
  )
    warnings.push('正文没有「界面对象 / 具体状态」三级标题');
}

const defaultRoute = handoff?.prototypeRoute;
if (
  defaultRoute?.surfaceId &&
  defaultRoute.route &&
  safeId.test(defaultRoute.surfaceId) &&
  validRoute(defaultRoute.route) &&
  prototypeRefs.length &&
  !prototypeRefs.some(
    (ref) =>
      ref.surface === defaultRoute.surfaceId &&
      ref.route === defaultRoute.route,
  )
) {
  warnings.push(
    'handoff.json 的 prototypeRoute 不匹配正文中任何原型状态；若是有意设置默认入口可忽略，否则建议同步',
  );
}

console.log(`${root}`);
if (title) console.log(`  标题: ${title}`);
console.log(
  `  主题 ${themeCount} 个 · 状态 ${stateCount} 个 · 原型 ${prototypeCount} 个 · 图片 ${imageCount} 张`,
);
for (const warning of warnings) console.log(`  警告: ${warning}`);
for (const error of errors) console.error(`  错误: ${error}`);
if (errors.length) {
  console.error(`\n${errors.length} 个错误，请修正后再导入。`);
  process.exit(1);
}
console.log(
  warnings.length
    ? `\n结构校验通过，有 ${warnings.length} 条警告。`
    : '\n结构校验通过。',
);
