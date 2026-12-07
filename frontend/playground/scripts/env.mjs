import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const v2Dir = fileURLToPath(new URL('../../..', import.meta.url));
const status = JSON.parse(execFileSync('npx', ['supabase', 'status', '-o', 'json'], { cwd: v2Dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
writeFileSync(
  fileURLToPath(new URL('../.env.local', import.meta.url)),
  `VITE_SUPABASE_URL=${status.API_URL}\nVITE_SUPABASE_ANON_KEY=${status.ANON_KEY}\n`,
);
console.log('playground/.env.local written for', status.API_URL);
