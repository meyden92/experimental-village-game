/** Erzeugt den Ortsplan aus den Kacheln: npm run map -- [Ordner], Vorgabe public/world */
import { writeMap } from './map/build.ts';

const world = process.argv[2] ?? 'public/world';
console.log(`${world}/map.json: ${(writeMap(world) / 1024).toFixed(0)} KB`);
