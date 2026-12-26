import { readFileSync } from 'node:fs';
import { camerasSchema, type CameraPoint } from '../../src/world/schema.ts';

export function loadCameras(): CameraPoint[] {
  const cameras = camerasSchema.parse(
    JSON.parse(readFileSync(new URL('../../data/cameras.json', import.meta.url), 'utf8')),
  );
  const ids = new Set(cameras.map((c) => c.id));
  if (ids.size !== cameras.length) throw new Error('data/cameras.json enthält doppelte ids');
  return cameras;
}

/** Gewünschte Punkte, ohne Angabe alle. */
export function selectCameras(ids: string[] | undefined): string[] {
  const known = loadCameras().map((c) => c.id);
  if (!ids) return known;
  const unknown = ids.filter((id) => !known.includes(id));
  if (unknown.length > 0) {
    throw new Error(`Unbekannter Kamerapunkt: ${unknown.join(', ')}. Vorhanden: ${known.join(', ')}`);
  }
  return ids;
}
