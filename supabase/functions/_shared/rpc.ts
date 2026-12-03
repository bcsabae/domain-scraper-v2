const API_SCHEMA = 'api_v1';

const STATUS_BY_SQLSTATE: Record<string, number> = {
  '42501': 403,
  '22023': 400,
  'P0002': 404,
  '54000': 429,
};

export type RpcResult = { status: number; body: unknown };

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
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
  const body = await response.json();
  if (response.ok) {
    return { status: 200, body };
  }
  return { status: STATUS_BY_SQLSTATE[body.code] ?? 500, body: { error: body.message ?? 'internal_error' } };
}

export function jsonResponse(body: unknown, status: number, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}
