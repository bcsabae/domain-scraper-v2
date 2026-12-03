import { requiredEnv } from './env.ts';

const API_SCHEMA = 'api_v1';
const INTERNAL_ERROR = 'internal_error';

const STATUS_BY_SQLSTATE: Record<string, number> = {
  '42501': 403,
  '22023': 400,
  'P0002': 404,
  '54000': 429,
};

export type RpcResult =
  | { ok: true; data: unknown }
  | { ok: false; status: number; error: string };

async function readBody(response: Response): Promise<Record<string, unknown>> {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

export async function callRpc(name: string, args: Record<string, unknown>): Promise<RpcResult> {
  const serviceKey = requiredEnv('SUPABASE_SERVICE_ROLE_KEY');
  const response = await fetch(`${requiredEnv('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      'Content-Profile': API_SCHEMA,
    },
    body: JSON.stringify(args),
  });
  const body = await readBody(response);
  if (response.ok) {
    return { ok: true, data: body };
  }
  const status = STATUS_BY_SQLSTATE[String(body.code)];
  if (status) {
    return { ok: false, status, error: String(body.message) };
  }
  console.error({ rpc: name, status: response.status, code: body.code, message: body.message });
  return { ok: false, status: 500, error: INTERNAL_ERROR };
}

export function jsonResponse(body: unknown, status: number, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}
