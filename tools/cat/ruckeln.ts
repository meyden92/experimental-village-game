/** Misst, welche Gelenke von Bild zu Bild am stärksten rucken: node tools/cat/ruckeln.ts. Angaben in Grad, um die sich die Drehung je Bild ändert (60 Bilder je Sekunde). */
import * as THREE from 'three/webgpu';
import { run, type Trial } from './haltung.ts';
import { play } from './spielen.ts';

const JOINTS = /^(hips|spine|chest|neck|head|arm|forearm|hand|fingers|thigh|shin|foot|toes|scapula)/;

function meter() {
  const seen = new Map<string, THREE.Quaternion[]>();
  const worst = new Map<string, number>();
  const when = new Map<string, string>();
  const each: NonNullable<Trial['each']> = (t, object, _animator, bones) => {
    const home = object.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const [name, bone] of bones) {
      if (!JOINTS.test(name)) continue;
      const past = seen.get(name) ?? seen.set(name, []).get(name)!;
      past.push(bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(home));
      if (past.length < 3) continue;
      const step = (a: THREE.Quaternion, b: THREE.Quaternion) => b.clone().multiply(a.clone().invert());
      const jerk = (step(past[0]!, past[1]!).angleTo(step(past[1]!, past[2]!)) * 180) / Math.PI;
      const both = name.replace(/[LR]$/, '');
      if (t > 0.5 && jerk > (worst.get(both) ?? 0)) {
        worst.set(both, jerk);
        when.set(both, `${name.slice(both.length)}@${t.toFixed(2)}`);
      }
      past.shift();
    }
  };
  return { each, print: (label: string) => console.log(label.padEnd(14), [...worst].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, v]) => `${n} ${v.toFixed(1)} ${when.get(n)}`).join('  ')) };
}

for (const speed of [0.4, 0.8, 1.4, 2.2, 4, 6.5]) {
  const m = meter();
  run({ pose: { speed }, seconds: 3, each: m.each });
  m.print(`${speed} m/s`);
}
const turning = meter();
run({ pose: { yawRate: 1.5 }, seconds: 3, each: turning.each });
turning.print('Drehen im Stand');
const stop = meter();
run({ seconds: 4, during: (t) => ({ speed: 0.8 * THREE.MathUtils.smoothstep(t, 0.8, 1.2) * (1 - THREE.MathUtils.smoothstep(t, 2.4, 2.7)) }), each: stop.each });
stop.print('Los und Halt');
const game = meter();
play(12, game.each);
game.print('im Spiel');
