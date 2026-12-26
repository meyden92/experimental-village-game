import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_VERSION, type MapFile } from '../../src/ui/map-data.ts';
import { writeMap } from '../map/build.ts';

/** Archiv mit den Kacheln (index.json und tiles/ auf oberster Ebene), siehe docs/entwicklung.md */
export const WORLD_ARCHIVE = 'welt/world.tar.gz';
const WORLD = 'public/world';
const DEPENDENCY_STAMP = 'node_modules/.village-game-lock';
const WORLD_STAMP = join(WORLD, '.archive');

export interface Changes {
  code: boolean;
  dependencies: boolean;
  world: boolean;
}

/** Bringt einen Klon auf den Stand von main: Code, Pakete und Kacheln. */
export function update(root: string): Changes {
  const code = pullMain(root);
  const changes = { code, dependencies: installDependencies(root), world: unpackWorld(root) };
  try {
    refreshMap(root);
  } catch (error) {
    // Ohne Ortsplan läuft das Spiel trotzdem, nur die Karte fehlt.
    console.warn(`Kein Ortsplan: ${error instanceof Error ? error.message : String(error)}`);
  }
  return changes;
}

/** Spult main vor. Eigene Änderungen bleiben erhalten, bei Konflikten bricht git ab. */
export function pullMain(root: string): boolean {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch !== 'main') throw new Error(`Der Ordner steht auf dem Branch ${branch}, nicht auf main`);
  const before = git('rev-parse', 'HEAD');
  git('fetch', '--quiet', 'origin', 'main');
  git('merge', '--quiet', '--ff-only', 'FETCH_HEAD');
  return git('rev-parse', 'HEAD') !== before;
}

function installDependencies(root: string): boolean {
  const lock = createHash('sha256').update(readFileSync(join(root, 'package-lock.json'))).digest('hex');
  const stamp = join(root, DEPENDENCY_STAMP);
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === lock) return false;
  execFileSync('npm', ['ci', '--no-fund', '--no-audit'], { cwd: root, stdio: 'inherit' });
  writeFileSync(stamp, lock);
  return true;
}

/** Entpackt das Archiv, wenn es neuer ist als die Kacheln. Bis es fertig ist, bleiben die alten liegen. */
export function unpackWorld(root: string): boolean {
  const archive = join(root, WORLD_ARCHIVE);
  if (!existsSync(archive)) return false;
  const { size, mtimeMs } = statSync(archive);
  const version = `${size} ${mtimeMs}`;
  const stamp = join(root, WORLD_STAMP);
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === version) return false;

  const world = join(root, WORLD);
  const fresh = join(root, 'welt/neu');
  const old = join(root, 'welt/alt');
  rmSync(fresh, { recursive: true, force: true });
  rmSync(old, { recursive: true, force: true });
  mkdirSync(fresh, { recursive: true });
  execFileSync('tar', ['-xzf', archive, '-C', fresh]);
  if (!existsSync(join(fresh, 'index.json'))) throw new Error(`${WORLD_ARCHIVE} enthält keine index.json`);
  writeFileSync(join(fresh, '.archive'), version);
  mkdirSync(join(root, 'public'), { recursive: true });
  if (existsSync(world)) renameSync(world, old);
  renameSync(fresh, world);
  rmSync(old, { recursive: true, force: true });
  return true;
}

/** Baut den Ortsplan, wenn er fehlt oder aus einer alten Fassung stammt. Neue Kacheln kommen immer ohne ihn. */
export function refreshMap(root: string): boolean {
  const world = join(root, WORLD);
  const map = join(world, 'map.json');
  if (!existsSync(join(world, 'index.json'))) return false;
  if (existsSync(map) && (JSON.parse(readFileSync(map, 'utf8')) as MapFile).version === MAP_VERSION) return false;
  writeMap(world);
  return true;
}
