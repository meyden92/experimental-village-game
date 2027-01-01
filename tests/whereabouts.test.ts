import { describe, expect, it } from 'vitest';
import { parseWhereabouts } from '../src/cat/whereabouts.ts';

describe('Standort der Katze', () => {
  it('übernimmt einen gespeicherten Stand', () => {
    expect(parseWhereabouts('{"x":-71.5,"z":-129,"yaw":1.2}')).toEqual({ x: -71.5, z: -129, yaw: 1.2 });
  });

  it('beginnt bei fehlendem oder verdorbenem Stand am Startplatz', () => {
    for (const text of [null, '', 'null', '3', '[]', '{"x":1,"z":2}', '{"x":"1","z":2,"yaw":0}', '{"x":null,"z":2,"yaw":0}', '{x']) expect(parseWhereabouts(text)).toBeNull();
  });
});
