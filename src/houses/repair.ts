import type { Building } from '../world/schema.ts';
import { newell, planesOf, type P2 } from './context.ts';
import type { Vec3 } from './mesh.ts';

/** Fehler der amtlichen Umrisse, die im Spiel als freistehende Wände auffallen. */

/** Dünner als das ist kein Baukörper, länger als das ein sichtbarer Zipfel (Meter). */
const THIN = 0.45;
const LONG = 0.25;
/** Kosinus zwischen den beiden Langseiten eines Zipfels */
const OPPOSITE = -0.97;

/**
 * Entfernt Zipfel: Wo Grundstücksgrenze und Hauswand nicht ganz zusammenfallen, zieht der amtliche
 * Umriss eine wenige Zentimeter dicke, haushohe Wand aus der Hausecke. Ihre Spitze rückt an das Haus.
 */
export function withoutFins(building: Building): Building {
  let result = building;
  for (let round = 0; round < 6; round++) {
    const next = trimFin(result);
    if (!next) break;
    result = next;
  }
  return result;
}

function trimFin(building: Building): Building | null {
  const { footprint } = building;
  const count = footprint.length;
  if (count < 6) return null;
  const turn = Math.sign(footprint.reduce((s, [ax, az], i) => s + ax * footprint[(i + 1) % count]![1] - footprint[(i + 1) % count]![0] * az, 0));
  for (let i = 0; i < count; i++) {
    const [a, p, q, c] = [0, 1, 2, 3].map((k) => footprint[(i + k) % count]!) as [P2, P2, P2, P2];
    const [px, pz, qx, qz] = [p[0] - a[0], p[1] - a[1], c[0] - q[0], c[1] - q[1]];
    const [l1, l2] = [Math.hypot(px, pz), Math.hypot(qx, qz)];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) > THIN || Math.min(l1, l2) < LONG) continue;
    if ((px * qx + pz * qz) / (l1 * l2) > OPPOSITE) continue;
    // Die Spitze zeigt nach außen, sonst ist es ein schmaler Einschnitt.
    if ((px * (q[1] - p[1]) - pz * (q[0] - p[0])) * turn <= 0) continue;
    // Die kürzere Seite endet am Haus, die andere läuft als Hauswand weiter.
    const short = l1 <= l2;
    const [foot, from, dir, l] = short ? [a, q, [qx, qz], l2] as const : [c, p, [-px, -pz], l1] as const;
    const t = Math.min(Math.max(((foot[0] - from[0]) * dir[0] + (foot[1] - from[1]) * dir[1]) / (l * l), 0), 1);
    const landed: P2 = [from[0] + dir[0] * t, from[1] + dir[1] * t];
    return moved(building, short ? [[p, foot], [q, landed]] : [[q, foot], [p, landed]]);
  }
  return null;
}

/** Verschiebt Hausecken; was im Dach liegt, gleitet auf seiner Dachfläche mit. */
function moved(building: Building, moves: [from: P2, to: P2][]): Building {
  const planes = planesOf(building);
  const place = (p: Vec3): Vec3 => {
    const move = moves.find(([from]) => Math.hypot(from[0] - p[0], from[1] - p[2]) < 0.03);
    if (!move) return p;
    const plane = planes.find(({ ring, height }) => ring.some((r) => Math.hypot(r[0] - p[0], r[2] - p[2]) < 0.03) && Math.abs(height(p[0], p[2]) - p[1]) < 0.04);
    return [move[1][0], plane ? plane.height(...move[1]) : p[1], move[1][1]];
  };
  const tidy = (ring: Vec3[]): Vec3[] => ring.map(place).filter((p, i, all) => {
    const q = all[(i + 1) % all.length]!;
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-3;
  });
  const surfaces = building.surfaces.map((s) => ({ ...s, ring: tidy(s.ring as Vec3[]) })).filter(({ ring }) => ring.length > 2 && Math.hypot(...newell(ring)) > 0.02);
  const footprint = tidy(building.footprint.map(([x, z]): Vec3 => [x, building.baseY, z])).map(([x, , z]): P2 => [x, z]);
  return { ...building, footprint, surfaces };
}
