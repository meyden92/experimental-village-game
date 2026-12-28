import { readFileSync } from 'node:fs';
import type { Building } from '../../src/world/schema.ts';
import { FenceRules, TOLERANCE } from './fence-rules.ts';
import { FLAG, ringArea, simplify, type Land, type Vec, type Yard } from './land.ts';
import { along, type Plan } from './plan.ts';
import { Random } from './random.ts';
import type { StreetFronts } from './street-fronts.ts';
import { varyFence } from './variety.ts';

/** So weit (m) vom nächsten Haus wird noch eingezäunt; dahinter liegt Feld. */
const NEAR_HOUSE = 32;
const STEP = 0.5;
/** Kürzere Zaunstücke sehen nach Fehler aus. */
const MIN_FENCE = 1.6;
/** Kürzere Lücken im Belag sind Rauschen in der Bodenkarte. */
const MIN_GAP = 0.6;
/** Abstand der Zaunlinie zur Grenze, nach innen */
const INSET = 0.12;
/** Ragt der Gehweg auf ein Grundstück, weicht der Zaun höchstens so weit (m) zurück. */
const YIELD = 1.5;
/** Mindestabstand zur Kante von Fahrbahn und Gehweg */
const KERB_GAP = 0.1;
/** Einzeln stehende Reste unter dieser Länge (m) sehen nach Fehler aus. */
const LOOSE = 5;
const GATE = 1.05;
const DRIVE_GATE = { min: 2.4, max: 5.2, chance: 0.35 };

type Side = 'front' | 'side' | 'rear';

/** Was hier üblich ist, geschätzt nach Luftbild und Ortsbild. `offen`: keine Einfriedung. */
const STYLES: Record<Side, Record<string, number>> = {
  front: {
    offen: 22, latten: 12, lattengrau: 6, lattenweiss: 4, jaeger: 8, stabsockel: 11, lattensockel: 8, matte: 12,
    mattegruen: 5, mauerniedrig: 7, stab: 4, chain: 3,
  },
  side: { chainalt: 14, chain: 22, matte: 19, mattegruen: 15, zink: 6, latten: 6, jaeger: 3, offen: 15 },
  rear: { chainalt: 14, chain: 18, mattegruen: 15, matte: 9, weide: 12, jaeger: 4, latten: 4, offen: 24 },
};
const FARM: Record<Side, Record<string, number>> = {
  front: { offen: 62, latten: 12, lattengrau: 10, mauerniedrig: 8, jaeger: 8 },
  side: { offen: 45, chain: 25, weide: 20, lattengrau: 10 },
  rear: { offen: 50, weide: 38, chainalt: 12 },
};
const COMMERCIAL: Record<Side, Record<string, number>> = {
  front: { offen: 60, matte: 20, mattegruen: 12, mauerniedrig: 8 },
  side: { mattehoch: 42, chainhoch: 24, offen: 34 },
  rear: { mattehoch: 40, chainhoch: 34, offen: 26 },
};
const PUBLIC: Record<Side, Record<string, number>> = {
  front: { offen: 70, mattegruen: 15, stab: 15 },
  side: { mattegruen: 45, chainhoch: 20, offen: 35 },
  rear: { mattegruen: 40, chainhoch: 25, offen: 35 },
};

/** Torflügel, der zur Bauart passt */
const GATES: Record<string, string> = {
  lattenspitz: 'latten', lattendunkel: 'latten', lattenquer: 'latten', lattenquerhell: 'latten', stabzier: 'stab', stabzierhell: 'stab', mauernatur: 'stab',
  latten: 'latten', lattengrau: 'latten', lattenweiss: 'latten', jaeger: 'latten', lattensockel: 'latten',
  stab: 'stab', stabsockel: 'stab', mauerniedrig: 'stab', matte: 'matte', mattehoch: 'matte', chainhoch: 'gruen',
  chain: 'gruen', chainalt: 'gruen', mattegruen: 'gruen', zink: 'gruen', weide: 'latten', mauer: 'stab', klinker: 'stab', gabione: 'matte',
  mauerputz: 'stab', mauerziegel: 'stab', mauercreme: 'stab',
};

