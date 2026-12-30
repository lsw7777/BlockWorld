import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldStorage } from '../src/storage.ts';

class MemoryStorage {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void { this.values.set(key, value); }
}

const sample = {
  version: 1 as const,
  seed: 'OLD-SEED',
  player: { x: 1.5, y: 20, z: 2.5, yaw: 0, pitch: 0 },
  edits: {},
};

test('legacy single-world save migrates without removing its original copy', () => {
  const storage = new MemoryStorage();
  storage.setItem('blockworld.save.v1', JSON.stringify(sample));
  const worlds = new WorldStorage(storage);
  const [entry] = worlds.list();
  assert.equal(entry.name, '世界 OLD-SEED');
  assert.deepEqual(worlds.load(entry.id), sample);
  assert.equal(storage.getItem('blockworld.save.v1'), JSON.stringify(sample));
  assert.ok(storage.getItem('blockworld.worlds.v1'));
});

test('worlds can be saved, renamed, and deleted independently', () => {
  const worlds = new WorldStorage(new MemoryStorage());
  const first = worlds.create('森林', sample);
  const second = worlds.create('沙丘', { ...sample, seed: 'DUNES' });
  worlds.save(first, { ...sample, seed: 'FOREST-UPDATED' });
  worlds.rename(second, '新沙丘');
  assert.equal(worlds.load(first).seed, 'FOREST-UPDATED');
  assert.equal(worlds.list().length, 2);
  assert.ok(worlds.list().some((entry) => entry.name === '森林'));
  assert.ok(worlds.list().some((entry) => entry.name === '新沙丘'));
  assert.equal(worlds.delete(first), true);
  assert.equal(worlds.delete(first), false);
  assert.equal(worlds.list().length, 1);
});

test('world JSON round-trips and rejects malformed payloads', () => {
  const worlds = new WorldStorage(new MemoryStorage());
  const source = worlds.create('导出测试', sample);
  const imported = worlds.importJSON(worlds.exportJSON(source));
  assert.deepEqual(worlds.load(imported), sample);
  assert.throws(() => worlds.importJSON('{broken'), /有效的 JSON/);
  assert.throws(() => worlds.importJSON('{"version":9}'), /结构无效/);
});

test('a corrupt catalog is preserved and does not silently reset', () => {
  const storage = new MemoryStorage();
  storage.setItem('blockworld.worlds.v1', '{broken');
  const worlds = new WorldStorage(storage);
  assert.throws(() => worlds.list(), /已损坏/);
  assert.equal(storage.getItem('blockworld.worlds.v1'), '{broken');
});