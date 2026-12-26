import type { Building } from '../world/schema.ts';
import { areaOf, centerOf, inside, planesOf, shellOf, topOf, type P2 } from './context.ts';

/**
 * Hohe, kleine Überdachungen am Haus. Amtlich heißt so alles, was über freiem Boden steht, auch
 * ein auskragender Quergiebel oder ein Balkonturm. Als Dach auf Holzpfosten wären beide falsch.
 */
export interface Attached {
  host: Building;
  /** Richtung vom Haus weg */
  out: P2;
  /** Erker oder Quergiebel: der Baukörper ab der Unterkante, bis ins Hausdach verlängert */
  bay?: { building: Building; bottom: number };
  /** Balkonturm: Höhen der Böden über dem Gelände, der letzte ist das Dach oder der oberste Balkon */
  decks?: number[];
  /** Auf dem obersten Boden steht ein Geländer. */
  open?: boolean;
}

type Ring = Building['surfaces'][number]['ring'];

const HIGH = 4;
const SMALL = 14.5;
const STOREY = 2.75;
const CLEAR = 2.4;
const TOUCH = 0.35;
const MAX_REACH = 8;

function gapTo(ring: readonly P2[], x: number, z: number): number {
  return Math.min(
    ...ring.map(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length]!;
      const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const t = Math.min(Math.max(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2, 0), 1);
      return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
    }),
  );
}

/** `isHome` sagt, ob ein Nachbar ein Wohnhaus ist; an Scheunen bleiben hohe Dächer auf Pfosten. */
export function attachedOf(b: Building, near: readonly Building[], isHome: (host: Building) => boolean): Attached | null {
  if (b.kind !== 'structure' || b.eaveY - b.baseY < HIGH || areaOf(b) > SMALL || areaOf(b) < 2.5) return null;
  const center = centerOf(b);
  let best: { host: Building; long: number; out: P2; a: P2 } | null = null;
  for (const host of near) {
    if (host.kind === 'structure' || host.id === b.id || inside(host.footprint, ...center)) continue;
    b.footprint.forEach((p, i) => {
      const q = b.footprint[(i + 1) % b.footprint.length]!;
      const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (long < 0.8 || long <= (best?.long ?? 0) || gapTo(host.footprint, ...p) > TOUCH || gapTo(host.footprint, ...q) > TOUCH) return;
      let out: P2 = [(q[1] - p[1]) / long, -(q[0] - p[0]) / long];
      if (out[0] * (center[0] - p[0]) + out[1] * (center[1] - p[1]) < 0) out = [-out[0], -out[1]];
      best = { host, long, out, a: p };
    });
  }
  if (!best || !isHome((best as { host: Building }).host)) return null;
  const { host, out, a } = best as { host: Building; out: P2; a: P2 };
  const planes = planesOf(b);
  if (b.ridgeY - b.eaveY < 0.5) {
    const height = b.eaveY - b.baseY;
    const count = Math.max(1, Math.floor(height / 2.6));
    return { host, out, decks: Array.from({ length: count }, (_, k) => (height * (k + 1)) / count), open: host.ridgeY - b.ridgeY > 2.4 && topOf(host, a[0] - out[0], a[1] - out[1]) - b.ridgeY > 1.8 };
  }

  // Dachflächen laufen vom Haus weg betrachtet rückwärts weiter, bis das Hausdach sie verdeckt.
  const onHost = (x: number, z: number) => Math.abs((x - a[0]) * out[0] + (z - a[1]) * out[1]) < TOUCH;
  const rise = (x: number, z: number, reach: number) => {
    const plane = planes.find((p) => gapTo(p.flat, x, z) < 0.05);
    return plane ? reach * plane.slope * (plane.down[0] * out[0] + plane.down[1] * out[1]) : 0;
  };
  const joined = planes.flatMap(({ ring }) => ring.filter(([x, , z]) => onHost(x, z)));
  const hidden = (reach: number) => joined.every(([x, y, z]) => {
    const [bx, bz] = [x - out[0] * reach, z - out[1] * reach];
    return inside(host.footprint, bx, bz) && topOf(host, bx, bz) > y + rise(x, z, reach) + 0.05;
  });
  let reach = 0;
  for (let r = 0.1; r <= MAX_REACH; r += 0.1) if (hidden(r)) { reach = r; break; }
  const bottom = Math.max(b.baseY + CLEAR, host.baseY + 0.15 + STOREY * Math.floor((b.eaveY - host.baseY - 2.3) / STOREY));
  const move = (ring: Ring): Ring => ring.map(([x, y, z]) => {
    const up = Math.max(y, bottom);
    return onHost(x, z) && reach > 0 ? [x - out[0] * reach, y > bottom ? up + rise(x, z, reach) : up, z - out[1] * reach] : [x, up, z];
  });
  const shell = shellOf(b);
  const building: Building = {
    ...b,
    footprint: b.footprint.map(([x, z]) => (onHost(x, z) ? [x - out[0] * reach, z - out[1] * reach] : [x, z])),
    surfaces: [
      ...shell.roofs.map(({ ring }) => ({ t: 'roof' as const, ring: move(ring) })),
      ...shell.walls.filter((ring) => !ring.every(([x, , z]) => onHost(x, z))).map((ring) => ({ t: 'wall' as const, ring: move(ring) })),
    ],
  };
  return { host, out, bay: { building, bottom } };
}
