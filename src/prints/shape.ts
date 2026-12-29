import * as THREE from 'three/webgpu';

/** Kantenlänge des Bilds in der Welt, für die Vorderpfote einer Katze mit Größe 1 (m) */
export const SPAN = 0.068;
const PIXELS = 96;
/** Zentimeter vom Ballen aus, y zeigt nach vorn: Zehen und dreiteiliger Ballen als Ellipsen mit Drehung */
const TOES = [[-1.16, 0.38, 0.33, 0.47, 0.42], [-0.45, 1.12, 0.35, 0.52, 0.1], [0.46, 1.17, 0.35, 0.52, -0.12], [1.17, 0.44, 0.33, 0.47, -0.44]] as const;
const PAD = [[0, -0.32, 0.55, 0.5, 0], [-0.5, -0.68, 0.4, 0.42, 0.3], [0.5, -0.68, 0.4, 0.42, -0.3], [0, -0.68, 0.45, 0.36, 0]] as const;

type Blob = readonly [x: number, y: number, a: number, b: number, turn: number];
/** Ungefährer Abstand vom Rand in cm, innen negativ */
const away = (x: number, y: number, [cx, cy, a, b, turn]: Blob): number => {
  const [dx, dy] = [x - cx, y - cy];
  const [u, v] = [dx * Math.cos(turn) + dy * Math.sin(turn), dy * Math.cos(turn) - dx * Math.sin(turn)];
  return (Math.hypot(u / a, v / b) - 1) * Math.min(a, b);
};
const ramp = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/** Weiche Vereinigung, damit die Teile des Ballens verwachsen */
const join = (a: number, b: number, k: number): number => Math.min(a, b) - Math.max(k - Math.abs(a - b), 0) ** 2 / (4 * k);

/** Tiefe im Schnee an einer Stelle, 0 bis 1, am Rand leicht negativ: Dort schiebt die Pfote einen Wulst auf. */
export function depthAt(x: number, y: number): number {
  const fur = Math.hypot(x / 1.12, y - 0.1);
  const pad = PAD.reduce((d, blob) => join(d, away(x, y, blob), 0.3), 9);
  const toes = Math.min(...TOES.map((blob) => away(x, y, blob)));
  const bowl = ramp(2.25, 1.35, fur) * 0.6;
  const pressed = ramp(0.28, -0.22, Math.min(pad, toes)) * 0.4;
  const rim = Math.exp(-(((fur - 2.45) / 0.28) ** 2)) * 0.09;
  return bowl + pressed - rim;
}

/** Wo Nasses den Boden berührt, 0 bis 1 */
export function touchAt(x: number, y: number): number {
  const pad = PAD.reduce((d, blob) => join(d, away(x, y, blob), 0.3), 9);
  const toes = Math.min(...TOES.map((blob) => away(x, y, blob)));
  return ramp(0.2, -0.24, Math.min(pad, toes));
}

/** R Tiefe im Schnee (0,2 ist eben), G nasse Fläche, B und A Gefälle der Tiefe nach rechts und nach vorn (0,5 ist eben) */
export function pawTexture(): THREE.DataTexture {
  const data = new Uint8Array(PIXELS * PIXELS * 4);
  const cm = (i: number) => ((i + 0.5) / PIXELS - 0.5) * SPAN * 100;
  const step = 0.04;
  for (let r = 0; r < PIXELS; r++) {
    for (let c = 0; c < PIXELS; c++) {
      const [x, y] = [cm(c), cm(r)];
      const slope = (dx: number, dy: number) => (depthAt(x + dx, y + dy) - depthAt(x - dx, y - dy)) / (2 * step);
      const values = [depthAt(x, y) * 0.8 + 0.2, touchAt(x, y), slope(step, 0) * 0.25 + 0.5, slope(0, step) * 0.25 + 0.5];
      values.forEach((v, i) => (data[(r * PIXELS + c) * 4 + i] = Math.round(Math.min(1, Math.max(0, v)) * 255)));
    }
  }
  const map = new THREE.DataTexture(data, PIXELS, PIXELS);
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}
