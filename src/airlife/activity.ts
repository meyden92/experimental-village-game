import type { Weather } from '../weather/weather.ts';

/** Wie viel gerade in der Luft ist, je 0 bis 1 */
export interface Activity {
  /** Staub und Pollen. Sie leuchten nur in der Sonne, deshalb fehlen sie ohne. */
  dust: number;
  midges: number;
  butterflies: number;
  moths: number;
}

const between = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** `height`: Sonne über dem Horizont in Grad, `sun`: ihre Stärke, `dark`: 0 am Tag bis 1 in der Nacht */
export function activityOf({ height, sun, dark, weather }: { height: number; sun: number; dark: number; weather: Weather }): Activity {
  const { rain, snow, wind, fog, wet, white } = weather;
  const dry = (1 - between(0, 0.12, rain)) * (1 - between(0, 0.1, snow)) * (1 - between(0.05, 0.4, white));
  const calm = (gone: number) => 1 - between(gone - 0.6, gone, wind);
  const day = dark < 0.3 ? between(0.6, 3, sun) : 0;
  return {
    dust: day * dry * (1 - 0.6 * wet) * (1 - 0.8 * fog),
    // Mücken tanzen, wenn die Sonne tief steht oder gerade weg ist, tagsüber nur wenige im Schatten am Wasser.
    midges: dry * calm(2) * (1 - fog) * between(-9, -4, height) * (1 - 0.6 * between(18, 35, height)),
    butterflies: day * dry * calm(2.2) * (1 - between(0.2, 0.6, fog)) * between(5, 10, height) * between(2, 5, sun),
    moths: dry * calm(2.4) * between(0.4, 0.6, dark),
  };
}
