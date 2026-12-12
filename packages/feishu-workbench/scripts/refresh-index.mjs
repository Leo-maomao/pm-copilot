#!/usr/bin/env node
/**
 * 重新生成全部需求文档的段落索引，不改正文。
 *
 * 用法：
 *   node packages/feishu-workbench/scripts/refresh-index.mjs
 *   node packages/feishu-workbench/scripts/refresh-index.mjs --shard 0/4
 */
import {
  ensureFreshToken,
  FeishuWorkbench,
  loadConfig,
  saveConfig,
} from '../dist/index.js';

const args = process.argv.slice(2);
const shardArg = args.indexOf('--shard');
const [shard, shards] =
  shardArg > -1 ? args[shardArg + 1].split('/').map(Number) : [0, 1];

const config = await loadConfig();
if (await ensureFreshToken(config)) await saveConfig(config);
const workspace = new FeishuWorkbench(config);
const documents = await workspace.listDocuments();
const todo = documents.filter((_, index) => index % shards === shard);
let done = 0;
let failed = 0;

for (const document of todo) {
  try {
    await workspace.refreshDocumentIndex(document.documentId);
    done++;
    console.log(`ok ${document.title}`);
  } catch (error) {
    failed++;
    console.log(
      `FAIL ${document.title}: ${
        error instanceof Error ? error.message : '未知错误'
      }`,
    );
  }
}

console.log(`完成 ${done} 篇，失败 ${failed} 篇，分片 ${shard}/${shards}`);
if (failed) process.exitCode = 1;
