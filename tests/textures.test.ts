import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { read } from 'ktx-parse';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { dropPixels, fixedLevel, replacePixels } from '../src/core/textures.ts';
import { startKey, TEXTURE_FOLDER, TEXTURE_SETS, type TextureSet } from '../src/core/texture-sets.ts';
import { layersOf, packTextures, indexTextures } from '../tools/lib/textures.ts';
import { halve } from '../tools/lib/texture-worker.ts';
import scatter from '../public/yard/scatter.json';

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'textures-'))));
afterEach(() => rmSync(dir, { recursive: true }));

const paint = (name: string, width: number, height: number, value: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: value, g: value, b: value } } }).png().toFile(join(dir, 'public', name));
const index = () => JSON.parse(readFileSync(join(dir, 'public', TEXTURE_FOLDER, 'index.json'), 'utf8')) as Record<string, string>;

test('jede Textur ist in den Bildern vorhanden, und die Streuung steht in derselben Folge wie im Modell', async () => {
  for (const [id, { images, alpha, size, sheet }] of Object.entries(TEXTURE_SETS)) {
    for (const image of [...images, ...(alpha ?? [])]) {
      const { width, height } = await sharp(join('public', image)).metadata();
      expect([id, width, height]).toEqual([id, size * (sheet?.columns ?? 1), size * (sheet?.rows ?? 1)]);
    }
  }
  expect([...TEXTURE_SETS['scatter']!.images, ...TEXTURE_SETS['garden']!.images]).toEqual(scatter.sheets.map((name) => `yard/scatter/${name}_c.webp`));
});

test('packt Stapel, Bögen und Einzelbilder und erneuert nur, was sich geändert hat', async () => {
  mkdirSync(join(dir, 'public'));
  await Promise.all([paint('a.png', 16, 16, 40), paint('b.png', 16, 16, 200), paint('sheet.png', 32, 16, 90)]);
  const sets: Record<string, TextureSet> = {
    stack: { images: ['a.png', 'b.png'], alpha: ['b.png', 'a.png'], size: 16, srgb: true },
    sheet: { images: ['sheet.png'], size: 16, srgb: false, sheet: { columns: 2, rows: 1 } },
    one: { images: ['a.png'], size: 16, srgb: false, single: true },
  };
  expect(await packTextures(dir, sets)).toEqual(['stack', 'sheet', 'one']);
  expect(await packTextures(dir, sets)).toEqual([]);
  for (const [id, set] of Object.entries(sets)) {
    const file = read(readFileSync(join(dir, 'public', TEXTURE_FOLDER, index()[id]!)));
    expect([file.pixelWidth, file.layerCount, file.levels.length]).toEqual([16, set.single ? 0 : layersOf(set), 5]);
    // 16 Byte je Block aus 4x4 Bildpunkten
    expect(file.levels[0]!.levelData.length).toBe(16 * 16 * layersOf(set));
  }

  await paint('b.png', 16, 16, 10);
  expect(indexTextures(dir, sets)).toEqual(['stack']);
  expect(Object.keys(index())).toEqual(['sheet', 'one']);
  expect(await packTextures(dir, sets)).toEqual(['stack']);
  expect(readdirSync(join(dir, 'public', TEXTURE_FOLDER))).toHaveLength(4);
}, 30_000);

test('große Texturen bekommen eine kleine Fassung für den Start, auch wenn nur sie fehlt', async () => {
  mkdirSync(join(dir, 'public'));
  await paint('big.png', 1024, 1024, 90);
  const sets: Record<string, TextureSet> = { big: { images: ['big.png'], size: 1024, srgb: true, single: true } };
  await packTextures(dir, sets);
  const path = (key: string) => join(dir, 'public', TEXTURE_FOLDER, index()[key]!);
  const [full, small] = [read(readFileSync(path('big'))), read(readFileSync(path(startKey('big'))))];
  expect([small.pixelWidth, small.pixelHeight]).toEqual([256, 256]);
  expect(small.levels.map((l) => Buffer.from(l.levelData))).toEqual(full.levels.slice(2).map((l) => Buffer.from(l.levelData)));
  expect([small.vkFormat, small.supercompressionScheme, small.dataFormatDescriptor]).toEqual([full.vkFormat, full.supercompressionScheme, full.dataFormatDescriptor]);

  rmSync(path(startKey('big')));
  expect(await packTextures(dir, sets)).toEqual([]);
  expect(readFileSync(path(startKey('big'))).length).toBeLessThan(readFileSync(path('big')).length / 15);
}, 30_000);

test('ein Material behält seine Textur, wenn die große Fassung kommt', () => {
  const block = (size: number) => ({ data: new Uint8Array(size * size), width: size, height: size });
  const small = new THREE.CompressedTexture([block(512), block(256)], 512, 512, THREE.RGBA_ASTC_4x4_Format);
  const sharp = new THREE.CompressedTexture([block(2048), block(1024)], 2048, 2048, THREE.RGBA_ASTC_4x4_Format);
  const level = fixedLevel(small, 256);
  expect(level.value).toBe(1);
  const [freed, version] = [vi.fn(), small.version];
  small.addEventListener('dispose', freed);
  replacePixels(small, sharp);
  expect(freed).toHaveBeenCalledOnce();
  expect(small.version).toBeGreaterThan(version);
  expect([small.image.width, small.mipmaps.length, level.value]).toEqual([2048, 2, 3]);
});

test('halbiert Farben als Lichtmenge und Messwerte einfach', () => {
  const pixels = new Uint8Array([0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
  expect([...halve(pixels, 2, true)]).toEqual([188, 188, 188, 128]);
  expect([...halve(pixels, 2, false)]).toEqual([128, 128, 128, 128]);
});

test('gibt die Bildpunkte frei und behält Größe und Zahl der Verkleinerungen', () => {
  const plain = new THREE.DataArrayTexture(new Uint8Array(32), 2, 2, 2);
  dropPixels(plain);
  expect(plain.image).toMatchObject({ data: null, width: 2, height: 2, depth: 2 });
  const packed = new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }, { data: new Uint8Array(16), width: 2, height: 2 }], 4, 4, THREE.RGBA_ASTC_4x4_Format);
  dropPixels(packed);
  expect(packed.mipmaps).toEqual([{ data: null, width: 4, height: 4 }, { data: null, width: 2, height: 2 }]);
});
