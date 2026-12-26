/** Prüft die erzeugten Kacheln: npm run world:check -- [Ordner], Vorgabe public/world */
import { checkWorld } from './lib/world-check.ts';

const SHOWN = 50;
const dir = process.argv[2] ?? 'public/world';
const problems = checkWorld(dir);

for (const problem of problems.slice(0, SHOWN)) console.error(problem);
if (problems.length > SHOWN) console.error(`… und ${problems.length - SHOWN} weitere`);
if (problems.length > 0) process.exitCode = 1;
console.log(problems.length === 0 ? `${dir}: in Ordnung` : `${dir}: ${problems.length} Fehler`);
