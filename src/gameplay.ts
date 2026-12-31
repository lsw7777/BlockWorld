import type { BlockId } from './blocks.ts';

export type GameMode = 'creative' | 'survival';
export type ItemId = `block:${BlockId}` | 'coal' | 'copper' | 'stick' | 'plank' | 'berry' | 'berry-tart' | 'raw-meat' | 'cooked-meat' | 'tool:wood-pickaxe' | 'tool:stone-pickaxe' | 'tool:wood-axe' | 'tool:stone-axe' | 'tool:wood-shovel' | 'tool:stone-shovel' | 'tool:wood-sword' | 'tool:stone-sword';

export interface Recipe {
  id: string;
  name: string;
  ingredients: Partial<Record<ItemId, number>>;
  output: ItemId;
  amount: number;
  description: string;
  station?: 'workbench' | 'campfire';
}

export interface CraftingStations {
  workbench: boolean;
  campfire: boolean;
}

export interface ProgressSave {
  health: number;
  hunger: number;
  inventory: Partial<Record<ItemId, number>>;
  hotbar: Array<ItemId | null>;
  durability: Partial<Record<ItemId, number>>;
}

export const RECIPES: Recipe[] = [
  { id: 'planks', name: '木板 ×4', ingredients: { 'block:5': 1 }, output: 'plank', amount: 4, description: '将一块暖杉木加工成木板。' },
  { id: 'workbench', name: '野外工作台', ingredients: { plank: 4 }, output: 'block:13', amount: 1, description: '放置后靠近它即可制作进阶工具。' },
  { id: 'campfire', name: '石圈营火', ingredients: { 'block:3': 3, stick: 2 }, output: 'block:14', amount: 1, description: '放置后可在旁边烤制狩猎所得的生肉。' },
  { id: 'sticks', name: '木棍 ×4', ingredients: { 'block:5': 1 }, output: 'stick', amount: 4, description: '一段木材，制作基础工具材料。' },
  { id: 'wood-pickaxe', name: '木镐', ingredients: { 'block:5': 3, stick: 2 }, output: 'tool:wood-pickaxe', amount: 1, description: '可采集煤晶矿石，耐久 48。' },
  { id: 'stone-pickaxe', name: '石镐', ingredients: { 'block:3': 3, stick: 2 }, output: 'tool:stone-pickaxe', amount: 1, description: '可采集煤晶与赤铜矿石，耐久 112。', station: 'workbench' },
  { id: 'wood-axe', name: '木斧', ingredients: { 'block:5': 2, stick: 2 }, output: 'tool:wood-axe', amount: 1, description: '伐木工具，耐久 48。' },
  { id: 'stone-axe', name: '石斧', ingredients: { 'block:3': 3, stick: 2 }, output: 'tool:stone-axe', amount: 1, description: '耐用伐木工具，耐久 112。', station: 'workbench' },
  { id: 'wood-shovel', name: '木铲', ingredients: { 'block:5': 1, stick: 2 }, output: 'tool:wood-shovel', amount: 1, description: '挖掘泥土与沙砾更快，耐久 59。' },
  { id: 'stone-shovel', name: '石铲', ingredients: { 'block:3': 1, stick: 2 }, output: 'tool:stone-shovel', amount: 1, description: '耐用挖掘工具，耐久 131。', station: 'workbench' },
  { id: 'wood-sword', name: '木剑', ingredients: { 'block:5': 2, stick: 1 }, output: 'tool:wood-sword', amount: 1, description: '挥击轻快，清理树叶更有效，耐久 59。' },
  { id: 'stone-sword', name: '石剑', ingredients: { 'block:3': 2, stick: 1 }, output: 'tool:stone-sword', amount: 1, description: '挥击稳定，清理树叶更有效，耐久 131。', station: 'workbench' },
  { id: 'stone-bricks', name: '赤陶砖 ×4', ingredients: { 'block:3': 4 }, output: 'block:7', amount: 4, description: '将灰岩加工成耐用的建材。', station: 'workbench' },
  { id: 'lantern', name: '萤石灯', ingredients: { coal: 1, copper: 2 }, output: 'block:12', amount: 1, description: '用煤晶与赤铜制作照明方块。', station: 'workbench' },
  { id: 'roast-meat', name: '烤肉', ingredients: { 'raw-meat': 1 }, output: 'cooked-meat', amount: 1, description: '营火烤制，食用后恢复 7 点饥饿值。', station: 'campfire' },
  { id: 'berry-tart', name: '莓果馅饼', ingredients: { berry: 3 }, output: 'berry-tart', amount: 1, description: '食用后恢复 6 点饥饿值。' },
];

export function blockItem(id: BlockId): ItemId {
  return `block:${id}`;
}

export function blockIdFromItem(item: ItemId | null): BlockId | null {
  if (!item || !item.startsWith('block:')) return null;
  const id = Number(item.slice(6));
  return Number.isInteger(id) && id >= 1 && id <= 14 ? id as BlockId : null;
}

function maxStack(item: ItemId): number {
  return item.startsWith('tool:') ? 1 : 64;
}

