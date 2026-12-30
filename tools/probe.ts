/**
 * Was bringt es, wenn etwas fehlt? node tools/probe.ts [--cam id] [--gl] [--frames 60]
 * Misst je Versuch die GPU-Zeit und direkt davor den unveränderten Stand, weil der Mac unter Last langsamer wird.
 */
import { parseArgs } from 'node:util';
import { selectCameras } from './lib/cameras.ts';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';

const { values } = parseArgs({ options: gameFlags });
const frames = parsePositive('frames', values.frames ?? '60');

type Change = (app: NonNullable<Window['__game']>['app']) => () => void;
/** Jeder Versuch gibt zurück, wie er sich rückgängig machen lässt. Läuft in der Seite. */
const TRIALS: Record<string, Change> = {
  'ohne Sonnenschatten': (app) => {
    const lights = app.scene.children.filter((o) => o.name === 'Sonne' && o.castShadow);
    for (const light of lights) light.castShadow = false;
    return () => { for (const light of lights) light.castShadow = true; };
  },
  'Texturen ohne Anisotropie': (app) => {
    const changed = new Map<{ anisotropy: number; needsUpdate: boolean }, number>();
    const look = (value: unknown, depth: number): void => {
      if (!value || typeof value !== 'object' || depth > 14 || seen.has(value)) return;
      seen.add(value);
      if ('isTexture' in value) {
        const map = value as unknown as { anisotropy: number; needsUpdate: boolean };
        if (map.anisotropy > 1) changed.set(map, map.anisotropy);
        return;
      }
      if ('isNode' in value || Array.isArray(value) || depth === 0) for (const next of Object.values(value)) look(next, depth + 1);
    };
    const seen = new Set<object>();
    app.scene.traverse((o) => {
      const material = (o as unknown as { material?: object }).material;
      if (material) look(material, 0);
    });
    for (const map of changed.keys()) { map.anisotropy = 1; map.needsUpdate = true; }
    return () => { for (const [map, value] of changed) { map.anisotropy = value; map.needsUpdate = true; } };
  },
};

const rows = await withGame(
  { gl: values.gl, query: Object.fromEntries(new URLSearchParams(values.query)), scale: parsePositive('scale', values.scale), ...parseSize(values.size), uncapped: true },
  async (page) => {
    const found = [];
    for (const cam of selectCameras(values.cam)) {
      await page.evaluate(([id, n]) => window.__game!.goTo(id, n), [cam, frames] as const);
      for (const [name, change] of Object.entries(TRIALS)) {
        const [before, after] = await page.evaluate(async ([code, n]) => {
          const game = window.__game!;
          const plain = await game.measure(n);
          // oxlint-disable-next-line typescript/no-implied-eval -- der Code steht oben in TRIALS
          const undo = (new Function(`return ${code}`)() as Change)(game.app);
          await game.measure(Math.min(n, 20));
          const changed = await game.measure(n);
          undo();
          await game.measure(Math.min(n, 20));
          return [plain, changed].map((m) => (m.gpuMs ?? m.frameMs).median);
        }, [String(change), frames] as const) as [number, number];
        found.push({ Ansicht: cam, Versuch: name, vorher: +before.toFixed(1), nachher: +after.toFixed(1), Gewinn: +(before - after).toFixed(1) });
      }
    }
    return found;
  },
);
console.table(rows);
