import * as THREE from 'three';
import { CHUNK_SIZE, VoxelWorld } from './world.ts';

export type AnimalSpecies = 'field-hare' | 'meadow-deer' | 'dune-goat';
export interface AnimalSpawn {
  id: string;
  x: number;
  z: number;
  species: 'field-hare' | 'meadow-deer';
}
export interface CreatureTarget {
  id: string;
  species: AnimalSpecies;
  name: string;
  distance: number;
  health: number;
}
export interface CreatureHit {
  name: string;
  killed: boolean;
  meat: number;
}

export interface CreatureState {
  species: AnimalSpecies;
  x: number;
  z: number;
  health: number;
  tamed: boolean;
  alive?: boolean;
}

interface SpeciesProfile {
  name: string;
  health: number;
  meat: number;
  color: string;
  idleSpeed: number;
  fleeSpeed: number;
}

const SPECIES: Record<AnimalSpecies, SpeciesProfile> = {
  'field-hare': { name: '长耳野兔', health: 2, meat: 1, color: '#c4b8a2', idleSpeed: 0.82, fleeSpeed: 3.1 },
  'meadow-deer': { name: '青原鹿', health: 5, meat: 2, color: '#9f754e', idleSpeed: 0.62, fleeSpeed: 2.5 },
  'dune-goat': { name: '沙丘山羊', health: 4, meat: 2, color: '#d3b780', idleSpeed: 0.48, fleeSpeed: 1.9 },
};

interface Animal {
  spawn: AnimalSpawn;
  species: AnimalSpecies;
  group: THREE.Group;
  legs: THREE.Mesh[];
  direction: THREE.Vector3;
  turnTimer: number;
  health: number;
  tamed: boolean;
}

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

export function animalSpawns(seed: string, centerX: number, centerZ: number, radius = 1): AnimalSpawn[] {
  const spawns: AnimalSpawn[] = [];
  const boundedRadius = Math.max(0, Math.min(4, Math.floor(radius)));
  for (let chunkX = centerX - boundedRadius; chunkX <= centerX + boundedRadius; chunkX += 1) {
    for (let chunkZ = centerZ - boundedRadius; chunkZ <= centerZ + boundedRadius; chunkZ += 1) {
      const value = hash(`${seed}:${chunkX}:${chunkZ}`);
      if (value % 100 >= 34) continue;
      spawns.push({
        id: `${chunkX},${chunkZ}`,
        x: chunkX * CHUNK_SIZE + 2 + ((value >>> 8) % (CHUNK_SIZE - 4)),
        z: chunkZ * CHUNK_SIZE + 2 + ((value >>> 16) % (CHUNK_SIZE - 4)),
        species: (value & 0x10000) === 0 ? 'field-hare' : 'meadow-deer',
      });
    }
  }
  return spawns;
}

export function animalSpeciesFor(spawn: AnimalSpawn, biome: string): AnimalSpecies {
  return biome === '赤岩沙丘' ? 'dune-goat' : spawn.species;
}

export class Wildlife {
  private readonly animals = new Map<string, Animal>();
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly animalMaterials = new Map<AnimalSpecies, THREE.MeshLambertMaterial>([
    ['field-hare', new THREE.MeshLambertMaterial({ color: SPECIES['field-hare'].color })],
    ['meadow-deer', new THREE.MeshLambertMaterial({ color: SPECIES['meadow-deer'].color })],
    ['dune-goat', new THREE.MeshLambertMaterial({ color: SPECIES['dune-goat'].color })],
  ]);
  private readonly darkMaterial = new THREE.MeshLambertMaterial({ color: '#463c35' });
  private readonly creamMaterial = new THREE.MeshLambertMaterial({ color: '#e5d8bd' });
  private refreshClock = 0;
  private readonly scene: THREE.Scene;
  private readonly world: VoxelWorld;
  private readonly savedStates: Record<string, CreatureState>;

  constructor(scene: THREE.Scene, world: VoxelWorld, savedStates: Record<string, CreatureState> = {}) {
    this.scene = scene;
    this.world = world;
    this.savedStates = { ...savedStates };
  }

  serializeStates(): Record<string, CreatureState> {
    const result: Record<string, CreatureState> = { ...this.savedStates };
    for (const [id, animal] of this.animals) {
      result[id] = this.serializeAnimal(animal);
    }
    return result;
  }

  update(playerPosition: THREE.Vector3, delta: number, time: number, lureWithBerry = false): void {
    this.refreshClock += delta;
    if (this.refreshClock >= 2.5) {
      this.refreshClock %= 2.5;
      this.refresh(playerPosition);
    }
    for (const animal of this.animals.values()) this.updateAnimal(animal, playerPosition, delta, time, lureWithBerry);
  }

  target(raycaster: THREE.Raycaster): CreatureTarget | null {
    if (this.animals.size === 0) return null;
    const groups = [...this.animals.values()].map((animal) => animal.group);
    const hit = raycaster.intersectObjects(groups, true).find((entry) => entry.distance <= 4.2);
    if (!hit) return null;
    const id = hit.object.userData.creatureId;
    if (typeof id !== 'string') return null;
    const animal = this.animals.get(id);
    if (!animal) return null;
    return { id, species: animal.species, name: SPECIES[animal.species].name, distance: hit.distance, health: animal.health };
  }

