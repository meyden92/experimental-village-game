import * as THREE from 'three/webgpu';
import { smoothstep, texture, time, vec2, vec3 } from 'three/tsl';
import { sunlight } from '../sky/sunlight.ts';

/** Lichtnetz als kachelbares Bild: Kantenlänge in Pixeln, Strahlen je Pixel und Richtung, Wellen und wie viele davon höchstens auf eine Kachel passen */
const SHEET = { size: 256, rays: 2, waves: 14, highest: 6, seed: 23, /** Bündelung: 1 heißt, dass sich die Strahlen im Mittel gerade treffen. */ focus: 0.8 };
/** Der größte Lichtwert, den das Bild fasst. 1 ist ungebündelte Sonne. */
const BRIGHTEST = 5;
const NET = {
  /** Zwei Lagen, malgenommen: Kachelgröße (m) und Zug (m/s) nach Ost und Süd. Gegeneinander gezogen reißen die Netze auf und schließen sich. */
  layers: [
    { size: 1.15, drift: [0.05, 0.03] },
    { size: 0.87, drift: [-0.04, 0.045] },
  ],
  /** Darunter bleibt der Grund, wie er ist. */
  from: 0.7,
  /** Ab dieser Tiefe (m) bündeln sich die Strahlen */
  depth: [0.02, 0.2],
  /** Unschärfe in Stufen des Bildes: am Ufer, und um so viel mehr je Meter Tiefe */
  blur: [0.8, 1.2],
  /** Dazwischen (m) verschwindet es in der Ferne. */
  fade: [10, 30],
} as const;

/** Licht am Grund unter Wellen: Strahlen in gleichem Abstand, von der Neigung abgelenkt, und wo wie viele ankommen. Mittelwert 1 */
export function causticSheet({ size, rays, waves, highest, seed, focus } = SHEET): Float32Array {
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const many = size * rays;
  const [east, south] = [new Float32Array(many * many), new Float32Array(many * many)];
  let bend = 0;
  for (let i = 0; i < waves; i++) {
    const angle = random() * 2 * Math.PI;
    const count = 1.5 + (highest - 1.5) * random();
    const [kx, kz] = [Math.round(Math.cos(angle) * count), Math.round(Math.sin(angle) * count)];
    const length = Math.hypot(kx, kz) || 1;
    const phase = random() * 2 * Math.PI;
    // Jede Welle krümmt gleich stark, die langen sind also höher.
    const step = (2 * Math.PI) / many;
    bend += 0.5;
    for (let row = 0, k = 0; row < many; row++) {
      for (let col = 0; col < many; col++, k++) {
        const lean = Math.sin((kx * col + kz * row) * step + phase) / (length * length);
        east[k]! += kx * lean;
        south[k]! += kz * lean;
      }
    }
  }
  const reach = (focus * size) / (2 * Math.PI) / Math.sqrt(bend / 2);
  const light = new Float32Array(size * size);
  const share = 1 / (rays * rays);
  const at = (v: number) => ((v % size) + size) % size;
  for (let row = 0, k = 0; row < many; row++) {
    for (let col = 0; col < many; col++, k++) {
      const [x, y] = [col / rays + east[k]! * reach, row / rays + south[k]! * reach];
      const [x0, y0] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [x - x0, y - y0];
      const [left, right, top, below] = [at(x0), at(x0 + 1), at(y0) * size, at(y0 + 1) * size];
      light[top + left]! += (1 - fx) * (1 - fy) * share;
      light[top + right]! += fx * (1 - fy) * share;
      light[below + left]! += (1 - fx) * fy * share;
      light[below + right]! += fx * fy * share;
    }
  }
  return light;
}

let sheet: THREE.DataTexture | null = null;

function causticMap(): THREE.DataTexture {
  const { size } = SHEET;
  const map = new THREE.DataTexture(Uint8Array.from(causticSheet(), (v) => Math.min(255, Math.round((v / BRIGHTEST) * 255))), size, size, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Wie viel Sonne die Wellen an einer Stelle `spot` am Grund, `depth` unter Wasser, zusätzlich sammeln. 0 heißt nichts. */
export function caustics(spot: THREE.Node<'vec2'>, depth: THREE.Node<'float'>, distance: THREE.Node<'float'>): THREE.Node<'float'> {
  sheet ??= causticMap();
  // Das Netz fällt schräg ein: von der Stelle an der Oberfläche, an der dieses Licht ins Wasser kam.
  const way = sunlight.direction.negate().refract(vec3(0, 1, 0), 1 / 1.333);
  const entry = spot.add(way.xz.mul(depth.div(way.y.min(-0.3))));
  const layers = NET.layers.map(({ size, drift }) => {
    const level = distance.mul((SHEET.size / size) * 0.0016).max(1).log2().add(depth.mul(NET.blur[1]).add(NET.blur[0]));
    return texture(sheet!, entry.add(vec2(...drift).mul(time)).div(size)).level(level).r.mul(BRIGHTEST);
  });
  return layers[0]!.mul(layers[1]!).sqrt().sub(NET.from).max(0).mul(smoothstep(...NET.depth, depth)).mul(smoothstep(...NET.fade, distance).oneMinus()).mul(sunlight.sharp);
}
