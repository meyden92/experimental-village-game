import places from '../landmarks/orte.json' with { type: 'json' };

/**
 * Große Dateien, die das Spiel vor dem ersten Bild braucht. Die Bausteine laden nacheinander, und ohne diese Liste
 * begänne manche Datei erst nach einer halben Minute. Texturen beginnt `preloadTextures`. Fehlt hier eine Datei,
 * lädt sie trotzdem, nur später. Was ein Worker holt, gehört nicht hierher: Er sieht die Vorräte der Seite nicht.
 */
export const EARLY_FILES: readonly string[] = [
  'models/props/kit.glb',
  'models/mischief/kram.glb',
  'houses/kit.bin',
  'yard/house.glb', 'yard/house-19.glb', 'yard/ground.glb', 'yard/scatter.glb', 'yard/scatter.bin', 'yard/level.bin',
  'yard/ground-packed.webp', 'yard/ground-gravel.webp',
  ...['shrub', 'bush', 'spruce', 'lime'].map((species) => `yard/plants/${species}.glb`),
  'far/far.bin', 'far/overview.webp',
  'fields/plants.webp', 'fields/plants.bin',
  'water/lakes.bin',
  ...places.filter((place) => !('local' in place && place.local)).map(({ id }) => `landmarks/${id}.glb`),
  'cat/cat.glb',
  'animals/schaf.glb',
  'hunt/maus.glb',
  'birds/spatz.glb', 'birds/spaetzin.glb', 'birds/amsel.glb',
];

/** Holt sie alle zugleich. Wer später dieselbe Adresse anfragt, bekommt die schon laufende Antwort. */
export function preloadFiles(): void {
  for (const file of EARLY_FILES) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'fetch';
    link.crossOrigin = 'anonymous';
    link.href = import.meta.env.BASE_URL + file;
    document.head.append(link);
  }
}
