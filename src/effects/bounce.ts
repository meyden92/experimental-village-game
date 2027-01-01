import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, float, fract, getNormalFromDepth, getViewPosition, interleavedGradientNoise, luminance, screenCoordinate, smoothstep, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { innerLoop } from '../core/inner-loop.ts';
import { quality } from '../core/quality.ts';
import type { Daylight } from '../sky/daylight.ts';
import { sunlight } from '../sky/sunlight.ts';

/**
 * Farbiger Widerschein naher Dinge: Blumen, Tonnen und Rasen färben die Wand daneben. Das Himmelslicht-Feld kennt nur Häuser
 * und eine mittlere Farbe. Strahlen von jedem Bildpunkt suchen deshalb im Bild selbst; was es nicht zeigt, fehlt.
 */
const BOUNCE = {
  /** Strahlen je Bildpunkt; ohne Strahlen entfällt der ganze Schritt. Das Rauschen nimmt die zeitliche Glättung. */
  rays: { mac: 0, hoch: 5, max: 5 }[quality.name],
  steps: { mac: 0, hoch: 8, max: 12 }[quality.name],
  /** Weg in Metern */
  reach: 2.2,
  /** Angenommene Dicke der Dinge: fest und je Meter Weg */
  thickness: 0.05,
  perMeter: 0.3,
  strength: 0.9,
  /** So viel vom farblosen Teil entfällt: Den liefert schon das Himmelslicht-Feld, doppelt gäbe er weiße Säume um Fensterrahmen. */
  known: 0.75,
  /** Erst ab diesem Weg (m) zählt ein Treffer ganz; dichter liegen meist Fugen und Kanten derselben Fläche. */
  near: [0.02, 0.14] as const,
  /** Hellstes Licht, das ein Strahl mitbringt, belichtet. Mehr gäbe einzelne helle Punkte. */
  brightest: 3,
  /**
   * Höchstens so viel Licht kommt zu einem Bildpunkt dazu, Anteil an seinem eigenen. Sonst stehen seltene Treffer auf besonnten Wänden im Schatten als Punkte da,
   * solange sich die Kamera bewegt. Kürzere Schritte finden genauer, deshalb darf es auf `max` mehr sein.
   */
  most: { mac: 0, hoch: 0.2, max: 0.35 }[quality.name],
  fade: [18, 32] as const,
};

/**
 * Zufall für Drehung, Höhe und Weg der Strahlen: wo im Bild das Rauschmuster gelesen wird und wie weit es je Bild springt.
 * Die drei müssen voneinander unabhängig sein. Dasselbe Muster nur verschoben ergibt immer dieselben elf Richtungen.
 */
const NOISE = { turn: 0.8191725, height: 0.6710436, along: 0.5497005 } as const;

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;
type V4 = THREE.Node<'vec4'>;

export const bounces = BOUNCE.rays > 0;

/** Licht, das zu `seen` dazukommt. `share` ist der Anteil des indirekten Lichts, `place` der Ort in der Welt. */
export function bounceLight(
  { camera, daylight, color, depth, frame }: { camera: THREE.PerspectiveCamera; daylight: Daylight; color: THREE.TextureNode; depth: THREE.TextureNode; frame: F },
  { seen, share, view, place, distance }: { seen: V3; share: F; view: V3; place: V3; distance: F },
): V3 {
  const projection = uniform(camera.projectionMatrix);
  const inverse = uniform(camera.projectionMatrixInverse);
  const world = uniform(camera.matrixWorld);
  const { x, y } = screenCoordinate;
  const noise = (at: V2, step: number): F => fract(interleavedGradientNoise(at).add(frame.mul(step)));
  return Fn(() => {
    const added = vec3(0).toVar();
    If(distance.lessThan(BOUNCE.fade[1]).and(share.greaterThan(0.01)), () => {
      const normal = (getNormalFromDepth(uv(), depth.value as unknown as THREE.Node, inverse) as unknown as V3).toVar();
      const [first, second, along] = [noise(vec2(x, y), NOISE.turn).toVar(), noise(vec2(y.add(47), x.add(17)), NOISE.height).toVar(), noise(vec2(x.add(113), float(16384).sub(y)), NOISE.along).toVar()];
      const found = vec3(0).toVar();
      const start = distance.mul(0.004).add(0.01).toVar();
      // Schleifen statt ausgeschriebener Schritte: So war das hier der größte Shader des Spiels, eine halbe Million Zeichen lang.
      Loop(BOUNCE.rays, ({ i }: { i: THREE.Node<'int'> }) => {
        const ray = float(i).toVar();
        // Ein Punkt auf der Kugel über der Fläche verteilt die Strahlen so, wie matte Flächen Licht sammeln.
        const turn = fract(first.add(ray.mul(0.7549))).mul(Math.PI * 2).toVar();
        const height = fract(second.add(ray.mul(0.5698))).mul(2).sub(1).toVar();
        const ring = height.mul(height).oneMinus().max(0).sqrt().toVar();
        const way = normal.add(vec3(turn.cos().mul(ring), turn.sin().mul(ring), height).mul(0.99)).normalize().toVar();
        const done = float(0).toVar();
        innerLoop(BOUNCE.steps, (j) => {
          If(done.lessThan(0.5), () => {
            const t = float(j).add(fract(along.add(ray.mul(0.618)))).div(BOUNCE.steps).toVar();
            const travelled = t.mul(t).mul(BOUNCE.reach).add(start).toVar();
            const point = view.add(normal.mul(start)).add(way.mul(travelled)).toVar();
            const clip = (projection.mul(vec4(point, 1)) as unknown as V4).toVar();
            const at = clip.xy.div(clip.w).mul(vec2(0.5, -0.5)).add(0.5).toVar() as unknown as V2;
            If(clip.w.lessThanEqual(0.05).or(at.x.lessThan(0)).or(at.x.greaterThan(1)).or(at.y.lessThan(0)).or(at.y.greaterThan(1)), () => {
              done.assign(1);
            }).Else(() => {
              const behind = (getViewPosition(at, (depth.sample(at) as unknown as V4).r, inverse) as unknown as V3).z.sub(point.z).toVar();
              If(behind.greaterThan(start.mul(0.3)).and(behind.lessThan(travelled.mul(BOUNCE.perMeter).add(BOUNCE.thickness))), () => {
                const light = (color.sample(at).level(float(0)) as unknown as V4).rgb.toVar();
                light.subAssign(light.r.min(light.g).min(light.b).mul(BOUNCE.known));
                const bright = luminance(light).mul(sunlight.exposed).toVar();
                found.addAssign(light.mul(float(BOUNCE.brightest).div(bright.max(BOUNCE.brightest))).mul(smoothstep(0.55, 1, t).oneMinus()).mul(smoothstep(...BOUNCE.near, travelled)));
                done.assign(1);
              });
            });
          });
        });
      });
      // Die Farbe der Fläche steht nirgends, folgt aber aus ihrem indirekten Licht.
      const facing = (world.mul(vec4(normal, 0)) as unknown as V4).xyz as unknown as V3;
      const arriving = daylight.irradianceAt(place, facing).rgb.max(1e-4);
      const surface = seen.mul(share).mul(Math.PI).div(arriving).clamp(0, 0.85);
      added.assign(found.div(BOUNCE.rays).mul(surface).mul(BOUNCE.strength).mul(smoothstep(...BOUNCE.fade, distance).oneMinus()));
      const most = luminance(seen).mul(BOUNCE.most).toVar();
      added.mulAssign(most.div(luminance(added).max(most).max(1e-5)));
    });
    return added;
  })() as unknown as V3;
}
