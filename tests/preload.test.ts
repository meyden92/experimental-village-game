import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { EARLY_FILES } from '../src/core/preload.ts';

test('jede früh geladene Datei gibt es, und keine steht doppelt da', () => {
  expect(EARLY_FILES.filter((file) => !existsSync(join('public', file)))).toEqual([]);
  expect(new Set(EARLY_FILES).size).toBe(EARLY_FILES.length);
});
