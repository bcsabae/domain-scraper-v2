import { assertEquals, assertMatch } from 'jsr:@std/assert@1.0.13';

const functionsUrl = Deno.env.get('FUNCTIONS_URL') ?? 'http://127.0.0.1:54321/functions/v1';
const ingestKey = Deno.env.get('INGEST_KEY')!;
const oauthState = Deno.env.get('OAUTH_STATE')!;
const mockPort = Number(Deno.env.get('MOCK_TOKEN_PORT') ?? '54399');
const dbContainer = Deno.env.get('DB_CONTAINER')!;

async function sql(query: string): Promise<string> {
  const output = await new Deno.Command('docker', {
    args: ['exec', '-i', dbContainer, 'psql', '-U', 'postgres', '-tA', '-c', query],
  }).output();
  return new TextDecoder().decode(output.stdout).trim();
}

function ingest(body: unknown, key: string | null = ingestKey): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) {
    headers['x-ingest-key'] = key;
  }
  return fetch(`${functionsUrl}/ingest`, { method: 'POST', headers, body: JSON.stringify(body) });
}

Deno.test('ingest creates the company and contact from a website form', async () => {
  const response = await ingest({
    company: { name: 'Form Co', website: 'https://form-co.test' },
    contact: { email: 'lead@form-co.test', full_name: 'Lea' },
    message: 'Please call me',
  });
  const body = await response.json();
  assertEquals(response.status, 200);
  assertMatch(body.company_id, /^[0-9a-f-]{36}$/);
  assertEquals(await sql(`select name || '|' || source from core.companies where id = '${body.company_id}'`), 'Form Co|website form');
  assertEquals(await sql(`select email from core.contacts where id = '${body.contact_id}'`), 'lead@form-co.test');
  assertEquals(await sql(`select payload ->> 'text' from core.activities where company_id = '${body.company_id}' and type = 'note'`), 'Please call me');
});

Deno.test('ingest refuses a wrong key', async () => {
  const response = await ingest({ contact: { email: 'x@y.test' } }, 'wrong');
  await response.body?.cancel();
  assertEquals(response.status, 403);
});

Deno.test('ingest refuses a missing email with a stable code', async () => {
  const response = await ingest({ company: { name: 'No mail' }, contact: {} });
  assertEquals(response.status, 400);
  assertEquals((await response.json()).error, 'contact_email_required');
});

Deno.test('ingest refuses non-JSON and non-POST requests', async () => {
  const bad = await fetch(`${functionsUrl}/ingest`, { method: 'POST', headers: { 'x-ingest-key': ingestKey }, body: 'nope' });
  assertEquals(bad.status, 400);
  await bad.body?.cancel();
  const get = await fetch(`${functionsUrl}/ingest`);
  assertEquals(get.status, 405);
  await get.body?.cancel();
});

Deno.test('gmail-oauth-callback stores the exchanged token in Vault', async () => {
  const controller = new AbortController();
  const server = Deno.serve({ port: mockPort, hostname: '0.0.0.0', signal: controller.signal, onListen: () => {} }, async (req) => {
    const form = new URLSearchParams(await req.text());
    return Response.json(form.get('code') === 'good-code'
      ? { access_token: 'a', refresh_token: 'r', expires_in: 3600, scope: 'gmail.modify' }
      : { error: 'invalid_grant' }, { status: form.get('code') === 'good-code' ? 200 : 400 });
  });
  try {
    const refused = await fetch(`${functionsUrl}/gmail-oauth-callback?code=bad-code&state=${oauthState}`);
    assertEquals(refused.status, 502);
    await refused.body?.cancel();
    const response = await fetch(`${functionsUrl}/gmail-oauth-callback?code=good-code&state=${oauthState}`);
    assertEquals((await response.json()).status, 'connected');
    const ref = await sql(`select secret_ref from core.mail_accounts where login_email = 'functions-owner@example.test'`);
    assertEquals(ref.startsWith('mailbox_token:'), true);
    assertEquals(await sql(`select decrypted_secret::jsonb ->> 'refresh_token' from vault.decrypted_secrets where name = '${ref}'`), 'r');
    const replay = await fetch(`${functionsUrl}/gmail-oauth-callback?code=good-code&state=${oauthState}`);
    assertEquals(replay.status, 403);
    await replay.body?.cancel();
  } finally {
    controller.abort();
    await server.finished;
  }
});
