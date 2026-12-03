import { callRpc, jsonResponse } from '../_shared/rpc.ts';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, x-ingest-key',
};

async function readJson(req: Request): Promise<unknown | undefined> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'method_not_allowed' }, 405, CORS_HEADERS);
  }
  const payload = await readJson(req);
  if (payload === undefined) {
    return jsonResponse({ error: 'invalid_json' }, 400, CORS_HEADERS);
  }
  const result = await callRpc('ingest_lead', { p_key: req.headers.get('x-ingest-key'), p_payload: payload });
  return result.ok
    ? jsonResponse(result.data, 200, CORS_HEADERS)
    : jsonResponse({ error: result.error }, result.status, CORS_HEADERS);
});
