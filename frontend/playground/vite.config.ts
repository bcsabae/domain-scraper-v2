import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { aliases } from '../aliases.ts';

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: { alias: aliases },
  server: { port: 5180, strictPort: true },
});
