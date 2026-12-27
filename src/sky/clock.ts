/** Uhrzeit im Spiel und der Lauf von Sonne und Mond über Karlshuld am 5. Juni. */

const RAD = Math.PI / 180;
const LATITUDE = 48.683 * RAD;
const LONGITUDE = 11.3;
/** Deklination der Sonne und Zeitgleichung (Minuten) Anfang Juni */
const SUN = { declination: 22.55, equation: 1.6 };
/** Sommerzeit gegen Weltzeit in Stunden */
const SUMMER_TIME = 2;
/** Der Mond zieht hier eine etwas höhere Bahn als im echten Juni, sonst stünde er ganz flach überm Moos. */
const MOON = { declination: 9, month: 29.53 };
/** Mondalter am ersten Abend als Anteil des Monats: kurz vor Vollmond. */
const FIRST_PHASE = 0.44;
/** Das Spiel beginnt um 19:30 Uhr, passend zur Stimmung `dunst`. */
export const START_HOUR = 19.5;

/** Höhe und Azimut in Grad, Azimut im Uhrzeigersinn ab Norden */
export interface Place {
  elevation: number;
  azimuth: number;
}

function placeOf(declination: number, hourAngle: number): Place {
  const d = declination * RAD;
  const h = hourAngle * RAD;
  const up = Math.sin(LATITUDE) * Math.sin(d) + Math.cos(LATITUDE) * Math.cos(d) * Math.cos(h);
  const east = -Math.cos(d) * Math.sin(h);
  const north = Math.sin(d) * Math.cos(LATITUDE) - Math.cos(d) * Math.sin(LATITUDE) * Math.cos(h);
  return { elevation: Math.asin(up) / RAD, azimuth: (Math.atan2(east, north) / RAD + 360) % 360 };
}

/** Stundenwinkel der Sonne in Grad, 0 am wahren Mittag */
const solarAngle = (hour: number): number => (hour - SUMMER_TIME + LONGITUDE / 15 + SUN.equation / 60 - 12) * 15;

export const sunAt = (hour: number): Place => placeOf(SUN.declination, solarAngle(hour));

/** `days`: Tage seit Mitternacht vor dem Spielbeginn, mit Bruchteil. phase: 0 Neumond, 0,5 Vollmond */
export function moonAt(days: number): Place & { phase: number } {
  const phase = (FIRST_PHASE + (days - START_HOUR / 24) / MOON.month + 10) % 1;
  // Der Mond geht um seine Phase nach der Sonne durch den Süden.
  return { ...placeOf(MOON.declination, solarAngle((days % 1) * 24) - phase * 360), phase };
}

/** Sternzeit als Drehung des Himmels in rad, am 5. Juni */
export const skyTurn = (days: number): number => {
  // Anfang Juni steht die Sonne bei Rektaszension 73 Grad.
  const ascension = 73 + (days - 0.5) * 0.986;
  return (solarAngle((days % 1) * 24) + ascension) * RAD;
};

/** Läuft im Spiel mit. Die Tage zählen weiter, damit der Mond zu- und abnimmt. */
export class DayClock {
  days = START_HOUR / 24;
  /** Echte Minuten für einen Tag im Spiel, 0 hält die Uhr an. */
  dayLength = 0;

  get hour(): number {
    return (this.days % 1) * 24;
  }

  /** Stellt die Uhr vor auf das nächste Mal, dass es so spät ist. */
  set hour(hour: number) {
    const share = (((hour % 24) + 24) % 24) / 24;
    const today = Math.floor(this.days) + share;
    this.days = today < this.days - 1e-9 ? today + 1 : today;
  }

  update(dt: number): void {
    if (this.dayLength > 0) this.days += dt / (this.dayLength * 60);
  }
}

/** „21:05 Uhr“ */
export function clockText(hour: number): string {
  const minutes = Math.floor((((hour % 24) + 24) % 24) * 60 + 1e-6);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} Uhr`;
}
