import * as THREE from 'three/webgpu';
import { KINDS, splitWheels } from '../src/traffic/car-model.ts';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Traffic, type Build, type Car, type Pedestrian } from '../src/traffic/drive.ts';
import type { LaneFile, LaneRow } from '../src/traffic/format.ts';
import { Network, placeOn } from '../src/traffic/network.ts';

const file = JSON.parse(readFileSync('public/traffic/lanes.json', 'utf8')) as LaneFile;
const build: Build = { length: 4.4, width: 1.85, height: 1.5, front: 1.35, rear: -1.3 };
const DT = 1 / 30;

function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Eckpunkte eines Autos im Grundriss */
const corners = ({ x, z, yaw, build: { length, width } }: Car, shrink = 0): [number, number][] => {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const [l, w] = [length / 2 - shrink, width / 2 - shrink];
  return ([[w, l], [-w, l], [-w, -l], [w, -l]] as const).map(([u, v]) => [x + u * cos + v * sin, z - u * sin + v * cos]);
};
function overlap(a: Car, b: Car, shrink = 0.08): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) > 6) return false;
  const [p, q] = [corners(a, shrink), corners(b, shrink)];
  return [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2].every((angle) => {
    const [ax, az] = [Math.sin(angle), Math.cos(angle)];
    const [u, v] = [p, q].map((list) => list.map(([x, z]) => x * ax + z * az)) as [number[], number[]];
    return Math.max(...u) > Math.min(...v) && Math.max(...v) > Math.min(...u);
  });
}
/** Abstand der Katze zum Umriss des Autos */
function clearance(car: Car, cat: Pedestrian): number {
  const [dx, dz] = [cat.x - car.x, cat.z - car.z];
  const [sin, cos] = [Math.sin(car.yaw), Math.cos(car.yaw)];
  const [u, v] = [Math.abs(dx * cos - dz * sin) - build.width / 2, Math.abs(dx * sin + dz * cos) - build.length / 2];
  return Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0);
}

describe('Fahrspuren des Dorfs', () => {
  let network: Network;
  beforeAll(() => { network = new Network(file); });

  it('schließen ohne Sprung und ohne Knick aneinander an', () => {
    const spot = () => ({ x: 0, z: 0, hx: 0, hz: 0 });
    for (const lane of network.lanes) for (const id of lane.next) {
      const [a, b] = [placeOn(lane, lane.length, spot()), placeOn(network.lanes[id]!, 0, spot())];
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.05);
      expect(a.hx * b.hx + a.hz * b.hz).toBeGreaterThan(0.9);
    }
  });

  it('führen von jeder Stelle weiter oder von der Karte', () => {
    for (const lane of network.lanes) if (lane.turn) expect(lane.next).toHaveLength(1);
    const ends = network.lanes.filter((lane) => !lane.next.length);
    expect(ends.length).toBeLessThan(12);
    for (const lane of ends) expect(lane.rank).toBeGreaterThan(1);
  });

  it('führen durch den Kreisverkehr, dort wird langsam gefahren', () => {
    const ring = network.lanes.filter(({ rank, turn }) => rank === 4 && !turn);
    expect(ring).toHaveLength(4);
    for (const { limits } of ring) expect(Math.max(...limits)).toBeLessThan(7);
  });
});

describe('Verkehr im Dorf', () => {
  it('fährt zwanzig Minuten ohne Zusammenstoß und ohne Stau', () => {
    const traffic = new Traffic(new Network(file), { random: seeded(3), builds: [{ build, share: 1 }] });
    const stuck = new Map<Car, number>();
    let [crashes, longest, meters] = [new Set<string>(), 0, 0];
    for (let t = 0; t < 1200; t += DT) {
      traffic.update(DT, { x: -368, z: -500 }, 24, null);
      const { cars } = traffic;
      for (const [i, car] of cars.entries()) {
        meters += car.speed * DT;
        stuck.set(car, car.speed < 0.2 ? (stuck.get(car) ?? 0) + DT : 0);
        longest = Math.max(longest, stuck.get(car)!);
        for (let k = i + 1; k < cars.length; k++) if (overlap(car, cars[k]!)) crashes.add(`${car.id}-${cars[k]!.id} bei ${car.x.toFixed(0)}, ${car.z.toFixed(0)}`);
      }
    }
    expect([...crashes]).toEqual([]);
    expect(longest).toBeLessThan(45);
    expect(meters / 1200 / 24).toBeGreaterThan(6);
  }, 60_000);
});

