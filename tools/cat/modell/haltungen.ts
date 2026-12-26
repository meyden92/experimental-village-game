/** Schreibt die Haltungen aus allen Gangarten für rig.py: node tools/cat/modell/haltungen.ts <haltungen.json> */
import { writeFileSync } from 'node:fs';
import { strideLength } from '../../../src/cat/gait.ts';
import type { Animator, Rest } from '../../../src/cat/model/animator.ts';
import type { CatPose } from '../../../src/cat/cat-model.ts';
import type { Rig } from '../../../src/cat/model/rig.ts';
import { run } from '../haltung.ts';

const round = (n: number) => Math.round(n * 1e5) / 1e5;
const poses: Record<string, number[]>[] = [];
const rest: Record<string, number[]> = {};
const names: string[] = [];
/** Je Gelenk Drehung und Lage in den Achsen des Modells, siehe `Joint` */
const keep = (name: string, animator: Animator) => {
  const pose: Record<string, number[]> = {};
  for (const { bone, rest: at, turn, position } of (animator as unknown as { rig: Rig }).rig.joints) {
    rest[bone.name] = at.toArray().map(round);
    pose[bone.name] = [...turn.toArray(), ...position.toArray()].map(round);
  }
  names.push(name);
  poses.push(pose);
};
const gaits: [string, Partial<CatPose>, number][] = [
  ['gehen', { speed: 0.8 }, 14], ['traben', { speed: 2.2 }, 24], ['rennen', { speed: 6.5 }, 32], ['schleichen', { speed: 0.6, low: true }, 10], ['kurve', { speed: 2.2, yawRate: 2 }, 12], ['kurve', { speed: 2.2, yawRate: -2 }, 12], ['galopp', { speed: 4 }, 16], ['schwimmen', { speed: 0.75, swim: true }, 10],
];
for (const [name, pose, count] of gaits) {
  // Ein Bild dauert 1/60 s. Mehr Haltungen als Bilder je Zyklus kommen aus mehreren Zyklen, die nicht im Takt der Bilder liegen.
  const cycle = strideLength(pose.speed!) / pose.speed!;
  const cycles = Math.ceil(count / (cycle * 60)) + 1;
  let taken = 0;
  run({ pose, seconds: 2 + cycle * cycles, each(t, _object, animator) {
    if (taken < count && t >= 2 + (taken * cycle * cycles) / count) keep(`${name}${taken++}`, animator);
  } });
}
// Ruhehaltungen sieht man lange, deshalb zählen sie mehrfach.
for (const name of ['stand', 'sit', 'lie'] as Rest[]) {
  const { animator } = run({ seconds: 5, rest: name });
  for (let i = 0; i < 6; i++) keep(name, animator);
}
keep('absprung', run({ pose: { mode: 'leap', speed: 2, verticalSpeed: 2.5 }, seconds: 0.25 }).animator);
keep('fallen', run({ pose: { mode: 'air', speed: 2, verticalSpeed: -3 }, seconds: 0.4 }).animator);
writeFileSync(process.argv[2]!, JSON.stringify({ rest, names, poses }));
console.log(names.length, 'Haltungen');
