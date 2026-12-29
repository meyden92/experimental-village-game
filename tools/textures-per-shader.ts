/**
 * Zählt die Texturen je Shader: node tools/textures-per-shader.ts [hoch] [--cam id] [--gl]
 * WebGPU erlaubt 16. Darüber bleibt das Bild leer, und in WebGL merkt man es nicht, wenn dort 32 erlaubt sind.
 * Zählt nur, was an den Kamerapunkten gezeichnet wird. Endet mit Fehler, wenn ein Shader mehr braucht.
 */
import { parseArgs } from 'node:util';
import { selectCameras } from './lib/cameras.ts';
import { withGame } from './lib/game.ts';

const LIMIT = 16;
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { gl: { type: 'boolean', default: false }, cam: { type: 'string', multiple: true, default: ['ort-3-wiese-hinter-19a'] } },
});

type Bound = { material?: { name: string; type: string }; object?: { name: string }; getBindings(): { bindings: { isSampledTexture?: boolean; texture?: { name: string } }[] }[] };
type Row = { textures: number; shader: string; names: string[] };

let over = false;
for (const stage of positionals.length > 0 ? positionals : ['mac', 'hoch', 'max']) {
  const rows = await withGame({ gl: values.gl, query: { stufe: stage }, width: 320, height: 180, scale: 1 }, async (page): Promise<Row[]> => {
    page.setDefaultTimeout(1_200_000);
    for (const cam of selectCameras(values.cam)) await page.evaluate((id) => window.__game!.goTo(id, 2), cam);
    return page.evaluate(() => {
      // Interna von three r188: je gezeichnetem Netz ein RenderObject mit seinen Bindungen
      const { _objects } = window.__game!.app.renderer as unknown as { _objects: { _renderObjects: Set<Bound> } };
      const most = new Map<string, Row>();
      for (const drawn of _objects._renderObjects) {
        const names = drawn.getBindings().flatMap((group) => group.bindings.filter((b) => b.isSampledTexture).map((b) => b.texture?.name || '(ohne Namen)'));
        const shader = `${drawn.material?.name || drawn.material?.type}, ${drawn.object?.name || 'ohne Namen'}`;
        if (names.length > (most.get(shader)?.textures ?? 0)) most.set(shader, { textures: names.length, shader, names });
      }
      return [...most.values()].sort((a, b) => b.textures - a.textures).slice(0, 6);
    });
  });
  console.log(`Stufe ${stage}`);
  for (const { textures, shader, names } of rows) {
    if (textures > LIMIT) over = true;
    console.log(`  ${textures > LIMIT ? 'ZU VIELE ' : ''}${textures}  ${shader}: ${names.join(', ')}`);
  }
}
if (over) process.exitCode = 1;