  hurt(id: string, damage: number): CreatureHit | null {
    const animal = this.animals.get(id);
    if (!animal || !Number.isFinite(damage) || damage <= 0) return null;
    const profile = SPECIES[animal.species];
    animal.health = Math.max(0, animal.health - damage);
    animal.group.scale.setScalar(animal.health > 0 ? 1.08 : 1);
    if (animal.health > 0) {
      this.savedStates[id] = this.serializeAnimal(animal);
      return { name: profile.name, killed: false, meat: 0 };
    }
    this.savedStates[id] = { ...this.serializeAnimal(animal), alive: false };
    this.scene.remove(animal.group);
    this.animals.delete(id);
    return { name: profile.name, killed: true, meat: profile.meat };
  }

  feedNearest(playerPosition: THREE.Vector3): string | null {
    let nearest: Animal | null = null;
    let nearestDistance = 2.4;
    for (const animal of this.animals.values()) {
      if (animal.tamed) continue;
      const distance = animal.group.position.distanceTo(playerPosition);
      if (distance < nearestDistance) {
        nearest = animal;
        nearestDistance = distance;
      }
    }
    if (!nearest) return null;
    nearest.tamed = true;
    return SPECIES[nearest.species].name;
  }

  dispose(): void {
    for (const animal of this.animals.values()) this.scene.remove(animal.group);
    this.animals.clear();
    this.box.dispose();
    for (const material of this.animalMaterials.values()) material.dispose();
    this.darkMaterial.dispose();
    this.creamMaterial.dispose();
  }

  private refresh(playerPosition: THREE.Vector3): void {
    const centerX = Math.floor(playerPosition.x / CHUNK_SIZE);
    const centerZ = Math.floor(playerPosition.z / CHUNK_SIZE);
    const candidates = new Map(animalSpawns(this.world.seed, centerX, centerZ).map((spawn) => [spawn.id, spawn]));
    for (const [id, saved] of Object.entries(this.savedStates)) {
      if (saved.alive === false || !saved.tamed
        || Math.abs(Math.floor(saved.x / CHUNK_SIZE) - centerX) > 1
        || Math.abs(Math.floor(saved.z / CHUNK_SIZE) - centerZ) > 1) continue;
      const [spawnX, spawnZ] = id.split(',').map(Number);
      if (!Number.isInteger(spawnX) || !Number.isInteger(spawnZ)) continue;
      const spawn = animalSpawns(this.world.seed, spawnX, spawnZ, 0).find((entry) => entry.id === id);
      if (spawn) candidates.set(id, spawn);
    }
    const active = new Set(candidates.keys());
    for (const [id, animal] of this.animals) {
      if (!active.has(id)) {
        if (animal.tamed || animal.health < SPECIES[animal.species].health) {
          this.savedStates[id] = this.serializeAnimal(animal);
        }
        this.scene.remove(animal.group);
        this.animals.delete(id);
      }
    }
    for (const spawn of candidates.values()) {
      if (this.animals.has(spawn.id) || this.savedStates[spawn.id]?.alive === false) continue;
      const saved = this.savedStates[spawn.id];
      const x = Math.floor(saved?.tamed ? saved.x : spawn.x);
      const z = Math.floor(saved?.tamed ? saved.z : spawn.z);
      const y = this.world.topSolidY(x, z);
      if (y <= 0 || this.world.biomeAt(x, z) === '赤岩沙丘' && this.world.getBlock(x, y, z) === 9) continue;
      const species = animalSpeciesFor(spawn, this.world.biomeAt(x, z));
      const animal = this.createAnimal(spawn, species, y + 1);
      if (saved && saved.species === species
        && Number.isFinite(saved.x) && Number.isFinite(saved.z)
        && Number.isFinite(saved.health) && saved.health > 0 && saved.health <= SPECIES[species].health) {
        animal.health = saved.health;
        animal.tamed = saved.tamed;
        animal.group.position.x = saved.x;
        animal.group.position.z = saved.z;
      }
      this.animals.set(spawn.id, animal);
      this.scene.add(animal.group);
    }
  }

  private serializeAnimal(animal: Animal): CreatureState {
    return {
      species: animal.species,
      x: animal.group.position.x,
      z: animal.group.position.z,
      health: animal.health,
      tamed: animal.tamed,
      alive: true,
    };
  }

