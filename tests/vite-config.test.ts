import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { optimizeDeps, resolveConfig } from 'vite';
import { expect, test } from 'vitest';

test('ein Klon mit eigenen Paketen im Spielordner liefert dem Spiel kein zweites three.js', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vite-')));
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  try {
    for (const folder of ['', 'welt/hof/klon/']) {
      write(`${folder}package.json`, '{"type":"module"}');
      write(`${folder}index.html`, '<script type="module" src="./main.js"></script>');
      write(`${folder}main.js`, "import 'three';");
      write(`${folder}node_modules/three/package.json`, '{"name":"three","version":"1.0.0","type":"module","exports":"./index.js"}');
      write(`${folder}node_modules/three/index.js`, 'export const three = 1;');
    }
    // Ein Paket, das nur der Klon hat, zeigt, dass Vite ihn gar nicht erst durchsucht.
    write('welt/hof/klon/main.js', "import 'three'; import 'nur-im-klon';");
    write('welt/hof/klon/node_modules/nur-im-klon/package.json', '{"name":"nur-im-klon","version":"1.0.0","type":"module","exports":"./index.js"}');
    write('welt/hof/klon/node_modules/nur-im-klon/index.js', 'export const x = 1;');

    const config = await resolveConfig({ root, configFile: resolve('vite.config.ts'), logLevel: 'silent' }, 'serve');
    const { optimized } = await optimizeDeps(config, true);
    expect(Object.values(optimized).map(({ id, src }) => [id, src])).toEqual([['three', join(root, 'node_modules/three/index.js')]]);
  } finally {
    rmSync(root, { recursive: true });
  }
});