function durabilityFor(item: ItemId): number {
  if (item === 'tool:wood-pickaxe' || item === 'tool:wood-axe') return 48;
  if (item === 'tool:stone-pickaxe' || item === 'tool:stone-axe') return 112;
  if (item === 'tool:wood-shovel' || item === 'tool:wood-sword') return 59;
  if (item === 'tool:stone-shovel' || item === 'tool:stone-sword') return 131;
  return 0;
}

function validItem(value: string): value is ItemId {
  return /^(block:(?:[1-9]|1[0-4])|coal|copper|stick|plank|berry|berry-tart|raw-meat|cooked-meat|tool:(?:wood|stone)-(?:pickaxe|axe|shovel|sword))$/.test(value);
}

export class PlayerProgress {
  readonly mode: GameMode;
  health = 20;
  hunger = 20;
  inventory: Partial<Record<ItemId, number>> = {};
  hotbar: Array<ItemId | null> = Array.from({ length: 9 }, () => null);
  durability: Partial<Record<ItemId, number>> = {};
  private hungerClock = 0;
  private recoveryClock = 0;

  constructor(mode: GameMode, saved?: ProgressSave) {
    this.mode = mode;
    if (saved) {
      this.restore(saved);
      return;
    }
    if (mode === 'creative') {
      this.hotbar = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => blockItem(id as BlockId));
    } else {
      this.inventory = { 'block:1': 16, 'block:2': 24, 'block:3': 12, 'block:4': 12, 'block:5': 8 };
      this.hotbar = ['block:1', 'block:2', 'block:3', 'block:4', 'block:5', null, null, null, null];
    }
  }

  private restore(saved: ProgressSave): void {
    if (!Number.isFinite(saved.health) || !Number.isFinite(saved.hunger) || !Array.isArray(saved.hotbar)
      || typeof saved.inventory !== 'object' || saved.inventory === null || typeof saved.durability !== 'object' || saved.durability === null) {
      throw new Error('生存状态存档格式无效。');
    }
    this.health = Math.max(0, Math.min(20, saved.health));
    this.hunger = Math.max(0, Math.min(20, saved.hunger));
    for (const [rawItem, amount] of Object.entries(saved.inventory)) {
      if (!validItem(rawItem) || !Number.isInteger(amount) || amount < 0 || amount > maxStack(rawItem as ItemId)) throw new Error('背包存档包含无效物品数量。');
      if (amount > 0) this.inventory[rawItem] = amount;
    }
    this.hotbar = Array.from({ length: 9 }, (_, index) => {
      const item = saved.hotbar[index];
      if (item === null || item === undefined) return null;
      if (!validItem(item)) throw new Error('快捷栏存档包含无法识别的物品。');
      return item;
    });
    for (const [rawItem, amount] of Object.entries(saved.durability)) {
      if (!validItem(rawItem) || !rawItem.startsWith('tool:') || !Number.isInteger(amount) || amount < 0 || amount > durabilityFor(rawItem)) throw new Error('工具耐久存档无效。');
      this.durability[rawItem] = amount;
    }
    for (const item of new Set<ItemId>([
      ...Object.keys(this.inventory) as ItemId[],
      ...this.hotbar.filter((item): item is ItemId => item !== null),
    ])) {
      if (item.startsWith('tool:') && this.durability[item] === undefined) {
        this.durability[item] = durabilityFor(item);
      }
    }
  }

  selectedItem(index: number): ItemId | null {
    return this.hotbar[(index + 9) % 9] ?? null;
  }

  count(item: ItemId): number {
    return this.inventory[item] ?? 0;
  }

  add(item: ItemId, amount = 1): number {
    if (amount <= 0 || !Number.isInteger(amount)) throw new Error('添加物品数量必须为正整数。');
    const accepted = Math.min(amount, maxStack(item) - this.count(item));
    if (accepted > 0) this.inventory[item] = this.count(item) + accepted;
    return accepted;
  }

  remove(item: ItemId, amount = 1): boolean {
    if (amount <= 0 || !Number.isInteger(amount) || this.count(item) < amount) return false;
    const remaining = this.count(item) - amount;
    if (remaining === 0) {
      delete this.inventory[item];
      this.hotbar = this.hotbar.map((slot) => slot === item ? null : slot);
    } else this.inventory[item] = remaining;
    return true;
  }

  assignHotbar(index: number, item: ItemId | null): void {
    if (index < 0 || index >= 9 || !Number.isInteger(index)) throw new Error('快捷栏位置无效。');
    if (item && this.count(item) === 0) throw new Error('背包中没有此物品。');
    this.hotbar[index] = item;
  }

  craft(recipeId: string, stations: CraftingStations = { workbench: false, campfire: false }): Recipe | null {
    const recipe = RECIPES.find((entry) => entry.id === recipeId);
    if (!recipe || !this.canCraft(recipe, stations)) return null;
    for (const [item, amount] of Object.entries(recipe.ingredients) as Array<[ItemId, number]>) this.remove(item, amount);
    this.add(recipe.output, recipe.amount);
    if (recipe.output.startsWith('tool:')) this.durability[recipe.output] = durabilityFor(recipe.output);
    if (recipe.output.startsWith('block:') || recipe.output.startsWith('tool:')) {
      const emptySlot = this.hotbar.findIndex((item) => item === null);
      this.hotbar[emptySlot >= 0 ? emptySlot : 8] = recipe.output;
    }
    return recipe;
  }

  canCraft(recipe: Recipe, stations: CraftingStations = { workbench: false, campfire: false }): boolean {
    const stationAvailable = recipe.station === 'workbench' ? stations.workbench
      : recipe.station === 'campfire' ? stations.campfire
        : true;
    return stationAvailable
      && Object.entries(recipe.ingredients).every(([rawItem, amount]) => this.count(rawItem as ItemId) >= (amount ?? 0))
      && this.count(recipe.output) + recipe.amount <= maxStack(recipe.output);
  }

  useTool(item: ItemId): boolean {
    const current = this.durability[item] ?? 0;
    if (!item.startsWith('tool:') || current <= 0) return false;
    this.durability[item] = current - 1;
    if (this.durability[item] === 0) {
      this.remove(item);
      delete this.durability[item];
      return false;
    }
    return true;
  }

  eatSelected(index: number): number {
    const item = this.selectedItem(index);
    const nutrition = item === 'berry' ? 3 : item === 'raw-meat' ? 3 : item === 'cooked-meat' ? 7 : item === 'berry-tart' ? 6 : 0;
    if (!item || nutrition === 0 || !this.remove(item, 1)) return 0;
    this.hunger = Math.min(20, this.hunger + nutrition);
    if (this.hunger > 0) this.hungerClock = 0;
    return nutrition;
  }

  damage(amount: number): boolean {
    if (this.mode === 'creative' || amount <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    return this.health === 0;
  }

  updateNeeds(delta: number, moving: boolean): boolean {
    if (this.mode === 'creative') return false;
    this.hunger = Math.max(0, this.hunger - delta * (moving ? 0.012 : 0.004));
    this.hungerClock = this.hunger <= 0 ? this.hungerClock + delta : 0;
    if (this.hunger >= 18 && this.health < 20) {
      this.recoveryClock += delta;
      if (this.recoveryClock >= 12) {
        this.health = Math.min(20, this.health + 1);
        this.hunger = Math.max(0, this.hunger - 0.75);
        this.recoveryClock = 0;
      }
    } else this.recoveryClock = 0;
    if (this.hunger <= 0 && this.hungerClock >= 9) {
      this.hungerClock = 0;
      return this.damage(1);
    }
    return false;
  }

  respawn(): void {
    this.health = 16;
    this.hunger = 12;
    this.hungerClock = 0;
    this.recoveryClock = 0;
    for (const [item, amount] of Object.entries(this.inventory) as Array<[ItemId, number]>) {
      const remaining = Math.floor(amount / 2);
      if (remaining === 0) delete this.inventory[item];
      else this.inventory[item] = remaining;
    }
    for (const item of Object.keys(this.durability) as ItemId[]) {
      if (this.count(item) === 0) delete this.durability[item];
    }
    this.hotbar = this.hotbar.map((item) => item && this.count(item) > 0 ? item : null);
  }

  toJSON(): ProgressSave {
    return {
      health: this.health,
      hunger: this.hunger,
      inventory: { ...this.inventory },
      hotbar: [...this.hotbar],
      durability: { ...this.durability },
    };
  }
}

