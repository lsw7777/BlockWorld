import * as THREE from 'three';
import { BLOCKS, isTransparentBlock, materialForFace, type BlockId } from './blocks.ts';

export const CHUNK_SIZE = 16;
export const WORLD_HEIGHT = 48;
const SEA_LEVEL = 12;

type ChunkEdits = Record<string, BlockId>;

interface Chunk {
  x: number;
  z: number;
  blocks: Map<string, BlockId>;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial[]> | null;
}

interface FaceDefinition {
  normal: readonly [number, number, number];
  vertices: readonly (readonly [number, number, number])[];
}

const FACES: FaceDefinition[] = [
  { normal: [0, 0, 1], vertices: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { normal: [0, 0, -1], vertices: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
  { normal: [1, 0, 0], vertices: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { normal: [-1, 0, 0], vertices: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { normal: [0, 1, 0], vertices: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { normal: [0, -1, 0], vertices: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
];

const FACE_UVS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

function chunkKey(x: number, z: number): string {
  return `${x},${z}`;
}

function localKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

function parsePair(key: string): [number, number] {
  const [x, z] = key.split(',').map(Number);
  return [x, z];
}

function hashText(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function hash2(x: number, z: number, seed: number): number {
  let value = Math.imul(x ^ seed, 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  value ^= Math.imul(z + seed, 0x27d4eb2d);
  value = Math.imul(value ^ (value >>> 15), 0x45d9f3b);
  return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
}

function smooth(value: number): number {
  return value * value * (3 - 2 * value);
}

function valueNoise(x: number, z: number, scale: number, seed: number): number {
  const gx = Math.floor(x / scale);
  const gz = Math.floor(z / scale);
  const tx = smooth((x - gx * scale) / scale);
  const tz = smooth((z - gz * scale) / scale);
  const a = hash2(gx, gz, seed);
  const b = hash2(gx + 1, gz, seed);
  const c = hash2(gx, gz + 1, seed);
  const d = hash2(gx + 1, gz + 1, seed);
  const top = a + (b - a) * tx;
  const bottom = c + (d - c) * tx;
  return top + (bottom - top) * tz;
}

function hash3(x: number, y: number, z: number, seed: number): number {
  const mixed = Math.imul(y ^ seed, 0x27d4eb2d);
  return hash2(x ^ mixed, z + Math.imul(y, 31), seed + mixed);
}

function valueNoise3(x: number, y: number, z: number, scale: number, seed: number): number {
  const gx = Math.floor(x / scale);
  const gy = Math.floor(y / scale);
  const gz = Math.floor(z / scale);
  const tx = smooth((x - gx * scale) / scale);
  const ty = smooth((y - gy * scale) / scale);
  const tz = smooth((z - gz * scale) / scale);
  const values = [
    hash3(gx, gy, gz, seed), hash3(gx + 1, gy, gz, seed),
    hash3(gx, gy + 1, gz, seed), hash3(gx + 1, gy + 1, gz, seed),
    hash3(gx, gy, gz + 1, seed), hash3(gx + 1, gy, gz + 1, seed),
    hash3(gx, gy + 1, gz + 1, seed), hash3(gx + 1, gy + 1, gz + 1, seed),
  ];
  const x00 = values[0] + (values[1] - values[0]) * tx;
  const x10 = values[2] + (values[3] - values[2]) * tx;
  const x01 = values[4] + (values[5] - values[4]) * tx;
  const x11 = values[6] + (values[7] - values[6]) * tx;
  const y0 = x00 + (x10 - x00) * ty;
  const y1 = x01 + (x11 - x01) * ty;
  return y0 + (y1 - y0) * tz;
}

function isDesert(x: number, z: number, seed: number): boolean {
  return valueNoise(x, z, 128, seed + 7013) > 0.67;
}

export function rareStructureAt(x: number, z: number, seed: string): boolean {
  if (!/^-?\d+$/.test(String(x)) || !/^-?\d+$/.test(String(z))) return false;
  const seedValue = hashText(seed);
  if (isDesert(x, z, seedValue) || terrainHeight(x, z, seedValue) <= SEA_LEVEL + 1) return false;
  return hash2(x, z, seedValue + 46021) < 0.02;
}

function terrainHeight(x: number, z: number, seed: number): number {
  const broad = (valueNoise(x, z, 46, seed) - 0.5) * 17;
  const hills = (valueNoise(x, z, 19, seed + 91) - 0.5) * 8;
  const detail = (valueNoise(x, z, 7, seed + 313) - 0.5) * 2.4;
  const dunes = isDesert(x, z, seed) ? (valueNoise(x, z, 28, seed + 821) - 0.5) * 5 : 0;
  return THREE.MathUtils.clamp(Math.floor(15 + broad + hills + detail + dunes), 5, WORLD_HEIGHT - 9);
}

export class VoxelWorld {
  readonly seed: string;
  readonly seedValue: number;
  private readonly scene: THREE.Scene;
  private readonly materials: THREE.MeshLambertMaterial[];
  private readonly chunks = new Map<string, Chunk>();
  private readonly edits = new Map<string, ChunkEdits>();
  private readonly renderDistance: number;

  constructor(
    scene: THREE.Scene,
    materials: THREE.MeshLambertMaterial[],
    seed: string,
    savedEdits?: Record<string, Record<string, number>>,
    renderDistance = 2,
  ) {
    this.scene = scene;
    this.materials = materials;
    this.seed = seed;
    this.seedValue = hashText(seed);
    this.renderDistance = renderDistance;
    if (savedEdits) this.restoreEdits(savedEdits);
  }

  private restoreEdits(saved: Record<string, Record<string, number>>): void {
    for (const [key, values] of Object.entries(saved)) {
      if (!/^-?\d+,-?\d+$/.test(key) || typeof values !== 'object' || values === null || Array.isArray(values)) {
        throw new Error('存档中的区块修改数据格式无效。');
      }
      const chunkEdits: ChunkEdits = {};
      for (const [position, rawId] of Object.entries(values)) {
        const [localX, y, localZ] = position.split(',').map(Number);
        if (!/^\d+,\d+,\d+$/.test(position) || !Number.isInteger(localX) || localX < 0 || localX >= CHUNK_SIZE
          || !Number.isInteger(localZ) || localZ < 0 || localZ >= CHUNK_SIZE || !Number.isInteger(y) || y < 1 || y >= WORLD_HEIGHT
          || !Number.isInteger(rawId) || rawId < 0 || rawId > 14) {
          throw new Error('存档包含无法识别的方块修改。');
        }
        chunkEdits[position] = rawId as BlockId;
      }
      this.edits.set(key, chunkEdits);
    }
  }

  loadAround(position: THREE.Vector3): void {
    const centerX = Math.floor(position.x / CHUNK_SIZE);
    const centerZ = Math.floor(position.z / CHUNK_SIZE);
    const created: string[] = [];
    for (let x = centerX - this.renderDistance; x <= centerX + this.renderDistance; x += 1) {
      for (let z = centerZ - this.renderDistance; z <= centerZ + this.renderDistance; z += 1) {
        const key = chunkKey(x, z);
        if (!this.chunks.has(key)) {
          this.createChunk(x, z);
          created.push(key);
        }
      }
    }

    const removed: string[] = [];
    for (const [key, chunk] of this.chunks) {
      if (Math.abs(chunk.x - centerX) > this.renderDistance + 1 || Math.abs(chunk.z - centerZ) > this.renderDistance + 1) {
        if (chunk.mesh) {
          this.scene.remove(chunk.mesh);
          chunk.mesh.geometry.dispose();
        }
        this.chunks.delete(key);
        removed.push(key);
      }
    }

    const rebuild = new Set<string>();
    for (const key of [...created, ...removed]) {
      const [x, z] = parsePair(key);
      rebuild.add(key);
      rebuild.add(chunkKey(x + 1, z));
      rebuild.add(chunkKey(x - 1, z));
      rebuild.add(chunkKey(x, z + 1));
      rebuild.add(chunkKey(x, z - 1));
    }
    for (const key of rebuild) {
      const chunk = this.chunks.get(key);
      if (chunk) this.rebuildChunk(chunk);
    }
  }

  private createChunk(x: number, z: number): void {
    const chunk: Chunk = { x, z, blocks: new Map(), mesh: null };
    const originX = x * CHUNK_SIZE;
    const originZ = z * CHUNK_SIZE;

    for (let localX = 0; localX < CHUNK_SIZE; localX += 1) {
      for (let localZ = 0; localZ < CHUNK_SIZE; localZ += 1) {
        const worldX = originX + localX;
        const worldZ = originZ + localZ;
        const height = terrainHeight(worldX, worldZ, this.seedValue);
        const desert = isDesert(worldX, worldZ, this.seedValue);
        const beach = height <= SEA_LEVEL + 1;
        for (let y = 0; y <= height; y += 1) {
          const caveField = valueNoise3(worldX, y * 1.4, worldZ, 11, this.seedValue + 4001) * 0.68
            + valueNoise3(worldX, y * 1.4, worldZ, 23, this.seedValue + 5381) * 0.32;
          if (y > 2 && y < height - 2 && caveField > 0.695) continue;
          let id: BlockId;
          if (y === 0) id = 3;
          else if (y === height) id = beach || desert ? 4 : 1;
          else if (y >= height - (desert ? 5 : 3)) id = beach || desert ? 4 : 2;
          else id = 3;
          if (id === 3 && y > 3) {
            const oreRoll = hash3(worldX, y, worldZ, this.seedValue + 7907);
            if (y < 27 && oreRoll < 0.022) id = 10;
            else if (y < 19 && oreRoll > 0.022 && oreRoll < 0.043) id = 11;
          }
          chunk.blocks.set(localKey(localX, y, localZ), id);
        }
        if (height < SEA_LEVEL) {
          for (let y = height + 1; y <= SEA_LEVEL; y += 1) chunk.blocks.set(localKey(localX, y, localZ), 9);
        }
        if (!beach && !desert && localX >= 2 && localX <= CHUNK_SIZE - 3 && localZ >= 2 && localZ <= CHUNK_SIZE - 3
          && hash2(worldX, worldZ, this.seedValue + 1201) < 0.0065) {
          this.addTree(chunk, localX, localZ, height, worldX, worldZ);
        }
      }
    }

    if (rareStructureAt(originX + 8, originZ + 8, this.seed)) {
      const centerX = 8;
      const centerZ = 8;
      const ground = terrainHeight(originX + centerX, originZ + centerZ, this.seedValue);
      if (ground > SEA_LEVEL + 1 && !isDesert(originX + centerX, originZ + centerZ, this.seedValue)) {
        for (let dx = -2; dx <= 2; dx += 1) {
          for (let dz = -2; dz <= 2; dz += 1) {
            if (Math.abs(dx) + Math.abs(dz) !== 3) continue;
            const lx = centerX + dx;
            const lz = centerZ + dz;
            if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) continue;
            const localGround = terrainHeight(originX + lx, originZ + lz, this.seedValue);
            chunk.blocks.set(localKey(lx, localGround + 1, lz), 7);
          }
        }
        chunk.blocks.set(localKey(centerX, ground + 1, centerZ), 12);
      }
    }

    const saved = this.edits.get(chunkKey(x, z));
    if (saved) {
      for (const [position, id] of Object.entries(saved)) {
        if (id === 0) chunk.blocks.delete(position);
        else chunk.blocks.set(position, id);
      }
    }
    this.chunks.set(chunkKey(x, z), chunk);
  }

  private addTree(chunk: Chunk, x: number, z: number, ground: number, worldX: number, worldZ: number): void {
    const trunkHeight = 3 + Math.floor(hash2(worldX, worldZ, this.seedValue + 1999) * 3);
    for (let y = 1; y <= trunkHeight; y += 1) chunk.blocks.set(localKey(x, ground + y, z), 5);
    const crownY = ground + trunkHeight;
    for (let y = crownY - 1; y <= crownY + 2; y += 1) {
      const radius = y === crownY + 2 ? 1 : 2;
      for (let dx = -radius; dx <= radius; dx += 1) {
        for (let dz = -radius; dz <= radius; dz += 1) {
          if (Math.abs(dx) === radius && Math.abs(dz) === radius && radius === 2) continue;
          if (dx === 0 && dz === 0 && y <= crownY) continue;
          chunk.blocks.set(localKey(x + dx, y, z + dz), 6);
        }
      }
    }
  }

  getBlock(x: number, y: number, z: number): BlockId {
    if (y < 0) return 3;
    if (y >= WORLD_HEIGHT) return 0;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const chunk = this.chunks.get(chunkKey(cx, cz));
    if (!chunk) return 0;
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    return chunk.blocks.get(localKey(lx, y, lz)) ?? 0;
  }

  setBlock(x: number, y: number, z: number, id: BlockId): boolean {
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z) || y < 1 || y >= WORLD_HEIGHT) return false;
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const key = chunkKey(cx, cz);
    if (!this.chunks.has(key)) this.createChunk(cx, cz);
    const chunk = this.chunks.get(key);
    if (!chunk) throw new Error(`无法创建区块 ${key}。`);
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    const position = localKey(lx, y, lz);
    if (this.getBlock(x, y, z) === id) return false;
    if (id === 0) chunk.blocks.delete(position);
    else chunk.blocks.set(position, id);

    const saved = this.edits.get(key) ?? {};
    saved[position] = id;
    this.edits.set(key, saved);

    this.rebuildChunk(chunk);
    if (lx === 0) this.rebuildAt(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.rebuildAt(cx + 1, cz);
    if (lz === 0) this.rebuildAt(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.rebuildAt(cx, cz + 1);
    return true;
  }

  private rebuildAt(x: number, z: number): void {
    const chunk = this.chunks.get(chunkKey(x, z));
    if (chunk) this.rebuildChunk(chunk);
  }

  isSolid(x: number, y: number, z: number): boolean {
    const id = this.getBlock(x, y, z);
    return id !== 0 && BLOCKS[id].solid;
  }

  collides(position: THREE.Vector3, radius: number, height: number): boolean {
    const minX = Math.floor(position.x - radius + 0.001);
    const maxX = Math.floor(position.x + radius - 0.001);
    const minY = Math.floor(position.y + 0.001);
    const maxY = Math.floor(position.y + height - 0.001);
    const minZ = Math.floor(position.z - radius + 0.001);
    const maxZ = Math.floor(position.z + radius - 0.001);
    for (let x = minX; x <= maxX; x += 1) {
      for (let y = minY; y <= maxY; y += 1) {
        for (let z = minZ; z <= maxZ; z += 1) {
          if (this.isSolid(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  biomeAt(x: number, z: number): string {
    return isDesert(x, z, this.seedValue) ? '赤岩沙丘' : '青岚草原';
  }

  topSolidY(x: number, z: number): number {
    for (let y = WORLD_HEIGHT - 1; y >= 0; y -= 1) {
      if (this.isSolid(x, y, z)) return y;
    }
    return 0;
  }

  serializeEdits(): Record<string, ChunkEdits> {
    const result: Record<string, ChunkEdits> = {};
    for (const [key, edits] of this.edits) result[key] = { ...edits };
    return result;
  }

  dispose(): void {
    for (const chunk of this.chunks.values()) {
      if (chunk.mesh) {
        this.scene.remove(chunk.mesh);
        chunk.mesh.geometry.dispose();
        chunk.mesh = null;
      }
    }
    this.chunks.clear();
  }

  private rebuildChunk(chunk: Chunk): void {
    if (chunk.mesh) {
      this.scene.remove(chunk.mesh);
      chunk.mesh.geometry.dispose();
      chunk.mesh = null;
    }

    const materialCount = this.materials.length;
    const positions: number[][] = Array.from({ length: materialCount }, () => []);
    const normals: number[][] = Array.from({ length: materialCount }, () => []);
    const uvs: number[][] = Array.from({ length: materialCount }, () => []);
    const indices: number[][] = Array.from({ length: materialCount }, () => []);

    for (const [encoded, id] of chunk.blocks) {
      const [localX, y, localZ] = encoded.split(',').map(Number);
      const worldX = chunk.x * CHUNK_SIZE + localX;
      const worldZ = chunk.z * CHUNK_SIZE + localZ;
      for (const face of FACES) {
        const [nx, ny, nz] = face.normal;
        const neighbor = this.getBlock(worldX + nx, y + ny, worldZ + nz);
        if (neighbor !== 0 && !(isTransparentBlock(neighbor) && neighbor !== id)) continue;
        const material = materialForFace(id, ny);
        const vertexStart = positions[material].length / 3;
        for (let vertex = 0; vertex < 4; vertex += 1) {
          const point = face.vertices[vertex];
          positions[material].push(worldX + point[0], y + point[1], worldZ + point[2]);
          normals[material].push(nx, ny, nz);
          uvs[material].push(FACE_UVS[vertex][0], FACE_UVS[vertex][1]);
        }
        indices[material].push(vertexStart, vertexStart + 1, vertexStart + 2, vertexStart, vertexStart + 2, vertexStart + 3);
      }
    }

    const geometry = new THREE.BufferGeometry();
    const mergedPositions: number[] = [];
    const mergedNormals: number[] = [];
    const mergedUvs: number[] = [];
    const mergedIndices: number[] = [];
    for (let material = 0; material < materialCount; material += 1) {
      const vertexOffset = mergedPositions.length / 3;
      const indexStart = mergedIndices.length;
      for (const value of positions[material]) mergedPositions.push(value);
      for (const value of normals[material]) mergedNormals.push(value);
      for (const value of uvs[material]) mergedUvs.push(value);
      for (const index of indices[material]) mergedIndices.push(index + vertexOffset);
      const indexCount = mergedIndices.length - indexStart;
      if (indexCount > 0) geometry.addGroup(indexStart, indexCount, material);
    }

    if (mergedIndices.length === 0) return;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(mergedPositions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(mergedNormals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(mergedUvs, 2));
    geometry.setIndex(mergedIndices);
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, this.materials);
    mesh.frustumCulled = true;
    chunk.mesh = mesh;
    this.scene.add(mesh);
  }
}