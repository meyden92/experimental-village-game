import { loadKit, type Kit } from './kit.ts';
import { loadPropMaterials, type PropMaterials } from './materials.ts';

let loading: Promise<[Kit, PropMaterials]> | null = null;

/** Modelle und Materialien der Ausstattung, für alles, was sie zeichnet, nur einmal geladen */
export const sharedProps = (): Promise<[Kit, PropMaterials]> => (loading ??= Promise.all([loadKit(), loadPropMaterials()]));
