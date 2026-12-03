import { callRpc, jsonResponse } from '../_shared/rpc.ts';

const MAX_BODY_BYTES = 16 * 1024;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, x-ingest-key',
};

async function readPayload(req: Request): Promise<Record<string, unknown> | string> {
  if (Number(req.headers.get('content-length') ?? '0') > MAX_BODY_BYTES) {
    return 'payload_too_large';
  }
  const text = await req.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return 'payload_too_large';
  }
  try {
    const payload = JSON.parse(text);
    return payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload : 'invalid_json';
  } catch {
    return 'invalid_json';
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'method_not_allowed' }, 405, CORS_HEADERS);
  }
  const payload = await readPayload(req);
  if (typeof payload === 'string') {
    return jsonResponse({ error: payload }, payload === 'payload_too_large' ? 413 : 400, CORS_HEADERS);
  }
  const result = await callRpc('ingest_lead', { p_key: req.headers.get('x-ingest-key'), p_payload: payload });
  return result.ok
    ? jsonResponse(result.data, 200, CORS_HEADERS)
    : jsonResponse({ error: result.error }, result.status, CORS_HEADERS);
});
