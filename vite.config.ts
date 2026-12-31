import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: { target: 'es2022' },
  test: { include: ['src/**/*.test.ts'], testTimeout: 30_000, maxWorkers: 4 },
});
