/** Backt die Fernsicht der ganzen Gemeinde: npm run world:far -- [--world public/world] [--out public/far] */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import * as THREE from 'three/webgpu';
import fieldData from '../../data/fields.json' with { type: 'json' };
import landmarkIds from '../../data/landmarks.json' with { type: 'json' };
import {
  FAR_SAMPLES,
  FAR_TREE,
  FAR_VERSION,
  HOUSE_VERTEX,
  OVERVIEW_PIXELS,
  type FarIndex,
  type FarTile,
} from '../../src/world/far-format.ts';
import { GROUND_COLORS, GROUND_TINT } from '../../src/world/ground-colors.ts';
import { TERRAIN_SAMPLES, TILE_SIZE } from '../../src/world/grid.ts';
import { houseGeometry } from '../../src/world/plain/houses.ts';
import { tileSchema, worldIndexSchema, type Tile, type TileEntry } from '../../src/world/schema.ts';
import { decodeTerrain } from '../../src/world/terrain.ts';

/** Kleinere Bauten sieht man ab 700 m nicht mehr. */
const MIN_HOUSE_AREA = 25;
const MIN_TREE_HEIGHT = 3;
/** Im Mai waren die Felder kahl. Farben wie die ferne Fläche in src/fields/canopy.ts und so kräftig über dem Luftbild */
const CROP_COLORS: Record<string, string> = { potato: '#43582f', maize: '#4f5f3a', wheat: '#5f7748', barley: '#7c8550' };
const CROP_SHARE = 0.78;

const { values } = parseArgs({
  options: { world: { type: 'string', default: 'public/world' }, out: { type: 'string', default: 'public/far' } },
});
const index = worldIndexSchema.parse(JSON.parse(await readFile(join(values.world, 'index.json'), 'utf8')));
const entries = index.tiles;
const [ixs, izs] = [entries.map((t) => t.ix), entries.map((t) => t.iz)];
const grid = {
  ix: Math.min(...ixs),
  iz: Math.min(...izs),
  columns: Math.max(...ixs) - Math.min(...ixs) + 1,
  rows: Math.max(...izs) - Math.min(...izs) + 1,
};

const parts = await Promise.all(entries.map(bakeTile));
const far: FarIndex = { version: FAR_VERSION, grid, tiles: parts.map((p) => p.tile) };
const bin = Buffer.concat([...parts.map((p) => p.terrain), ...parts.map((p) => p.houses), ...parts.map((p) => p.trees)]);
const overview = await bakeOverview();
await mkdir(values.out, { recursive: true });
await writeFile(join(values.out, 'far.json'), JSON.stringify(far));
await writeFile(join(values.out, 'far.bin'), bin);
await writeFile(join(values.out, 'overview.webp'), overview);
const sum = (key: 'corners' | 'trees') => far.tiles.reduce((n, t) => n + t[key], 0);
console.log(
  `${entries.length} Kacheln, ${sum('corners') / 3} Dreiecke, ${sum('trees')} Bäume, ` +
    `${((bin.length + overview.length) / 1e6).toFixed(1)} MB`,
);

async function bakeTile(entry: TileEntry) {
  const folder = join(values.world, 'tiles', entry.id);
  const file = await readFile(join(folder, 'terrain.bin'));
  const heights = decodeTerrain(new Uint8Array(file).buffer, index);
  const tile = tileSchema.parse(JSON.parse(await readFile(join(folder, 'tile.json'), 'utf8')));
  const houses = bakeHouses(entry, tile);
  const trees = bakeTrees(entry, tile);
  const summary: FarTile = {
    ix: entry.ix,
    iz: entry.iz,
    built: entry.built,
    corners: houses.length / HOUSE_VERTEX.bytes,
    trees: trees.length / FAR_TREE.bytes,
  };
  return { tile: summary, terrain: bakeTerrain(heights), houses, trees };
}

function bakeTerrain(heights: Float32Array): Buffer {
  const out = Buffer.alloc(FAR_SAMPLES * FAR_SAMPLES * 2);
  const step = (TERRAIN_SAMPLES - 1) / (FAR_SAMPLES - 1);
  for (let r = 0; r < FAR_SAMPLES; r++) {
    for (let c = 0; c < FAR_SAMPLES; c++) {
      const y = heights[r * step * TERRAIN_SAMPLES + c * step]!;
      out.writeInt16LE(Math.round(y * 100), (r * FAR_SAMPLES + c) * 2);
    }
  }
  return out;
}

