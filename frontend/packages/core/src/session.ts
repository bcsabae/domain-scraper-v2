import type { Role } from './api';
import { setClientScope, type CrmClient } from './client';
import { CrmError, toCrmError } from './errors';

export type SessionStatus = 'loading' | 'signed_out' | 'no_access' | 'choosing_workspace' | 'ready';

export interface SessionUser {
  readonly id: string;
  readonly email: string | null;
}

export interface Workspace {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
}

export interface SessionState {
  readonly status: SessionStatus;
  readonly user: SessionUser | null;
  readonly workspaces: readonly Workspace[];
  readonly workspace: Workspace | null;
}

export interface WorkspaceMemory {
  read(userId: string): string | null;
  write(userId: string, workspaceId: string | null): void;
}

export const noWorkspaceMemory: WorkspaceMemory = { read: () => null, write: () => {} };

const APP_ROLES: ReadonlySet<string> = new Set(['owner', 'member', 'integration']);

const SIGNED_OUT: SessionState = { status: 'signed_out', user: null, workspaces: [], workspace: null };

const MEMBERSHIP_REASONS: ReadonlySet<string> = new Set(['not_a_member', 'forbidden']);

export class CrmSession {
  private current: SessionState = { ...SIGNED_OUT, status: 'loading' };
  private readonly listeners = new Set<(state: SessionState) => void>();
  private stopAuthListener: (() => void) | null = null;
  private loadToken = 0;
  private ownSignIn = false;

  constructor(
    readonly client: CrmClient,
    private readonly memory: WorkspaceMemory = noWorkspaceMemory,
  ) {}

  get state(): SessionState {
    return this.current;
  }

  get role(): Role | null {
    return this.current.workspace?.role ?? null;
  }

  subscribe(listener: (state: SessionState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async start(): Promise<SessionState> {
    this.listenToAuth();
    const { data, error } = await this.client.supabase.auth.getSession();
    if (error || !data.session) return this.reset();
    return this.loadWorkspaces({ id: data.session.user.id, email: data.session.user.email ?? null });
  }

  stop(): void {
    this.stopAuthListener?.();
    this.stopAuthListener = null;
    this.listeners.clear();
  }

  async signIn(email: string, password: string): Promise<SessionState> {
    this.listenToAuth();
    this.ownSignIn = true;
    try {
      const { data, error } = await this.client.supabase.auth.signInWithPassword({ email, password });
      if (error) throw toCrmError(error);
      return await this.loadWorkspaces({ id: data.user.id, email: data.user.email ?? null });
    } finally {
      this.ownSignIn = false;
    }
  }

  async signOut(): Promise<SessionState> {
    const { error } = await this.client.supabase.auth.signOut({ scope: 'local' });
    const state = this.reset();
    if (error) throw toCrmError(error);
    return state;
  }

  selectWorkspace(id: string): SessionState {
    const workspace = this.current.workspaces.find((w) => w.id === id);
    if (!workspace) throw new CrmError('forbidden', '42501', 'not_a_member', id);
    if (this.current.user) this.memory.write(this.current.user.id, workspace.id);
    return this.apply({ ...this.current, status: 'ready', workspace });
  }

  async refreshWorkspaces(): Promise<SessionState> {
    if (!this.current.user) return this.current;
    const { data } = await this.client.supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return this.reset();
    if (user.id !== this.current.user.id) {
      await this.switchUser({ id: user.id, email: user.email ?? null });
      return this.current;
    }
    return this.loadWorkspaces(this.current.user);
  }

  async handleError(error: unknown): Promise<void> {
    const crmError = toCrmError(error);
    if (crmError.kind === 'auth') {
      await this.signOut().catch(() => undefined);
      return;
    }
    if (crmError.code === '42501' && MEMBERSHIP_REASONS.has(crmError.reason)) {
      await this.refreshWorkspaces().catch(() => undefined);
    }
  }

  private listenToAuth(): void {
    if (this.stopAuthListener) return;
    const { data } = this.client.supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setTimeout(() => this.reset(), 0);
        return;
      }
      const user = session?.user;
      if (event === 'INITIAL_SESSION' || this.current.status === 'loading') return;
      if (!user || this.ownSignIn || user.id === this.current.user?.id) return;
      this.apply({ status: 'loading', user: null, workspaces: [], workspace: null });
      setTimeout(() => void this.switchUser({ id: user.id, email: user.email ?? null }), 0);
    });
    this.stopAuthListener = () => data.subscription.unsubscribe();
  }

  private async switchUser(user: SessionUser): Promise<void> {
    this.apply({ status: 'loading', user: null, workspaces: [], workspace: null });
    try {
      await this.loadWorkspaces(user);
    } catch {
      this.reset();
    }
  }

  private async loadWorkspaces(user: SessionUser): Promise<SessionState> {
    const token = ++this.loadToken;
    const { data, error } = await this.client.supabase.from('workspaces').select('id,name,role').order('name');
    if (error) throw toCrmError(error);
    if (token !== this.loadToken) return this.current;
    const workspaces = (data ?? [])
      .filter((w): w is { id: string; name: string; role: Role } => w.role !== null && APP_ROLES.has(w.role))
      .map(({ id, name, role }) => ({ id, name, role }));
    if (workspaces.length === 0) return this.apply({ status: 'no_access', user, workspaces, workspace: null });
    const sameUser = this.current.user?.id === user.id;
    const choice = this.pickWorkspace(workspaces, user.id, sameUser ? this.current.workspace?.id : undefined);
    if (!choice) return this.apply({ status: 'choosing_workspace', user, workspaces, workspace: null });
    return this.apply({ status: 'ready', user, workspaces, workspace: choice });
  }

  private pickWorkspace(workspaces: readonly Workspace[], userId: string, currentId: string | undefined): Workspace | null {
    for (const id of [currentId, this.memory.read(userId)]) {
      const match = workspaces.find((w) => w.id === id);
      if (match) return match;
    }
    return workspaces.length === 1 ? (workspaces[0] ?? null) : null;
  }

  private reset(): SessionState {
    this.loadToken += 1;
    if (this.current.user) this.memory.write(this.current.user.id, null);
    return this.apply(SIGNED_OUT);
  }

  private apply(state: SessionState): SessionState {
    const ready = state.status === 'ready';
    setClientScope(this.client, { workspaceId: ready ? (state.workspace?.id ?? null) : null, ready });
    this.current = state;
    for (const listener of this.listeners) listener(state);
    return state;
  }
}
