import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const v2Dir = fileURLToPath(new URL('../..', import.meta.url));
const status = JSON.parse(execFileSync('npx', ['supabase', 'status', '-o', 'json'], { cwd: v2Dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const target = process.argv[2];
if (!target || !existsSync(fileURLToPath(new URL(`../${target}/package.json`, import.meta.url)))) throw new Error('usage: node scripts/env.mjs <app folder>');
writeFileSync(
  fileURLToPath(new URL(`../${target}/.env.local`, import.meta.url)),
  `VITE_SUPABASE_URL=${status.API_URL}\nVITE_SUPABASE_ANON_KEY=${status.ANON_KEY}\n`,
);
console.log(`${target}/.env.local written for`, status.API_URL);