export const gateOf = (style: string, wide = false): string => `tor-${GATES[style] ?? 'matte'}-${wide ? 175 : 100}`;

const BUILT_USES = new Set(['residential', 'farm', 'commercial', 'public', 'sport', 'other', 'field', 'meadow']);

export const isHome = (yard: Yard | undefined): yard is Yard =>
  yard !== undefined && BUILT_USES.has(yard.use) && yard.buildings.some((b) => b.kind === 'building' && Math.abs(ringArea(b.footprint)) > 45);

function stylesFor(yard: Yard): Record<Side, Record<string, number>> {
  if (yard.use === 'commercial') return COMMERCIAL;
  if (yard.use === 'public' || yard.use === 'sport') return PUBLIC;
  const footprint = yard.buildings.reduce((sum, b) => sum + Math.abs(ringArea(b.footprint)), 0);
  return yard.use === 'farm' || footprint > 700 ? FARM : STYLES;
}

interface Sample {
  x: number;
  z: number;
  /** nach außen */
  nx: number;
  nz: number;
  /** Nachbarhof, 0 ohne */
  other: number;
  side: Side;
  /** Zaun, Durchfahrt im Belag oder gar nichts (Haus, Hecke, Straße, Nachbar zäunt) */
  what: 'fence' | 'open' | 'none';
  /** Bauart nach den Straßenfotos */
  style?: string;
}

/** Zieht Zäune, Mauern und Tore an den Grenzen aller bebauten Grundstücke. */
export function fenceYards(plan: Plan, allows: (x: number, z: number) => boolean): void {
  // Kirchen, Rathaus und Schule stehen frei am Platz.
  const landmarks = new Set(Object.keys(JSON.parse(readFileSync('data/landmarks.json', 'utf8')) as object));
  for (const yard of plan.land.yards) {
    if (isHome(yard) && !yard.buildings.some((b) => landmarks.has(b.id))) fenceYard(plan, yard, allows);
  }
  cutWrong(plan);
  dropLoose(plan);
}

/** Bauarten, die an der Straße kürzer (m) als hier nicht wechseln */
const SHORTEST_STYLE = 5;

/** Schließt in den erfassten Blöcken die Vorgärten zur Straße. Seiten und Rückseiten zeigt dort das Luftbild. */
export function fenceStreetFronts(plan: Plan, fronts: StreetFronts, allows: (x: number, z: number) => boolean): number {
  const { land } = plan;
  const landmarks = new Set(Object.keys(JSON.parse(readFileSync('data/landmarks.json', 'utf8')) as object));
  const before = plan.fences.length;
  /** Auf den Fotos gesehen: gilt auch weit weg vom Haus und vor einer Hecke, nur nicht mitten in ihr. */
  const seenAs = ({ x, z, nx, nz }: Sample): Sample['what'] => {
    const [ix, iz] = [x - nx * INSET, z - nz * INSET];
    if (land.near(ix, iz, 0.5, FLAG.building) || land.flag(ix, iz) & FLAG.hedge) return 'none';
    return land.flag(x, z) & FLAG.lane || fronts.isPaved(x - nx * 0.8, z - nz * 0.8) ? 'open' : 'fence';
  };
  for (const yard of land.yards) {
    if (yard.use === 'road' || yard.use === 'path' || !yard.rings.some((ring) => ring.some(([x, z]) => allows(x, z)))) continue;
    const known = isHome(yard) && !yard.buildings.some((b) => landmarks.has(b.id));
    const rng = new Random(`front ${yard.id}`);
    const usual = varyFence(rng.weighted(stylesFor(yard).front), `${yard.id} vorn`);
    const houses = yard.buildings.filter((b) => b.kind === 'building');
    const rings = yard.rings.map((ring) => sampleRing(land, yard, ring, houses, allows, (x, z) => fronts.isPaved(x, z)).map((s): Sample => {
      if (s.side !== 'front' || !allows(s.x, s.z)) return { ...s, what: 'none' };
      const seen = fronts.seen(s.x, s.z, s.nx, s.nz);
      const fenced = land.near(s.x, s.z, 1.5, FLAG.fence);
      const blocked = fenced || land.near(s.x - s.nx * INSET, s.z - s.nz * INSET, 0.25, FLAG.item) || seen === 'offen' || seen === 'hecke' || (seen === null && !known);
      return { ...s, style: seen ?? usual, what: blocked ? 'none' : seen ? seenAs(s) : s.what, other: seen === null ? (fenced ? -2 : 0) : -1 };
    }));
    // Wo das Luftbild an der Straße schon Zaun oder Hecke zeigt, ist der Rest wohl offen.
    const guessed = rings.flat().filter((s) => s.side === 'front' && s.other !== -1);
    const closed = guessed.filter((s) => s.other === -2 || land.near(s.x, s.z, 1, FLAG.hedge)).length;
    if (closed > guessed.length * 0.3) for (const s of guessed) s.what = 'none';
    for (const samples of rings) {
      for (const s of samples) s.other = 0;
      smooth(samples);
      const gates: Vec[] = [];
      const runs = runsOf(samples);
      for (const [i, run] of runs.entries()) {
        const first = run[0]!;
        const beside = [runs.at(i - 1)!, runs[(i + 1) % runs.length]!].find((r) => r[0]!.what === 'fence')?.[0];
        if (first.what === 'fence') for (const { part, style } of byStyle(run)) buildRun(plan, part, style, rng, [], yard.id);
        else if (first.what === 'open' && beside && beside.style !== 'offen' && gates.every(([x, z]) => Math.hypot(x - first.x, z - first.z) > 9)) {
          addGate(plan, run, beside.style!, rng);
          gates.push([first.x, first.z]);
        }
      }
    }
  }
  cutWrong(plan, before);
  return plan.fences.length - before;
}

