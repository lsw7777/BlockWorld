import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { VoxelWorld } from '../src/world.ts';
import { Wildlife, animalSpawns, animalSpeciesFor } from '../src/creatures.ts';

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


test('prairie species vary deterministically and desert biomes use dune goats', () => {
  const spawns = animalSpawns('PRAIRIE', -2, 1, 4);
  assert.ok(spawns.some((spawn) => spawn.species === 'field-hare'));
  assert.ok(spawns.some((spawn) => spawn.species === 'meadow-deer'));
  assert.deepEqual(animalSpawns('PRAIRIE', -2, 1, 4), spawns);
  assert.equal(animalSpeciesFor(spawns[0]!, '赤岩沙丘'), 'dune-goat');
  assert.equal(animalSpeciesFor(spawns[0]!, '青岚草原'), spawns[0]!.species);
});


test('nearby berries tame a creature and hunting yields species-specific meat', () => {
  const seed = 'PRAIRIE';
  const candidateSpawns = animalSpawns(seed, 0, 0, 2);
  const materials = Array.from({ length: 18 }, () => new THREE.MeshLambertMaterial());
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, materials, seed, undefined, 2);
  let wildlife: Wildlife | undefined;
  let restoredWildlife: Wildlife | undefined;
  try {
    world.loadAround(new THREE.Vector3(8, 0, 8));
    const spawn = candidateSpawns.find((entry) => world.topSolidY(Math.floor(entry.x), Math.floor(entry.z)) > 0);
    assert.ok(spawn);
    const y = world.topSolidY(Math.floor(spawn.x), Math.floor(spawn.z)) + 1;
    const player = new THREE.Vector3(spawn.x + 0.5, y, spawn.z + 0.5);
    wildlife = new Wildlife(scene, world);
    wildlife.update(player, 2.5, 0);
    const tamed = wildlife.feedNearest(player);
    assert.ok(tamed);
    assert.equal(wildlife.feedNearest(player), null);
    const states = wildlife.serializeStates();
    assert.ok(Object.values(states).some((state) => state.tamed));
    restoredWildlife = new Wildlife(scene, world, states);
    restoredWildlife.update(player, 2.5, 0);
    assert.equal(restoredWildlife.feedNearest(player), null);
    const hit = wildlife.hurt(spawn.id, 99);
    assert.ok(hit?.killed);
    assert.equal(hit?.meat, spawn.species === 'field-hare' ? 1 : 2);
  } finally {
    restoredWildlife?.dispose();
    wildlife?.dispose();
    world.dispose();
    materials.forEach((material) => material.dispose());
  }
});
