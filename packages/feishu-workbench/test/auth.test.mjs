import assert from 'node:assert/strict';
import test from 'node:test';
import { ensureFreshToken } from '../dist/index.js';

test('未过期时不发起续期请求', async () => {
  let called = 0;
  const config = {
    userAccessToken: 'old',
    userRefreshToken: 'r1',
    appId: 'cli_x',
    appSecret: 's',
    tokenExpiresAt: Date.now() + 3_600_000,
    baseAppToken: 'base',
    tables: {
      projects: 'a',
      documents: 'b',
      docChunks: 'c',
      prototypeVersions: 'd',
      illustrations: 'e',
      syncRuns: 'f',
    },
  };
  const changed = await ensureFreshToken(config, {
    fetch: async () => {
      called += 1;
      return { json: async () => ({ code: 0 }) };
    },
  });
  assert.equal(changed, false);
  assert.equal(called, 0);
});

test('快过期时用 refresh token 换新并写回配置', async () => {
  const config = {
    userAccessToken: 'old',
    userRefreshToken: 'r1',
    appId: 'cli_x',
    appSecret: 's',
    tokenExpiresAt: 1_000_000 - 1000,
    baseAppToken: 'base',
    tables: {
      projects: 'a',
      documents: 'b',
      docChunks: 'c',
      prototypeVersions: 'd',
      illustrations: 'e',
      syncRuns: 'f',
    },
  };
  let body;
  const changed = await ensureFreshToken(config, {
    now: 1_000_000,
    fetch: async (_url, init) => {
      body = JSON.parse(init.body);
      return {
        json: async () => ({
          code: 0,
          access_token: 'new-token',
          expires_in: 7200,
          refresh_token: 'r2',
        }),
      };
    },
  });
  assert.equal(changed, true);
  assert.equal(body.grant_type, 'refresh_token');
  assert.equal(body.refresh_token, 'r1');
  assert.equal(config.userAccessToken, 'new-token');
  assert.equal(config.userRefreshToken, 'r2');
  assert.equal(config.tokenExpiresAt, 1_000_000 + 7_200_000);
});

test('缺少应用凭证时不续期', async () => {
  const config = {
    userAccessToken: 'old',
    tokenExpiresAt: Date.now() - 1000,
    baseAppToken: 'base',
    tables: {
      projects: 'a',
      documents: 'b',
      docChunks: 'c',
      prototypeVersions: 'd',
      illustrations: 'e',
      syncRuns: 'f',
    },
  };
  const changed = await ensureFreshToken(config, {
    fetch: async () => {
      throw new Error('should not call');
    },
  });
  assert.equal(changed, false);
});

test('授权链接带上 client_id、redirect 与 scope', async () => {
  const { buildAuthorizeUrl } = await import(
    '../scripts/auth-login.mjs'
  );
  const url = buildAuthorizeUrl(
    'cli_x',
    'http://127.0.0.1:14567/callback',
    ['bitable:app', 'offline_access'],
  );
  assert.match(url, /client_id=cli_x/);
  assert.match(url, /redirect_uri=http%3A%2F%2F127\.0\.0\.1%3A14567%2Fcallback/);
  assert.match(url, /offline_access/);
});
