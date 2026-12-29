/**
 * Verteilt feste Plätze an Stellen in der Nähe. Eine Stelle behält ihren Platz, bis sie außer Reichweite ist; neue
 * blenden langsam ein, damit nichts aufspringt.
 */
export interface Seat<T> {
  thing: T | null;
  /** 0 unsichtbar bis 1 */
  shown: number;
}

const FADE = 1.6;

export class Seats<T> {
  readonly list: Seat<T>[];

  constructor(count: number) {
    this.list = Array.from({ length: count }, () => ({ thing: null, shown: 0 }));
  }

  /** `near`: Stellen in Reichweite, die wichtigsten zuerst. `amount` ist, wie viele Plätze gerade belegt sein dürfen, 0 bis 1. */
  offer(near: readonly T[], amount = 1): void {
    const wanted = new Set(near.slice(0, this.list.length));
    const inReach = new Set(near);
    const most = Math.ceil(this.list.length * amount);
    this.list.forEach((seat, i) => {
      if (seat.thing !== null && (i >= most || !inReach.has(seat.thing)) && seat.shown === 0) seat.thing = null;
    });
    for (const { thing } of this.list) if (thing !== null) wanted.delete(thing);
    this.reach = inReach;
    this.most = most;
    const free = this.list.slice(0, most).filter(({ thing }) => thing === null);
    for (const thing of wanted) {
      const seat = free.shift();
      if (!seat) break;
      seat.thing = thing;
      seat.shown = 0;
    }
  }

  update(dt: number): void {
    this.list.forEach((seat, i) => {
      const stay = seat.thing !== null && i < this.most && this.reach.has(seat.thing);
      seat.shown = Math.min(1, Math.max(0, seat.shown + (stay ? dt : -dt) / FADE));
    });
  }

  private reach: ReadonlySet<T> = new Set();
  private most = 0;
}
