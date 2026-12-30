import { loadKit, type Kit } from './kit.ts';
import { loadPropMaterials, type PropMaterials } from './materials.ts';

let loading: Promise<[Kit, PropMaterials]> | null = null;

async function loadAll(): Promise<[Kit, PropMaterials]> {
  const [kit, trinkets, materials] = await Promise.all([loadKit(), loadKit(`${import.meta.env.BASE_URL}models/mischief/kram.glb`), loadPropMaterials()]);
  for (const [name, levels] of trinkets) kit.set(name, levels);
  return [kit, materials];
}

/** Modelle und Materialien der Ausstattung, für alles, was sie zeichnet, nur einmal geladen */
export const sharedProps = (): Promise<[Kit, PropMaterials]> => (loading ??= loadAll());
