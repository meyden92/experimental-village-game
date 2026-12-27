import type { App, System } from '../core/app.ts';
import { setIndoors } from '../night/windows.ts';
import type { Night } from '../night/index.ts';
import { air, blow } from '../weather/air.ts';
import { SORT_LABELS, SORT_NAMES, weatherText, WeatherSystem, type Sort } from '../weather/weather.ts';
import { clockText, DayClock } from './clock.ts';
import { darkness, moodAt, outdoorLevel } from './day.ts';
import type { Daylight } from './daylight.ts';
import * as THREE from 'three/webgpu';

/** Unter dieser Sonnenstärke wärmt sie nicht mehr. */
const WARM = 2.5;
/** Unter schweren Wolken wird es eher dunkel: So viel zählt eine geschlossene Decke dazu. */
const GLOOM = 0.35;
/** Im Gewitter gehen auch am Tag in manchen Häusern Lichter an und die ersten Laternen. */
const STORM = 0.36;

/**
 * Lässt Uhr und Wetter laufen und stellt Licht, Laternen, Fenster und Wind danach. Mit einer festen Stimmung
 * (`?stimmung=`) und auf Prüfbildern ohne Uhrzeit bleibt alles stehen.
 */
export class DayCycle implements System {
  readonly clock = new DayClock();
  readonly weather = new WeatherSystem();
  /** false: Die Stimmung aus der Adresszeile gilt, Uhr und Wetter lassen sich nicht stellen. */
  readonly running: boolean;
  /** Richtung zur Sonne, solange sie wärmt, sonst null lang */
  readonly warmth = new THREE.Vector3();
  /** 0 am Tag bis 1 in der Nacht */
  dark = 0;
  private readonly app: App;
  private readonly daylight: Daylight;
  night: Night | null = null;
  private cut = true;

  constructor(app: App, daylight: Daylight) {
    this.app = app;
    this.daylight = daylight;
    const { hour, weather, manual, fixedMood } = app.params;
    this.running = !fixedMood && (!manual || hour !== null || weather !== null);
    if (hour !== null) this.clock.hour = hour;
    if (weather) this.weather.set(weather, true);
    this.weather.changing = !manual && !weather;
    this.update(0);
  }

  get hour(): number {
    return this.clock.hour;
  }

  get sort(): Sort | null {
    return this.weather.changing ? null : this.weather.sort;
  }

  /** Für Meldungen: Stand von Uhr und Wetter, wie er in der Adresszeile stünde */
  get state(): string {
    return `uhr=${this.hour.toFixed(2)}&wetter=${this.weather.sort}`;
  }

  /** Uhrzeit, Wetter und wie weit es sich umgestellt hat, für die Anzeige der Bildrate */
  get text(): string {
    return `${clockText(this.hour)}   ${weatherText(this.weather)}`;
  }

  /** Null lässt das Wetter wieder von selbst wechseln. */
  choose(sort: Sort | null): void {
    this.weather.changing = sort === null;
    if (sort) this.setWeather(sort);
  }

  /** Eine Stunde weiter, zur vollen Stunde. Nennt die neue Uhrzeit. */
  nextHour(): string {
    this.setHour((Math.floor(this.hour + 0.02) + 1) % 24);
    return clockText(this.hour);
  }

  /** Reihum das nächste Wetter. Nennt seinen Namen. */
  nextWeather(): string {
    this.choose(SORT_NAMES[(SORT_NAMES.indexOf(this.weather.sort) + 1) % SORT_NAMES.length]!);
    return SORT_LABELS[this.weather.sort];
  }

  setHour(hour: number): void {
    if (!this.running) return;
    this.clock.hour = hour;
    this.cut = true;
  }

  setWeather(sort: Sort, cut = false): void {
    if (!this.running) return;
    this.weather.set(sort, cut);
    this.cut ||= cut;
  }

  update(dt: number): void {
    const { clock, weather } = this;
    if (this.running) {
      if (!this.app.params.manual) clock.update(dt);
      weather.update(dt, clock.hour);
      this.daylight.apply(moodAt(clock.days, weather.now), { cut: this.cut });
      this.cut = false;
    }
    const { mood, direction } = this.daylight;
    const { now } = weather;
    blow(dt, now.wind);
    air.rain.value = now.rain;
    air.snow.value = now.snow;
    air.white.value = now.white;
    const height = (mood.sky.source ?? mood.sun).elevation;
    this.dark = this.running ? Math.min(1, darkness(height) * (1 + GLOOM * Math.max(now.cover, now.fog)) + STORM * now.storm) : 0;
    setIndoors(clock.hour, this.dark, this.running ? outdoorLevel(mood) : 1);
    if (mood.sun.intensity > WARM) this.warmth.copy(direction);
    else this.warmth.set(0, 0, 0);
    if (this.night) {
      this.night.days = clock.days;
      this.night.lamps.dark = this.dark;
    }
  }
}
