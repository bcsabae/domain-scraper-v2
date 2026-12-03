import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const outputPath = fileURLToPath(new URL('../types/api_v1.ts', import.meta.url));
const types = execFileSync('npx', ['supabase', 'gen', 'types', 'typescript', '--schema', 'api_v1'], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
});
writeFileSync(outputPath, types);
