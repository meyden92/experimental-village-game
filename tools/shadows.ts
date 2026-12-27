/**
 * Was kostet es, die Sonnenkarten zu zeichnen? Vergleicht ganze Bilder, in denen je eine Karte in jedem Bild neu entsteht.
 * Die Zeit je Durchgang taugt dafür nicht: Der erste Durchgang wartet auf das Bild davor und sieht zu teuer aus.
 * Aufruf: node tools/shadows.ts [gl] kamera …
 */
import { withGame } from './lib/game.ts';

const args = process.argv.slice(2);
const gl = args[0] === 'gl';
if (gl) args.shift();
await withGame({ gl, width: gl ? 320 : 1600, height: gl ? 180 : 900, scale: gl ? 1 : 2, uncapped: true }, async (page) => {
  for (const cam of args) {
    const rows = await page.evaluate(async ([view, n]: readonly [string, number]) => {
      const game = window.__game!, { app } = game;
      await game.goTo(view, n * 3);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const shadow = (app.scene.children.find((o) => o.name === 'Sonne' && 'shadow' in o) as any).shadow.shadowNode;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const maps: any[] = shadow.cascades;
      const places = maps.map((map) => map.place);
      const masks = maps.map((map) => map.light.shadow.camera.layers.mask);
      /** `drawn`: Nummer der Karte, die in jedem Bild neu entsteht; `empty`: ohne Inhalt */
      const cost = async (drawn: number, empty = false) => {
        maps.forEach((map, i) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          map.place = function (camera: any, axes: any, ground: any) { return i === drawn ? places[i].call(this, camera, axes, ground, true, false, false) : false; };
          map.light.shadow.camera.layers.mask = empty && i === drawn ? 1 << 30 : masks[i];
        });
        await game.measure(4);
        const { gpuMs, frameMs, triangles } = await game.measure(n);
        return { ms: gpuMs?.median ?? frameMs.median, triangles };
      };
      const found = [];
      for (const [i, map] of maps.entries()) {
        const before = await cost(-1), full = await cost(i), empty = await cost(i, true), after = await cost(-1);
        const none = (before.ms + after.ms) / 2;
        found.push({
          Karte: `${map.size.radius} m, ${map.size.mapSize}`, 'Bild ohne Karte ms': +none.toFixed(1), 'Karte ms': +(full.ms - none).toFixed(1),
          'leere Karte ms': +(empty.ms - none).toFixed(1), Dreiecke: full.triangles - before.triangles,
        });
      }
      maps.forEach((map, i) => { map.place = places[i]; map.light.shadow.camera.layers.mask = masks[i]; });
      return found;
    }, [cam, gl ? 2 : 40] as const);
    console.log(cam);
    console.table(rows);
  }
});