/** Teilt ein Stück dort, wo die Bauart wechselt; kurze Reste nehmen die des Nachbarn. */
function byStyle(run: readonly Sample[]): { part: Sample[]; style: string }[] {
  const parts: { part: Sample[]; style: string }[] = [];
  for (const s of run) {
    if (parts.at(-1)?.style === s.style) parts.at(-1)!.part.push(s);
    else parts.push({ part: [s], style: s.style! });
  }
  while (parts.length > 1) {
    const i = parts.reduce((best, { part }, k) => (part.length < parts[best]!.part.length ? k : best), 0);
    if (parts[i]!.part.length * STEP >= SHORTEST_STYLE) break;
    const into = i === 0 || (i < parts.length - 1 && parts[i + 1]!.part.length > parts[i - 1]!.part.length) ? i + 1 : i - 1;
    const [a, b] = [Math.min(i, into), Math.max(i, into)];
    parts.splice(a, 2, { part: [...parts[a]!.part, ...parts[b]!.part], style: parts[into]!.style });
  }
  // Ein Schritt Überlappung, damit zwischen zwei Bauarten keine Lücke bleibt
  return parts.map(({ part, style }, i) => ({ part: i + 1 < parts.length ? [...part, parts[i + 1]!.part[0]!] : part, style }));
}

/** Schneidet heraus, was nach dem Glätten und Begradigen doch auf Belag, einer Straße oder in einem Haus steht. */
function cutWrong(plan: Plan, from = 0): void {
  const rules = new FenceRules(plan.land);
  for (const fence of plan.fences.slice(from)) {
    const { a, b, style } = fence;
    const { good, bad, length } = rules.split(a, b);
    if (![...bad.values()].some((metres) => metres > TOLERANCE / 2)) continue;
    plan.removeFence(fence);
    const at = (t: number): Vec => [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length];
    for (const [from, to] of good) if (to - from >= MIN_FENCE) plan.addFence({ style, a: at(from), b: at(to), endPost: to < length || fence.endPost });
  }
}

