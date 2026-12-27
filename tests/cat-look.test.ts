import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Colliders } from '../src/cat/collision.ts';
import { CoursePilot, coursePieces } from '../src/cat/course.ts';
import { COLORS, LOOK_RANGES, PATTERNS, parseLook, PRESETS, randomLook, RED_CAT, type CatLook } from '../src/cat/look.ts';
import { mixCoat, readMaps, type CoatMaps } from '../src/cat/model/coat-mix.ts';
import { FurLength, growth } from '../src/cat/model/fur-length.ts';
import type { Foot } from '../src/cat/model/feet.ts';
import type { CatPose } from '../src/cat/cat-model.ts';
import { CatMotion } from '../src/cat/motion.ts';
import { flatGround } from '../src/world/terrain.ts';
import { run } from '../tools/cat/haltung.ts';

const inRange = (look: CatLook) => Object.entries(LOOK_RANGES).every(([key, [min, max]]) => {
  const value = look[key as keyof typeof LOOK_RANGES];
  return value >= min && value <= max;
});

describe('Aussehen', () => {
  it('nimmt nur gültige Werte an', () => {
    expect(parseLook(null)).toEqual(RED_CAT);
    expect(parseLook('kaputt')).toEqual(RED_CAT);
    expect(parseLook('null')).toEqual(RED_CAT);
    expect(parseLook('{"color":"lila","pattern":"toString","size":900,"fur":"lang","eyes":"blue"}')).toEqual({ ...RED_CAT, size: 125, eyes: 'blue' });
  });

  it('bleibt bei Vorlagen und Zufall im erlaubten Bereich', () => {
    for (const { look } of PRESETS) expect(parseLook(JSON.stringify(look))).toEqual(look);
    for (let i = 0; i < 200; i++) expect(inRange(randomLook())).toBe(true);
    expect(inRange(randomLook(() => 0))).toBe(true);
    expect(inRange(randomLook(() => 0.999999))).toBe(true);
  });
});

describe('Fellfarbe', async () => {
  // Ein Achtel der Größe genügt, die Karten liegen dann genauso.
  const size = 256;
  const pixels = async (name: string, height: number) => new Uint8ClampedArray(await sharp(`public/cat/${name}`).resize(size, height).ensureAlpha().raw().toBuffer());
  const maps: CoatMaps = readMaps(await pixels('coat.webp', size), await pixels('muster.webp', size * 3), size);
  const mix = (look: Partial<CatLook>) => {
    const out = new Uint8ClampedArray(size * size * 4);
    mixCoat(maps, { ...RED_CAT, ...look }, out);
    return out;
  };
  const mean = (out: Uint8ClampedArray) => out.reduce((sum, value, i) => sum + (i % 4 === 3 ? 0 : value), 0) / (size * size * 3);
  /** Anteil heller, ungesättigter Punkte */
  const white = (out: Uint8ClampedArray) => {
    let count = 0;
    for (let i = 0; i < out.length; i += 4) if (out[i + 2]! > 165) count++;
    return count / (size * size);
  };

  it('lässt die rote Katze, wie sie gemalt ist', () => {
    expect(mix({})).toEqual(maps.painted);
    expect(mix({ eyes: 'green', fur: 200, size: 120 })).toEqual(maps.painted);
  });

  it('mischt jede Farbe mit jedem Muster deckend', () => {
    const seen = new Set<number>();
    for (const color of Object.keys(COLORS) as CatLook['color'][]) {
      for (const pattern of Object.keys(PATTERNS) as CatLook['pattern'][]) {
        const out = mix({ color, pattern });
        for (let i = 3; i < out.length; i += 4) if (out[i] !== 255) throw new Error('durchsichtig');
        seen.add(mean(out));
      }
    }
    // Eine rote und eine schwarze Schildpattkatze sind dieselbe, ebenso Creme und Weiß.
    expect(seen.size).toBeGreaterThanOrEqual(46);
  });

  it('macht Schwarz dunkel und mit jedem Schritt mehr weiß', () => {
    const shares = [0, 25, 50, 75, 100].map((share) => mix({ color: 'black', pattern: 'solid', white: share }));
    expect(mean(shares[0]!)).toBeLessThan(50);
    const parts = shares.map(white);
    expect(parts[0]).toBeLessThan(0.03);
    for (let i = 1; i < parts.length; i++) expect(parts[i]).toBeGreaterThan(parts[i - 1]! + 0.02);
    expect(parts.at(-1)).toBeGreaterThan(0.9);
  });
});

