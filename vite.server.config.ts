import { defineConfig } from 'vite';

// Turns the server and the bots into plain JavaScript, because older versions
// of Node.js cannot run TypeScript files directly.
export default defineConfig({
  build: {
    ssr: true,
    outDir: 'build',
    emptyOutDir: true,
    rollupOptions: { input: { main: 'server/main.ts', bots: 'scripts/bots.ts' } },
  },
});
