/**
 * Bildzeit der Kamerafahrten, die nicht an der Katze hängen: node tools/mischief/fahrten.ts [Szene] [x,Höhe,z,Zielx,Zielhöhe,Zielz,Winkel:… weitere Fahrten zum Vergleich]
 * Jede Fahrt läuft zweimal. Beim ersten Mal laden Shader und Kacheln noch, das zweite zählt.
 */
import type { Pose, SceneScript, Shot } from '../../src/story/scenes.ts';
import { hasGraphicsCard, withGame } from '../lib/game.ts';

const [name = 'anfang', ...more] = process.argv.slice(2);
const pose = (text: string): Pose => {
  const [x, h, z, u, v, w, fov] = text.split(',').map(Number) as [number, number, number, number, number, number, number];
  return { eye: [x, h, z], look: [u, v, w], fov };
};
await withGame({ gl: !hasGraphicsCard, width: 1600, height: 900, scale: hasGraphicsCard ? 2 : 1, uncapped: true }, async (page) => {
  const own = await page.evaluate(async (id) => {
    const { SCENES } = await import(/* @vite-ignore */ '/src/story/scenes.ts' as string);
    return SCENES.find((s: SceneScript) => s.id === id).shots as Shot[];
  }, name);
  const shots: { label: string; shot: Shot }[] = [
    ...own.flatMap((shot, i) => (shot.cat ? [] : [{ label: `${name} ${i + 1}`, shot: { ...shot, glide: false } }])),
    ...more.map((text, i) => {
      const [from, to] = text.split(':').map(pose) as [Pose, Pose];
      return { label: `Vergleich ${i + 1}`, shot: { seconds: 6, from, to } };
    }),
  ];
  const rows: Record<string, unknown> = {};
  for (const round of [1, 2]) for (const { label, shot } of shots) {
    const quarters = await page.evaluate(async (shot) => {
      const load = (path: string) => import(/* @vite-ignore */ path);
      const { app } = window.__game!;
      const { Scene } = await load('/src/story/scene.ts');
      await app.prepare(-592, -510, 150);
      const scene = new Scene({ id: 'fahrt', shots: [shot] }, {
        camera: app.camera, groundAt: (x: number, z: number) => app.ground.heightAt(x, z), cat: () => null,
        homeView: () => ({ position: app.camera.position, quaternion: app.camera.quaternion, fov: app.camera.fov }),
      });
      const gaps: number[][] = [[], [], [], []];
      let time = 0;
      let last = await new Promise<number>(requestAnimationFrame);
      for (let i = 0; time < shot.seconds - 0.1; i++) {
        const now = await new Promise<number>(requestAnimationFrame);
        const dt = (now - last) / 1000;
        last = now;
        if (i > 8) gaps[Math.min(3, Math.floor((time / shot.seconds) * 4))]!.push(dt * 1000);
        time += Math.min(dt, 0.1);
        scene.update(Math.min(dt, 0.1), { jump: false, meow: false });
        app.step(dt);
      }
      return gaps.map((list) => {
        const sorted = list.toSorted((a, b) => a - b);
        const at = (share: number) => Math.round(sorted[Math.floor(sorted.length * share)] ?? 0);
        return `${at(0.5)} / ${at(0.95)}`;
      });
    }, shot);
    rows[`${label}, Lauf ${round}`] = Object.fromEntries(quarters.map((q, i) => [`Viertel ${i + 1}`, q]));
  }
  console.log('Bild ms, Mitte / 95 %');
  console.table(rows);
});