function bakeHouses({ ix, iz }: TileEntry, { buildings }: Tile): Buffer {
  const geometry = houseGeometry(
    // Wahrzeichen sind auch in der Ferne eigene Modelle, siehe src/landmarks/.
    buildings.filter(({ id, footprint }) => !(id in landmarkIds) && Math.abs(THREE.ShapeUtils.area(footprint.map(([x, z]) => new THREE.Vector2(x, z)))) >= MIN_HOUSE_AREA),
    { x: ix * TILE_SIZE, z: iz * TILE_SIZE },
  );
  if (!geometry) return Buffer.alloc(0);
  const { position, color } = geometry.attributes as Record<string, THREE.BufferAttribute>;
  const out = Buffer.alloc(position!.count * HOUSE_VERTEX.bytes);
  const paint = new THREE.Color();
  for (let i = 0; i < position!.count; i++) {
    for (let k = 0; k < 3; k++) {
      out.writeInt16LE(Math.round(position!.getComponent(i, k) / HOUSE_VERTEX.scale), i * HOUSE_VERTEX.bytes + k * 2);
    }
    const rgb = paint.fromBufferAttribute(color!, i).getHex();
    const [r, g, b] = [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
    out.writeUInt16LE(((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3), i * HOUSE_VERTEX.bytes + 6);
  }
  return out;
}

function bakeTrees({ ix, iz }: TileEntry, { trees }: Tile): Buffer {
  const big = trees.filter((t) => t.h >= MIN_TREE_HEIGHT);
  const out = Buffer.alloc(big.length * FAR_TREE.bytes);
  big.forEach((t, i) => {
    const at = i * FAR_TREE.bytes;
    const x = Math.round((t.x - ix * TILE_SIZE) / FAR_TREE.position);
    out.writeUInt16LE(x | (t.type === 'conifer' ? 0x8000 : 0), at);
    out.writeUInt16LE(Math.round((t.z - iz * TILE_SIZE) / FAR_TREE.position), at + 2);
    out.writeInt16LE(Math.round(t.y / FAR_TREE.y), at + 4);
    out.writeUInt8(Math.min(255, Math.round(t.h / FAR_TREE.height)), at + 6);
    out.writeUInt8(Math.min(255, Math.round(t.r / FAR_TREE.radius)), at + 7);
  });
  return out;
}

/** Verkleinert alle Luftbilder in ein Bild. Das macht der Browser, Node kann kein WebP. */
async function bakeOverview(): Promise<Buffer> {
  const cloud = '/opt/pw-browsers/chromium';
  const browser = await chromium.launch(existsSync(cloud) ? { executablePath: cloud } : { channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.route('http://far.local/**', async (route) => {
      const file = new URL(route.request().url()).pathname.slice(1);
      if (!file) return route.fulfill({ contentType: 'text/html', body: '' });
      await route.fulfill({ body: await readFile(join(values.world, 'tiles', file)) });
    });
    await page.goto('http://far.local/');
    const base64 = await page.evaluate(
      async ({ tiles, grid, px, palette, tint, fields, crops, share, tile }) => {
        const canvas = new OffscreenCanvas(grid.columns * px, grid.rows * px);
        const context = canvas.getContext('2d')!;
        // Leere Flächen grün, sonst dunkeln sie in den Verkleinerungsstufen den Rand ab.
        context.fillStyle = '#5f7040';
        context.fillRect(0, 0, canvas.width, canvas.height);
        const load = async (path: string) =>
          createImageBitmap(await (await fetch(path)).blob(), { colorSpaceConversion: 'none' });
        const colors = async (path: string) => {
          const bitmap = await load(path);
          const image = new OffscreenCanvas(bitmap.width, bitmap.height);
          const paint = image.getContext('2d', { willReadFrequently: true })!;
          paint.drawImage(bitmap, 0, 0);
          bitmap.close();
          const pixels = paint.getImageData(0, 0, image.width, image.height);
          const { data } = pixels;
          for (let i = 0; i < data.length; i += 4) {
            const color = palette[data[i]!]!;
            data[i] = color >> 16;
            data[i + 1] = (color >> 8) & 255;
            data[i + 2] = color & 255;
          }
          paint.putImageData(pixels, 0, 0);
          return image;
        };
        const draw = async (source: ImageBitmapSource, x: number, y: number, alpha: number) => {
          const small = await createImageBitmap(source, { resizeWidth: px, resizeHeight: px, resizeQuality: 'high' });
          context.globalAlpha = alpha;
          context.drawImage(small, x, y);
          small.close();
        };
        const queue = [...tiles];
        const work = async () => {
          for (let t = queue.pop(); t; t = queue.pop()) {
            const [x, y] = [(t.ix - grid.ix) * px, (t.iz - grid.iz) * px];
            const [photo, kinds] = await Promise.all([
              load(`/${t.ix}_${t.iz}/aerial.webp`),
              colors(`/${t.ix}_${t.iz}/ground.png`),
            ]);
            await draw(photo, x, y, 1);
            photo.close();
            await draw(kinds, x, y, tint);
          }
        };
        await Promise.all([work(), work(), work(), work()]);
        context.globalAlpha = share;
        for (const { crop, ring, holes } of fields) {
          context.fillStyle = crops[crop]!;
          context.beginPath();
          for (const line of [ring, ...holes]) {
            line.forEach(([x, z], i) => context[i ? 'lineTo' : 'moveTo']((x! / tile - grid.ix) * px, (z! / tile - grid.iz) * px));
            context.closePath();
          }
          context.fill('evenodd');
        }
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let text = '';
        for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return btoa(text);
      },
      { tiles: far.tiles.map(({ ix, iz }) => ({ ix, iz })), grid, px: OVERVIEW_PIXELS, palette: index.groundClasses.map((name) => GROUND_COLORS[name] ?? 0x808080), tint: GROUND_TINT, fields: fieldData.fields as { crop: string; ring: number[][]; holes: number[][][] }[], crops: CROP_COLORS, share: CROP_SHARE, tile: TILE_SIZE },
    );
    return Buffer.from(base64, 'base64');
  } finally {
    await browser.close();
  }
}