/** Entfernt kurze Stücke, die an nichts anschließen, weder an ein Haus noch an eine Hecke oder einen längeren Zaun. */
function dropLoose(plan: Plan): void {
  const { fences, land } = plan;
  const JOIN = 0.6;
  const cell = (v: number) => Math.floor(v / 2);
  const ends = new Map<string, number[]>();
  fences.forEach(({ a, b }, i) => {
    for (const [x, z] of [a, b]) {
      const key = `${cell(x)} ${cell(z)}`;
      (ends.get(key) ?? ends.set(key, []).get(key)!).push(i);
    }
  });
  const parent = fences.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  fences.forEach(({ a, b }, i) => {
    for (const [x, z] of [a, b]) {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const j of ends.get(`${cell(x) + dx} ${cell(z) + dz}`) ?? []) {
          const other = fences[j]!;
          if ([other.a, other.b].some((p) => Math.hypot(p[0] - x, p[1] - z) < JOIN)) parent[root(i)] = root(j);
        }
      }
    }
  });
  const groups = Map.groupBy(fences, (_, i) => root(i));
  for (const group of groups.values()) {
    const length = group.reduce((sum, { a, b }) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
    const held = group.some(({ a, b }) => [a, b].some(([x, z]) => land.near(x, z, 1.2, FLAG.building | FLAG.hedge)));
    if (length < LOOSE && !held) for (const fence of group) plan.removeFence(fence);
  }
}

function fenceYard(plan: Plan, yard: Yard, allows: (x: number, z: number) => boolean): void {
  const { land } = plan;
  const rng = new Random(`zaun ${yard.id}`);
  const weights = stylesFor(yard);
  const front = varyFence(rng.weighted(weights.front), `${yard.id} vorn`);
  const rear = varyFence(rng.weighted(weights.rear), `${yard.id} hinten`);
  const houses = yard.buildings.filter((b) => b.kind === 'building');

  const gates: Vec[] = [];
  const frontRuns: { samples: Sample[]; style: string }[] = [];
  for (const ring of yard.rings) {
    const samples = sampleRing(land, yard, ring, houses, allows);
    smooth(samples);
    for (const run of runsOf(samples)) {
      const { what, side, other } = run[0]!;
      const next = land.yards[other - 1];
      const style = side === 'front' ? front : side === 'rear' ? rear : sideStyle(yard, next!);
      if (what === 'fence') {
        if (side === 'front') frontRuns.push({ samples: run, style });
        else buildRun(plan, run, style, rng, side === 'side' ? houses : [], yard.id);
      } else if (what === 'open' && side === 'front' && style !== 'offen') {
        // Dicht nebeneinander liegende Lücken bekommen nur eine Pforte.
        const here: Vec = [run[0]!.x, run[0]!.z];
        if (gates.every(([x, z]) => Math.hypot(x - here[0], z - here[1]) > 9)) addGate(plan, run, style, rng);
        gates.push(here);
      }
    }
  }
  // Ohne Einfahrt bekommt der Vorgarten eine Pforte vor dem Haus.
  if (gates.length === 0 && frontRuns.length > 0 && front !== 'offen') {
    let best: { run: number; at: number; d: number } | null = null;
    frontRuns.forEach(({ samples }, run) =>
      samples.forEach(({ x, z }, at) => {
        if (at < 4 || at > samples.length - 5) return;
        const d = Math.min(...houses.map((b) => distanceTo(b, x, z)));
        if (!best || d < best.d) best = { run, at, d };
      }),
    );
    const found = best as { run: number; at: number; d: number } | null;
    if (found) {
      const { samples, style } = frontRuns[found.run]!;
      addGate(plan, samples.slice(found.at - 1, found.at + 1), style, rng);
      frontRuns.splice(found.run, 1, { samples: samples.slice(0, found.at - 1), style }, { samples: samples.slice(found.at + 1), style });
    }
  }
  for (const { samples, style } of frontRuns) buildRun(plan, samples, style, rng, [], yard.id);
}

/** Beide Nachbarn müssen auf dieselbe Bauart kommen, deshalb zählt nur das Paar. */
function sideStyle(yard: Yard, next: Yard): string {
  const seed = [yard.id, next.id].sort().join(' ');
  const rng = new Random(`seite ${seed}`);
  const strict = [yard, next].find((y) => y.use === 'commercial') ?? [yard, next].find((y) => y.use === 'residential') ?? yard;
  return varyFence(rng.weighted(stylesFor(strict).side), seed);
}

