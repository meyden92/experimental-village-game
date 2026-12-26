import type { Measurement } from '../../src/core/metrics.ts';

/** Zielwerte: 30 Bilder je Sekunde zugunsten der Bildqualität (Dennis, 26.12.2026), Rest aus dem Plan */
const TARGET = { frameMs: 1000 / 30, drawCalls: 1000, triangles: 3_000_000 };

/**
 * Prüft eine Messung gegen die Zielwerte. Ohne Bildratengrenze läuft der Browser der
 * Grafikkarte voraus, der Bildabstand allein sagt dann zu wenig. Deshalb zählt der
 * langsamere von Bildabstand und GPU-Zeit.
 */
export function meetsTarget(m: Measurement): boolean {
  const slowest = Math.max(m.frameMs.p95, m.gpuMs?.p95 ?? 0);
  return slowest <= TARGET.frameMs && m.drawCalls <= TARGET.drawCalls && m.triangles <= TARGET.triangles;
}