  private createAnimal(spawn: AnimalSpawn, species: AnimalSpecies, groundY: number): Animal {
    const group = new THREE.Group();
    const primary = this.animalMaterials.get(species)!;
    const legs: THREE.Mesh[] = [];
    group.userData.creatureId = spawn.id;
    const part = (
      parent: THREE.Group,
      material: THREE.Material,
      size: [number, number, number],
      position: [number, number, number],
      leg = false,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(this.box, material);
      mesh.scale.set(...size);
      mesh.position.set(...position);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.userData.creatureId = spawn.id;
      parent.add(mesh);
      if (leg) legs.push(mesh);
      return mesh;
    };
    if (species === 'meadow-deer') {
      part(group, primary, [0.8, 0.72, 1.28], [0, 0.93, 0]);
      part(group, primary, [0.26, 0.62, 0.3], [0, 1.28, -0.5]);
      part(group, primary, [0.45, 0.46, 0.48], [0, 1.56, -0.72]);
      for (const x of [-0.16, 0.16]) {
        part(group, this.creamMaterial, [0.07, 0.32, 0.07], [x, 1.91, -0.72]);
        part(group, this.creamMaterial, [0.2, 0.06, 0.06], [x + (x < 0 ? -0.06 : 0.06), 2.02, -0.72]);
      }
    } else if (species === 'field-hare') {
      part(group, primary, [0.62, 0.48, 0.82], [0, 0.62, 0]);
      part(group, primary, [0.42, 0.4, 0.4], [0, 0.82, -0.42]);
      part(group, this.creamMaterial, [0.11, 0.42, 0.1], [-0.13, 1.2, -0.47]);
      part(group, this.creamMaterial, [0.11, 0.42, 0.1], [0.13, 1.2, -0.47]);
      part(group, this.creamMaterial, [0.2, 0.2, 0.2], [0, 0.68, 0.46]);
    } else {
      part(group, primary, [0.82, 0.72, 1.08], [0, 0.82, 0]);
      part(group, primary, [0.38, 0.48, 0.42], [0, 1.14, -0.52]);
      part(group, this.darkMaterial, [0.08, 0.3, 0.08], [-0.2, 1.52, -0.5]);
      part(group, this.darkMaterial, [0.08, 0.3, 0.08], [0.2, 1.52, -0.5]);
    }
    const legY = species === 'field-hare' ? 0.24 : 0.34;
    const legLength = species === 'field-hare' ? 0.38 : 0.58;
    for (const x of [-0.25, 0.25]) for (const z of [-0.34, 0.34]) {
      part(group, this.darkMaterial, [species === 'field-hare' ? 0.13 : 0.15, legLength, 0.14], [x, legY, z], true);
    }
    group.position.set(spawn.x + 0.5, groundY, spawn.z + 0.5);
    const angle = (hash(`${spawn.id}:turn`) / 0x100000000) * Math.PI * 2;
    return {
      spawn,
      species,
      group,
      legs,
      direction: new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)),
      turnTimer: 1.5 + (hash(`${spawn.id}:timer`) % 35) / 10,
      health: SPECIES[species].health,
      tamed: false,
    };
  }

  private updateAnimal(animal: Animal, player: THREE.Vector3, delta: number, time: number, lureWithBerry: boolean): void {
    const away = animal.group.position.clone().sub(player);
    away.y = 0;
    const distance = away.length();
    const profile = SPECIES[animal.species];
    let speed = profile.idleSpeed;
    if (animal.tamed) {
      if (distance > 2.2) {
        animal.direction.copy(away.negate().normalize());
        speed = 1.25;
      } else speed = 0;
    } else if (lureWithBerry && distance < 10 && distance > 1.8) {
      animal.direction.copy(away.negate().normalize());
      speed = 0.82;
    } else if (lureWithBerry && distance <= 1.8) {
      speed = 0;
    } else if (distance < 7 && distance > 0.01) {
      animal.direction.copy(away.normalize());
      speed = profile.fleeSpeed;
    } else {
      animal.turnTimer -= delta;
      if (animal.turnTimer <= 0) {
        const angle = (hash(`${animal.spawn.id}:${Math.floor(time * 0.17)}`) / 0x100000000) * Math.PI * 2;
        animal.direction.set(Math.sin(angle), 0, Math.cos(angle));
        animal.turnTimer = 2.5;
      }
    }
    const nextX = animal.group.position.x + animal.direction.x * speed * delta;
    const nextZ = animal.group.position.z + animal.direction.z * speed * delta;
    const cellX = Math.floor(nextX);
    const cellZ = Math.floor(nextZ);
    const groundY = this.world.topSolidY(cellX, cellZ);
    if (this.world.isSolid(cellX, groundY + 1, cellZ) || groundY === 0) {
      animal.direction.multiplyScalar(-1);
      return;
    }
    animal.group.position.x = nextX;
    animal.group.position.z = nextZ;
    const hop = animal.species === 'field-hare' && speed > 0 ? Math.max(0, Math.sin(time * 7 + hash(animal.spawn.id)) * 0.12) : 0;
    animal.group.position.y += (groundY + 1 + hop - animal.group.position.y) * Math.min(1, delta * 8);
    animal.group.rotation.y = Math.atan2(animal.direction.x, animal.direction.z);
    const gait = speed > 0 ? Math.sin(time * (animal.species === 'field-hare' ? 13 : 8) + hash(animal.spawn.id)) * 0.35 : 0;
    animal.legs.forEach((leg, index) => { leg.rotation.x = gait * (index % 2 === 0 ? 1 : -1); });
    const scale = THREE.MathUtils.lerp(animal.group.scale.x, 1, Math.min(1, delta * 7));
    animal.group.scale.setScalar(scale);
  }
}
