import type { Tile, Hedge, Tree } from '../../world/schema.ts';
import { isSurveyPlant } from '../../world/survey.ts';
import { inYard } from '../yard-data.ts';
import { FORMS, FORMS_OF, HEDGE_PIECE, LOW_HEDGE, SPECIES, type SpeciesName } from './shape.ts';

/** Wählt für jeden Baum und jede Hecke der Daten eine Art und die Maße. */

/** x, y, z, Drehung, Maßstab x, y, z, Reichweite der Stufen, Form */
export const STRIDE = 9;

type Mix = readonly [SpeciesName, number][];
const TALL: Mix = [['linden', 0.34], ['ash', 0.24], ['maple', 0.24], ['birch', 0.18]];
const MIDDLE: Mix = [['round', 0.3], ['maple', 0.24], ['birch', 0.2], ['cherry', 0.26]];
const SMALL: Mix = [['apple', 0.52], ['cherry', 0.26], ['round', 0.22]];
const SHRUBS: Mix = [['privet', 0.24], ['hazel', 0.3], ['laurel', 0.19], ['yew', 0.17], ['redleaf', 0.1]];
/** Dichtes hohes Gebüsch ist einheitlich grün. */
const TALL_SHRUBS: Mix = [['hazel', 0.62], ['privet', 0.38]];
const HEDGES: Mix = [['hedgeThuja', 0.42], ['hedgePrivet', 0.26], ['hedgeBeech', 0.18], ['hedgeLaurel', 0.14]];

const HEDGE_OF = { privet: 'hedgePrivet', thuja: 'hedgeThuja' } as const;

