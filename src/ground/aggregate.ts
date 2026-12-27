import { dFdx, dFdy, float, floor, fract, max, mix, positionWorld, smoothstep, vec2, vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const hash3 = (cell: N): N => {
  const a = fract(vec3(cell.x, cell.y, cell.x).mul(vec3(0.1031, 0.103, 0.0973))).toVar();
  const b = a.add(a.dot(a.yzx.add(33.33))).toVar();
  return fract(b.xxy.add(b.yzz).mul(b.zyx));
};

/** Gefälle einer berechneten Größe in Weltrichtungen, aus den Unterschieden zum Nachbarpixel. `dx`, `dy`: Ableitungen der Weltlage */
export const gradient = (value: N, dx: N, dy: N): N => {
  const [ax, ay] = [dFdx(value) as N, dFdy(value) as N];
  const area = dx.x.mul(dy.y).sub(dx.y.mul(dy.x)).toVar();
  const safe = area.abs().max(1e-9).mul(area.sign());
  return vec2(ax.mul(dy.y).sub(ay.mul(dx.y)), ay.mul(dx.x).sub(ax.mul(dy.x))).div(safe);
};

/** Größe eines Bildpunkts auf dem Boden in Metern */
export const footprint = (): N => max((dFdx(positionWorld) as N).length(), (dFdy(positionWorld) as N).length());

/**
 * Zuschlag in Asphalt und Beton: einzelne Körner mit eigenem Ton und Buckel, gerechnet statt aus einem Bild,
 * damit sie auch eine Handbreit vor der Kamera scharf sind. Je Zelle liegt ein Korn ganz innerhalb,
 * so genügt eine Zelle je Lage. Verschwindet, bevor die Körner kleiner als ein Bildpunkt werden.
 */
export function aggregate(at: N, pixel: N, grains: readonly number[] = [0.0115, 0.007]): { tone: N; slope: N } {
  const tone = float(1).toVar() as N;
  const slope = vec2(0).toVar() as N;
  grains.forEach((size, i) => {
    const place = at.div(size).add(i * 17.3).toVar();
    const luck = hash3(floor(place)).toVar();
    const from = fract(place).sub(0.5).sub(luck.xy.sub(0.5).mul(0.3)).toVar();
    const radius = luck.z.mul(0.14).add(0.21);
    const near = smoothstep(0.55, 0.2, pixel.div(size)).toVar();
    const grain = smoothstep(radius, radius.mul(0.72), from.length()).mul(near).toVar();
    // Meist graue Körner, einzelne helle Quarze und dunkle Basalte
    const own = luck.x.mul(0.5).add(0.72).add(smoothstep(0.88, 0.95, luck.y).mul(0.7)).sub(smoothstep(0.14, 0.06, luck.y).mul(0.35));
    tone.mulAssign(mix(near.mul(-0.1).add(1), own, grain));
    slope.addAssign(from.div(radius).mul(grain).mul(0.42));
  });
  return { tone, slope };
}
