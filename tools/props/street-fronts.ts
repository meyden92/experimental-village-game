/**
 * Einfriedungen zur Straße in den erfassten Blöcken. Das Luftbild zeigt keine niedrigen Zäune und Mauern:
 * An den Hauptstraßen gilt, was auf den Straßenfotos zu sehen ist (data/props/strassenfotos.json), sonst die Regel aus fences.ts.
 */
import { readFileSync } from 'node:fs';
import { KIND, type Kind } from '../../src/ground/kinds.ts';
import { applySurveyKinds } from '../../src/ground/survey-kinds.ts';
import { GROUND_PIXELS, TILE_SIZE, tileId } from '../../src/world/grid.ts';
import type { Land } from './land.ts';

/** Links und rechts in Fahrtrichtung je Foto: Bauarten, `hecke` oder `offen`, von vorn nach hinten */
interface Drive {
  name: string;
  /** Nummer des Fotos, x, z */
  points: [number, number, number][];
  photos: [number, string[], string[]][];
}

/** So weit (in Fotos) vor der Kamera beginnt, was am Bildrand steht. */
const AHEAD = 0.35;
/** Weiter (m) von der Fahrlinie liegt keine Straßenfront. */
const REACH = 16;
const HARD = new Set((['asphalt', 'pavers', 'pavers-red', 'pavers-bone', 'slabs', 'gravel', 'gravel-fine', 'gravel-dark', 'gravel-white'] satisfies Kind[]).map((kind) => KIND[kind]));

export class StreetFronts {
  private readonly land: Land;
  private readonly drives = JSON.parse(readFileSync('data/props/strassenfotos.json', 'utf8')) as Drive[];
  private readonly sheets = new Map<string, { kinds: Uint8Array; known: Uint8Array }>();

  constructor(land: Land) {
    this.land = land;
  }

  /** Belag nach der Erfassung, wo es sie gibt, sonst nach der Bodenkarte */
  isPaved(x: number, z: number): boolean {
    const [ix, iz] = [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
    const id = tileId({ ix, iz });
    let sheet = this.sheets.get(id);
    if (!sheet) {
      const kinds = new Uint8Array(GROUND_PIXELS ** 2);
      this.sheets.set(id, (sheet = { kinds, known: applySurveyKinds(kinds, { ix, iz }) }));
    }
    const per = GROUND_PIXELS / TILE_SIZE;
    const at = Math.floor((z - iz * TILE_SIZE) * per) * GROUND_PIXELS + Math.floor((x - ix * TILE_SIZE) * per);
    return sheet.known[at] ? HARD.has(sheet.kinds[at]!) : this.land.isPaved(x, z);
  }

  /** Was die Straßenfotos an einer Grenze zeigen, die nach (nx, nz) zur Straße sieht; null ohne Foto */
  seen(x: number, z: number, nx: number, nz: number): string | null {
    for (const { points, photos } of this.drives) {
      for (let i = 1; i < points.length; i++) {
        const [[ka, ax, az], [kb, bx, bz]] = [points[i - 1]!, points[i]!];
        const [dx, dz] = [bx - ax, bz - az];
        const length = Math.hypot(dx, dz);
        const t = ((x - ax) * dx + (z - az) * dz) / length ** 2;
        if (t < 0 || t > 1) continue;
        const right = ((z - az) * dx - (x - ax) * dz) / length;
        // Die Grenze muss zur Straße zeigen, nicht in eine Seitenstraße.
        if (Math.abs(right) > REACH || -Math.sign(right) * (nz * dx - nx * dz) < length * 0.7) continue;
        const at = ka + (kb - ka) * t - AHEAD;
        const items = photos.find(([k]) => k === Math.floor(at))?.[right > 0 ? 2 : 1];
        return items?.[Math.floor((at - Math.floor(at)) * items.length)] ?? 'offen';
      }
    }
    return null;
  }
}
