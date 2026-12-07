import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const MIGRATIONS = resolve(process.cwd(), '../supabase/migrations');

export function latestFunctionBody(name: string): string {
  const definition = new RegExp(`create (?:or replace )?function ${name.replace('.', '\\.')}\\(\\)[\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`, 'g');
  const bodies = readdirSync(MIGRATIONS)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .flatMap((file) => [...readFileSync(resolve(MIGRATIONS, file), 'utf8').matchAll(definition)].map((match) => match[1] ?? ''));
  const latest = bodies.at(-1);
  if (latest === undefined) throw new Error(`${name}() not found in the migrations`);
  return latest;
}