export function itemLabel(item: ItemId): string {
  const block = /^block:(\d+)$/.exec(item);
  if (block) return `方块 ${block[1]}`;
  const names: Partial<Record<ItemId, string>> = {
    coal: '煤晶', copper: '赤铜矿', stick: '木棍', plank: '暖杉木板', berry: '野莓', 'berry-tart': '莓果馅饼', 'raw-meat': '生肉', 'cooked-meat': '烤肉',
    'tool:wood-pickaxe': '木镐', 'tool:stone-pickaxe': '石镐', 'tool:wood-axe': '木斧', 'tool:stone-axe': '石斧',
    'tool:wood-shovel': '木铲', 'tool:stone-shovel': '石铲', 'tool:wood-sword': '木剑', 'tool:stone-sword': '石剑',
  };
  return names[item] ?? item;
}

export function itemDrop(block: BlockId): { item: ItemId; amount: number } | null {
  if (block === 1 || block === 2) return { item: 'block:2', amount: 1 };
  if (block === 3) return { item: 'block:3', amount: 1 };
  if (block === 4) return { item: 'block:4', amount: 1 };
  if (block === 5) return { item: 'block:5', amount: 1 };
  if (block === 6) return { item: 'berry', amount: 1 };
  if (block === 7 || block === 8 || block === 12 || block === 13 || block === 14) return { item: blockItem(block), amount: 1 };
  if (block === 10) return { item: 'coal', amount: 1 };
  if (block === 11) return { item: 'copper', amount: 1 };
  return null;
}

export function canMineOre(block: BlockId, item: ItemId | null): boolean {
  if (block === 10) return item === 'tool:wood-pickaxe' || item === 'tool:stone-pickaxe';
  if (block === 11) return item === 'tool:stone-pickaxe';
  return true;
}