/** Zufall aus der Lage: überall und bei jedem Laden gleich. */
export function chance(x: number, z: number, salt: number): number {
  let h = Math.imul(Math.round(x * 10), 374761393) ^ Math.imul(Math.round(z * 10), 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function pick(mix: Mix, value: number): SpeciesName {
  for (const [name, share] of mix) if ((value -= share) < 0) return name;
  return mix[0]![0];
}

/** Nummer der Wuchsform. Zwei Bäume einer Art nebeneinander sehen so oft schon im Umriss verschieden aus. */
function formOf(name: SpeciesName, x: number, z: number): number {
  const forms = FORMS_OF[name];
  return forms[Math.floor(chance(x, z, 8) * forms.length)]!;
}

export function speciesOf({ x, z, h, r, type, leaf }: Tree): SpeciesName {
  if (leaf === 'evergreen') return 'yew';
  if (leaf === 'cushion') return 'cushion';
  if (leaf === 'birch' || leaf === 'linden') return leaf;
  const value = chance(x, z, 1);
  if (type === 'shrub') return pick(h > 1.9 && r < 1.7 ? TALL_SHRUBS : SHRUBS, value);
  if (type === 'conifer') {
    if (h < 8 && r / h < 0.3) return 'thuja';
    if (h < 13) return value < 0.9 ? 'youngSpruce' : 'pine';
    return value < 0.78 ? 'spruce' : 'pine';
  }
  if (h < 6) return pick(SMALL, value);
  return pick(h < 12 ? MIDDLE : TALL, value);
}

const limit = (v: number, low: number, high: number): number => Math.min(Math.max(v, low), high);
/** Kleine Pflanzen wechseln früher in die gröbere Stufe. */
const rangeOf = (height: number): number => limit(height / 10, 0.33, 1.15);

/**
 * true, sobald src/yard/ die gescannten Bäume und Sträucher von Block 1 lädt (tools/yard/plants/).
 * Bis dahin stehen dort die gebauten aus diesem Ordner.
 */
const SCANS_IN_BLOCK_1 = true;
/** Um den Hof der 19a stehen eigene Bäume und Sträucher aus Scans (tools/yard/plants/). */
const YARD_PLANTS = {
  x: -595, z: -505, radius: 30,
  more: [[-600.5, -550.5], [-617.5, -481.9], [-612.9, -477.4], [-610.3, -474.3], [-607.4, -470.6], [-586.9, -474.1]],
} as const;
const isYardPlant = ({ x, z }: Tree): boolean =>
  isSurveyPlant(x, z) || inYard(x, z) || Math.hypot(x - YARD_PLANTS.x, z - YARD_PLANTS.z) < YARD_PLANTS.radius || YARD_PLANTS.more.some(([a, b]) => Math.hypot(x - a, z - b) < 1.5);

/** Legt Bäume als Folge von STRIDE Zahlen ab. */
export function plantTrees(trees: readonly Tree[], out: number[]): void {
  for (const tree of trees) {
    // Flache Polster gibt es nicht als Scan.
    if (SCANS_IN_BLOCK_1 && isYardPlant(tree) && tree.leaf !== 'cushion') continue;
    const name = speciesOf(tree);
    const own = SPECIES[name];
    const up = tree.h / own.height;
    // Flache Büsche sind viel breiter als hoch, Bäume nicht.
    const wide = limit(tree.r / own.radius, up * 0.68, up * (tree.type === 'shrub' ? 4 : 1.5));
    out.push(tree.x, tree.y, tree.z, chance(tree.x, tree.z, 2) * Math.PI * 2, wide, up, wide * (0.92 + 0.16 * chance(tree.x, tree.z, 3)), // Ein Fernbild steht aufrecht, von oben bliebe vom flachen Polster nur ein Strich.
      name === 'cushion' ? 1.15 : rangeOf(tree.h), formOf(name, tree.x, tree.z));
  }
}

type HeightAt = (x: number, z: number) => number;

/**
 * Reiht Heckenstücke entlang der Linie auf, Höhe leicht verschieden. Mit `heightAt` steht jedes Stück
 * auf der tiefsten Stelle unter sich, sonst schwebt die Hecke, wo das Gelände zwischen zwei Punkten absinkt.
 */
export function plantHedges(hedges: readonly Hedge[], out: number[], heightAt?: HeightAt): void {
  for (const hedge of hedges) {
    const [hx, , hz] = hedge.line[0]!;
    const name = hedge.leaf ? HEDGE_OF[hedge.leaf] : pick(HEDGES, chance(hx, hz, 4));
    const kind = (hedge.h < LOW_HEDGE && FORMS_OF[name][1]) || FORMS_OF[name][0]!;
    const own = FORMS[kind]!.shape;
    for (let i = 0; i + 1 < hedge.line.length; i++) {
      const [ax, ay, az] = hedge.line[i]!;
      const [bx, by, bz] = hedge.line[i + 1]!;
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 0.2) continue;
      const pieces = Math.max(1, Math.round(length / HEDGE_PIECE));
      const yaw = Math.atan2(bx - ax, bz - az);
      const wide = limit(hedge.w, 0.45, 1.7);
      const tall = limit(hedge.h, 0.6, 3.4) / own.height;
      const [ux, uz] = [Math.sin(yaw), Math.cos(yaw)];
      const foot = (x: number, y: number, z: number, along: number): number =>
        (heightAt ? Math.min(...[-along, 0, along].flatMap((a) => [-wide / 2, 0, wide / 2].map((b) => heightAt(x + ux * a + uz * b, z + uz * a - ux * b)))) : y) - 0.03;
      const closes = (px: number, y: number, pz: number, way: number) => {
        // Quer gestelltes schmales Stück, damit das Ende der Hecke belaubt ist
        const [x, z] = [px + ux * 0.02 * way, pz + uz * 0.02 * way];
        out.push(x, foot(x, y, z, 0.2), z, yaw + Math.PI / 2, 0.56, tall * 0.98, wide * 0.92, rangeOf(hedge.h) * 1.1, kind);
      };
      if (i === 0) closes(ax, ay, az, 1);
      if (i + 2 === hedge.line.length) closes(bx, by, bz, -1);
      for (let k = 0; k < pieces; k++) {
        const t = (k + 0.5) / pieces;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        // Jedes zweite Stück andersherum, sonst wiederholt sich das Laub sichtbar.
        const turn = chance(x, z, 5) < 0.5 ? Math.PI : 0;
        out.push(x, foot(x, ay + (by - ay) * t, z, length / pieces / 2), z, yaw + turn, wide * (0.96 + 0.08 * chance(x, z, 6)),
          tall * (0.97 + 0.06 * chance(x, z, 7)), length / pieces / HEDGE_PIECE * 1.03, rangeOf(hedge.h) * 1.1, kind);
      }
    }
  }
}

export function stockOf(tile: Pick<Tile, 'trees' | 'hedges'>, heightAt?: HeightAt): Float32Array {
  const out: number[] = [];
  plantTrees(tile.trees, out);
  plantHedges(tile.hedges, out, heightAt);
  return new Float32Array(out);
}