function sampleRing(land: Land, yard: Yard, ring: readonly Vec[], houses: readonly Building[], allows: (x: number, z: number) => boolean, paved = (x: number, z: number): boolean => land.isPaved(x, z)): Sample[] {
  const samples: Sample[] = [];
  const turn = Math.sign(ringArea(ring)) || 1;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1e-6) return;
    const [nx, nz] = [((bz - az) / length) * turn, (-(bx - ax) / length) * turn];
    const count = Math.max(1, Math.round(length / STEP));
    for (let k = 0; k < count; k++) {
      let x = ax + ((bx - ax) * k) / count;
      let z = az + ((bz - az) * k) / count;
      const other = land.yardAt(x + nx * 0.6, z + nz * 0.6);
      const next = land.yards[other - 1];
      const side: Side = !next || next.use === 'road' || next.use === 'path' ? 'front' : isHome(next) ? 'side' : 'rear';
      let what: Sample['what'] = 'fence';
      const inner = [x - nx * 0.8, z - nz * 0.8] as const;
      const outer = [x + nx * 0.8, z + nz * 0.8] as const;
      const back = yieldTo(land, x, z, nx, nz, side);
      if (back === null || other === yard.index || (side === 'side' && other < yard.index) || !allows(x, z)) what = 'none';
      else if (!houses.some((b) => distanceTo(b, x, z) < NEAR_HOUSE)) what = 'none';
      else if (land.near(x - nx * (back + INSET), z - nz * (back + INSET), 0.5, FLAG.building) || land.near(x, z, 1, FLAG.hedge)) what = 'none';
      else if (land.flag(x, z) & FLAG.lane || (paved(...inner) && (side !== 'rear' || paved(...outer)))) what = 'open';
      else if (land.flag(...inner) & FLAG.road && side !== 'front') what = 'none';
      // Seitlich nur offen, wenn beide Höfe befestigt sind
      if (what === 'open' && side === 'side' && !land.isPaved(...outer) && !(land.flag(x, z) & FLAG.lane)) what = 'fence';
      x -= nx * (back ?? 0);
      z -= nz * (back ?? 0);
      samples.push({ x, z, nx, nz, other: side === 'front' ? 0 : other, side, what });
    }
  });
  return samples;
}

/** Wie weit der Zaun hinter die Kante des gezeichneten Gehwegs zurückweicht; null, wo kein Platz ist. */
function yieldTo(land: Land, x: number, z: number, nx: number, nz: number, side: Side): number | null {
  for (let back = 0; back <= (side === 'front' ? YIELD : 0); back += 0.15) {
    if (land.toRoad(x - nx * (back + INSET), z - nz * (back + INSET)) > KERB_GAP) return back;
  }
  return null;
}

function distanceTo(b: Building, x: number, z: number): number {
  let best = Infinity;
  for (const [px, pz] of b.footprint) best = Math.min(best, Math.hypot(px - x, pz - z));
  return best;
}

/** Schluckt Lücken und Zaunreste, die nur vom Raster der Bodenkarte kommen. */
function smooth(samples: Sample[]): void {
  for (const [from, to, limit] of [['open', 'fence', MIN_GAP], ['fence', 'open', MIN_FENCE]] as const) {
    for (const run of runsOf(samples)) {
      if (run[0]!.what === from && run.length * STEP < limit) for (const s of run) s.what = to === 'open' ? 'none' : to;
    }
  }
}

/** Zusammenhängende Proben mit gleichem Nachbarn; der Ring wird an einem Wechsel aufgeschnitten. */
function runsOf(samples: readonly Sample[]): Sample[][] {
  const same = (a: Sample, b: Sample) => a.what === b.what && a.side === b.side && a.other === b.other;
  const start = samples.findIndex((s, i) => !same(s, samples.at(i - 1)!));
  if (start < 0) return samples.length > 0 ? [[...samples]] : [];
  const runs: Sample[][] = [];
  for (let k = 0; k < samples.length; k++) {
    const s = samples[(start + k) % samples.length]!;
    if (runs.length === 0 || !same(runs.at(-1)!.at(-1)!, s)) runs.push([s]);
    else runs.at(-1)!.push(s);
  }
  return runs;
}

