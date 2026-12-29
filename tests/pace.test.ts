import { describe, expect, it } from 'vitest';
import { PACE, Pace } from '../src/effects/pace.ts';

/** Spielt `seconds` lang Bilder, die bei voller Größe `full` ms brauchen und auf 60 Hz einrasten. `fixed` hängt nicht an Bildpunkten. */
function play(pace: Pace, seconds: number, full: number, fixed = 0.2): number {
  let gap = 0;
  for (let time = 0; time < seconds * 1000; time += gap) {
    const load = full * (fixed + (1 - fixed) * pace.share);
    gap = Math.ceil(load / 16.67) * 16.67;
    pace.frame(gap);
  }
  return gap;
}

describe('Bildpunkte nach Zeit', () => {
  it('lässt ein schnelles Bild, wie es ist', () => {
    const pace = new Pace(1000 / 60);
    play(pace, 20, 15);
    expect(pace.share).toBe(1);
  });

  it('rechnet an schweren Stellen weniger, bis das Ziel erreicht ist, und kehrt danach zurück', () => {
    const pace = new Pace(1000 / 30);
    expect(play(pace, 20, 41)).toBeLessThan(34);
    expect(pace.share).toBeLessThan(1);
    play(pace, 120, 26);
    expect(pace.share).toBe(1);
  });

  it('erreicht 60 Bilder, wo es geht', () => {
    const pace = new Pace(1000 / 60);
    expect(play(pace, 20, 24)).toBeLessThan(17);
  });

  it('versucht es immer seltener, wenn mehr Bildpunkte nicht gehen', () => {
    const pace = new Pace(1000 / 30);
    play(pace, 120, 37);
    let changes = 0;
    let last = pace.share;
    for (let i = 0; i < 60; i++) {
      play(pace, 1, 37);
      if (pace.share !== last) changes++;
      last = pace.share;
    }
    expect(changes).toBeLessThanOrEqual(4);
  });

  it('bleibt scharf, wo weniger Bildpunkte nichts bringen', () => {
    const pace = new Pace(1000 / 60);
    let sharp = 0;
    for (let i = 0; i < 120; i++) {
      play(pace, 1, 45, 0.99);
      if (pace.share === 1) sharp++;
    }
    expect(sharp).toBeGreaterThan(80);
  });

  it('achtet nicht auf einzelne Ruckler vom Laden', () => {
    const pace = new Pace(1000 / 30);
    for (let i = 0; i < 400; i++) pace.frame(i % 10 === 0 ? PACE.hitch + 50 : 30);
    expect(pace.share).toBe(1);
  });
});
