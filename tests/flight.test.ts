import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { View } from '../src/cat/player.ts';
import { Flight } from '../src/flight/flight.ts';
import { Tour } from '../src/flight/tour.ts';
import places from '../src/landmarks/orte.json';
import pylons from '../src/props/pylons.json';
import { FAR_SAMPLES, FAR_TREE, HOUSE_VERTEX, type FarIndex } from '../src/world/far-format.ts';
import { TILE_SIZE } from '../src/world/grid.ts';

const index = JSON.parse(readFileSync('public/far/far.json', 'utf8')) as FarIndex;
const file = readFileSync('public/far/far.bin');
const terrain = new Map(index.tiles.map(({ ix, iz }, i) => [`${ix}_${iz}`, i * FAR_SAMPLES ** 2 * 2]));
const step = TILE_SIZE / (FAR_SAMPLES - 1);

/** Gelände aus der Fernsicht, auf den nächsten Messpunkt */
function heightAt(x: number, z: number): number {
  const [ix, iz] = [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
  const start = terrain.get(`${ix}_${iz}`);
  if (start === undefined) throw new Error(`Der Weg verlässt die Gemeinde bei ${x}, ${z}`);
  const [c, r] = [Math.round((x - ix * TILE_SIZE) / step), Math.round((z - iz * TILE_SIZE) / step)];
  return file.readInt16LE(start + (r * FAR_SAMPLES + c) * 2) / 100;
}

/** Höchster Punkt je Feld von 5 m: Häuser, Bäume, Wahrzeichen und Masten */
function skyline(): Map<string, number> {
  const tops = new Map<string, number>();
  const raise = (x0: number, z0: number, x1: number, z1: number, y: number) => {
    for (let i = Math.floor(x0 / 5); i <= Math.floor(x1 / 5); i++) {
      for (let k = Math.floor(z0 / 5); k <= Math.floor(z1 / 5); k++) tops.set(`${i}_${k}`, Math.max(tops.get(`${i}_${k}`) ?? -Infinity, y));
    }
  };
  let at = index.tiles.length * FAR_SAMPLES ** 2 * 2;
  for (const { ix, iz, corners } of index.tiles) {
    for (let i = 0; i < corners; i += 3) {
      const points = [0, 1, 2].map((k) => [0, 2, 4].map((o) => file.readInt16LE(at + (i + k) * HOUSE_VERTEX.bytes + o) * HOUSE_VERTEX.scale));
      const [xs, ys, zs] = [0, 1, 2].map((axis) => points.map((p) => p[axis]!)) as [number[], number[], number[]];
      raise(ix * TILE_SIZE + Math.min(...xs), iz * TILE_SIZE + Math.min(...zs), ix * TILE_SIZE + Math.max(...xs), iz * TILE_SIZE + Math.max(...zs), Math.max(...ys));
    }
    at += corners * HOUSE_VERTEX.bytes;
  }
  for (const { ix, iz, trees } of index.tiles) {
    for (let i = 0; i < trees; i++, at += FAR_TREE.bytes) {
      const x = ix * TILE_SIZE + (file.readUInt16LE(at) & 0x7fff) * FAR_TREE.position;
      const z = iz * TILE_SIZE + file.readUInt16LE(at + 2) * FAR_TREE.position;
      const r = file.readUInt8(at + 7) * FAR_TREE.radius;
      raise(x - r, z - r, x + r, z + r, file.readInt16LE(at + 4) * FAR_TREE.y + file.readUInt8(at + 6) * FAR_TREE.height);
    }
  }
  return tops;
}

describe('Rundweg', () => {
  const tour = new Tour(heightAt);
  const at = new Vector3();

  it('ist lang genug für einen Rundflug und schließt sich', () => {
    expect(tour.length).toBeGreaterThan(2500);
    expect(tour.length).toBeLessThan(5000);
    expect(tour.at(0, new Vector3()).distanceTo(tour.at(tour.length, at))).toBeLessThan(0.1);
  });

  it('bleibt über Häusern und Bäumen und außerhalb der Türme und Leitungen', () => {
    const tops = skyline();
    let [least, where] = [Infinity, 0];
    for (let m = 0; m < tour.length; m += 2) {
      tour.at(m, at);
      const [i, k] = [Math.floor(at.x / 5), Math.floor(at.z / 5)];
      for (const di of [-1, 0, 1]) for (const dk of [-1, 0, 1]) {
        const room = at.y - (tops.get(`${i + di}_${k + dk}`) ?? -Infinity);
        if (room < least) [least, where] = [room, m];
      }
      for (const [x, , z] of pylons.towers as [number, number, number][]) expect(Math.hypot(x - at.x, z - at.z), `Mast bei ${x}, ${z}`).toBeGreaterThan(40);
      for (const { id, position: [x, , z] } of places.filter(({ id }) => /^(st-ludwig|christuskirche|maibaum)$/.test(id)) as unknown as { id: string; position: [number, number, number] }[]) {
        expect(Math.hypot(x - at.x, z - at.z), id).toBeGreaterThan(35);
      }
    }
    expect(least, `bei ${where} m`).toBeGreaterThan(6);
  });

  it('zeigt jeden Ort einmal und schwenkt nie ruckartig', () => {
    const [before, gaze] = [new Vector3(), new Vector3()];
    const seen: string[] = [];
    tour.gaze(-1, before);
    for (let m = 0; m < tour.length; m++) {
      const stop = tour.gaze(m, gaze);
      if (stop && seen.at(-1) !== stop.name) seen.push(stop.name);
      // Grad je Meter, bei 17 m/s also höchstens 42 Grad je Sekunde
      expect((gaze.angleTo(before) * 180) / Math.PI, `bei ${m} m`).toBeLessThan(2.5);
      before.copy(gaze);
    }
    expect(new Set(seen)).toEqual(new Set(tour.stops.map((s) => s.name)));
  });
});

describe('Rundflug', () => {
  const tour = new Tour(heightAt);
  const still = { run: false, jump: false, turn: 0, tilt: 0 };
  const start = (x: number, z: number) => {
    const camera = new PerspectiveCamera(55, 16 / 9, 0.03, 8000);
    camera.position.set(x, heightAt(x, z) + 0.6, z);
    camera.lookAt(x + 1, heightAt(x, z) + 0.5, z - 1);
    const home = (): View => ({ position: new Vector3(x, heightAt(x, z) + 0.6, z), quaternion: camera.quaternion.clone(), fov: 55 });
    const pose = home();
    return { camera, pose, flight: new Flight(tour, camera, () => pose) };
  };

  it('steigt ohne Sprung auf, fliegt einmal herum und landet bei der Katze', () => {
    for (const [x, z] of [[-592, -510], [300, 300], [-322, 90], [-900, -20], [-100, -100], [-700, -200]] as const) {
      const { camera, pose, flight } = start(x, z);
      const [before, speed] = [camera.position.clone(), { last: 0 }];
      const turned = camera.quaternion.clone();
      const phases = new Set([flight.phase]);
      let seconds = 0;
      while (flight.phase !== 'landed') {
        flight.update(1 / 30, still);
        phases.add(flight.phase);
        const now = camera.position.distanceTo(before) * 30;
        expect(now, `Tempo bei ${x}, ${z}, ${flight.phase} ${seconds.toFixed(1)} s`).toBeLessThan(45);
        expect(Math.abs(now - speed.last), `Ruck bei ${x}, ${z}, ${flight.phase} ${seconds.toFixed(1)} s`).toBeLessThan(1.6);
        expect(camera.quaternion.angleTo(turned) * 30, `Drehung bei ${x}, ${z}, ${flight.phase} ${seconds.toFixed(1)} s`).toBeLessThan(1.3);
        expect(camera.position.y).toBeGreaterThan(heightAt(camera.position.x, camera.position.z) + 0.3);
        speed.last = now;
        before.copy(camera.position);
        turned.copy(camera.quaternion);
        seconds += 1 / 30;
        expect(seconds).toBeLessThan(400);
      }
      expect([...phases]).toEqual(['rise', 'tour', 'home', 'landed']);
      flight.update(1 / 30, still);
      expect(camera.position.distanceTo(pose.position)).toBeLessThan(1e-6);
      expect(camera.quaternion.angleTo(pose.quaternion)).toBeLessThan(1e-6);
      expect(camera.fov).toBeCloseTo(55, 2);
      expect(seconds).toBeGreaterThan(120);
    }
  });

  it('beginnt weit draußen gleich über dem Dorf', () => {
    const { camera, flight } = start(3611, 806);
    expect(flight.phase).toBe('tour');
    expect(flight.away).toBe(true);
    expect(camera.position.distanceTo(tour.at(0, new Vector3()))).toBeLessThan(0.1);
  });

  it('hält an, fliegt schneller und bricht ab', () => {
    const { camera, pose, flight } = start(-592, -510);
    const fly = (seconds: number, controls = still) => {
      const from = camera.position.clone();
      for (let i = 0; i < seconds * 30; i++) flight.update(1 / 30, controls);
      return camera.position.distanceTo(from);
    };
    fly(20);
    expect(flight.away).toBe(true);
    const normal = fly(2);
    fly(3, { ...still, run: true });
    expect(fly(2, { ...still, run: true })).toBeGreaterThan(normal * 1.8);
    flight.update(1 / 30, { ...still, jump: true });
    fly(6);
    expect(fly(2)).toBeLessThan(0.01);
    const view = camera.quaternion.clone();
    flight.update(1 / 30, { ...still, turn: 0.5 });
    fly(5);
    expect(camera.quaternion.angleTo(view)).toBeCloseTo(0.5, 1);
    flight.skip();
    expect(flight.phase).toBe('landed');
    expect(camera.position.distanceTo(pose.position)).toBeLessThan(1e-6);
  });
});
