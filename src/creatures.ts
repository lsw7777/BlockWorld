import * as THREE from 'three';
import { CHUNK_SIZE, VoxelWorld } from './world.ts';

export interface AnimalSpawn {
  id: string;
  x: number;
  z: number;
}

interface Animal {
  spawn: AnimalSpawn;
  group: THREE.Group;
  direction: THREE.Vector3;
  turnTimer: number;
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
      });
    }
  }
  return spawns;
}

export class Wildlife {
  private readonly animals = new Map<string, Animal>();
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly meadowMaterial = new THREE.MeshLambertMaterial({ color: '#b58c63' });
  private readonly duneMaterial = new THREE.MeshLambertMaterial({ color: '#cba66a' });
  private readonly darkMaterial = new THREE.MeshLambertMaterial({ color: '#463c35' });
  private refreshClock = 0;
  private readonly scene: THREE.Scene;
  private readonly world: VoxelWorld;

  constructor(scene: THREE.Scene, world: VoxelWorld) {
    this.scene = scene;
    this.world = world;
  }

  update(playerPosition: THREE.Vector3, delta: number, time: number): void {
    this.refreshClock += delta;
    if (this.refreshClock >= 2.5) {
      this.refreshClock = 0;
      this.refresh(playerPosition);
    }
    for (const animal of this.animals.values()) this.updateAnimal(animal, playerPosition, delta, time);
  }

  dispose(): void {
    for (const animal of this.animals.values()) this.scene.remove(animal.group);
    this.animals.clear();
    this.box.dispose();
    this.meadowMaterial.dispose();
    this.duneMaterial.dispose();
    this.darkMaterial.dispose();
  }

  private refresh(playerPosition: THREE.Vector3): void {
    const centerX = Math.floor(playerPosition.x / CHUNK_SIZE);
    const centerZ = Math.floor(playerPosition.z / CHUNK_SIZE);
    const candidates = animalSpawns(this.world.seed, centerX, centerZ);
    const active = new Set(candidates.map((spawn) => spawn.id));
    for (const [id, animal] of this.animals) {
      if (!active.has(id)) {
        this.scene.remove(animal.group);
        this.animals.delete(id);
      }
    }
    for (const spawn of candidates) {
      if (this.animals.has(spawn.id)) continue;
      const x = Math.floor(spawn.x);
      const z = Math.floor(spawn.z);
      const y = this.world.topSolidY(x, z);
      if (y <= 0 || this.world.biomeAt(x, z) === '赤岩沙丘' && this.world.getBlock(x, y, z) === 9) continue;
      const animal = this.createAnimal(spawn, this.world.biomeAt(x, z), y + 1);
      this.animals.set(spawn.id, animal);
      this.scene.add(animal.group);
    }
  }

  private createAnimal(spawn: AnimalSpawn, biome: string, groundY: number): Animal {
    const group = new THREE.Group();
    const primary = biome === '赤岩沙丘' ? this.duneMaterial : this.meadowMaterial;
    const part = (material: THREE.Material, size: [number, number, number], position: [number, number, number]): void => {
      const mesh = new THREE.Mesh(this.box, material);
      mesh.scale.set(...size);
      mesh.position.set(...position);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      group.add(mesh);
    };
    part(primary, [0.78, 0.62, 1.08], [0, 0.85, 0]);
    part(primary, [0.45, 0.5, 0.44], [0, 1.22, -0.56]);
    part(this.darkMaterial, [0.12, 0.2, 0.12], [0, 1.15, -0.79]);
    for (const x of [-0.25, 0.25]) for (const z of [-0.34, 0.34]) part(this.darkMaterial, [0.16, 0.48, 0.16], [x, 0.29, z]);
    group.position.set(spawn.x + 0.5, groundY, spawn.z + 0.5);
    const angle = (hash(`${spawn.id}:turn`) / 0x100000000) * Math.PI * 2;
    return { spawn, group, direction: new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)), turnTimer: 1.5 + (hash(`${spawn.id}:timer`) % 35) / 10 };
  }

  private updateAnimal(animal: Animal, player: THREE.Vector3, delta: number, time: number): void {
    const away = animal.group.position.clone().sub(player);
    away.y = 0;
    const distance = away.length();
    if (distance < 7 && distance > 0.01) animal.direction.copy(away.normalize());
    else {
      animal.turnTimer -= delta;
      if (animal.turnTimer <= 0) {
        const angle = (hash(`${animal.spawn.id}:${Math.floor(time * 0.17)}`) / 0x100000000) * Math.PI * 2;
        animal.direction.set(Math.sin(angle), 0, Math.cos(angle));
        animal.turnTimer = 2.5;
      }
    }
    const speed = distance < 7 ? 2.4 : 0.65;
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
    animal.group.position.y += (groundY + 1 - animal.group.position.y) * Math.min(1, delta * 8);
    animal.group.rotation.y = Math.atan2(animal.direction.x, animal.direction.z);
  }
}