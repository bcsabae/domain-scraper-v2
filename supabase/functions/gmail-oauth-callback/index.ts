import { callRpc, jsonResponse } from '../_shared/rpc.ts';

const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token';

async function exchangeCode(code: string): Promise<Record<string, unknown> | undefined> {
  const response = await fetch(Deno.env.get('GOOGLE_TOKEN_URL') ?? DEFAULT_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: Deno.env.get('GOOGLE_CLIENT_ID') ?? '',
      client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '',
      redirect_uri: Deno.env.get('GMAIL_OAUTH_REDIRECT_URI') ?? '',
      grant_type: 'authorization_code',
    }),
  });
  return response.ok ? await response.json() : undefined;
}

function finish(status: string, httpStatus: number): Response {
  const doneUrl = Deno.env.get('GMAIL_OAUTH_DONE_URL');
  if (doneUrl) {
    const target = new URL(doneUrl);
    target.searchParams.set('status', status);
    return Response.redirect(target.toString(), 302);
  }
  return jsonResponse({ status }, httpStatus);
}

Deno.serve(async (req) => {
  const params = new URL(req.url).searchParams;
  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state) {
    return finish('missing_code_or_state', 400);
  }
  const token = await exchangeCode(code);
  if (!token) {
    return finish('token_exchange_failed', 502);
  }
  const result = await callRpc('store_mailbox_token', { p_state: state, p_token: token });
  return result.status === 200 ? finish('connected', 200) : finish((result.body as { error: string }).error, result.status);
});
