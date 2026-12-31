import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { rareStructureAt, VoxelWorld } from '../src/world.ts';

function createWorld(seed: string, edits?: Record<string, Record<string, number>>): VoxelWorld {
  const materials = Array.from({ length: 18 }, () => new THREE.MeshLambertMaterial());
  return new VoxelWorld(new THREE.Scene(), materials, seed, edits, 0);
}

test('terrain is reproducible for the same seed', () => {
  const first = createWorld('orchard-42');
  const second = createWorld('orchard-42');
  try {
    first.loadAround(new THREE.Vector3(8, 0, 8));
    second.loadAround(new THREE.Vector3(8, 0, 8));
    const samples = [[3, 5], [8, 8], [12, 4], [14, 14]];
    assert.deepEqual(samples.map(([x, z]) => first.topSolidY(x, z)), samples.map(([x, z]) => second.topSolidY(x, z)));
    assert.equal(first.getBlock(8, first.topSolidY(8, 8), 8), second.getBlock(8, second.topSolidY(8, 8), 8));
  } finally {
    first.dispose();
    second.dispose();
  }
});

test('block edits survive serializing and restoring a world', () => {
  const original = createWorld('build-test');
  let restored: VoxelWorld | undefined;
  try {
    original.loadAround(new THREE.Vector3(8, 0, 8));
    const x = 8;
    const z = 8;
    const y = original.topSolidY(x, z) + 1;
    assert.equal(original.setBlock(x, y, z, 7), true);
    assert.equal(original.setBlock(x, y + 1, z, 13), true);
    assert.equal(original.setBlock(x, y + 2, z, 14), true);
    const edits = original.serializeEdits();
    restored = createWorld('build-test', edits);
    restored.loadAround(new THREE.Vector3(8, 0, 8));
    assert.equal(restored.getBlock(x, y, z), 7);
    assert.equal(restored.getBlock(x, y + 1, z), 13);
    assert.equal(restored.getBlock(x, y + 2, z), 14);
    assert.equal(restored.setBlock(x, y, z, 0), true);
    assert.equal(restored.getBlock(x, y, z), 0);
  } finally {
    original.dispose();
    restored?.dispose();
  }
});

test('negative world coordinates map to the correct chunk', () => {
  const world = createWorld('negative-coordinates');
  try {
    world.loadAround(new THREE.Vector3(-1, 0, -1));
    const x = -1;
    const z = -1;
    const y = world.topSolidY(x, z) + 1;
    assert.equal(world.setBlock(x, y, z, 4), true);
    assert.equal(world.getBlock(x, y, z), 4);
    assert.ok(Object.hasOwn(world.serializeEdits(), '-1,-1'));
  } finally {
    world.dispose();
  }
});

test('invalid saved block IDs are rejected', () => {
  const invalid: Record<string, Record<string, number>> = { '0,0': { '1,4,1': 42 } };
  assert.throws(() => createWorld('invalid-save', invalid), /无法识别的方块修改/);
  assert.throws(() => createWorld('invalid-save', { '0,0': { '1,4,1': 15 } }), /无法识别的方块修改/);
});
test('biome, cave, and ore generation remains deterministic', () => {
  const world = createWorld('orchard-42');
  try {
    world.loadAround(new THREE.Vector3(8, 0, 8));
    let coal = 0;
    let copper = 0;
    let caveAir = 0;
    for (let x = 0; x < 16; x += 1) {
      for (let z = 0; z < 16; z += 1) {
        const top = world.topSolidY(x, z);
        for (let y = 3; y < top - 2; y += 1) {
          const block = world.getBlock(x, y, z);
          if (block === 10) coal += 1;
          if (block === 11) copper += 1;
          if (block === 0) caveAir += 1;
        }
      }
    }
    assert.ok(coal > 0);
    assert.ok(copper > 0);
    assert.ok(caveAir > 0);
    assert.ok(['青岚草原', '赤岩沙丘'].includes(world.biomeAt(8, 8)));
  } finally {
    world.dispose();
  }
});

test('rare stone-ring structures are deterministic and generate brick and lantern blocks', () => {
  let seed = 'stone-ring-42';
  let chunkLocations: Array<[number, number]> = [];
  for (let candidate = 0; candidate < 1000 && chunkLocations.length === 0; candidate += 1) {
    seed = `stone-ring-${candidate}`;
    chunkLocations = [];
    for (let chunkX = -8; chunkX <= 8; chunkX += 1) {
      for (let chunkZ = -8; chunkZ <= 8; chunkZ += 1) {
        const x = chunkX * 16 + 8;
        const z = chunkZ * 16 + 8;
        if (rareStructureAt(x, z, seed)) chunkLocations.push([chunkX, chunkZ]);
      }
    }
  }
  assert.ok(chunkLocations.length > 0);
  assert.deepEqual(chunkLocations, chunkLocations.filter(([chunkX, chunkZ]) => rareStructureAt(chunkX * 16 + 8, chunkZ * 16 + 8, seed)));

  const [chunkX, chunkZ] = chunkLocations[0];
  const world = createWorld(seed);
  world.loadAround(new THREE.Vector3(chunkX * 16 + 8.5, 20, chunkZ * 16 + 8.5));
  let lantern = 0;
  let bricks = 0;
  try {
    for (let lx = 0; lx < 16; lx += 1) {
      for (let lz = 0; lz < 16; lz += 1) {
        const x = chunkX * 16 + lx;
        const z = chunkZ * 16 + lz;
        for (let y = 1; y < 48; y += 1) {
          if (world.getBlock(x, y, z) === 12) lantern += 1;
          if (world.getBlock(x, y, z) === 7) bricks += 1;
        }
      }
    }
    assert.equal(lantern, 1);
    assert.ok(bricks >= 8);
  } finally {
    world.dispose();
  }
});