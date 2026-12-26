import { defineConfig } from 'vite';
import { packedTextures } from './tools/lib/textures.ts';
import { reports } from './tools/lib/reports.ts';

export default defineConfig({
  plugins: [reports(), packedTextures()],
  // Relative Pfade, damit der Build aus jedem Ordner läuft.
  base: './',
  build: { target: 'es2024', chunkSizeWarningLimit: 2000 },
  // Im Spielordner liegen unter welt/ auch Klone mit eigenen Paketen. Ohne die beiden Angaben nimmt Vite
  // three.js teils von dort: Zwei Fassungen im selben Spiel ergeben ein schwarzes Bild.
  optimizeDeps: { entries: ['index.html'] },
  resolve: { dedupe: ['three', 'three-mesh-bvh'] },
  server: { watch: { ignored: ['**/welt/**'] } },
});
