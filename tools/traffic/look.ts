/**
 * Prüfbilder fahrender Autos: node tools/traffic/look.ts --gl [--query uhr=22] name=x,Höhe,z,x,Höhe,z[,Bildwinkel]@modell,x,z,Richtung,km/h[;…] …
 * Die Richtung zählt in Grad (0 nach Süden, 90 nach Osten); jedes Auto kommt auf die nächste passende Spur.
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gameFlags, parsePositive, parseSize, slowClock, withGame } from '../lib/game.ts';

const { values, positionals } = parseArgs({ options: gameFlags, allowPositionals: true });
const out = values.out ?? 'shots';
const frames = parsePositive('frames', values.frames ?? '10');
await mkdir(out, { recursive: true });
const shots = positionals.map((text) => {
  const [name, rest] = text.split('=') as [string, string];
  const [view, cars = ''] = rest.split('@') as [string, string?];
  const [x, y, z, tx, ty, tz, fov = 60] = view.split(',').map(Number) as [number, number, number, number, number, number, number?];
  return {
    name, view: { position: [x, y, z] as [number, number, number], target: [tx, ty, tz] as [number, number, number], fov },
    cars: cars.split(';').filter(Boolean).map((car) => {
      const [model, ...numbers] = car.split(',') as [string, ...string[]];
      const [cx, cz, heading, speed] = numbers.map(Number) as [number, number, number, number];
      return { model, x: cx, z: cz, yaw: (heading * Math.PI) / 180, speed: speed / 3.6 };
    }),
  };
});

await withGame({ gl: values.gl, scale: parsePositive('scale', values.scale), ...parseSize(values.size), query: { autos: '', ...Object.fromEntries(new URLSearchParams(values.query)) } }, async (page) => {
  await slowClock(page);
  for (const shot of shots) {
    const found = await page.evaluate(async ([{ view, cars }, n]) => {
      const game = window.__game!;
      const { traffic, lanes, kinds } = window.__traffic!.forChecks();
      await game.look(view, 1);
      for (const car of [...traffic.cars]) traffic.remove(car);
      const placed = cars.map(({ model, x, z, yaw, speed }) => {
        let best = { far: Infinity, lane: lanes[0]!, s: 0 };
        for (const lane of lanes) for (let i = 0; i + 3 < lane.points.length; i += 2) {
          const [px, pz, qx, qz] = lane.points.subarray(i, i + 4) as unknown as [number, number, number, number];
          const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(qx - px, qz - pz) - yaw), Math.cos(Math.atan2(qx - px, qz - pz) - yaw)));
          const far = Math.hypot(px - x, pz - z) + turn * 6;
          if (far < best.far) best = { far, lane, s: (i / 2) * lane.step };
        }
        const car = traffic.add(kinds.find(({ name }) => name === model)!.build, best.lane, best.s);
        car.speed = speed;
        return car;
      });
      await game.look(view, n);
      return placed.map((car) => [car.x, car.z, car.yaw, car.speed].map((v) => v.toFixed(2)).join(' '));
    }, [shot, frames] as const);
    const path = join(out, `${shot.name}.png`);
    await page.screenshot({ path });
    console.log(path, found.join(' | '));
  }
});
