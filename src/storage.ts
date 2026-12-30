import type { GameMode, ProgressSave } from './gameplay.ts';

export interface SavedPlayer {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface SavedWorld {
  version: 1 | 2;
  seed: string;
  player: SavedPlayer;
  edits: Record<string, Record<string, number>>;
  mode?: GameMode;
  progress?: ProgressSave;
}

export interface WorldSummary {
  id: string;
  name: string;
  seed: string;
  updatedAt: number;
}

interface WorldEntry extends WorldSummary {
  createdAt: number;
  save: SavedWorld;
}

interface Catalog {
  version: 1;
  worlds: WorldEntry[];
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const CATALOG_KEY = 'blockworld.worlds.v1';
const LEGACY_KEY = 'blockworld.save.v1';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSavedWorld(value: unknown): value is SavedWorld {
  if (!isObject(value) || (value.version !== 1 && value.version !== 2) || typeof value.seed !== 'string'
    || !isObject(value.player) || !isObject(value.edits)) return false;
  const player = value.player;
  if (![player.x, player.y, player.z, player.yaw, player.pitch].every(Number.isFinite)) return false;
  if (value.mode !== undefined && value.mode !== 'creative' && value.mode !== 'survival') return false;
  return value.progress === undefined || isObject(value.progress);
}

function cleanName(value: string): string {
  const name = value.trim();
  if (!name || name.length > 36) throw new Error('世界名称需为 1–36 个字符。');
  return name;
}

export class WorldStorage {
  private readonly storage: StorageLike;
  private readonly catalogKey: string;
  private readonly legacyKey: string;

  constructor(storage: StorageLike, catalogKey = CATALOG_KEY, legacyKey = LEGACY_KEY) {
    this.storage = storage;
    this.catalogKey = catalogKey;
    this.legacyKey = legacyKey;
  }

  list(): WorldSummary[] {
    return this.readCatalog().worlds
      .map(({ id, name, seed, updatedAt }) => ({ id, name, seed, updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  load(id: string): SavedWorld {
    const world = this.readCatalog().worlds.find((entry) => entry.id === id);
    if (!world) throw new Error('找不到这个世界存档。');
    return structuredClone(world.save);
  }

  create(name: string, save: SavedWorld): string {
    this.assertSave(save);
    const catalog = this.readCatalog();
    const now = Date.now();
    const id = crypto.randomUUID();
    catalog.worlds.push({ id, name: cleanName(name), seed: save.seed, createdAt: now, updatedAt: now, save: structuredClone(save) });
    this.writeCatalog(catalog);
    return id;
  }

  save(id: string, save: SavedWorld): void {
    this.assertSave(save);
    const catalog = this.readCatalog();
    const world = catalog.worlds.find((entry) => entry.id === id);
    if (!world) throw new Error('找不到这个世界存档。');
    world.save = structuredClone(save);
    world.seed = save.seed;
    world.updatedAt = Date.now();
    this.writeCatalog(catalog);
  }

  rename(id: string, name: string): void {
    const catalog = this.readCatalog();
    const world = catalog.worlds.find((entry) => entry.id === id);
    if (!world) throw new Error('找不到这个世界存档。');
    world.name = cleanName(name);
    world.updatedAt = Date.now();
    this.writeCatalog(catalog);
  }

  delete(id: string): boolean {
    const catalog = this.readCatalog();
    const remaining = catalog.worlds.filter((entry) => entry.id !== id);
    if (remaining.length === catalog.worlds.length) return false;
    catalog.worlds = remaining;
    this.writeCatalog(catalog);
    return true;
  }

  exportJSON(id: string): string {
    return JSON.stringify({ format: 'blockworld-world', version: 1, world: this.load(id) }, null, 2);
  }

  importJSON(raw: string, name?: string): string {
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch (error) {
      throw new Error('导入文件不是有效的 JSON。', { cause: error });
    }
    const candidate = isObject(data) && data.format === 'blockworld-world' && data.version === 1 ? data.world : data;
    this.assertSave(candidate);
    return this.create(name ?? `导入 · ${candidate.seed}`, candidate);
  }

  private assertSave(value: unknown): asserts value is SavedWorld {
    if (!isSavedWorld(value)) throw new Error('世界存档结构无效或版本不受支持。');
  }

  private readCatalog(): Catalog {
    const raw = this.storage.getItem(this.catalogKey);
    if (raw === null) return this.migrateLegacy();
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new Error('世界目录已损坏，原数据未被覆盖。', { cause: error });
    }
    if (!isObject(parsed) || parsed.version !== 1 || !Array.isArray(parsed.worlds)) throw new Error('世界目录版本或结构无效，原数据未被覆盖。');
    const worlds: WorldEntry[] = parsed.worlds.map((value) => {
      if (!isObject(value) || typeof value.id !== 'string' || typeof value.name !== 'string' || typeof value.seed !== 'string'
        || !Number.isFinite(value.createdAt) || !Number.isFinite(value.updatedAt)) throw new Error('世界目录中包含无效条目，原数据未被覆盖。');
      this.assertSave(value.save);
      return { id: value.id, name: value.name, seed: value.seed, createdAt: value.createdAt as number, updatedAt: value.updatedAt as number, save: value.save };
    });
    return { version: 1, worlds };
  }

  private migrateLegacy(): Catalog {
    const raw = this.storage.getItem(this.legacyKey);
    if (raw === null) return { version: 1, worlds: [] };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new Error('旧版世界存档已损坏，原数据未被覆盖。', { cause: error });
    }
    this.assertSave(parsed);
    const now = Date.now();
    const catalog: Catalog = {
      version: 1,
      worlds: [{ id: crypto.randomUUID(), name: `世界 ${parsed.seed}`, seed: parsed.seed, createdAt: now, updatedAt: now, save: structuredClone(parsed) }],
    };
    this.writeCatalog(catalog);
    return catalog;
  }

  private writeCatalog(catalog: Catalog): void {
    this.storage.setItem(this.catalogKey, JSON.stringify(catalog));
  }
}