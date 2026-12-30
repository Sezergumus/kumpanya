import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const protocolEntry = path.resolve(__dirname, '../../packages/protocol/src/index.ts');

export default defineConfig({
  root: path.resolve(__dirname, 'src/renderer'),
  resolve: {
    alias: {
      '@kumpanya/protocol': protocolEntry,
    },
  },
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: false,
  },
});
