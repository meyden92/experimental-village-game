import { readFile } from 'node:fs/promises';
import { MeshBVH } from 'three-mesh-bvh';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { buildClimber, climberOf } from '../src/houses/climber.ts';
import { centerOf, inside, planesOf, siteOf } from '../src/houses/context.ts';
import { buildHouse, roofFor, type Detail } from '../src/houses/house.ts';
import { parseKit } from '../src/houses/kit.ts';
import { MeshBuilder } from '../src/houses/mesh.ts';
import { holeOf } from '../src/houses/placing.ts';
import { isResidential, planHouse, repaired, withNumbers, type Override } from '../src/houses/plan.ts';
import { dormerRoofs } from '../src/houses/survey.ts';
import { topAt, wallsOf } from '../src/houses/walls.ts';
import { buildingSchema, type Building, type Tile } from '../src/world/schema.ts';
import { withSettled } from '../src/world/settle.ts';
import { withoutFalseSolar } from '../src/world/false-solar.ts';
import { extraBuilding } from '../src/world/extra-buildings.ts';
import { decodeTerrain } from '../src/world/terrain.ts';

/** Satteldach 10 x 8 m, First entlang x, Traufe 3 m, First 7 m. */
const house: Building = {
  id: 'test', kind: 'building', use: '31001_1000', roof: 'gable', baseY: 0, eaveY: 3, ridgeY: 7,
  footprint: [[0, 0], [10, 0], [10, 8], [0, 8]], solar: [],
  surfaces: [
    { t: 'roof', ring: [[0, 3, 8], [10, 3, 8], [10, 7, 4], [0, 7, 4]] },
    { t: 'roof', ring: [[10, 3, 0], [0, 3, 0], [0, 7, 4], [10, 7, 4]] },
    { t: 'wall', ring: [[0, 0, 8], [10, 0, 8], [10, 3, 8], [0, 3, 8]] },
    { t: 'wall', ring: [[10, 0, 0], [0, 0, 0], [0, 3, 0], [10, 3, 0]] },
    { t: 'wall', ring: [[10, 0, 8], [10, 0, 0], [10, 3, 0], [10, 7, 4], [10, 3, 8]] },
    { t: 'wall', ring: [[0, 0, 0], [0, 0, 8], [0, 3, 8], [0, 7, 4], [0, 3, 0]] },
  ],
} as unknown as Building;

const wallFacing = (b: Building, nx: number, nz: number) => wallsOf(b).filter((w) => w.n[0] * nx + w.n[1] * nz > 0.99);

describe('Falsch erkannte Modulfelder', () => {
  it('fallen weg, andere Felder desselben Hauses bleiben', async () => {
    const listed = JSON.parse(await readFile('data/false-solar.json', 'utf8')) as Record<string, [number, number][]>;
    const [id, [first]] = Object.entries(listed)[0] as [string, [number, number][]];
    const field = (x: number, z: number): [number, number, number][] => [[x - 1, 4, z - 1], [x + 1, 4, z - 1], [x + 1, 5, z + 1], [x - 1, 5, z + 1]];
    const [x, z] = first!;
    const tile = { buildings: [{ ...house, id, solar: [field(x, z), field(x + 5, z)] }, { ...house, solar: [field(x, z)] }] } as unknown as Tile;
    expect(withoutFalseSolar(tile).buildings.map((b) => b.solar.length)).toEqual([1, 1]);
  });
});

describe('Gebäude, die in den Kacheln fehlen', () => {
  it('steht auf dem Gelände, Wände und Pultdach zeigen nach außen', async () => {
    const extras = JSON.parse(await readFile('data/extra-buildings.json', 'utf8')) as Parameters<typeof extraBuilding>[0][];
    for (const extra of extras) {
      const b = extraBuilding(extra, () => 5);
      expect(buildingSchema.safeParse(b).success).toBe(true);
      const [cx, cz] = centerOf(b);
      const walls = wallsOf(b);
      expect(walls).toHaveLength(4);
      for (const { chain, n } of walls) expect(n[0] * (chain[0]![1] - cx) + n[1] * (chain[0]![2] - cz)).toBeGreaterThan(0);
      const [plane] = planesOf(b);
      expect(plane).toBeDefined();
      expect(b.eaveY).toBeCloseTo(5 + extra.low);
    }
  });
});

