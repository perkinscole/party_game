import { defineConfig } from 'vite';

export default defineConfig({
  root: 'client',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // Three.js and Rapier are only loaded by the big screen, from localhost.
    chunkSizeWarningLimit: 6000,
    rollupOptions: { input: ['client/index.html', 'client/host.html'] },
  },
});
