import type * as THREE from 'three/webgpu';
import { shared } from '../core/shared.ts';

/** Zeitliche Glättung verträgt schärfere Texturen, als der einzelne Bildpunkt hergäbe. */
const SHARPER = 0.6;
const share = shared(SHARPER);

/** Verkleinert Ableitungen für `grad()`, damit Texturen nach Glättung und Hochskalieren scharf bleiben. */
export const crisp = <T extends THREE.Node>(derivative: T): T => (derivative as unknown as THREE.Node<'vec2'>).mul(share) as unknown as T;

/** Effects setzt den Anteil der gerechneten Bildpunkte je Achse. */
export function setTextureScale(scale: number): void {
  share.value = SHARPER * scale;
}
