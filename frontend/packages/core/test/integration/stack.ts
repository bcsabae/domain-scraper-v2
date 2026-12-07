import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createCrmClient, CrmSession, type CrmClient, type Role, type WorkspaceMemory } from '../../src';

const v2Dir = fileURLToPath(new URL('../../../../..', import.meta.url));

interface StackStatus {
  readonly API_URL: string;
  readonly ANON_KEY: string;
  readonly SERVICE_ROLE_KEY: string;
}

let cachedStatus: StackStatus | null = null;

export function stack(): StackStatus {
  if (cachedStatus) return cachedStatus;
  const raw = execFileSync('npx', ['supabase', 'status', '-o', 'json'], { cwd: v2Dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  cachedStatus = JSON.parse(raw) as StackStatus;
  return cachedStatus;
}

function dbContainer(): string {
  const name = execFileSync('docker', ['ps', '--filter', 'name=supabase_db_', '--format', '{{.Names}}'], { encoding: 'utf8' })
    .split('\n')[0]
    ?.trim();
  if (!name) throw new Error('No local Supabase database is running: npx supabase start');
  return name;
}

function sql(query: string, vars: Record<string, string>): string {
  const args = ['exec', '-i', dbContainer(), 'psql', '-U', 'postgres', '-tA', '-q', '-v', 'ON_ERROR_STOP=1'];
  for (const [key, value] of Object.entries(vars)) args.push('-v', `${key}=${value}`);
  return execFileSync('docker', args, { input: query, encoding: 'utf8' }).trim();
}

async function admin(path: string, init: RequestInit): Promise<Response> {
  const { API_URL, SERVICE_ROLE_KEY } = stack();
  return fetch(`${API_URL}/auth/v1/admin/${path}`, {
    ...init,
    headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
  });
}

export interface Login {
  readonly id: string;
  readonly email: string;
  readonly password: string;
}

export class Sandbox {
  private readonly logins: Login[] = [];
  private readonly workspaces: string[] = [];
  private readonly sessions: CrmSession[] = [];

  async login(): Promise<Login> {
    const email = `pavement-${randomUUID()}@example.test`;
    const password = randomUUID();
    const response = await admin('users', { method: 'POST', body: JSON.stringify({ email, password, email_confirm: true }) });
    if (!response.ok) throw new Error(`create login failed: ${response.status} ${await response.text()}`);
    const { id } = (await response.json()) as { id: string };
    const login = { id, email, password };
    this.logins.push(login);
    return login;
  }

  workspace(name: string, owner: Login): string {
    const id = sql(
      `with w as (insert into core.workspaces (name) values (:'name') returning id),
            m as (insert into core.members (workspace_id, user_id, role) select id, :'user_id', 'owner' from w)
       select id from w;`,
      { name, user_id: owner.id },
    );
    this.workspaces.push(id);
    return id;
  }

  installPack(pack: string, workspaceId: string, owner: Login): void {
    execFileSync('packs/install.sh', [pack, workspaceId, owner.id], { cwd: v2Dir, stdio: ['ignore', 'ignore', 'pipe'] });
  }

  member(workspaceId: string, login: Login, role: Role): void {
    sql(`insert into core.members (workspace_id, user_id, role) values (:'workspace_id', :'user_id', :'role');`, {
      workspace_id: workspaceId,
      user_id: login.id,
      role,
    });
  }

  setMembership(workspaceId: string, login: Login, change: { role?: Role; deactivated?: boolean }): void {
    sql(
      `update core.members set role = coalesce(nullif(:'role', ''), role),
              deactivated_at = case when :'deactivated' = 'yes' then now() when :'deactivated' = 'no' then null else deactivated_at end
        where workspace_id = :'workspace_id' and user_id = :'user_id';`,
      {
        workspace_id: workspaceId,
        user_id: login.id,
        role: change.role ?? '',
        deactivated: change.deactivated === undefined ? '' : change.deactivated ? 'yes' : 'no',
      },
    );
  }

  client(): CrmClient {
    const { API_URL, ANON_KEY } = stack();
    return createCrmClient({ url: API_URL, anonKey: ANON_KEY });
  }

  async session(login: Login, memory?: WorkspaceMemory): Promise<CrmSession> {
    const session = new CrmSession(this.client(), memory);
    this.sessions.push(session);
    await session.signIn(login.email, login.password);
    return session;
  }

  async cleanup(): Promise<void> {
    for (const session of this.sessions) {
      await session.client.supabase.removeAllChannels();
      session.stop();
    }
    for (const id of this.workspaces) sql(`delete from core.workspaces where id = :'id';`, { id });
    for (const login of this.logins) await admin(`users/${login.id}`, { method: 'DELETE' });
  }
}
