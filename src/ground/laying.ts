import { abs, float, floor, fract, max, min, mix, mod, select, sign, smoothstep, step, vec2, vec3 } from 'three/tsl';
import { hash3 } from './aggregate.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Ein verlegter Stein an einer Stelle: Farbe als Faktor, Höhe 0 bis 1, Neigung der Fase und Zufall je Stein */
export interface Laid { tone: N; height: N; slope: N; luck: N }

/** Fuge und Fase in Metern */
const EDGE = { joint: 0.0022, bevel: 0.007, lean: 0.75 } as const;
/** Kurze Seite der Rechtecksteine im Fischgrät, die lange ist doppelt so lang */
const HERRING = 0.1;
/** Reihenhöhen des Pflasters aus gemischten Größen und die mittlere Länge der Steine darin, in Metern */
const ROWS = { heights: [0.2, 0.12, 0.16], length: 0.25, vary: 0.42 } as const;

/**
 * `from`: Lage im Stein ab seiner Mitte, `half`: halbe Kantenlängen, `pixel`: Größe eines Bildpunkts, alles je Achse in Metern.
 * Je Achse, weil flach gesehene Fugen quer zum Blick viel früher verschwimmen als die längs.
 */
function stone(from: N, half: N, luck: N, pixel: N): Laid {
  const inside = half.sub(abs(from)).toVar();
  const soft = max(pixel, vec2(0.0015)).toVar();
  // Ist die Fuge schmaler als ein Bildpunkt, wird sie im selben Maß blasser, wie sie breiter gezeichnet wird.
  const faint = float(EDGE.joint * 2 + 0.0015).div(soft.add(EDGE.joint * 2));
  const open = smoothstep(vec2(EDGE.joint), soft.add(EDGE.joint), inside).oneMinus().mul(faint).toVar();
  const body = max(open.x, open.y).oneMinus().toVar();
  const across = step(inside.x, inside.y).toVar();
  const round = smoothstep(EDGE.joint + EDGE.bevel, EDGE.joint, min(inside.x, inside.y)).mul(body).mul(smoothstep(0.02, 0.004, mix(soft.y, soft.x, across)));
  const out = mix(vec2(0, sign(from.y)), vec2(sign(from.x), 0), across);
  // Jeder Stein hat seinen eigenen Ton, einzelne sind deutlich dunkler oder heller gebrannt.
  const light = luck.x.sub(0.5).mul(0.24).add(1).sub(step(0.9, luck.y).mul(0.2)).add(step(luck.y, 0.07).mul(0.16));
  const hue = mix(vec3(0.95, 0.99, 1.06), vec3(1.07, 1, 0.92), luck.z);
  return {
    tone: mix(vec3(1), hue.mul(light), smoothstep(0.14, 0.05, max(soft.x, soft.y))).mul(body.mul(0.62).add(0.38)),
    height: body.mul(0.75).add(luck.x.mul(0.12)),
    slope: out.mul(round).mul(EDGE.lean),
    luck,
  };
}

/** Rechteckpflaster im Fischgrätverband. `at` in Metern */
export function herringbone(at: N, pixel: N): Laid {
  const place = at.div(HERRING).toVar() as N;
  const cell = floor(place).toVar() as N;
  const turn = mod(cell.x.sub(cell.y), 4).toVar();
  const flat = turn.lessThan(1.5);
  // Ein Stein liegt über zwei Feldern: quer links und rechts, längs unten und oben
  const origin = cell.sub(select(flat, vec2(turn, 0), vec2(0, float(3).sub(turn)))).toVar();
  const size = select(flat, vec2(2, 1), vec2(1, 2)).toVar();
  const from = place.sub(origin).sub(size.mul(0.5)).mul(HERRING);
  return stone(from.toVar(), size.mul(HERRING / 2), hash3(origin.add(select(flat, vec2(0), vec2(311, 0)))).toVar(), pixel);
}

/** Pflaster aus gemischten Größen, in Bahnen verlegt. `at` in Metern */
export function mixedRows(at: N, pixel: N): Laid {
  const [a, b, c] = ROWS.heights;
  const total = a + b + c;
  const turn = floor(at.y.div(total)).toVar();
  const up = fract(at.y.div(total)).mul(total).toVar();
  const which = step(a, up).add(step(a + b, up)).toVar();
  const low = select(which.lessThan(0.5), float(0), select(which.lessThan(1.5), float(a), float(a + b)));
  const tall = select(which.lessThan(0.5), float(a), select(which.lessThan(1.5), float(b), float(c))).toVar();
  const row = turn.mul(3).add(which).toVar();
  // Die Stöße der Steine wandern um ihren gleichmäßigen Platz, benachbarte überholen sich nie.
  const x = at.x.div(ROWS.length).add(hash3(vec2(row, 7)).x.mul(5)).toVar();
  const joint = (k: N): N => k.add(hash3(vec2(k, row)).y.sub(0.5).mul(ROWS.vary));
  const k = floor(x).toVar();
  const middle = joint(k).toVar();
  const right = x.greaterThanEqual(middle);
  const start = select(right, middle, joint(k.sub(1))).toVar();
  const end = select(right, joint(k.add(1)), middle).toVar();
  // joint(k + 1) kann links von x liegen, dann ist es schon der nächste Stein
  const past = x.greaterThanEqual(end);
  const first = select(past, end, start).toVar();
  const last = select(past, joint(k.add(2)), end).toVar();
  const long = last.sub(first).mul(ROWS.length).toVar();
  const from = vec2(x.sub(first).mul(ROWS.length).sub(long.mul(0.5)), up.sub(low).sub(tall.mul(0.5))).toVar();
  return stone(from, vec2(long, tall).mul(0.5), hash3(vec2(floor(first.mul(64)), row.add(91))).toVar(), pixel);
}
