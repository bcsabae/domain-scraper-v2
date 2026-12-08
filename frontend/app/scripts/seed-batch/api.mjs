import { createClient } from '@supabase/supabase-js';

const WORKSPACE_HEADER = 'x-workspace-id';
const PAGE_SIZE = 1000;

export async function signIn(url, anonKey, email, password) {
  const supabase = createClient(url, anonKey, { db: { schema: 'api_v1' }, auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign-in failed for ${email}: ${error.message}`);
  return supabase;
}

function failure(what, error) {
  return new Error(`${what}: ${error.message}${error.details ? ` (${error.details})` : ''}`);
}

async function readAll(build) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await build().range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

export function workspaceApi(supabase, workspaceId) {
  const call = async (name, args) => {
    const { data, error } = await supabase.rpc(name, args).setHeader(WORKSPACE_HEADER, workspaceId);
    if (error) throw failure(name, error);
    return data;
  };
  const read = async (view, query = (q) => q) => {
    try {
      return await readAll(() => query(supabase.from(view).select('*')).setHeader(WORKSPACE_HEADER, workspaceId));
    } catch (error) {
      throw failure(view, error);
    }
  };
  return { call, read };
}

export async function workspaceIdByName(supabase, name) {
  const { data, error } = await supabase.from('workspaces').select('id, name');
  if (error) throw failure('workspaces', error);
  const workspace = data.find((row) => row.name === name);
  if (!workspace) throw new Error(`No workspace named "${name}" for this login.`);
  return workspace.id;
}