describe('Vorgaben aus dem Luftbild', () => {
  it('Quergiebel hebt die Wand bis zum First des Giebels', () => {
    const [wall, ...rest] = wallFacing(repaired(house, { gables: [{ line: [[5, 5], [5, 8]], width: 4 }] }), 0, 1);
    expect(rest).toHaveLength(0);
    expect(wall!.top).toBeCloseTo(6);
    expect(topAt(wall!, 5)).toBeCloseTo(6);
    expect(topAt(wall!, 2.9)).toBeCloseTo(3);
  });

  it('Schnitt rückt Wand und Grundriss zurück und lässt das Dach enden', () => {
    const cut = repaired(house, { cuts: [[[-1, 7], [11, 7]]] });
    const [wall] = wallFacing(cut, 0, 1);
    expect(wall!.chain[0]![2]).toBeCloseTo(7);
    expect(wall!.top).toBeCloseTo(4);
    expect(Math.max(...cut.footprint.map(([, z]) => z))).toBeCloseTo(7);
  });

  it('Gaube steht auf dem Dach', () => {
    const [front] = wallFacing(repaired(house, { dormers: [{ ring: [[4, 7.5], [6, 7.5], [6, 5], [4, 5]], height: 5.5 }] }), 0, 1).filter((w) => !w.grounded);
    expect(front!.bottom).toBeCloseTo(3.5);
    expect(front!.top).toBeCloseTo(5.5);
  });

  it('Satteldachgaube endet, wo ihr First auf das Dach trifft', () => {
    // Hausdach 45 Grad, Vorderwand 1 m hinter der Traufe: Dach dort auf 4 m
    const dormer = repaired(house, { dormers: [{ front: [5, 7], width: 2, height: 5, ridge: 6 }] });
    const added = planesOf(dormer).slice(-2);
    expect(Math.min(...added.flatMap(({ ring }) => ring.map((p) => p[2])))).toBeCloseTo(5);
    expect(Math.max(...added.flatMap(({ ring }) => ring.map((p) => p[1])))).toBeCloseTo(6);
    const [front] = wallFacing(dormer, 0, 1).filter((w) => !w.grounded);
    expect([front!.bottom, front!.top]).toEqual([4, 6]);
  });

  it('gewölbte Gaube steigt bis zum Scheitel und bekommt ihre eigene Deckung', () => {
    const dormer = { front: [5, 7] as [number, number], width: 2, height: 5, ridge: 6, round: true, color: '#aebdc4', layer: 'trapezoid' as const };
    const built = repaired(house, { dormers: [dormer] });
    const added = planesOf(built).slice(planesOf(house).length);
    expect(added).toHaveLength(6);
    expect(Math.max(...added.flatMap(({ ring }) => ring.map((p) => p[1])))).toBeCloseTo(6);
    for (const [x, z, y] of dormerRoofs(built, dormer)) {
      expect(added.some((p) => inside(p.ring.map(([a, , b]): [number, number] => [a, b]), x, z) && Math.abs(p.height(x, z) - house.baseY - y) < 0.05), `${x} ${z}`).toBe(true);
    }
  });

  it('Walmdach ersetzt ein Flachdach und schließt an den Wänden an', () => {
    const hip = repaired(house, { hip: 2 });
    const planes = planesOf(hip);
    expect(planes).toHaveLength(4);
    expect(hip.ridgeY - hip.eaveY).toBeCloseTo(2);
    expect(wallFacing(hip, 0, 1)).toHaveLength(1);
  });

  it('amtliche Hausnummern stehen am richtigen Haus und haben Ziffern im Bausatz', async () => {
    const numbers = JSON.parse(await readFile('data/house-numbers.json', 'utf8')) as Record<string, string>;
    expect(numbers['DEBY_LOD2_3961925']).toBe('19a');
    expect(numbers['DEBY_LOD2_3961926']).toBe('19');
    const bin = await readFile('public/houses/kit.bin');
    const kit = parseKit(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer);
    expect([...new Set(Object.values(numbers).join(''))].filter((char) => !kit[`digit${char}`])).toEqual([]);

    const site = siteOf(house, [house], [0, 1]);
    const parts = (number: string) => {
      const mesh = new MeshBuilder([0, 0]);
      const plan = planHouse(house, site, withNumbers({}, { test: number })['test']);
      const seen: string[] = [];
      const group = mesh.group.bind(mesh);
      mesh.group = (name) => { if (name.startsWith('digit')) seen.push(name); group(name); };
      buildHouse(mesh, plan, site, kit, 'near');
      return seen;
    };
    expect(parts('19a')).toEqual(['digit1', 'digit9', 'digita']);
  });

  it('hohe Überdachungen am Haus werden Quergiebel oder Balkone statt Dächer auf Stelzen', () => {
    // Haus mit Traufe 6 m, davor ein Quergiebel, dessen First quer zum Hausfirst läuft
    const lift = (y: number) => (y > 0 ? y + 3 : y);
    const host = { ...house, solar: [], eaveY: 6, ridgeY: 10, surfaces: house.surfaces.map((f) => ({ ...f, ring: f.ring.map(([x, y, z]) => [x, lift(y), z]) })) } as unknown as Building;
    const box = (roofs: number[][][], eaveY: number, ridgeY: number) => ({
      id: 'vor', kind: 'structure', use: '51009_1610', roof: 'gable', baseY: 0, eaveY, ridgeY, solar: [],
      footprint: [[3, 8], [6, 8], [6, 10], [3, 10]],
      surfaces: [
        ...roofs.map((ring) => ({ t: 'roof', ring })),
        { t: 'wall', ring: [[3, 0, 10], [6, 0, 10], [6, eaveY, 10], ...(ridgeY > eaveY ? [[4.5, ridgeY, 10]] : []), [3, eaveY, 10]] },
        { t: 'wall', ring: [[6, 0, 10], [6, 0, 8], [6, eaveY, 8], [6, eaveY, 10]] },
        { t: 'wall', ring: [[3, 0, 8], [3, 0, 10], [3, eaveY, 10], [3, eaveY, 8]] },
      ],
    }) as unknown as Building;
    const gable = box([[[3, 7, 8], [3, 7, 10], [4.5, 8.2, 10], [4.5, 8.2, 8]], [[4.5, 8.2, 8], [4.5, 8.2, 10], [6, 7, 10], [6, 7, 8]]], 7, 8.2);
    const plan = planHouse(gable, siteOf(gable, [host, gable], [0, 1]));
    const { bay } = plan.attached!;
    expect(bay!.bottom).toBeGreaterThan(2.3);
    // Hausdach 45 Grad: der First verschwindet gut 2 m hinter der Hauswand.
    expect(Math.min(...bay!.building.footprint.map(([, z]) => z))).toBeLessThan(6);
    expect(plan.items.map((item) => item.kind)).toEqual(['window']);

    const flat = box([[[3, 5.6, 8], [3, 5.6, 10], [6, 5.6, 10], [6, 5.6, 8]]], 5.6, 5.6);
    expect(planHouse(flat, siteOf(flat, [host, flat], [0, 1])).attached!.decks).toEqual([2.8, 5.6]);
    // Ohne Haus dahinter bleibt es ein Dach auf Pfosten.
    expect(planHouse(flat, siteOf(flat, [flat], [0, 1])).attached).toBeUndefined();
  });

  it('kein Pfosten und kein Balken einer Überdachung ragt über ihren First', async () => {
    const { buffer, byteOffset, byteLength } = await readFile('public/houses/kit.bin');
    const kit = parseKit((buffer as ArrayBuffer).slice(byteOffset, byteOffset + byteLength));
    const { tiles } = JSON.parse(await readFile('public/world/index.json', 'utf8')) as { tiles: { id: string }[] };
    const wrong: string[] = [];
    for (const { id } of tiles.filter((t) => /^(-[1-6]|[0-5])_(-[1-6]|[0-5])$/.test(t.id))) {
      const { buildings } = JSON.parse(await readFile(`public/world/tiles/${id}/tile.json`, 'utf8')) as Tile;
      for (const b of buildings.filter((o) => o.kind === 'structure')) {
        const site = siteOf(b, buildings, [0, 1]);
        const plan = planHouse(b, site);
        if (plan.attached) continue;
        const mesh = new MeshBuilder([0, 0]);
        buildHouse(mesh, plan, site, kit, 'near');
        const { position } = mesh.finish();
        let top = -Infinity;
        for (let k = 1; k < position.length; k += 3) top = Math.max(top, position[k]!);
        if (top > b.ridgeY + 0.6) wrong.push(`${b.id} ${(top - b.ridgeY).toFixed(1)} m`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('jede anders gedeckte Dachfläche liegt auf ihrem Haus', async () => {
    const overrides = JSON.parse(await readFile('data/houses.json', 'utf8')) as Record<string, Override>;
    const { tiles } = JSON.parse(await readFile('public/world/index.json', 'utf8')) as { tiles: { id: string }[] };
    const wanted = Object.entries(overrides).filter(([, o]) => o.roofParts);
    expect(wanted.length).toBeGreaterThan(0);
    const seen = new Set<string>();
    for (const { id } of tiles.filter((t) => /^(-[1-4]|[0-3])_(-[1-4]|[0-3])$/.test(t.id))) {
      const { buildings } = JSON.parse(await readFile(`public/world/tiles/${id}/tile.json`, 'utf8')) as Tile;
      for (const [key, override] of wanted) {
        const raw = buildings.find((b) => b.id === key);
        if (!raw) continue;
        const house = repaired(raw, override);
        const { style, roofParts } = planHouse(house, siteOf(house, buildings, [0, 1]), override);
        const planes = planesOf(house);
        for (const part of roofParts!) {
          expect(part.style.roof, key).not.toBe(style.roof);
          for (const at of part.at) expect(planes.some((p) => inside(p.ring.map(([x, , z]): [number, number] => [x, z]), at[0], at[1])), `${key} ${at}`).toBe(true);
        }
        seen.add(key);
      }
    }
    expect([...seen].sort()).toEqual(wanted.map(([key]) => key).sort());
  });

  it('jede vorgegebene Öffnung findet ihren Platz', async () => {
    const overrides = JSON.parse(await readFile('data/houses.json', 'utf8')) as Record<string, Override>;
    const index = JSON.parse(await readFile('public/world/index.json', 'utf8')) as { tiles: { id: string }[]; heightMin: number; heightStep: number };
    const near = index.tiles.filter(({ id }) => /^(-[1-4]|[0-3])_(-[1-4]|[0-3])$/.test(id));
    const tiles = await Promise.all(near.map(async ({ id }) => {
      const [ix, iz] = id.split('_').map(Number) as [number, number];
      const terrain = await readFile(`public/world/tiles/${id}/terrain.bin`);
      const heights = decodeTerrain(new Uint8Array(terrain).buffer, index);
      return withSettled(JSON.parse(await readFile(`public/world/tiles/${id}/tile.json`, 'utf8')) as Tile, heights, { ix, iz }, new Set());
    }));
    const all = tiles.flatMap((t) => t.buildings);
    const missing = all.flatMap((b) => {
      const override = overrides[b.id];
      if (!override?.openings) return [];
      const house = repaired(b, override);
      const plan = planHouse(house, siteOf(house, all, override.front ?? [0, 1]), override);
      return override.openings.filter((o) => !plan.items.some((i) => i.kind === o.kind && i.w === o.w && i.h === o.h)).map((o) => `${b.id} ${o.kind} ${o.at}`);
    });
    expect(missing).toEqual([]);
  });
});

describe('Anschlüsse', () => {
  const shifted = (id: string, dx: number, dy: number, over: Partial<Building> = {}): Building => ({
    ...house,
    id,
    eaveY: house.eaveY + dy,
    ridgeY: house.ridgeY + dy,
    footprint: house.footprint.map(([x, z]): [number, number] => [x + dx, z]),
    surfaces: house.surfaces.map((s) => ({ ...s, ring: s.ring.map(([x, y, z]): [number, number, number] => [x + dx, y > 0 ? y + dy : y, z]) })),
    ...over,
  });
  const roof = (b: Building, around: Building[]) => {
    const site = siteOf(b, [b, ...around], [0, 1]);
    const plan = planHouse(b, site);
    return { plan, edges: roofFor(plan, site).planes.flatMap((p) => p.edges) };
  };

  it('ein haushoher Zipfel aus der Ecke verschwindet', () => {
    // Die Südwand läuft 7 cm dick 3 m weiter als das Haus.
    const fin: Building = {
      ...house,
      footprint: [[0, 0], [10, 0], [10, 7.93], [13, 7.93], [13, 8], [0, 8]],
      surfaces: [
        { t: 'roof', ring: [[0, 3, 8], [13, 3, 8], [13, 3.07, 7.93], [10, 3.07, 7.93], [10, 7, 4], [0, 7, 4]] },
        house.surfaces[1]!,
        { t: 'wall', ring: [[0, 0, 8], [13, 0, 8], [13, 3, 8], [0, 3, 8]] },
        { t: 'wall', ring: [[13, 0, 8], [13, 0, 7.93], [13, 3.07, 7.93], [13, 3, 8]] },
        { t: 'wall', ring: [[13, 0, 7.93], [10, 0, 7.93], [10, 3.07, 7.93], [13, 3.07, 7.93]] },
        { t: 'wall', ring: [[10, 0, 7.93], [10, 0, 0], [10, 3, 0], [10, 7, 4], [10, 3.07, 7.93]] },
        house.surfaces[5]!,
      ],
    } as unknown as Building;
    const fixed = repaired(fin);
    expect(Math.max(...fixed.footprint.map(([x]) => x))).toBeCloseTo(10);
    expect(Math.max(...fixed.surfaces.flatMap((s) => s.ring.map(([x]) => x)))).toBeCloseTo(10);
  });

  it('eine niedrige Garage nimmt dem Giebel nicht den Überstand', () => {
    const garage = shifted('garage', 10, 0, { ridgeY: 2.4, surfaces: [{ t: 'roof', ring: [[10, 2.4, 0], [10, 2.4, 6], [16, 2.4, 6], [16, 2.4, 0]] }] as unknown as Building['surfaces'], footprint: [[10, 0], [16, 0], [16, 6], [10, 6]] });
    const gable = roof(house, [garage]).edges.filter((e) => e.out[0] > 0.9);
    expect(gable.every((e) => e.kind === 'verge' && e.overhang > 0.1)).toBe(true);
  });

  it('ein Nachbar an einem Stück der Traufe kürzt nur dieses Stück', () => {
    const tall = shifted('turm', 0, 0, { ridgeY: 9, footprint: [[6, 8], [10, 8], [10, 12], [6, 12]], surfaces: [] });
    const eave = roof(house, [tall]).edges.filter((e) => e.out[1] > 0.9 && e.kind !== 'shared' && e.a0 !== e.b0);
    expect(eave.map((e) => e.kind)).toEqual(['eave', 'party']);
    expect(eave[0]!.b0[0]).toBeCloseTo(6, 1);
  });

  it('Doppelhäuser teilen Deckung, Überstand und Höhe', () => {
    const twin = shifted('test-b', 10, 0.2);
    const [a, b] = [roof(house, [twin]), roof(twin, [house])];
    for (const key of ['roof', 'roofLayer', 'eave', 'verge', 'wood'] as const) expect(b.plan.style[key]).toBe(a.plan.style[key]);
    expect(b.plan.building.ridgeY).toBeCloseTo(a.plan.building.ridgeY);
    expect(planHouse(shifted('fern', 30, 0.2), siteOf(shifted('fern', 30, 0.2), [house], [0, 1])).building.ridgeY).toBeCloseTo(7.2);
  });

  it('Nachbarhäuser gleichen sich nicht', async () => {
    const { buildings } = JSON.parse(await readFile('public/world/tiles/-1_-1/tile.json', 'utf8')) as Tile;
    const homes = buildings.flatMap((b) => {
      const site = siteOf(b, buildings, [0, 1]);
      const { style } = planHouse(b, site);
      return isResidential(style) ? [{ at: centerOf(b), look: [style.wall, style.surround, style.corners, style.belt, style.baseLayer, style.upper?.color].join() }] : [];
    });
    const alike = homes.filter((a) => homes.some((b) => a !== b && a.look === b.look && Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < 30));
    expect(homes.length).toBeGreaterThan(10);
    expect(alike.length / homes.length).toBeLessThan(0.05);
  });

  it('gewählte Türen, Fenster und Tore liegen im Bausatz, und Nachbarn haben andere Türen', async () => {
    const { buildings } = JSON.parse(await readFile('public/world/tiles/-1_-1/tile.json', 'utf8')) as Tile;
    const { buffer, byteOffset, byteLength } = await readFile('public/houses/kit.bin');
    const kit = parseKit((buffer as ArrayBuffer).slice(byteOffset, byteOffset + byteLength));
    const plans = buildings.map((b) => ({ at: centerOf(b), plan: planHouse(b, siteOf(b, buildings, [0, 1])) }));
    expect(plans.flatMap(({ plan }) => plan.items.flatMap(({ part }) => (part && part !== 'oriel' && part !== 'glassBlocks' && !kit[part] ? [part] : [])))).toEqual([]);
    const homes = plans.filter(({ plan }) => isResidential(plan.style));
    const alike = homes.filter((a) => homes.some((b) => a !== b && a.plan.style.door === b.plan.style.door && Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < 20));
    expect(alike.length / homes.length).toBeLessThan(0.1);
  });

  it('kein Dach ragt über den First hinaus', async () => {
    const { buildings } = JSON.parse(await readFile('public/world/tiles/0_-4/tile.json', 'utf8')) as Tile;
    const high = buildings.filter((raw) => {
      const building = repaired(raw, undefined);
      const site = siteOf(building, buildings, [0, 1]);
      return roofFor(planHouse(building, site), site).planes.some(({ edges }) => edges.some(({ a }) => a[1] > building.ridgeY + 1));
    });
    expect(high.map((b) => b.id)).toEqual([]);
  });

  it('im Ort laufen Dachkanten gerade und stecken nicht im Nachbarhaus', async () => {
    const overrides = JSON.parse(await readFile('data/houses.json', 'utf8')) as Record<string, Override>;
    const { buildings } = JSON.parse(await readFile('public/world/tiles/-3_-3/tile.json', 'utf8')) as Tile;
    const wrong: string[] = [];
    for (const raw of buildings) {
      const building = repaired(raw, overrides[raw.id]);
      const site = siteOf(building, buildings, [0, 1]);
      const plan = planHouse(building, site, overrides[raw.id]);
      // Quergiebel enden mit Absicht im Dach ihres Hauses.
      if (plan.attached) continue;
      for (const { edges } of roofFor(plan, site).planes) {
        for (const { a, b, a0, b0, out, overhang } of edges) {
          if (overhang < 0.15 || Math.hypot(b0[0] - a0[0], b0[2] - a0[2]) < 0.5) continue;
          const far = (p: readonly number[], q: readonly number[]) => (p[0]! - q[0]!) * out[0] + (p[2]! - q[2]!) * out[1];
          if (Math.abs(far(a, a0) - far(b, b0)) > 0.06) wrong.push(`${raw.id} schief`);
          const mid = [(a[0] + b[0]) / 2 - out[0] * 0.12, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 - out[1] * 0.12] as const;
          if (buildings.some((o) => o.id !== raw.id && o.kind !== 'structure' && inside(o.footprint, mid[0], mid[2]) && planesOf(o).some((p) => inside(p.flat, mid[0], mid[2]) && p.height(mid[0], mid[2]) > mid[1] + 0.1))) wrong.push(`${raw.id} im Nachbarn`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('Detailstufen', () => {
  it('lassen Schornstein und Dachfenster an ihrem Platz', async () => {
    const overrides = JSON.parse(await readFile('data/houses.json', 'utf8')) as Record<string, Override>;
    const { buildings } = JSON.parse(await readFile('public/world/tiles/-1_-1/tile.json', 'utf8')) as Tile;
    const { buffer, byteOffset, byteLength } = await readFile('public/houses/kit.bin');
    const kit = parseKit((buffer as ArrayBuffer).slice(byteOffset, byteOffset + byteLength));
    const kept = new Set(['chimneyHood', 'chimneyCap', 'chimneyPots', 'chimneyCowl', 'skylight']);
    let compared = 0;
    for (const raw of buildings.filter((b) => overrides[b.id] === undefined).slice(0, 30)) {
      const building = repaired(raw, undefined);
      const site = siteOf(building, buildings, [0, 1]);
      const plan = planHouse(building, site, undefined);
      const [near, mid, shade] = (['near', 'mid', 'shade'] as const).map((detail) => {
        const mesh = new MeshBuilder([0, 0], true);
        buildHouse(mesh, plan, site, kit, detail);
        const { position, index } = mesh.finish();
        const groups = mesh.groups!;
        return groups.flatMap(({ name, triangle }, i) => {
          if (!kept.has(name)) return [];
          const box = new THREE.Box3();
          for (let k = triangle * 3; k < groups[i + 1]!.triangle * 3; k++) box.expandByPoint(new THREE.Vector3().fromArray(position, index[k]! * 3));
          return [{ name, center: box.getCenter(new THREE.Vector3()) }];
        });
      }) as [Placed[], Placed[], Placed[]];
      for (const other of [mid, shade]) {
        expect(other.map((o) => o.name), building.id).toEqual(near.map((o) => o.name));
        near.forEach(({ center }, i) => expect(center.distanceTo(other[i]!.center), building.id).toBeLessThan(0.1));
      }
      compared += near.length;
    }
    expect(compared).toBeGreaterThan(10);
  }, 20_000);
});

describe('Schattennetz', () => {
  it('hat denselben Umriss zur Sonne wie das Haus, mit weniger als halb so vielen Dreiecken', async () => {
    const overrides = JSON.parse(await readFile('data/houses.json', 'utf8')) as Record<string, Override>;
    const { buildings } = JSON.parse(await readFile('public/world/tiles/-3_-3/tile.json', 'utf8')) as Tile;
    const { buffer, byteOffset, byteLength } = await readFile('public/houses/kit.bin');
    const kit = parseKit((buffer as ArrayBuffer).slice(byteOffset, byteOffset + byteLength));
    const sun = new THREE.Vector3(-0.95, 0.25, -0.07).normalize();
    for (const id of ['3961926', '3962420', '3961923']) {
      const raw = buildings.find((b) => b.id.endsWith(id))!;
      const building = repaired(raw, overrides[raw.id]);
      const site = siteOf(building, buildings, overrides[raw.id]?.front ?? [0, 1]);
      const plan = planHouse(building, site, overrides[raw.id]);
      const [near, shade] = (['near', 'shade'] as const).map((detail: Detail) => {
        const mesh = new MeshBuilder([0, 0]);
        buildHouse(mesh, plan, site, kit, detail);
        const { position, index } = mesh.finish();
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
        geometry.setIndex(new THREE.BufferAttribute(index, 1));
        geometry.computeBoundingBox();
        return { triangles: mesh.triangles, box: geometry.boundingBox!, bvh: new MeshBVH(geometry) };
      }) as [Built, Built];
      expect(shade.triangles).toBeLessThan(near.triangles / 2);

      const across = new THREE.Vector3(0, 1, 0).cross(sun).normalize();
      const up = sun.clone().cross(across);
      const center = near.box.getCenter(new THREE.Vector3());
      const reach = near.box.getSize(new THREE.Vector3()).length() / 2;
      const ray = new THREE.Ray();
      ray.direction.copy(sun).negate();
      const steps = 150;
      let different = 0;
      for (let i = 0; i < steps * steps; i++) {
        ray.origin.copy(center).addScaledVector(sun, 2 * reach)
          .addScaledVector(across, (((i % steps) + 0.5) / steps - 0.5) * 2 * reach)
          .addScaledVector(up, ((Math.floor(i / steps) + 0.5) / steps - 0.5) * 2 * reach);
        const [a, b] = [near, shade].map(({ bvh }) => bvh.raycastFirst(ray, THREE.DoubleSide) !== null);
        if (a !== b) different++;
      }
      expect(different / steps ** 2).toBeLessThan(0.001);
    }
  });
});

interface Placed {
  name: string;
  center: THREE.Vector3;
}

interface Built {
  triangles: number;
  box: THREE.Box3;
  bvh: MeshBVH;
}

describe('Kollision', () => {
  it('stellt vor eine Heuluke im Giebel keine unsichtbare Treppe', async () => {
    const { buildings } = JSON.parse(await readFile('public/world/tiles/-3_-3/tile.json', 'utf8')) as Tile;
    const { buffer, byteOffset, byteLength } = await readFile('public/houses/kit.bin');
    const kit = parseKit((buffer as ArrayBuffer).slice(byteOffset, byteOffset + byteLength));
    const barn = buildings.find((b) => b.id === 'DEBY_LOD2_3962423')!;
    const site = siteOf(barn, buildings, [0, 1]);
    const plan = planHouse(barn, site, undefined);
    expect(plan.items.some((i) => i.kind === 'door' && i.y > plan.floor + 3)).toBe(true);
    const mesh = new MeshBuilder([0, 0]);
    buildHouse(mesh, plan, site, kit, 'solid');
    const { position } = mesh.finish();
    // Der Giebel endet bei x -615,2, davor stand die Treppe bis zu 12 m weit.
    let east = -Infinity;
    for (let i = 0; i < position.length; i += 3) east = Math.max(east, position[i]!);
    expect(east).toBeLessThan(-613);
  });
});

describe('Kletterpflanzen', () => {
  it('wachsen an der Wand, nicht über Fenster und Türen, und in jeder Stufe am selben Platz', () => {
    let grown = 0;
    let wrong = 0;
    for (let i = 0; i < 20; i++) {
      const b = { ...house, id: `ranke-${i}` };
      const plan = planHouse(b, siteOf(b, [b], [0, 1]));
      for (const kind of ['ivy', 'vine', 'rose'] as const) {
        plan.climber = climberOf(plan, plan.walls.map(() => 9), kind);
        if (!plan.climber) continue;
        grown++;
        const wall = plan.walls[plan.climber.wall]!;
        const [, x0, z0] = wall.chain[0]!;
        const holes = plan.items.filter((item) => item.wall === plan.climber!.wall).map(holeOf);
        for (const detail of ['near', 'mid', 'far'] as const) {
          const mesh = new MeshBuilder([0, 0]);
          buildClimber(mesh, plan, detail);
          const { position, index } = mesh.finish();
          expect(index.length).toBeGreaterThan(0);
          for (let k = 0; k < position.length; k += 3) {
            const [dx, y, dz] = [position[k]! - x0, position[k + 1]!, position[k + 2]! - z0];
            const [u, out] = [dx * wall.r[0] + dz * wall.r[1], dx * wall.n[0] + dz * wall.n[1]];
            if (Math.abs(out) > 0.6 || y > topAt(wall, Math.min(Math.max(u, 0), wall.length)) + 0.25) wrong++;
            // Blattspitzen dürfen in die Leibung ragen, aus der Nähe höchstens eine Handbreit.
            if (detail === 'near' && holes.some((h) => u > h.u0 + 0.12 && u < h.u1 - 0.12 && y > h.y0 + 0.12 && y < h.y1 - 0.12)) wrong++;
          }
        }
      }
    }
    expect(wrong).toBe(0);
    expect(grown).toBeGreaterThan(20);
  });
});

describe('Garagentore', () => {
  it('reichen bis auf die Einfahrt, auch wenn der Hausfuß höher liegt', () => {
    const garage = { ...house, eaveY: 2.9, use: '31001_2463' };
    const foot = (ground?: [number, number, number][]) => {
      const site = siteOf(garage, [garage], [0, 1]);
      const { items, base } = planHouse({ ...garage, ground }, site, { openings: [{ kind: 'garage', at: [5, 8], w: 2.4, h: 2.1 }] } as Override);
      const gate = items.find((i) => i.kind === 'garage')!;
      return [gate.y - base, gate.y + gate.h - base];
    };
    const [bottom, top] = foot();
    const [lower, same] = foot(Array.from({ length: 11 }, (_, i) => [i, -0.3, 8.8]));
    expect(bottom).toBeCloseTo(0.04);
    expect(lower).toBeCloseTo(-0.27);
    expect(same).toBeCloseTo(top!);
  });
});

describe('Fassaden im Ort', () => {
  it('tragen verschiedene Eingänge, Erker und Verkleidungen, und nichts davon verdeckt Türen oder Fenster', async () => {
    const overrides = JSON.parse(await readFile('data/houses.json', 'utf8')) as Record<string, Override>;
    const seen = { beside: 0, screen: 0, oriels: 0, clad: 0, stairs: 0 };
    for (const id of ['-3_-2', '-3_-3', '-2_-3', '0_0', '-1_-1', '2_2']) {
      const { buildings } = JSON.parse(await readFile(`public/world/tiles/${id}/tile.json`, 'utf8')) as Tile;
      for (const raw of buildings) {
        const override = overrides[raw.id] ?? {};
        const plan = planHouse(repaired(raw, override), siteOf(raw, buildings, [0, 1]), override);
        const { extras, items, walls } = plan;
        if (override.flat) expect([extras.oriels.length, extras.flue]).toEqual([0, null]);
        if (override.style) expect(extras.oriels.length + extras.clad.size).toBe(0);
        for (const { wall, u, w, y, h } of extras.oriels) {
          expect(u - w / 2).toBeGreaterThan(0);
          expect(u + w / 2).toBeLessThan(walls[wall]!.length);
          for (const item of items) {
            if (item.wall !== wall || item.part === 'oriel') continue;
            const hole = holeOf(item);
            expect(hole.u0 < u + w / 2 && hole.u1 > u - w / 2 && hole.y0 < y + h && hole.y1 > y).toBe(false);
          }
        }
        seen.beside += items.some((i) => i.beside) ? 1 : 0;
        seen.screen += extras.screen ? 1 : 0;
        seen.oriels += extras.oriels.length;
        seen.clad += extras.clad.size;
        seen.stairs += items.some((i) => i.part === 'glassBlocks') ? 1 : 0;
      }
    }
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(0);
  });
});
