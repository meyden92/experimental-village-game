import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { pullMain, refreshMap, unpackWorld, WORLD_ARCHIVE } from '../tools/lib/update.ts';

let dir: string;
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'update-'))));
afterEach(() => rmSync(dir, { recursive: true }));

let clock = 1_700_000_000;
function pack(root: string, files: Record<string, string>): void {
  const source = mkdtempSync(join(dir, 'pack-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(source, name), text);
  mkdirSync(join(root, 'welt'), { recursive: true });
  execFileSync('tar', ['-czf', WORLD_ARCHIVE, '-C', relative(root, source), '.'], { cwd: root });
  utimesSync(join(root, WORLD_ARCHIVE), ++clock, clock);
}
const world = (name: string) => join(dir, 'public/world', name);

test('ohne Archiv bleiben vorhandene Kacheln liegen', () => {
  mkdirSync(join(dir, 'public/world'), { recursive: true });
  writeFileSync(world('index.json'), 'eigene');
  expect(unpackWorld(dir)).toBe(false);
  expect(readFileSync(world('index.json'), 'utf8')).toBe('eigene');
});

test('entpackt ein Archiv einmal und erst bei Änderung wieder, ohne alte Reste', () => {
  pack(dir, { 'index.json': 'eins', 'alt.txt': '' });
  expect(unpackWorld(dir)).toBe(true);
  expect(unpackWorld(dir)).toBe(false);
  pack(dir, { 'index.json': 'zwei' });
  expect(unpackWorld(dir)).toBe(true);
  expect(readFileSync(world('index.json'), 'utf8')).toBe('zwei');
  expect(existsSync(world('alt.txt'))).toBe(false);
});

test('baut den Ortsplan nach, wenn er zu vorhandenen Kacheln fehlt oder veraltet ist', () => {
  expect(refreshMap(dir)).toBe(false);
  pack(dir, { 'index.json': '{"boundary":[],"tiles":[]}' });
  unpackWorld(dir);
  expect([refreshMap(dir), refreshMap(dir)]).toEqual([true, false]);
  writeFileSync(world('map.json'), '{"version":0}');
  expect(refreshMap(dir)).toBe(true);
});

test('ein halb übertragenes Archiv lässt die alten Kacheln stehen', () => {
  pack(dir, { 'index.json': 'eins' });
  unpackWorld(dir);
  writeFileSync(join(dir, WORLD_ARCHIVE), 'kaputt');
  expect(() => unpackWorld(dir)).toThrow();
  expect(readFileSync(world('index.json'), 'utf8')).toBe('eins');
});

test('spult main vor und verweigert andere Branches', () => {
  const [origin, clone] = [join(dir, 'origin'), join(dir, 'clone')];
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd });
  mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  git(origin, 'commit', '-q', '--allow-empty', '-m', 'eins');
  git(dir, 'clone', '-q', origin, clone);
  expect(pullMain(clone)).toBe(false);
  writeFileSync(join(origin, 'neu.txt'), 'x');
  git(origin, 'add', '.');
  git(origin, 'commit', '-q', '-m', 'zwei');
  expect(pullMain(clone)).toBe(true);
  expect(existsSync(join(clone, 'neu.txt'))).toBe(true);
  git(clone, 'checkout', '-q', '-b', 'anderer');
  expect(() => pullMain(clone)).toThrow('anderer');
});
