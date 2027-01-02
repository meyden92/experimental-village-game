import { defineConfig } from 'vite';
import { packedTextures } from './tools/lib/textures.ts';
import { reports } from './tools/lib/reports.ts';

/**
 * Alle Zusätze von three.js, die das Spiel lädt. Fehlt hier einer, findet Vite ihn erst beim Start und packt mittendrin neu:
 * Dann laufen zwei Fassungen von three.js, und das Bild bleibt bis zum Neuladen schwarz. tests/vite-config.test.ts prüft die Liste.
 */
const ADDONS = [
  'three/addons/controls/FlyControls.js',
  'three/addons/libs/meshopt_decoder.module.js',
  'three/addons/loaders/GLTFLoader.js',
  'three/addons/loaders/KTX2Loader.js',
  'three/addons/math/Halton.js',
  'three/addons/tsl/display/BloomNode.js',
  'three/addons/tsl/display/GTAONode.js',
  'three/addons/tsl/display/TAAUNode.js',
  'three/addons/tsl/utils/TAAUtils.js',
  'three/addons/utils/BufferGeometryUtils.js',
  'three/addons/utils/Reprojection.js',
  'three/addons/utils/SkeletonUtils.js',
];

export default defineConfig({
  plugins: [reports(), packedTextures()],
  // Relative Pfade, damit der Build aus jedem Ordner läuft.
  base: './',
  build: { target: 'es2024', chunkSizeWarningLimit: 2000 },
  // Im Spielordner liegen unter welt/ auch Klone mit eigenen Paketen. Ohne die beiden Angaben nimmt Vite
  // three.js teils von dort: Zwei Fassungen im selben Spiel ergeben ein schwarzes Bild.
  optimizeDeps: { entries: ['index.html'], include: ['three/webgpu', 'three/tsl', ...ADDONS] },
  resolve: { dedupe: ['three', 'three-mesh-bvh'] },
  server: { watch: { ignored: ['**/welt/**'] } },
});
