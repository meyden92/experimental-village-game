import type { CatPlayer } from '../cat/player.ts';
import type { App } from '../core/app.ts';
import type { Travel } from '../ui/travel.ts';
import { Flight } from './flight.ts';
import { Tour } from './tour.ts';

/** So viel Umkreis (m) steht, bevor das Bild nach einem Sprung wiederkommt. */
const RADIUS = { over: 400, home: 250 };
/** Alles Feste und der Boden in diesem Umkreis (m) muss stehen, bevor die Katze weitermacht. */
const SOLID = 60;

/** Rundflug über das Dorf: Start, Landung und Abbruch. Den Weg der Kamera rechnet flight.ts. */
export class RoundFlight {
  flight: Flight | null = null;
  /** Offen für tools/ui.ts */
  readonly app: App;
  private readonly player: CatPlayer;
  private readonly travel: Travel;
  private tour: Tour | null = null;
  private starting = false;

  constructor(app: App, player: CatPlayer, travel: Travel) {
    this.app = app;
    this.player = player;
    this.travel = travel;
  }

  /** Auch schon, während das Bild vor einem Start weit draußen noch ausgeblendet ist */
  get active(): boolean {
    return this.starting || this.flight !== null;
  }

  /** false, wenn es gerade nicht geht. */
  start(): boolean {
    const { app, player, travel } = this;
    const { world } = app;
    if (!world || this.active || travel.busy) return false;
    this.tour ??= new Tour((x, z) => app.ground.heightAt(x, z));
    const take = () => {
      this.flight = player.cameraman = new Flight(this.tour!, app.camera, () => player.homeView());
      return this.flight;
    };
    if (!Flight.remote(this.tour, player.motion.position)) return take(), true;
    this.starting = true;
    void travel.behind(async () => {
      const flight = take();
      this.starting = false;
      flight.held = true;
      const { x, z } = app.camera.position;
      await app.prepare(x, z, RADIUS.over).finally(() => (flight.held = false));
    });
    return true;
  }

  /** Zurück zur Katze, ohne den Weg zu Ende zu fliegen */
  async stop(): Promise<void> {
    const { flight } = this;
    if (!flight || this.travel.busy) return;
    await this.travel.behind(async () => {
      flight.skip();
      const { x, z } = this.app.camera.position;
      await this.app.prepare(x, z, RADIUS.home);
      this.land();
    });
  }

  /** Einmal pro Bild. Liefert true, wenn die Katze in diesem Bild wieder übernimmt. */
  update(): boolean {
    const { flight } = this;
    // Von oben soll der ganze Ort zu sehen sein.
    this.app.overview = flight !== null && flight.phase !== 'landed';
    if (!flight || this.travel.busy) return false;
    if (flight.phase !== 'landed' || !this.app.world?.settled(SOLID)) return false;
    this.land();
    return true;
  }

  private land(): void {
    this.flight = this.player.cameraman = null;
  }
}
