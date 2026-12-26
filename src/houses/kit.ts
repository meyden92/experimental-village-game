import { KIND, layerOf, type LayerName, type Surface } from './layers.ts';
import type { MeshBuilder, Vec3 } from './mesh.ts';

/** Bauteile aus public/houses/kit.bin, modelliert in tools/houses/kit.py. */
interface Group {
  layer: LayerName;
  role: string;
  /** je Ecke x y z nx ny nz u v */
  verts: Float32Array;
  tris: Uint16Array;
}

export interface KitPart {
  size: [number, number];
  stretch: [Stretch, Stretch];
  /** fein, einfach */
  lods: [Group[], Group[]];
}

type Stretch = 'slice' | 'scale' | 'none';
export type Kit = Record<string, KitPart>;

/** Lage eines Bauteils: Ursprung, rechts, oben, nach außen. */
export interface Frame {
  o: Vec3;
  r: Vec3;
  up: Vec3;
  n: Vec3;
}

export type Palette = (role: string, layer: LayerName) => Surface;

export function parseKit(data: ArrayBuffer): Kit {
  const headLength = new DataView(data).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headLength))) as Record<
    string,
    { size: [number, number]; stretch: [Stretch, Stretch]; lods: { layer: LayerName; role: string; verts: [number, number]; tris: [number, number] }[][] }
  >;
  const base = 4 + headLength;
  const kit: Kit = {};
  for (const [name, { size, stretch, lods }] of Object.entries(head)) {
    kit[name] = {
      size,
      stretch,
      lods: lods.map((groups) =>
        groups.map(({ layer, role, verts, tris }) => ({
          layer,
          role,
          verts: new Float32Array(data, base + verts[0], verts[1] * 8),
          tris: new Uint16Array(data, base + tris[0], tris[1]),
        })),
      ) as [Group[], Group[]],
    };
  }
  return kit;
}

const GLASS = new Set(['glass', 'frosted', 'sky']);

/** Setzt ein Bauteil ein. w und h sind die Zielgröße, ohne Angabe bleibt die modellierte. */
export function place(
  mesh: MeshBuilder,
  part: KitPart,
  lod: 0 | 1,
  { o, r, up, n }: Frame,
  palette: Palette,
  { w = part.size[0], h = part.size[1], mirror = false, ao = 1 }: { w?: number; h?: number; mirror?: boolean; ao?: number } = {},
): void {
  const [w0, h0] = part.size;
  const fit = (value: number, target: number, size: number, stretch: Stretch, middle: number, still: number) => {
    if (stretch === 'scale') return (value * target) / size;
    if (stretch === 'none' || target === size) return value;
    // Alles jenseits der Mitte wandert mit der Kante, das Profil bleibt erhalten, auch das des Mittelpfostens.
    const side = value > middle + still ? 1 : value < middle - still ? -1 : 0;
    return value + (side * (target - size)) / 2 + (middle ? (target - size) / 2 : 0);
  };
  const flip = mirror ? -1 : 1;
  for (const { layer, role, verts, tris } of part.lods[lod]) {
    const s = palette(role, layer);
    // Glas und Tore rechnen im Shader mit der Lage auf dem Bauteil.
    const local = GLASS.has(role) || s.kind === KIND.painted;
    const base: number[] = [];
    for (let i = 0; i < verts.length; i += 8) {
      const x = fit(verts[i]!, w, w0, part.stretch[0], 0, Math.min(0.13, w0 * 0.2)) * flip;
      const y = fit(verts[i + 1]!, h, h0, part.stretch[1], h0 / 2, 0.03);
      const z = verts[i + 2]!;
      const nx = verts[i + 3]! * flip;
      const ny = verts[i + 4]!;
      const nz = verts[i + 5]!;
      const u = local ? x : verts[i + 6]!;
      const v = local ? y : verts[i + 7]!;
      base.push(
        mesh.vertex(
          o[0] + r[0] * x + up[0] * y + n[0] * z,
          o[1] + r[1] * x + up[1] * y + n[1] * z,
          o[2] + r[2] * x + up[2] * y + n[2] * z,
          r[0] * nx + up[0] * ny + n[0] * nz,
          r[1] * nx + up[1] * ny + n[1] * nz,
          r[2] * nx + up[2] * ny + n[2] * nz,
          u,
          v,
          s,
          ao,
        ),
      );
    }
    for (let i = 0; i < tris.length; i += 3) {
      if (mirror) mesh.triangle(base[tris[i]!]!, base[tris[i + 2]!]!, base[tris[i + 1]!]!);
      else mesh.triangle(base[tris[i]!]!, base[tris[i + 1]!]!, base[tris[i + 2]!]!);
    }
  }
}

/** Glas trägt statt einer Farbe: Zufallswert, Vorhangart, halbe Fensterbreite. */
export function glass(kind: 'glass' | 'frosted' | 'sky', seed: number, curtain: number, width = 1): Surface {
  return {
    layer: layerOf('plain'),
    color: [seed, curtain / 8, width / 8],
    rough: 0,
    metal: 0,
    kind: kind === 'glass' ? KIND.glass : kind === 'sky' ? KIND.skylight : KIND.frosted,
  };
}
