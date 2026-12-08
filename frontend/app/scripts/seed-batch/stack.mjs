import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function readEnvFile(path) {
  if (!existsSync(path)) return {};
  return Object.fromEntries(
    readFileSync(path, 'utf8')
      .split('\n')
      .filter((line) => line.includes('=') && !line.trimStart().startsWith('#'))
      .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
  );
}

export function appendEnvFile(path, values) {
  const current = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const separator = current === '' || current.endsWith('\n') ? '' : '\n';
  appendFileSync(path, separator + Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join(''), { mode: 0o600 });
}

export function stackStatus(v2Dir) {
  const output = execFileSync('npx', ['supabase', 'status', '-o', 'json'], { cwd: v2Dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return JSON.parse(output);
}

function dbContainer() {
  const names = execFileSync('docker', ['ps', '--filter', 'name=supabase_db_', '--format', '{{.Names}}'], { encoding: 'utf8' }).trim();
  if (!names) throw new Error('No local Supabase database is running; start it with: npx supabase start (in v2/)');
  return names.split('\n')[0];
}

export function requireUuids(values) {
  const bad = values.find((value) => !UUID.test(value));
  if (bad !== undefined) throw new Error(`not a uuid: ${bad}`);
  return values;
}

export function runSql(sql, variables) {
  const flags = Object.entries(variables).flatMap(([name, value]) => ['-v', `${name}=${value}`]);
  return execFileSync('docker', ['exec', '-i', dbContainer(), 'psql', '-U', 'postgres', '-tA', '-q', '-v', 'ON_ERROR_STOP=1', ...flags], {
    input: sql,
    encoding: 'utf8',
  }).trim();
}
