import { expandItem, catalog, type TileProps } from '../props/format.ts';
import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import { COVER, COVER_HEIGHT } from './cover.ts';

/** Diese Teile stehen auf dünnen Beinen oder sind selbst Pflanzen, darunter wächst es weiter. */
const OPEN = /schirm|waesche|tisch|stuhl|bistro|trampolin|schaukel|rutsche|brennnessel|loewenzahn|unkraut|laterne|mast|schild|^tor-|pfosten|pfeiler|schlauch|ball/;
const PER_METER = GROUND_PIXELS / TILE_SIZE;
/** Am Zaun kommt der Mäher nicht hin: Streifenbreite und zusätzliche Höhe in Metern */
const FENCE = { reach: 0.3, height: 0.085 };

/** Rund um Pfosten und Beine bleibt ein Büschel stehen, das der Mäher nicht erreicht. */
const POSTS = /waesche|schaukel|trampolin|laterne|mast|schild|^tor-|pfosten|pfeiler/;
const POST = { reach: 0.34, height: 0.16 };

/** Nimmt das Gras weg, wo Ausstattung aufliegt, und lässt es an Zäunen höher stehen. */
export function applyProps(cover: Uint8Array, { ix, iz }: TileIndex, props: TileProps): void {
  const [x0, z0] = [ix * TILE_SIZE, iz * TILE_SIZE];
  const pixels = (x: number, z: number, reach: number, visit: (at: number, dx: number, dz: number) => void) => {
    const from = (v: number) => Math.max(Math.floor((v - reach) * PER_METER), 0);
    const to = (v: number) => Math.min(Math.ceil((v + reach) * PER_METER), GROUND_PIXELS - 1);
    for (let r = from(z - z0); r <= to(z - z0); r++) {
      for (let c = from(x - x0); c <= to(x - x0); c++) visit((r * GROUND_PIXELS + c) * 4, x0 + (c + 0.5) / PER_METER - x, z0 + (r + 0.5) / PER_METER - z);
    }
  };
  for (const [, , ax, az, bx, bz] of props.fences) {
    const length = Math.hypot(bx - ax, bz - az);
    for (let s = 0; s <= length; s += 0.25) {
      pixels(ax + ((bx - ax) * s) / length, az + ((bz - az) * s) / length, FENCE.reach, (at, dx, dz) => {
        if (Math.hypot(dx, dz) > FENCE.reach) return;
        if (cover[at + 2] === COVER.weeds) {
          // Auf Pflaster und Asphalt sammelt sich am Zaunfuß Erde, darin steht Unkraut in Lücken.
          cover[at] = Math.max(cover[at]!, 105);
          cover[at + 1] = Math.max(cover[at + 1]!, (FENCE.height / COVER_HEIGHT) * 255);
          return;
        }
        if (cover[at + 2] !== COVER.lawn) return;
        cover[at + 1] = Math.max(cover[at + 1]!, (FENCE.height / COVER_HEIGHT) * 255);
      });
    }
  }
  for (const row of props.items) {
    const { model, x, z, yaw, scale } = expandItem(props, row);
    const size = catalog[model]?.size;
    if (size && POSTS.test(model)) {
      pixels(x, z, POST.reach, (at, dx, dz) => {
        const near = 1 - Math.hypot(dx, dz) / POST.reach;
        if (near > 0 && cover[at + 2] === COVER.lawn && cover[at]! > 0) cover[at + 1] = Math.max(cover[at + 1]!, ((POST.height * Math.min(near * 1.8, 1)) / COVER_HEIGHT) * 255);
      });
    }
    if (!size || OPEN.test(model)) continue;
    const [wide, deep] = [(size[0] * scale) / 2, (size[2] * scale) / 2];
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    pixels(x, z, Math.hypot(wide, deep), (at, dx, dz) => {
      if (Math.abs(dx * cos - dz * sin) < wide && Math.abs(dx * sin + dz * cos) < deep) cover[at] = 0;
    });
  }
}
