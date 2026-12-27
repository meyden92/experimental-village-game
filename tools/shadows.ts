/** Was kostet jede Sonnenkarte und das Hauptbild, und welche Gruppe wie viel davon? node schatten.ts [gl] kamera … (im Klon aufrufen) */
import { withGame } from './lib/game.ts';
const args = process.argv.slice(2);
const gl = args[0] === 'gl';
if (gl) args.shift();
await withGame({ gl, width: gl ? 320 : 1600, height: gl ? 180 : 900, scale: gl ? 1 : 2, uncapped: true }, async (page: any) => {
  for (const cam of args) {
    const at = cam.includes(',') ? (([x, y, z, tx, ty, tz]) => ({ position: [x, y, z], target: [tx, ty, tz], fov: 55 }))(cam.split(',').map(Number)) : cam;
    const rows = await page.evaluate(async ([view, n]: [any, number]) => {
      const game = (window as any).__game, { app } = game;
      if (typeof view === 'string') await game.goTo(view, n * 3); else await game.look(view, n * 3);
      const sun = app.scene.children.find((o: any) => o.name === 'Sonne' && o.shadow);
      const shadow = sun.shadow.shadowNode;
      for (const c of shadow.cascades) { const map = c.node.shadowMap; for (const t of [map.texture, map.depthTexture]) if (t) t.name = `Karte ${c.size.radius} m`; }
      const place = shadow.place;
      // Alle Karten in jedem Bild
      shadow.place = function (...a: any[]) { this.forced = true; return place.apply(this, a); };
      const pick = async () => {
        const found: Record<string, number> = {};
        for (const p of await game.passes(n)) if (/^(Karte|output)/.test(p.name)) found[p.name.replace(/ \d+x\d+$/, '')] = p.gpuMs;
        return found;
      };
      const out: any[] = [];
      let plain = await pick();
      out.push({ Teil: 'alles', ...plain });
      const open = [...app.scene.children];
      for (let o = open.shift(); o; o = open.shift()) {
        if (!o.visible || o.isLight) continue;
        if (o.children.length > 0 && (!o.name || /Pflanzen|Welt|Hof/.test(o.name)) && !o.isMesh) { if (o.children.length < 14) { open.push(...o.children); continue; } }
        o.visible = false;
        const without = await pick();
        o.visible = true;
        const cost = Object.fromEntries(Object.entries(plain).map(([k, v]) => [k, v - (without[k] ?? 0)]));
        if (Object.values(cost).some((v) => Math.abs(v) > 0.4)) out.push({ Teil: `${o.parent?.name ?? ''}/${o.name || o.type}`, ...cost });
        if (out.length % 6 === 0) plain = await pick();
      }
      shadow.place = place;
      return out.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(1) : v])));
    }, [at, gl ? 2 : 14]);
    console.log(cam);
    console.table(rows);
  }
});
