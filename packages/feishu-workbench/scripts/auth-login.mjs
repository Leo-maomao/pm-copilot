#!/usr/bin/env node
/**
 * 一条命令完成飞书 user token 授权：
 *   1. 启动本地回调服务 http://127.0.0.1:14567/callback
 *   2. 打印授权链接（或直接打开）
 *   3. 收到 code 后换 token，写入 ~/.config/pm-copilot/feishu-workbench.json
 *
 * 用法：
 *   node packages/feishu-workbench/scripts/auth-login.mjs            # 打印链接并等待
 *   node packages/feishu-workbench/scripts/auth-login.mjs --open     # 尝试用系统默认浏览器打开
 *   node packages/feishu-workbench/scripts/auth-login.mjs --print-url
 *
 * 需要配置里已有 appId / appSecret（或 FEISHU_WORKBENCH_APP_ID / _APP_SECRET）。
 * 想拿到 refresh token，需要在开发者后台开通 offline_access；未开通时去掉该 scope。
 */
import { createServer } from 'node:http';
import { exec } from 'node:child_process';
import { readFile, writeFile, chmod } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CONFIG = process.env.FEISHU_WORKBENCH_CONFIG_PATH?.trim() ||
  join(homedir(), '.config', 'pm-copilot', 'feishu-workbench.json');
const PORT = Number(process.env.FEISHU_OAUTH_PORT ?? 14567);
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const DEFAULT_SCOPES = [
  'docx:document',
  'drive:drive',
  'bitable:app',
  'wiki:wiki',
  'contact:user.base:readonly',
  'auth:user.id:read',
  'offline_access',
];

export function buildAuthorizeUrl(appId, redirect, scopes, state = 'pmcopilot') {
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirect,
    scope: scopes.join(' '),
    state,
  });
  return `https://open.feishu.cn/open-apis/authen/v1/authorize?${params}`;
}

async function loadConfig() {
  return JSON.parse(await readFile(CONFIG, 'utf8'));
}

async function saveToken(update) {
  const config = await loadConfig();
  Object.assign(config, update);
  await writeFile(CONFIG, `${JSON.stringify(config, null, 2)}\n`);
  await chmod(CONFIG, 0o600);
  return config;
}

async function exchange(code, appId, appSecret, redirect) {
  const response = await fetch(
    'https://open.feishu.cn/open-apis/authen/v2/oauth/token',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: appId,
        client_secret: appSecret,
        code,
        redirect_uri: redirect,
      }),
    },
  );
  const data = await response.json();
  if (data.code !== 0 || !data.access_token)
    throw new Error(`换 token 失败：${data.code} ${data.msg}`);
  return data;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const config = await loadConfig();
  const appId =
    process.env.FEISHU_WORKBENCH_APP_ID?.trim() ?? config.appId?.trim();
  const appSecret =
    process.env.FEISHU_WORKBENCH_APP_SECRET?.trim() ?? config.appSecret?.trim();
  if (!appId || !appSecret)
    throw new Error('配置里缺少 appId / appSecret，请先补到本地配置');

  const scopes = args.has('--no-offline')
    ? DEFAULT_SCOPES.filter((scope) => scope !== 'offline_access')
    : DEFAULT_SCOPES;
  const url = buildAuthorizeUrl(appId, REDIRECT, scopes);

  if (args.has('--print-url')) {
    console.log(url);
    return;
  }
  console.log('授权链接：\n' + url + '\n');
  console.log('如果链接提示权限不足，说明 offline_access 未开通，改用：');
  console.log(url.replace('+offline_access', '') + '\n');

  const server = createServer(async (req, res) => {
    const parsed = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (parsed.pathname !== '/callback') {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const code = parsed.searchParams.get('code');
    if (!code) {
      res.writeHead(400);
      res.end('missing code');
      return;
    }
    try {
      const data = await exchange(code, appId, appSecret, REDIRECT);
      await saveToken({
        userAccessToken: data.access_token,
        tokenExpiresAt: Date.now() + (data.expires_in ?? 7200) * 1000,
        ...(data.refresh_token ? { userRefreshToken: data.refresh_token } : {}),
      });
      console.log(
        `授权成功：token ${data.expires_in ?? 7200}s，` +
          `refresh ${data.refresh_token ? '已保存' : '未返回（需 offline_access）'}`,
      );
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<h1>授权成功</h1><p>可以关闭这个页面，回到 Codex 继续。</p>');
    } catch (error) {
      res.writeHead(500, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<h1>授权失败</h1><p>${error.message}</p>`);
    } finally {
      setTimeout(() => {
        server.close();
        process.exit(0);
      }, 500);
    }
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`等待回调：${REDIRECT}`);
    if (args.has('--open')) exec(`open '${url}'`);
  });
  setTimeout(() => {
    console.error('5 分钟内没有收到回调，退出');
    server.close();
    process.exit(1);
  }, 5 * 60 * 1000).unref();
}

if (process.argv[1]?.endsWith('auth-login.mjs')) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
