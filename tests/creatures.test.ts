import assert from 'node:assert/strict';
import test from 'node:test';
import { animalSpawns } from '../src/creatures.ts';

test('wildlife spawn positions are deterministic and remain inside their chunks', () => {
  const first = animalSpawns('PRAIRIE', -2, 1, 2);
  assert.deepEqual(animalSpawns('PRAIRIE', -2, 1, 2), first);
  assert.ok(first.length > 0);
  assert.equal(new Set(first.map((spawn) => spawn.id)).size, first.length);
  for (const spawn of first) {
    assert.ok(Math.floor(spawn.x / 16) >= -4 && Math.floor(spawn.x / 16) <= 0);
    assert.ok(Math.floor(spawn.z / 16) >= -1 && Math.floor(spawn.z / 16) <= 3);
  }
});
