import type * as THREE from 'three/webgpu';
import { int, Loop } from 'three/tsl';

/**
 * Eine Schleife in einer Schleife; three.js nennt den Zähler sonst beide Male `i`.
 *
 * Wiederholtes gehört im Shader in `Loop`, nicht in ein `for` in TypeScript: Das schreibt jeden Schritt einzeln aus. Große
 * Shader übersetzt Windows sekundenlang, und Chrome hebt insgesamt nur 6 MB fertige Shader bis zum nächsten Besuch auf.
 */
export function innerLoop(count: number, body: (j: THREE.Node<'int'>) => void): void {
  (Loop as unknown as (range: object, body: (at: { j: THREE.Node<'int'> }) => void) => void)({ start: int(0), end: int(count), type: 'int', name: 'j', condition: '<' }, ({ j }) => body(j));
}
