import * as THREE from 'three/webgpu';
import type { SignRow } from './format.ts';

/**
 * Straßennamen und Ortstafeln. Alle Beschriftungen liegen auf einer Textur, je Zelle ist
 * es ein Netz.
 */

interface Plate {
  /** Fläche in m */
  width: number;
  height: number;
  /** Mitte über dem Boden */
  y: number;
  /** Abstand vor der Mitte des Pfostens */
  offset: number;
  pixels: readonly [number, number];
}

const PLATES: Record<SignRow[0], Plate> = {
  strasse: { width: 0.92, height: 0.17, y: 2.52, offset: 0.42, pixels: [512, 92] },
  ort: { width: 1, height: 0.65, y: 1.83, offset: 0.044, pixels: [512, 333] },
};
const STREET = { back: '#1c4a8c', ink: '#f4f4f0' };
const TOWN = { back: '#f0b51c', ink: '#15130c', district: 'Lkr. Neuburg-Schrobenhausen' };
const FONT = '"DIN Alternate", "Bahnschrift", "Arial Narrow", "Liberation Sans Narrow", Arial, sans-serif';
const ATLAS_WIDTH = 2048;

type Rect = readonly [u0: number, v0: number, u1: number, v1: number];

export class Lettering {
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly rects = new Map<string, Rect>();

  constructor(texts: readonly string[]) {
    const spots = new Map<string, readonly [number, number]>();
    let x = 0;
    let y = 0;
    let row = 0;
    // Gleich hohe Schilder nebeneinander
    for (const key of [...texts].sort((a, b) => plateOf(a).pixels[1] - plateOf(b).pixels[1])) {
      const [w, h] = plateOf(key).pixels;
      if (x + w > ATLAS_WIDTH || h !== row) {
        x = 0;
        y += row;
        row = h;
      }
      spots.set(key, [x, y]);
      x += w;
    }
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_WIDTH;
    canvas.height = Math.max(4, y + row);
    const context = canvas.getContext('2d')!;
    for (const [key, [left, top]] of spots) {
      const [w, h] = plateOf(key).pixels;
      paint(context, key, left, top, w, h);
      this.rects.set(key, [left / canvas.width, 1 - top / canvas.height, (left + w) / canvas.width, 1 - (top + h) / canvas.height]);
    }
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.material = new THREE.MeshStandardNodeMaterial({ map: this.texture, roughness: 0.45 });
  }

  /** Netz aller Schilder einer Zelle, Punkte relativ zu (x0, z0) */
  build(signs: readonly SignRow[], x0: number, z0: number, heightAt: (x: number, z: number) => number): THREE.Mesh | null {
    if (signs.length === 0) return null;
    const position: number[] = [];
    const normal: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const seen = new Map<string, number>();
    for (const [kind, x, z, yaw, text] of signs) {
      const rect = this.rects.get(`${kind}:${text}`);
      if (!rect) continue;
      const plate = PLATES[kind];
      const a = (yaw * Math.PI) / 180;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      // Mehrere Schilder am selben Pfosten hängen untereinander.
      const post = `${x} ${z}`;
      const nth = seen.get(post) ?? 0;
      seen.set(post, nth + 1);
      const y = heightAt(x, z) + plate.y - nth * (plate.height + 0.02);
      const [right, front] = kind === 'strasse' ? [plate.offset, 0] : [0, plate.offset];
      for (const side of kind === 'strasse' ? [1, -1] : [1]) {
        const start = position.length / 3;
        for (const [px, py] of [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const) {
          const u = right + (px * side * plate.width) / 2;
          const v = front + side * 0.004;
          position.push(x + u * c + v * s - x0, y + (py * plate.height) / 2, z - u * s + v * c - z0);
          normal.push(s * side, 0, c * side);
          uv.push(px < 0 ? rect[0] : rect[2], py > 0 ? rect[1] : rect[3]);
        }
        index.push(start, start + 2, start + 1, start, start + 3, start + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  dispose(): void {
    this.texture.dispose();
    this.material.dispose();
  }
}

const plateOf = (key: string): Plate => PLATES[key.slice(0, key.indexOf(':')) as SignRow[0]];

function paint(context: CanvasRenderingContext2D, key: string, x: number, y: number, w: number, h: number): void {
  const text = key.slice(key.indexOf(':') + 1);
  const isTown = key.startsWith('ort:');
  const { back, ink } = isTown ? TOWN : STREET;
  context.fillStyle = back;
  context.fillRect(x, y, w, h);
  context.strokeStyle = ink;
  context.lineWidth = isTown ? 7 : 4;
  context.beginPath();
  context.roundRect(x + 7, y + 7, w - 14, h - 14, isTown ? 18 : 8);
  context.stroke();
  context.fillStyle = ink;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const write = (line: string, size: number, cy: number, weight = 'bold') => {
    context.font = `${weight} ${size}px ${FONT}`;
    context.fillText(line, x + w / 2, cy, w - 40);
  };
  if (isTown) {
    write(text, 92, y + h * 0.4);
    write(TOWN.district, 34, y + h * 0.74, 'normal');
  } else write(text, 54, y + h / 2 + 3);
}
