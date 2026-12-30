import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  clean: true,
  fixedExtension: false,
  deps: {
    neverBundle: ['node:sqlite', 'ws', 'zod'],
    alwaysBundle: ['@kumpanya/protocol'],
  },
});
