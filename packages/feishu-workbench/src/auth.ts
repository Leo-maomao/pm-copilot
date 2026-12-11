import type { FeishuWorkbenchConfig } from './types.js';

const TOKEN_ENDPOINT = 'https://open.feishu.cn/open-apis/authen/v2/oauth/token';
const REFRESH_MARGIN_MS = 60_000;

type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ json: () => Promise<unknown> }>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * 用 refresh token 换新的 access token。
 * 只有配置里同时有 refreshToken / appId / appSecret 且快过期时才动作。
 * 返回 true 表示配置已被更新，调用方需要落盘。
 */
export async function ensureFreshToken(
  config: FeishuWorkbenchConfig,
  options: { fetch?: FetchLike; now?: number } = {},
): Promise<boolean> {
  const now = options.now ?? Date.now();
  const expiresAt = config.tokenExpiresAt;
  if (!expiresAt) return false;
  if (expiresAt - now > REFRESH_MARGIN_MS) return false;
  const { userRefreshToken, appId, appSecret } = config;
  if (!userRefreshToken || !appId || !appSecret) return false;

  const request = options.fetch ?? (fetch as unknown as FetchLike);
  const response = await request(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: appId,
      client_secret: appSecret,
      refresh_token: userRefreshToken,
    }),
  });
  const data = record(await response.json());
  if (data.code !== 0 || typeof data.access_token !== 'string')
    throw new Error(`飞书 token 续期失败：${String(data.msg ?? data.code)}`);

  config.userAccessToken = data.access_token;
  config.tokenExpiresAt =
    now + (typeof data.expires_in === 'number' ? data.expires_in : 7200) * 1000;
  if (typeof data.refresh_token === 'string' && data.refresh_token)
    config.userRefreshToken = data.refresh_token;
  return true;
}
