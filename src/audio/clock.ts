/** Beginn der Spielzeit in Minuten nach Mitternacht. Das Licht zeigt 18:10 Uhr. */
export const START_MINUTES = 18 * 60 + 10;

export interface Chime {
  /** Schläge für die Viertelstunden, danach für die volle Stunde */
  quarters: number;
  hours: number;
}

/** Was die Kirchturmuhr zwischen zwei Zeitpunkten (Minuten seit Mitternacht) schlägt. */
export function chimeBetween(from: number, to: number): Chime | null {
  const quarter = Math.floor(to / 15);
  if (quarter <= Math.floor(from / 15)) return null;
  const part = quarter % 4;
  const hour = Math.floor(quarter / 4) % 12;
  return part === 0 ? { quarters: 4, hours: hour === 0 ? 12 : hour } : { quarters: part, hours: 0 };
}
