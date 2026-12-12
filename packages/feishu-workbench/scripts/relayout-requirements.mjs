#!/usr/bin/env node
/**
 * 把真实需求文档重排为「每个 H2 小节：左图右文」。
 *
 * 用法：
 *   node packages/feishu-workbench/scripts/relayout-requirements.mjs --dry-run
 *   node packages/feishu-workbench/scripts/relayout-requirements.mjs --yes
 *   node packages/feishu-workbench/scripts/relayout-requirements.mjs --yes --project Hyvo
 *   node packages/feishu-workbench/scripts/relayout-requirements.mjs --yes --limit 5
 */
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import {
  ensureFreshToken,
  FeishuWorkbench,
  loadConfig,
  saveConfig,
} from '../dist/index.js';

const ROOT = new URL('../../../requirements/', import.meta.url).pathname;
const PROJECTS = [
  { name: 'Hyvo', folder: 'Hyvo' },
  { name: 'SeaCraft', folder: 'sea-craft-next-cn-main' },
  { name: 'SeaArt 视频编辑器', folder: 'seaart-video-editor' },
];
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run') || !args.includes('--yes');
const projectArg = args.indexOf('--project');
const projectFilter = projectArg > -1 ? args[projectArg + 1] : '';
const limitArg = args.indexOf('--limit');
const limit = limitArg > -1 ? Number(args[limitArg + 1]) : Number.POSITIVE_INFINITY;
const shardArg = args.indexOf('--shard');
const [shard, shards] =
  shardArg > -1 ? args[shardArg + 1].split('/').map(Number) : [0, 1];
const offsetArg = args.indexOf('--offset');
const offset = offsetArg > -1 ? Number(args[offsetArg + 1]) : 0;
const titleArg = args.indexOf('--title');
const titleFilter = titleArg > -1 ? args[titleArg + 1] : '';

async function sources(folder) {
  const directory = `${ROOT}${folder}`;
  const entries = await readdir(directory, { withFileTypes: true });
  const map = new Map();
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = `${directory}/${entry.name}/requirement.md`;
    if (!existsSync(file)) continue;
    const raw = await readFile(file, 'utf8');
    const title = raw.match(/^title:\s*"([^"]+)"/m)?.[1];
    if (title)
      map.set(title, {
        markdown: raw,
        assetRoot: `${directory}/${entry.name}`,
      });
  }
  return map;
}

async function main() {
  const config = await loadConfig();
  if (await ensureFreshToken(config)) await saveConfig(config);
  const workspace = new FeishuWorkbench(config);
  const projects = await workspace.listProjects();
  const documents = await workspace.listDocuments();
  let done = 0;
  let failed = 0;
  let skipped = 0;

  for (const project of PROJECTS) {
    if (projectFilter && project.name !== projectFilter) continue;
    const record = projects.find((item) => item.name === project.name);
    if (!record) {
      console.log(`跳过：找不到项目 ${project.name}`);
      continue;
    }
    const source = await sources(project.folder);
    const docs = documents
      .filter((item) => item.projectId === record.projectId)
      .filter((item) => !titleFilter || item.title === titleFilter)
      .filter(
        (_, index) =>
          index >= offset && (index - offset) % shards === shard,
      );
    console.log(`\n[${project.name}] ${docs.length} 篇需求`);
    for (const doc of docs) {
      const item = source.get(doc.title);
      if (!item) {
        console.log(`  跳过（无源文件）：${doc.title}`);
        skipped++;
        continue;
      }
      if (done >= limit) {
        console.log(`  达到 --limit ${limit}，停止`);
        console.log(`\n完成 ${done} 篇，失败 ${failed} 篇，跳过 ${skipped} 篇`);
        return;
      }
      if (dryRun) {
        console.log(`  将重排：${doc.title}`);
        done++;
        continue;
      }
      const started = Date.now();
      try {
        const updated = await workspace.relayoutDocument({
          documentId: doc.documentId,
          markdown: item.markdown,
          assetRoot: item.assetRoot,
        });
        done++;
        console.log(
          `  ok ${doc.title} rev=${updated.revision} ${Math.round(
            (Date.now() - started) / 1000,
          )}s`,
        );
      } catch (error) {
        failed++;
        console.log(
          `  FAIL ${doc.title}: ${
            error instanceof Error ? error.message : '未知错误'
          }`,
        );
      }
    }
  }

  console.log(`\n${dryRun ? '计划' : '完成'} ${done} 篇，失败 ${failed} 篇，跳过 ${skipped} 篇`);
}

await main();
