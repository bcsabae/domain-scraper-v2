import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';
import { aliases } from './aliases.ts';

export default defineConfig({
  plugins: [vue()],
  resolve: { alias: aliases },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'happy-dom',
          include: ['packages/*/test/**/*.test.ts', 'app/test/**/*.test.ts'],
          exclude: ['packages/*/test/integration/**'],
          setupFiles: ['./vitest.setup.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          environment: 'node',
          include: ['packages/*/test/integration/**/*.test.ts'],
          testTimeout: 30000,
          expect: { poll: { timeout: 5000 } },
          hookTimeout: 60000,
          fileParallelism: false,
        },
      },
    ],
  },
});