describe('Katze auf der Straße', () => {
  /** 400 m gerade Straße nach Osten */
  const straight = (): Network => new Network({ version: 1, decks: [], narrow: [], lanes: [[[0, 0, 40000, 0], 48, 3, 0, [], [], []] satisfies LaneRow] });
  const drive = (path: (t: number) => { x: number; z: number; height?: number }, seconds: number, from = 40) => {
    const network = straight();
    const traffic = new Traffic(network, { random: seeded(1), builds: [{ build, share: 1 }] });
    const car = traffic.add(build, network.lanes[0]!, from);
    let [least, honks, slowest] = [Infinity, 0, Infinity];
    traffic.onHonk = () => honks++;
    for (let t = 0; t < seconds; t += DT) {
      const [now, later] = [path(t), path(t + DT)];
      const cat = { ...now, height: now.height ?? 0, vx: (later.x - now.x) / DT, vz: (later.z - now.z) / DT };
      traffic.update(DT, { x: car.x, z: 0 }, 1, cat);
      if (car.speed > 0.3) least = Math.min(least, clearance(car, cat));
      slowest = Math.min(slowest, car.speed);
    }
    return { car, least, honks, slowest };
  };

  it('hält davor an, wartet, hupt und fährt danach weiter', () => {
    const waiting = drive((t) => (t < 25 ? { x: 150, z: 0 } : { x: 150, z: 20 }), 24);
    expect(waiting.car.speed).toBe(0);
    expect(waiting.least).toBeGreaterThan(0.8);
    expect(waiting.honks).toBeGreaterThan(0);
    expect(150 - waiting.car.x - build.length / 2).toBeLessThan(4);
    const later = drive((t) => (t < 25 ? { x: 150, z: 0 } : { x: 150, z: 20 }), 34);
    expect(later.car.x).toBeGreaterThan(170);
  });

  it('erwischt eine Katze nicht, die knapp davor über die Straße rennt', () => {
    for (const ahead of [6, 9, 12, 16, 22, 30]) for (const speed of [2, 4, 7, 9]) for (const side of [-1, 1]) {
      // Die Katze sitzt 6 m neben der Spur und rennt los, wenn das Auto `ahead` Meter weg ist.
      let start = -1;
      const network = straight();
      const traffic = new Traffic(network, { random: seeded(1), builds: [{ build, share: 1 }] });
      const car = traffic.add(build, network.lanes[0]!, 40);
      let hit = 0;
      for (let t = 0; t < 20; t += DT) {
        if (start < 0 && 150 - car.x - build.length / 2 < ahead) start = t;
        const z = side * (6 - (start < 0 ? 0 : (t - start) * speed));
        const cat = { x: 150, z, height: 0, vx: 0, vz: start < 0 ? 0 : -side * speed };
        traffic.update(DT, { x: car.x, z: 0 }, 1, cat);
        const forward = cat.x - car.x;
        // Von vorn erfasst; seitlich gegen ein Auto laufen kann die Katze immer.
        if (car.speed > 1 && Math.abs(z) < build.width / 2 && Math.abs(forward - build.length / 2) < 0.15) hit = Math.max(hit, car.speed);
      }
      expect(hit, `${ahead} m, ${speed} m/s, Seite ${side}`).toBe(0);
    }
  });

  it('bleibt stehen, solange sie auf dem Dach oder unter dem Auto sitzt', () => {
    const { car } = drive((t) => (t < 14 ? { x: 150, z: 0 } : { x: 144.5, z: 0, height: 1.45 }), 40);
    expect(car.x).toBeLessThan(150);
    expect(car.speed).toBe(0);
  });

  it('fährt langsam an einer Katze am Straßenrand vorbei und schnell, wenn sie im Garten sitzt', () => {
    const edge = drive(() => ({ x: 150, z: 3.4 }), 20);
    expect(edge.car.x).toBeGreaterThan(160);
    expect(edge.slowest).toBeLessThan(6);
    expect(drive(() => ({ x: 150, z: 12 }), 12).slowest).toBeGreaterThan(10);
  });
});

it('Räder drehen sich als Ganzes, das Blech daneben bleibt stehen', () => {
  const source = new THREE.BufferGeometry();
  // Ein Dreieck im linken Vorderrad, eines halb im Rad und eines im Dach; das Rad teilt sich eine Ecke mit dem zweiten.
  source.setAttribute('position', new THREE.Float32BufferAttribute([0.75, 0.3, 1.3, 0.75, 0.4, 1.4, 0.75, 0.2, 1.4, 0.75, 0.9, 1.3, 0.75, 0.9, 1.9, 0, 1.4, 0, 0.3, 1.4, 0, 0, 1.4, 0.3], 3));
  source.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(24).fill(255), 3, true));
  source.setIndex([0, 1, 2, 1, 3, 4, 5, 6, 7]);
  const { wheels } = KINDS.find(({ name }) => name === 'auto-kompakt')!;
  const split = splitWheels(source, wheels);
  const kind = (corner: number) => split.getAttribute('wheel').getW(split.index!.getX(corner));
  expect([0, 1, 2].map(kind)).toEqual([2, 2, 2]);
  expect([3, 4, 5, 6, 7, 8].map(kind)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(split.getAttribute('color').getX(split.index!.getX(0))).toBe(1);
  expect(split.getAttribute('position').getZ(split.index!.getX(1))).toBeCloseTo(1.4);
});
