/**
 * Baut jedes Gebäude in allen Stufen und sucht Fehler: node tools/houses/check.ts [--detail near] [--id …] [--tiles -3_-2,…]
 *
 * Lücken: Strahlen aus dem Inneren müssen immer auf das Haus treffen, und wer von außen
 * schaut, darf nie zuerst eine Rückseite sehen.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import * as THREE from 'three/webgpu';
import { MeshBVH } from 'three-mesh-bvh';
import { areaOf, centerOf, frontOf, inside, siteOf } from '../../src/houses/context.ts';
import { buildHouse, type Detail } from '../../src/houses/house.ts';
import { parseKit } from '../../src/houses/kit.ts';
import { MeshBuilder } from '../../src/houses/mesh.ts';
import { planHouse, repaired, withNumbers, type Override } from '../../src/houses/plan.ts';

import type { Building, Tile, WorldIndex } from '../../src/world/schema.ts';

const WORLD = 'public/world';
const DETAILS: Detail[] = ['near', 'mid', 'far', 'solid'];
const RAYS = 160;

interface Finding {
  id: string;
  type: string;
  detail: Detail;
  /** Anteil der Strahlen, die entkommen, und derer, die eine Rückseite sehen */
  leaks: number;
  backs: number;
  problem?: string;
  at?: [number, number];
  /** wo Strahlen den Umriss verlassen: x, Höhe über Boden, z */
  exits?: [number, number, number][];
}

interface Result {
  buildings: number;
  triangles: Record<string, number>;
  most: { id: string; triangles: number }[];
  findings: Finding[];
}

async function json<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T;
}

function innerPoints(b: Building): [number, number][] {
  const xs = b.footprint.map((p) => p[0]);
  const zs = b.footprint.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const clear = (x: number, z: number) =>
    Math.min(
      ...b.footprint.map(([ax, az], i) => {
        const [bx, bz] = b.footprint[(i + 1) % b.footprint.length]!;
        const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
        const t = Math.min(Math.max(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2, 0), 1);
        return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
      }),
    );
  const spots: { p: [number, number]; d: number }[] = [];
  for (let i = 1; i < 12; i++) {
    for (let k = 1; k < 12; k++) {
      const p: [number, number] = [x0 + ((x1 - x0) * i) / 12, z0 + ((z1 - z0) * k) / 12];
      if (inside(b.footprint, ...p)) spots.push({ p, d: clear(...p) });
    }
  }
  spots.sort((a, c) => c.d - a.d);
  const first = spots[0];
  if (!first || first.d < 0.25) return [];
  const far = spots.filter((s) => s.d > 0.4).toSorted((a, c) => Math.hypot(c.p[0] - first.p[0], c.p[1] - first.p[1]) - Math.hypot(a.p[0] - first.p[0], a.p[1] - first.p[1]))[0];
  return far && far !== first ? [first.p, far.p] : [first.p];
}

function exitOf(b: Building, { origin: o, direction: d }: THREE.Ray): [number, number, number] {
  let far = 0;
  b.footprint.forEach(([ax, az], i) => {
    const [bx, bz] = b.footprint[(i + 1) % b.footprint.length]!;
    const [ex, ez] = [bx - ax, bz - az];
    const det = d.x * -ez + ex * d.z;
    if (Math.abs(det) < 1e-9) return;
    const t = ((ax - o.x) * -ez + ex * (az - o.z)) / det;
    const u = (d.x * (az - o.z) - d.z * (ax - o.x)) / det;
    if (t > far && u >= 0 && u <= 1) far = t;
  });
  return [o.x + d.x * far, o.y + d.y * far - b.baseY, o.z + d.z * far].map((v) => Math.round(v * 100) / 100) as [number, number, number];
}

