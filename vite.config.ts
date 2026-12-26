import { defineConfig } from 'vite';

export default defineConfig({
  // Relative Pfade, damit der Build aus jedem Ordner läuft.
  base: './',
  build: { target: 'es2024', chunkSizeWarningLimit: 2000 },
});