function buildRun(plan: Plan, run: readonly Sample[], style: string, rng: Random, houses: readonly Building[], yard: string): void {
  if (style === 'offen' || run.length * STEP < MIN_FENCE) return;
  const line = simplify(run.map(({ x, z, nx, nz }): Vec => [x - nx * INSET, z - nz * INSET]), 0.12);
  const pieces: [Vec, Vec][] = [];
  for (let i = 1; i < line.length; i++) {
    if (Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]) > 0.4) pieces.push([line[i - 1]!, line[i]!]);
  }
  // An der Terrasse steht oft ein Stück Sichtschutz statt des Zauns.
  const screen = houses.length > 0 && run.length * STEP > 11 && rng.chance(0.3) ? varyFence(rng.pick(['sicht', 'sicht', 'sichtgrau', 'mauer', 'gabione']), yard) : null;
  let screened = false;
  pieces.forEach(([a, b], i) => {
    const endPost = i === pieces.length - 1;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const panels = rng.int(2, 3) * 2.5;
    if (screen && !screened && length > panels + 4) {
      const near = ([x, z]: Vec) => Math.min(...houses.map((h) => distanceTo(h, x, z)));
      const at = (t: number): Vec => [a[0] + ((b[0] - a[0]) * t) / length, a[1] + ((b[1] - a[1]) * t) / length];
      const options = [0, length - panels, (length - panels) / 2].map((t) => ({ t, d: near(at(t + panels / 2)) }));
      const { t } = options.sort((p, q) => p.d - q.d)[0]!;
      screened = true;
      if (t > 0.5) plan.addFence({ style, a, b: at(t), endPost: true });
      plan.addFence({ style: screen, a: at(t), b: at(t + panels), endPost: true });
      if (t + panels < length - 0.5) plan.addFence({ style, a: at(t + panels), b, endPost });
      return;
    }
    plan.addFence({ style, a, b, endPost });
  });
}

/** Tor oder Pforte in einer Öffnung, immer offen oder angelehnt. */
function addGate(plan: Plan, run: readonly Sample[], style: string, rng: Random): void {
  const [first, last] = [run[0]!, run.at(-1)!];
  const a: Vec = [first.x - first.nx * INSET, first.z - first.nz * INSET];
  const [ux0, uz0] = [last.x - first.x, last.z - first.z];
  const width = Math.hypot(ux0, uz0) + STEP;
  const [ux, uz] = width > STEP + 0.01 ? [ux0 / (width - STEP), uz0 / (width - STEP)] : [-first.nz, first.nx];
  const b: Vec = [a[0] + ux * width, a[1] + uz * width];
  const [inX, inZ] = [-first.nx, -first.nz];
  /** Flügel mit dem Band bei `hinge`, aus der Flucht nach innen geöffnet */
  const leaf = (hinge: Vec, dx: number, dz: number, open: number, wide: boolean) => {
    const t = (open * Math.PI) / 180;
    const [x, z] = [dx * Math.cos(t) + inX * Math.sin(t), dz * Math.cos(t) + inZ * Math.sin(t)];
    plan.items.push({ model: gateOf(style, wide), x: hinge[0], z: hinge[1], yaw: along(x, z) });
  };
  if (width < DRIVE_GATE.min) {
    // Pforte in die Mitte, der Rest wird Zaun
    const rest = (width - GATE) / 2;
    const p: Vec = [a[0] + ux * rest, a[1] + uz * rest];
    const q: Vec = [b[0] - ux * rest, b[1] - uz * rest];
    if (rest > 0.12) {
      plan.addFence({ style, a, b: p, endPost: true });
      plan.addFence({ style, a: q, b, endPost: true });
    }
    leaf(p, ux, uz, rng.range(35, 80), false);
    return;
  }
  if (width <= DRIVE_GATE.max && rng.chance(DRIVE_GATE.chance)) {
    const pillar = rng.chance(0.6) ? rng.pick(['pfeiler-putz', 'pfeiler-beton', 'pfeiler-klinker']) : null;
    if (pillar) for (const [x, z] of [a, b]) plan.add({ model: pillar, x, z, yaw: along(ux, uz) });
    const swing = rng.range(88, 104);
    leaf(a, ux, uz, swing, true);
    leaf(b, -ux, -uz, swing + rng.range(-8, 8), true);
  }
}
