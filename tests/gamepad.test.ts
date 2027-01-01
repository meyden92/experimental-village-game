import { afterEach, expect, test, vi } from 'vitest';
import { Pad } from '../src/cat/gamepad.ts';

afterEach(() => vi.unstubAllGlobals());

test('ein Stick, der von selbst schräg steht, gilt nicht als Griff zum Gamepad', () => {
  const state = { axes: [0.6, 0, 0, 0], buttons: [{ pressed: false, value: 0 }], index: 0, id: 'pad', connected: true, mapping: 'standard' };
  vi.stubGlobal('navigator', { getGamepads: () => [state] });
  const pad = new Pad();
  const touched = () => (pad.poll(), pad.touched);
  expect([touched(), touched()]).toEqual([false, false]);
  state.buttons = [{ pressed: true, value: 1 }];
  expect([touched(), touched()]).toEqual([true, false]);
  state.buttons = [{ pressed: false, value: 0 }];
  state.axes = [0, 0, 0, 0];
  expect(touched()).toBe(false);
  state.axes = [0.8, 0, 0, 0];
  expect(touched()).toBe(true);
});
