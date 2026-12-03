import { requiredEnv } from '../_shared/env.ts';
import { callRpc, jsonResponse } from '../_shared/rpc.ts';

const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const LOCAL_TOKEN_HOSTS = ['localhost', '127.0.0.1', 'host.docker.internal'];

function tokenUrl(): string {
  const override = Deno.env.get('GOOGLE_TOKEN_URL');
  if (!override) {
    return DEFAULT_TOKEN_URL;
  }
  if (!LOCAL_TOKEN_HOSTS.includes(new URL(override).hostname)) {
    throw new Error('GOOGLE_TOKEN_URL may only point at a local test server');
  }
  return override;
}

async function exchangeCode(code: string): Promise<Record<string, unknown> | undefined> {
  const response = await fetch(tokenUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: requiredEnv('GOOGLE_CLIENT_ID'),
      client_secret: requiredEnv('GOOGLE_CLIENT_SECRET'),
      redirect_uri: requiredEnv('GMAIL_OAUTH_REDIRECT_URI'),
      grant_type: 'authorization_code',
    }),
  });
  if (response.ok) {
    return await response.json();
  }
  const failure = await response.json().catch(() => ({}));
  console.error({ step: 'token_exchange', status: response.status, error: failure.error });
  return undefined;
}

function finish(status: string, httpStatus: number): Response {
  const doneUrl = Deno.env.get('GMAIL_OAUTH_DONE_URL');
  if (!doneUrl) {
    return jsonResponse({ status }, httpStatus);
  }
  const target = new URL(doneUrl);
  target.searchParams.set('status', status);
  return Response.redirect(target.toString(), 302);
}

Deno.serve(async (req) => {
  const params = new URL(req.url).searchParams;
  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state) {
    return finish('missing_code_or_state', 400);
  }
  const check = await callRpc('check_oauth_state', { p_state: state });
  if (!check.ok || check.data !== true) {
    return finish('invalid_oauth_state', 403);
  }
  const token = await exchangeCode(code);
  if (!token) {
    return finish('token_exchange_failed', 502);
  }
  const result = await callRpc('store_mailbox_token', { p_state: state, p_token: token });
  return result.ok ? finish('connected', 200) : finish(result.error, result.status);
});
