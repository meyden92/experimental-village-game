import * as THREE from 'three/webgpu';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/**
 * So viel vom Zuwachs an Länge bekommt eine Stelle, 1 heißt alles. Langhaar ist nicht überall lang: Kragen, Schwanz,
 * Bauch und Hosen wachsen am meisten, Gesicht und Pfoten bleiben kurz. Achsen des Modells in Ruhe: x links, y oben, z vorn.
 */
export function growth(x: number, y: number, z: number): number {
  const face = smoothstep(z, 0.205, 0.235) * smoothstep(y, 0.255, 0.285);
  const crown = smoothstep(y, 0.3, 0.335) * smoothstep(z, 0.15, 0.18);
  const ruff = smoothstep(z, 0.1, 0.15) * smoothstep(y, 0.15, 0.2) * (1 - crown);
  const tail = (1 - smoothstep(z, -0.21, -0.165)) * smoothstep(y, 0.15, 0.19);
  const belly = (1 - smoothstep(y, 0.15, 0.2)) * smoothstep(y, 0.1, 0.135) * (1 - smoothstep(Math.abs(z), 0.08, 0.12));
  const breeches = (1 - smoothstep(z, -0.15, -0.09)) * smoothstep(y, 0.09, 0.15) * (1 - tail);
  const legs = smoothstep(y, 0.03, 0.14);
  // Am Rücken stünde langes Fell als Kamm gegen den Himmel.
  const body = lerp(0.12, lerp(0.6, 0.15, smoothstep(y, 0.24, 0.3)), legs);
  const long = Math.max(body, ruff, tail * 1.15, belly * 0.85, breeches * 0.85 * smoothstep(Math.abs(x), 0, 0.02));
  return lerp(lerp(long, 0.25, crown), 0.05, face);
}

/** Länge an einer Stelle. `share` ist 1 bei der roten Katze, kleiner bei anliegendem, größer bei langem Fell. */
export const grown = (length: number, share: number, weight: number): number => length * (share <= 1 ? share : 1 + (share - 1) * weight);

/** Setzt die Felllänge von Haut und Deckhaaren neu. */
export class FurLength {
  private readonly parts: { root: THREE.BufferAttribute; length: THREE.BufferAttribute; items: [number, number]; rest: Float32Array; weight: Float32Array }[] = [];
  private share = 1;

  /** Aufrufen, solange die Haut noch in Ruhehaltung ist. `items` nennt, wo Länge und Einzug im Attribut stehen. */
  add(root: THREE.BufferAttribute, length: THREE.BufferAttribute, items: [number, number]): void {
    const rest = new Float32Array(length.count);
    const weight = new Float32Array(length.count);
    for (let i = 0; i < length.count; i++) {
      rest[i] = length.getComponent(i, items[0]);
      weight[i] = clamp(growth(root.getX(i), root.getY(i), root.getZ(i)), 0, 1.2);
    }
    this.parts.push({ root, length, items, rest, weight });
  }

  set(share: number): void {
    if (share === this.share) return;
    this.share = share;
    for (const { length, items, rest, weight } of this.parts) {
      for (let i = 0; i < length.count; i++) {
        const long = grown(rest[i]!, share, weight[i]!);
        length.setComponent(i, items[0], long);
        // Die Haut weicht nicht weiter zurück als bei der roten Katze, sonst verschwänden die Beine im langen Fell.
        length.setComponent(i, items[1], Math.min(long, rest[i]!));
      }
      length.needsUpdate = true;
    }
  }
}