async function work(tiles: string[], details: Detail[], only: string | undefined): Promise<Result> {
  const bin = await readFile('public/houses/kit.bin');
  const kit = parseKit(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer);
  const overrides = withNumbers(await json<Record<string, Override>>('data/houses.json'), await json<Record<string, string>>('data/house-numbers.json'));
  const skipped = new Set(Object.keys(await json<object>('data/landmarks.json')));
  const cache = new Map<string, Promise<Tile | null>>();
  const load = (id: string) => {
    if (!cache.has(id)) cache.set(id, json<Tile>(join(WORLD, 'tiles', id, 'tile.json')).catch(() => null));
    return cache.get(id)!;
  };
  const result: Result = { buildings: 0, triangles: {}, most: [], findings: [] };
  const ray = new THREE.Ray();
  for (const id of tiles) {
    const [ix, iz] = id.split('_').map(Number) as [number, number];
    const around: Tile[] = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const t = await load(`${ix + dx}_${iz + dz}`);
      if (t) around.push(t);
    }
    const buildings = around.flatMap((t) => t.buildings);
    const roads = around.flatMap((t) => t.roads);
    for (const raw of (await load(id))!.buildings) {
      if (skipped.has(raw.id) || (only && !raw.id.includes(only))) continue;
      const b = repaired(raw, overrides[raw.id]);
      result.buildings++;
      const [cx, cz] = centerOf(b);
      const near = buildings.filter((o) => o.footprint.some(([x, z]) => Math.hypot(x - cx, z - cz) < 60));
      const site = siteOf(b, near, overrides[b.id]?.front ?? frontOf(b, roads));
      const plan = planHouse(b, site, overrides[b.id]);
      for (const detail of details) {
        const finding: Finding = { id: b.id, type: plan.style.type, detail, leaks: 0, backs: 0 };
        try {
          const mesh = new MeshBuilder([0, 0]);
          buildHouse(mesh, plan, site, kit, detail);
          const { position, index } = mesh.finish();
          if (index.length === 0) throw new Error('leer');
          if (!position.every(Number.isFinite)) throw new Error('NaN');
          result.triangles[detail] = (result.triangles[detail] ?? 0) + index.length / 3;
          if (detail === 'near') result.most.push({ id: b.id, triangles: index.length / 3 });
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
          geometry.setIndex(new THREE.BufferAttribute(index, 1));
          const bvh = new MeshBVH(geometry);
          const top = b.ridgeY;
          if (top - b.baseY > 60 || Math.max(...position.filter((_, i) => i % 3 === 1)) > top + 14) throw new Error('zu hoch');
          // Erker enden offen im Hausdach.
          const points = plan.attached || plan.style.type === 'carport' ? [] : innerPoints(b);
          let shots = 0;
          for (const [x, z] of points) {
            ray.origin.set(x, b.baseY + Math.min(1.1, (b.eaveY - b.baseY) * 0.5), z);
            for (let i = 0; i < RAYS; i++) {
              const y = -0.12 + (1.1 * (i + 0.5)) / RAYS;
              const a = i * 2.399963;
              const r = Math.sqrt(Math.max(1 - y * y, 0));
              ray.direction.set(Math.cos(a) * r, y, Math.sin(a) * r).normalize();
              shots++;
              // Unter der Erde darf die Wand enden.
              if (!bvh.raycastFirst(ray, THREE.DoubleSide) && exitOf(b, ray)[1] > -0.4) {
                finding.leaks++;
                if (only || finding.leaks === 1) finding.exits = [...(finding.exits ?? []), exitOf(b, ray)];
                finding.at ??= [x, z];
              }
            }
          }
          if (shots) finding.leaks /= shots;
          const radius = Math.sqrt(areaOf(b)) + 12;
          let seen = 0;
          for (let i = 0; i < RAYS; i++) {
            const a = i * 2.399963;
            ray.origin.set(cx + Math.cos(a) * radius, b.baseY + 0.3 + ((i * 7) % RAYS) / RAYS * 14, cz + Math.sin(a) * radius);
            const [tx, tz] = b.footprint[i % b.footprint.length]!;
            const k = 0.03 + (((i * 13) % 11) / 11) * 0.94;
            ray.direction.set(tx + (cx - tx) * k, b.baseY + ((i * 17) % 23) / 23 * (top - b.baseY), tz + (cz - tz) * k).sub(ray.origin).normalize();
            const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
            if (!hit?.face) continue;
            seen++;
            if (hit.face.normal.dot(ray.direction) > 1e-4) {
              finding.backs++;
              if (only) console.log(detail, hit.point.toArray().map((v) => +v.toFixed(2)), 'n', hit.face.normal.toArray().map((v) => +v.toFixed(2)));
              finding.at ??= [hit.point.x, hit.point.z];
            }
          }
          if (seen) finding.backs /= seen;
          geometry.dispose();
        } catch (error) {
          finding.problem = error instanceof Error ? `${error.message} ${error.stack?.split('\n')[1]?.trim() ?? ''}` : String(error);
        }
        if (finding.problem || finding.leaks > 0 || finding.backs > 0) result.findings.push(finding);
      }
    }
    if (cache.size > 80) cache.clear();
  }
  return result;
}

if (isMainThread) {
  const { values } = parseArgs({ options: { detail: { type: 'string' }, id: { type: 'string' }, tiles: { type: 'string' }, out: { type: 'string' } } });
  const index = await json<WorldIndex>(join(WORLD, 'index.json'));
  const ids = values.tiles?.split(',') ?? index.tiles.map((t) => t.id);
  const count = Math.min(availableParallelism(), ids.length);
  const lists = Array.from({ length: count }, (_, k) => ids.filter((_, i) => i % count === k));
  const details = values.detail ? (values.detail.split(',') as Detail[]) : DETAILS;
  const results = await Promise.all(
    lists.map(
      (tiles) =>
        new Promise<Result>((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: { tiles, details, id: values.id } });
          worker.once('message', resolve);
          worker.once('error', reject);
        }),
    ),
  );
  const buildings = results.reduce((s, r) => s + r.buildings, 0);
  const findings = results.flatMap((r) => r.findings);
  console.log(`${buildings} Gebäude gebaut`);
  for (const d of details) {
    const own = findings.filter((f) => f.detail === d);
    const triangles = results.reduce((s, r) => s + (r.triangles[d] ?? 0), 0);
    console.log(`${d}: ${Math.round(triangles / Math.max(buildings, 1))} Dreiecke im Mittel, ${own.filter((f) => f.problem).length} Abbrüche, ${own.filter((f) => f.leaks > 0).length} undicht, ${own.filter((f) => f.backs > 0).length} mit Rückseiten`);
  }
  const worst = findings.toSorted((a, b) => Number(!!b.problem) - Number(!!a.problem) || b.leaks + b.backs - a.leaks - a.backs);
  for (const f of worst.slice(0, 25)) console.log(f.id, f.type, f.detail, `undicht ${(f.leaks * 100).toFixed(1)} %`, `Rückseite ${(f.backs * 100).toFixed(1)} %`, f.at?.map((v) => v.toFixed(1)).join('/') ?? '', f.problem ?? '');
  const most = results.flatMap((r) => r.most).toSorted((a, b) => b.triangles - a.triangles).slice(0, 5);
  if (most.length) console.log('Meiste Dreiecke nah:', most.map((m) => `${m.id} ${m.triangles}`).join(', '));
  if (values.out) await writeFile(values.out, JSON.stringify(findings));
  process.exitCode = findings.length ? 1 : 0;
} else {
  const { tiles, details, id } = workerData as { tiles: string[]; details: Detail[]; id?: string };
  parentPort!.postMessage(await work(tiles, details, id));
}
