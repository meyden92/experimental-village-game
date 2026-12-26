import { inflateSync } from 'node:zlib';

export interface GrayImage {
  width: number;
  height: number;
  pixels: Uint8Array;
  /** Namen aller Blöcke der Datei, z. B. IHDR, IDAT */
  chunks: string[];
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Liest ein 8-Bit-Graustufen-PNG ohne Interlacing und liefert die rohen Werte. */
export function decodeGrayPng(file: Buffer): GrayImage {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('kein PNG');
  const chunks: string[] = [];
  const data: Buffer[] = [];
  let header: Buffer | undefined;
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at);
    const type = file.toString('latin1', at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + length);
    chunks.push(type);
    if (type === 'IHDR') header = body;
    if (type === 'IDAT') data.push(body);
    at += length + 12;
  }
  if (!header) throw new Error('PNG ohne IHDR');
  const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  const [depth, colorType, , , interlace] = header.subarray(8);
  if (depth !== 8 || colorType !== 0 || interlace !== 0) {
    throw new Error(`erwartet 8 Bit Graustufen ohne Interlacing, ist ${depth} Bit, Farbtyp ${colorType}`);
  }

  const raw = inflateSync(Buffer.concat(data));
  if (raw.length !== (width + 1) * height) throw new Error('PNG unvollständig');
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (width + 1)]!;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const left = x > 0 ? pixels[i - 1]! : 0;
      const up = y > 0 ? pixels[i - width]! : 0;
      const upLeft = x > 0 && y > 0 ? pixels[i - width - 1]! : 0;
      pixels[i] = raw[y * (width + 1) + 1 + x]! + predict(filter, left, up, upLeft);
    }
  }
  return { width, height, pixels, chunks };
}

function predict(filter: number, left: number, up: number, upLeft: number): number {
  switch (filter) {
    case 0:
      return 0;
    case 1:
      return left;
    case 2:
      return up;
    case 3:
      return (left + up) >> 1;
    case 4: {
      const p = left + up - upLeft;
      const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - upLeft)];
      return a <= b && a <= c ? left : b <= c ? up : upLeft;
    }
    default:
      throw new Error(`unbekannter PNG-Filter ${filter}`);
  }
}
