import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  clean: true,
  fixedExtension: false,
  deps: {
    neverBundle: ['node:sqlite'],
    // The installed app has no node_modules beside the daemon.
    alwaysBundle: ['@kumpanya/protocol', 'ws', 'zod'],
  },
});
