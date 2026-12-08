import { randomBytes } from 'node:crypto';
import { appendEnvFile, requireUuids, runSql } from './stack.mjs';

const EMAIL_KEY = 'DEMO_WORKER_EMAIL';
const PASSWORD_KEY = 'DEMO_WORKER_PASSWORD';

async function createAuthUser(status, email, password) {
  const response = await fetch(`${status.API_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: status.SERVICE_ROLE_KEY, Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`Could not create the worker login: ${body.msg ?? body.message ?? response.status}`);
  return body.id;
}

function addWorkerMember(workspaceId, userId) {
  requireUuids([workspaceId, userId]);
  runSql("insert into core.members (workspace_id, user_id, role) values (:'workspace_id', :'user_id', 'worker');", {
    workspace_id: workspaceId,
    user_id: userId,
  });
}

export async function ensureWorkerLogin({ envPath, env, status, workspaceId }) {
  if (env[EMAIL_KEY] && env[PASSWORD_KEY]) return { email: env[EMAIL_KEY], password: env[PASSWORD_KEY], created: false };
  const email = `demo-worker-${randomBytes(4).toString('hex')}@example.test`;
  const password = randomBytes(24).toString('base64url');
  const userId = await createAuthUser(status, email, password);
  addWorkerMember(workspaceId, userId);
  appendEnvFile(envPath, { [EMAIL_KEY]: email, [PASSWORD_KEY]: password });
  return { email, password, created: true };
}
