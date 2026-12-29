/**
 * Hält das Spiel an schweren Stellen auf der gewünschten Bildrate: Kommen die Bilder zu spät, rechnet die Grafikkarte
 * weniger Bildpunkte, und das zeitliche Hochskalieren ergänzt mehr. Wird es leichter, geht es wieder hinauf.
 */
export const PACE = {
  /** Anteile an den Bildpunkten, die die Grafikstufe erlaubt */
  shares: [1, 0.87, 0.75, 0.64, 0.55, 0.47] as readonly number[],
  /** Bilder je Urteil, und wie viele nach einem Wechsel nicht zählen */
  frames: 40,
  settle: 12,
  /** Ein Bild, das so viel länger dauert als gewünscht, kam zu spät. Über `hitch` (ms) ist es ein Ruckler vom Laden, das zählt nicht. */
  late: 1.25,
  hitch: 160,
  /** So groß darf der Anteil später Bilder höchstens sein. */
  allowed: 0.2,
  /**
   * Mindestens so viel kürzer muss das Bild nach vier Schritten hinab sein, sonst liegt es nicht an den Bildpunkten.
   * Früher zu urteilen täuscht, weil der Bildschirm nur ganze Takte zeigt. */
  gain: 0.04,
  /** So viele Urteile bleibt es danach bei der vollen Schärfe. */
  rest: 30,
  /** Ruhige Urteile bis zum Versuch hinauf. Misslingt er, dauert es bis zum nächsten doppelt so lange. */
  calm: [4, 64] as const,
};

export class Pace {
  /** Gewünschter Abstand der Bilder in ms */
  target: number;
  private step = 0;
  private skip = PACE.settle;
  private calm = 0;
  private patience: number = PACE.calm[0];
  private rest = 0;
  /** Urteile seit dem letzten Versuch hinauf */
  private tried = Infinity;
  /** Mittlerer Bildabstand und Stufe, bevor es hinabging */
  private before: { gap: number; step: number } | null = null;
  private gaps: number[] = [];

  constructor(target: number) {
    this.target = target;
  }

  get share(): number {
    return PACE.shares[this.step]!;
  }

  /** Beginnt von vorn, etwa nach einer neuen Wahl im Menü. */
  reset(target = this.target): void {
    Object.assign(this, new Pace(target));
  }

  /** Zeit seit dem vorigen Bild in ms */
  frame(gap: number): void {
    if (gap > PACE.hitch) return;
    if (this.skip > 0) return void this.skip--;
    this.gaps.push(gap);
    if (this.gaps.length < PACE.frames) return;
    const late = this.gaps.filter((ms) => ms > this.target * PACE.late).length / this.gaps.length;
    const mean = this.gaps.reduce((sum, ms) => sum + ms, 0) / this.gaps.length;
    this.gaps = [];
    this.tried++;
    if (this.rest > 0) return void this.rest--;
    if (late > PACE.allowed) this.lower(mean);
    else this.raise();
  }

  private lower(mean: number): void {
    this.calm = 0;
    if (this.tried <= 2) this.patience = Math.min(this.patience * 2, PACE.calm[1]);
    this.tried = Infinity;
    const { before, step } = this;
    if (before && step >= Math.min(before.step + 4, PACE.shares.length - 1)) {
      if (mean > before.gap * (1 - PACE.gain)) {
        // Weniger Bildpunkte helfen hier nicht, dann soll es wenigstens scharf sein.
        this.before = null;
        this.rest = PACE.rest;
        return this.go(before.step);
      }
      this.before = null;
    }
    if (step === PACE.shares.length - 1) return;
    this.before ??= { gap: mean, step };
    this.go(step + 1);
  }

  private raise(): void {
    this.before = null;
    if (this.step === 0) return;
    if (this.tried === 3) this.patience = PACE.calm[0];
    if (++this.calm < this.patience) return;
    this.tried = 0;
    this.go(this.step - 1);
  }

  private go(step: number): void {
    this.step = step;
    this.skip = PACE.settle;
    this.calm = 0;
  }
}
