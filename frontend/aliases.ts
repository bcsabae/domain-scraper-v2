import { fileURLToPath } from 'node:url';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export const aliases = [
  { find: /^@crm\/api-types$/, replacement: here('../types/api_v1.ts') },
  { find: /^@crm\/core$/, replacement: here('packages/core/src/index.ts') },
  { find: /^@crm\/vue$/, replacement: here('packages/vue/src/index.ts') },
  { find: /^@crm\/ui$/, replacement: here('packages/ui/src/index.ts') },
  { find: /^@crm\/ui\/styles\.css$/, replacement: here('packages/ui/src/styles.css') },
];
