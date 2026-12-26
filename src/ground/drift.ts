/** Wiederholbarer Zufall und weiches Rauschen für Lagen, die nicht gespeichert werden */

export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
export function generator(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const mixed = (a: number, b: number): number => Math.imul(a, 374761393) ^ Math.imul(b, 668265263);
/** Weiches Rauschen 0 bis 1, damit sich alles in Nestern sammelt */
export function drift(x: number, z: number, scale: number): number {
  const u = x / scale, v = z / scale;
  const c = Math.floor(u), r = Math.floor(v);
  const corner = (i: number, j: number) => generator(mixed(i, j) ^ Math.round(scale * 1000))();
  const fu = smooth(0, 1, u - c), fv = smooth(0, 1, v - r);
  return (corner(c, r) * (1 - fu) + corner(c + 1, r) * fu) * (1 - fv) + (corner(c, r + 1) * (1 - fu) + corner(c + 1, r + 1) * fu) * fv;
}