describe('Felllänge', () => {
  const attributes = () => {
    const root = new THREE.BufferAttribute(new Float32Array([0, 0.22, 0.14, 0, 0.32, 0.25, 0.03, 0.01, 0.1]), 3);
    const length = new THREE.BufferAttribute(new Float32Array([0.01, 0.01, 0.003, 0.003, 0.002, 0.002]), 2);
    const fur = new FurLength();
    fur.add(root, length, [0, 1]);
    return { fur, length };
  };
  it('verlängert den Kragen mehr als Gesicht und Pfoten, die Haut bleibt', () => {
    const { fur, length } = attributes();
    fur.set(2.6);
    expect(length.getX(0)).toBeGreaterThan(0.024);
    expect(length.getX(1)).toBeLessThan(0.0036);
    expect(length.getX(2)).toBeLessThan(0.003);
    expect(length.getY(0)).toBeCloseTo(0.01, 6);
  });
  it('kommt genau auf die gebaute Länge zurück', () => {
    const { fur, length } = attributes();
    const before = [...length.array];
    fur.set(0.6);
    fur.set(2);
    fur.set(1);
    expect([...length.array]).toEqual(before);
  });
  it('wächst nirgends sprunghaft', () => {
    for (let z = -0.45; z < 0.3; z += 0.002) for (const y of [0.05, 0.15, 0.25, 0.33]) expect(Math.abs(growth(0.03, y, z + 0.002) - growth(0.03, y, z))).toBeLessThan(0.12);
  });
});

describe.each([0.8, 1.25])('Größe %s', (size) => {
  const gaits: [string, Partial<CatPose>][] = [['Gehen', { speed: 0.8 }], ['Trab', { speed: 2.2 }], ['Galopp', { speed: 6.5 }], ['Schleichen', { speed: 0.6, low: true }], ['Kurve', { speed: 1.4, yawRate: 2 }]];
  it.each(gaits)('hält die Pfoten am Boden: %s', (_name, pose) => {
    let slip = 0;
    const last: (THREE.Vector3 | null)[] = [null, null, null, null];
    run({
      pose, size, seconds: 4,
      each(t, _object, animator, bones) {
        const { feet } = (animator as unknown as { stepper: { feet: Foot[] } }).stepper;
        ['toesL', 'fingersL', 'toesR', 'fingersR'].forEach((name, i) => {
          const at = bones.get(name)!.getWorldPosition(new THREE.Vector3());
          if (t > 1 && last[i] && feet[i]!.planted && at.y < 0.018 * size) slip = Math.max(slip, at.distanceTo(last[i]!));
          if (t > 1) expect(at.y).toBeGreaterThan(-0.001);
          last[i] = feet[i]!.planted ? at : null;
        });
      },
    });
    expect(slip).toBeLessThan(0.0013);
  });

  it('schafft den ganzen Testparcours', () => {
    const colliders = new Colliders();
    for (const piece of coursePieces()) colliders.add(piece.id, piece.geometry, piece);
    const motion = new CatMotion({ ground: flatGround, colliders });
    motion.size = size;
    motion.place(0, 0, 0);
    const pilot = new CoursePilot(motion);
    for (let t = 0; t < 90 && !pilot.done; t += 1 / 120) motion.step(1 / 120, pilot.next(1 / 120));
    expect(pilot.done).toBe(true);
  });
});
