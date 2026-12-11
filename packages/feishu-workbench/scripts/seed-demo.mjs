#!/usr/bin/env node
/**
 * 写入一组「演示 ·」项目，让首页看板有真实分布的数据。
 *
 *   node packages/feishu-workbench/scripts/seed-demo.mjs           # 写入
 *   node packages/feishu-workbench/scripts/seed-demo.mjs --remove  # 删除演示记录
 *
 * 演示项目名统一以「演示 ·」开头，便于识别和一次性清理。
 * 删除只清理多维表格记录，云盘里的原型文件和已创建的飞书文档不会被删除。
 */
import {
  Bitable,
  Feishu,
  FeishuWorkbench,
  ensureFreshToken,
  loadConfig,
  saveConfig,
} from '../dist/index.js';

const DEMO_PREFIX = '演示 ·';

const PROJECTS = [
  {
    name: '演示 · 会员中心',
    description: '会员等级、积分与权益的一体化改版。',
    status: '进行中',
    requirements: [
      { title: '会员等级改版', status: '进行中', category: '需求文档' },
      { title: '积分兑换商城', status: '规划中', category: '需求文档' },
    ],
    prototype: '会员中心原型 v1',
  },
  {
    name: '演示 · 数据看板',
    description: '经营指标看板与口径统一。',
    status: '进行中',
    requirements: [
      { title: '经营看板 V2', status: '进行中', category: '需求文档' },
      { title: '指标口径梳理', status: '已上线', category: '需求文档' },
    ],
    prototype: '经营看板原型 v1',
  },
  {
    name: '演示 · 订单中心',
    description: '订单查询、导出与售后流程。',
    status: '已上线',
    requirements: [
      { title: '订单批量导出', status: '已上线', category: '需求文档' },
      { title: '售后流程优化', status: '进行中', category: '需求文档' },
    ],
    prototype: '订单中心原型 v1',
  },
];

function markdown(project, requirement) {
  return [
    `# ${requirement.title}`,
    '',
    `所属项目：${project.name}`,
    '',
    '## 背景',
    `${project.description}`,
    '',
    '## 目标',
    '- 明确本期范围与验收标准',
    '- 覆盖主流程和异常状态',
    '',
    '## 验收边界',
    '演示数据，仅用于工作台看板展示，可随时删除。',
  ].join('\n');
}

function html(project, label) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>${label}</title>
<style>
  body{margin:0;font-family:-apple-system,"PingFang SC",sans-serif;background:#f5f6f7;color:#1f2329}
  .card{max-width:560px;margin:56px auto;background:#fff;border:1px solid #e5e6eb;border-radius:14px;padding:28px}
  .tag{display:inline-block;font-size:12px;color:#00a870;background:#e8f8f1;border-radius:999px;padding:2px 10px}
  h1{font-size:24px;margin:14px 0 8px}
  p{color:#646a73;line-height:1.7}
  .btn{margin-top:18px;display:inline-block;background:#1f4f47;color:#fff;border-radius:8px;padding:10px 18px;font-size:14px}
</style></head><body>
<div class="card">
  <span class="tag">演示数据</span>
  <h1>${project.name}</h1>
  <p>${project.description}</p>
  <p>这是「${label}」的占位原型，用于工作台展示，可随时替换成真实原型。</p>
  <span class="btn">下一步</span>
</div>
</body></html>`;
}

async function removeDemo(db, config, projects) {
  const removeBy = async (tableKey, predicate) => {
    const tableId = config.tables[tableKey];
    const rows = await db.list(tableId);
    let count = 0;
    for (const row of rows) {
      if (predicate(row.fields ?? {})) {
        await db.remove(tableId, row.recordId);
        count += 1;
      }
    }
    return count;
  };
  const demoIds = new Set(
    projects
      .filter((item) => item.name.startsWith(DEMO_PREFIX))
      .map((item) => item.projectId),
  );
  if (demoIds.size === 0) return 0;
  const byProject = (value) =>
    demoIds.has(String(value['所属项目'] ?? ''));
  const removedProjects = await removeBy('projects', (fields) =>
    String(fields['项目名称'] ?? '').startsWith(DEMO_PREFIX),
  );
  await removeBy('documents', byProject);
  await removeBy('docChunks', byProject);
  await removeBy('prototypeVersions', byProject);
  await removeBy('illustrations', (fields) =>
    String(fields['文档标识'] ?? '').length > 0 && demoIds.size > 0,
  );
  await removeBy('syncRuns', byProject);
  return removedProjects;
}

async function main() {
  const remove = process.argv.includes('--remove');
  const config = await loadConfig();
  if (await ensureFreshToken(config)) await saveConfig(config);
  const ws = new FeishuWorkbench(config);
  const existing = await ws.listProjects();

  if (remove) {
    const db = new Bitable(
      new Feishu(config.userAccessToken),
      config.baseAppToken,
    );
    const removed = await removeDemo(db, config, existing);
    console.log(`已删除 ${removed} 个演示项目及其关联记录`);
    return;
  }

  for (const project of PROJECTS) {
    if (existing.some((item) => item.name === project.name)) {
      console.log(`跳过已存在：${project.name}`);
      continue;
    }
    const created = await ws.createProject({
      name: project.name,
      description: project.description,
      status: project.status,
    });
    let firstDocument;
    for (const requirement of project.requirements) {
      const result = await ws.createRequirement({
        projectId: created.projectId,
        title: requirement.title,
        markdown: markdown(project, requirement),
        category: requirement.category,
        status: requirement.status,
      });
      firstDocument ??= result.document;
      console.log(`  需求：${requirement.title}`);
    }
    if (firstDocument) {
      await ws.syncPrototype({
        projectId: created.projectId,
        documentId: firstDocument.documentId,
        label: project.prototype,
        html: html(project, project.prototype),
      });
    }
    console.log(`已创建：${project.name}`);
  }
  const overview = await ws.overview();
  console.log(
    `完成：项目 ${overview.projects} / 需求 ${overview.documents} / 原型 ${overview.prototypeVersions}`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
