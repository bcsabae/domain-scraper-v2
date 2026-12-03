import { assertEquals, assertMatch } from 'jsr:@std/assert@1.0.13';

const functionsUrl = Deno.env.get('FUNCTIONS_URL') ?? 'http://127.0.0.1:54321/functions/v1';
const ingestKey = Deno.env.get('INGEST_KEY')!;
const oauthState = Deno.env.get('OAUTH_STATE')!;
const mockPort = Number(Deno.env.get('MOCK_TOKEN_PORT') ?? '54399');
const dbContainer = Deno.env.get('DB_CONTAINER')!;
const ownerEmail = Deno.env.get('OWNER_EMAIL')!;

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
  assertEquals(response.status, 200);
  assertEquals(await response.json(), { ok: true });
  const body = JSON.parse(await sql(`select result from core.ingest_submissions where payload #>> '{contact,email}' = 'lead@form-co.test'`));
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

Deno.test('ingest refuses oversized bodies', async () => {
  const response = await ingest({ contact: { email: 'big@form-co.test' }, message: 'x'.repeat(20000) });
  assertEquals(response.status, 413);
  await response.body?.cancel();
});

Deno.test('ingest refuses non-JSON and non-POST requests', async () => {
  const bad = await fetch(`${functionsUrl}/ingest`, { method: 'POST', headers: { 'x-ingest-key': ingestKey }, body: 'nope' });
  assertEquals(bad.status, 400);
  await bad.body?.cancel();
  const get = await fetch(`${functionsUrl}/ingest`);
  assertEquals(get.status, 405);
  await get.body?.cancel();
});

function serveMockGoogle(): { stop: () => Promise<void> } {
  const controller = new AbortController();
  const server = Deno.serve({ port: mockPort, hostname: '0.0.0.0', signal: controller.signal, onListen: () => {} }, async (req) => {
    const form = new URLSearchParams(await req.text());
    const good = form.get('code') === 'good-code';
    return Response.json(
      good ? { access_token: 'a', refresh_token: 'r', expires_in: 3600, scope: 'gmail.modify' } : { error: 'invalid_grant' },
      { status: good ? 200 : 400 },
    );
  });
  return { stop: async () => { controller.abort(); await server.finished; } };
}

function callback(code: string): Promise<Response> {
  return fetch(`${functionsUrl}/gmail-oauth-callback?code=${code}&state=${oauthState}`);
}

Deno.test('gmail-oauth-callback refuses an unknown state before calling Google', async () => {
  const response = await fetch(`${functionsUrl}/gmail-oauth-callback?code=good-code&state=unknown`);
  assertEquals(response.status, 403);
  await response.body?.cancel();
});

Deno.test('gmail-oauth-callback reports a failed code exchange', async () => {
  const google = serveMockGoogle();
  try {
    const response = await callback('bad-code');
    assertEquals(response.status, 502);
    await response.body?.cancel();
  } finally {
    await google.stop();
  }
});

Deno.test('gmail-oauth-callback stores the exchanged token in Vault', async () => {
  const google = serveMockGoogle();
  try {
    const response = await callback('good-code');
    assertEquals((await response.json()).status, 'connected');
    const ref = await sql(`select secret_ref from core.mail_accounts where login_email = '${ownerEmail}'`);
    assertEquals(ref.endsWith(':mailbox:' + (await sql(`select id from core.mail_accounts where login_email = '${ownerEmail}'`))), true);
    assertEquals(await sql(`select decrypted_secret::jsonb ->> 'refresh_token' from vault.decrypted_secrets where name = '${ref}'`), 'r');
  } finally {
    await google.stop();
  }
});

Deno.test('gmail-oauth-callback refuses a used state', async () => {
  const google = serveMockGoogle();
  try {
    const response = await callback('good-code');
    assertEquals(response.status, 403);
    await response.body?.cancel();
  } finally {
    await google.stop();
  }
});

Deno.test('ingest answers 429 when the workspace limit is reached', async () => {
  await sql(`update core.workspaces set settings = settings || '{"ingest_per_minute": 1}' where name = 'Functions test'`);
  const response = await ingest({ contact: { email: 'late@form-co.test' } });
  assertEquals(response.status, 429);
  assertEquals((await response.json()).error, 'rate_limited');
});
