import { renameSync } from 'node:fs';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';

// index.html in the root is the finished page that GitHub Pages serves (`npm run release`), so the source is app.html.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile(), { name: 'as-index', closeBundle: () => renameSync('dist/app.html', 'dist/index.html') }],
  server: { open: '/app.html' },
  // legal comments stay in the page: the licences of others ask for it
  build: { target: 'es2022', rollupOptions: { input: 'app.html', output: { comments: { legal: true } } } },
  test: { include: ['src/**/*.test.ts'], testTimeout: 30_000, maxWorkers: 4 },
});
