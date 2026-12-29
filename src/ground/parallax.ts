import { Break, cameraPosition, float, If, int, Loop, max, mix, normalWorldGeometry, positionWorld, smoothstep, vec2 } from 'three/tsl';
import { quality } from '../core/quality.ts';

/**
 * Tiefe in Pflaster, Kies und Rinne: Der Blick wandert durch das Höhenbild bis zum ersten Stein, so verdecken
 * nahe Kanten die Fugen dahinter. Verfahren nach parallaxOcclusionMapping.js aus three.js (MIT), hier für
 * Texturstapel und gerechnete Verbände. Nur auf den hohen Stufen und nur dicht vor der Kamera.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Entfernung in Metern, über die sich die Tiefe verliert, und wie viele Schichten der flachste Blick prüft */
export const DEPTH = { mac: null, hoch: { from: 3.5, to: 7, layers: 20 }, max: { from: 6, to: 12, layers: 40 } }[quality.name];
/** Flacher als mit diesem Kosinus läuft der Blick nicht durch die Schichten, sonst zöge er Schlieren. */
const FLATTEST = 0.14;
const FEWEST = 6;

/** Weg entlang des Bodens zur Kamera hin, je Meter Tiefe, in Weltrichtungen */
const towards = (): N => {
  const view = (cameraPosition.sub(positionWorld) as N).normalize().toVar();
  const up = view.dot(normalWorldGeometry).toVar();
  return view.sub(normalWorldGeometry.mul(up)).xz.div(max(up, FLATTEST));
};

/**
 * Um wie viele Meter die Oberfläche an dieser Stelle verschoben erscheint, in Weltrichtungen.
 * `depth` ist die Tiefe der Fugen in Metern, `heightAt` die Höhe (0 bis 1) um eine Verschiebung daneben.
 * Nur innerhalb von `Fn` aufrufen.
 */
export function sunken(depth: N, heightAt: (shift: N) => N): N {
  if (!DEPTH) return vec2(0);
  const { from, to, layers } = DEPTH;
  const shift = vec2(0).toVar() as N;
  const strength = smoothstep(to, from, positionWorld.sub(cameraPosition).length()).toVar();
  If(strength.mul(depth).greaterThan(0.0004), () => {
    const way = towards().mul(depth).mul(strength).negate().toVar();
    const flat = way.length().div(max(depth.mul(strength), 1e-5));
    const count = mix(float(FEWEST), float(layers), smoothstep(0.3, 4, flat)).floor().toVar();
    const stride = count.reciprocal().toVar();
    const deep = float(0).toVar();
    const ground = float(heightAt(vec2(0))).oneMinus().toVar();
    const above = ground.add(1e-4).toVar();
    Loop(int(count), () => {
      If(deep.greaterThanEqual(ground), () => {
        Break();
      });
      above.assign(ground.sub(deep));
      deep.addAssign(stride);
      ground.assign(float(heightAt(way.mul(deep))).oneMinus());
    });
    // Schnitt zwischen den beiden letzten Schichten
    const below = max(deep.sub(ground), 0).toVar();
    deep.subAssign(stride.mul(below.div(max(below.add(above), 1e-4))));
    shift.assign(way.mul(max(deep, 0)));
  });
  return shift;
}
