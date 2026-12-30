import assert from 'node:assert/strict';
import test from 'node:test';
import { canMineOre, PlayerProgress } from '../src/gameplay.ts';
import { miningDuration, miningStage } from '../src/mining.ts';

test('survival crafting spends ingredients and equips durable tools', () => {
  const progress = new PlayerProgress('survival');
  progress.add('block:5', 4);
  assert.equal(progress.craft('sticks')?.amount, 4);
  assert.equal(progress.count('block:5'), 11);
  assert.equal(progress.count('stick'), 4);
  assert.ok(progress.craft('wood-pickaxe'));
  assert.equal(progress.count('tool:wood-pickaxe'), 1);
  assert.equal(progress.durability['tool:wood-pickaxe'], 48);
  assert.equal(progress.selectedItem(5), 'tool:wood-pickaxe');
  assert.equal(progress.useTool('tool:wood-pickaxe'), true);
  assert.equal(progress.durability['tool:wood-pickaxe'], 47);
});

test('mining tiers gate ores and broken tools leave the hotbar', () => {
  const progress = new PlayerProgress('survival');
  assert.equal(canMineOre(10, null), false);
  assert.equal(canMineOre(10, 'tool:wood-pickaxe'), true);
  assert.equal(canMineOre(11, 'tool:wood-pickaxe'), false);
  assert.equal(canMineOre(11, 'tool:stone-pickaxe'), true);
  progress.add('tool:wood-pickaxe');
  progress.durability['tool:wood-pickaxe'] = 1;
  progress.assignHotbar(5, 'tool:wood-pickaxe');
  assert.equal(progress.useTool('tool:wood-pickaxe'), false);
  assert.equal(progress.selectedItem(5), null);
});

test('food restores hunger while creative mode ignores needs', () => {
  const survival = new PlayerProgress('survival');
  survival.hunger = 8;
  survival.add('berry');
  survival.assignHotbar(5, 'berry');
  assert.equal(survival.eatSelected(5), 3);
  assert.equal(survival.hunger, 11);
  const creative = new PlayerProgress('creative');
  const health = creative.health;
  assert.equal(creative.updateNeeds(120, true), false);
  assert.equal(creative.damage(12), false);
  assert.equal(creative.health, health);
});
test('respawn restores needs, drops half the stacks, and clears emptied hotbar slots', () => {
  const progress = new PlayerProgress('survival');
  progress.add('berry');
  progress.assignHotbar(5, 'berry');
  progress.remove('block:1', 16);
  assert.equal(progress.selectedItem(0), null);
  progress.health = 0;
  progress.hunger = 0;
  progress.respawn();
  assert.equal(progress.health, 16);
  assert.equal(progress.hunger, 12);
  assert.equal(progress.count('block:2'), 12);
  assert.equal(progress.count('berry'), 0);
  assert.equal(progress.selectedItem(5), null);
});

test('stone axe recipe creates a durable chopping tool', () => {
  const progress = new PlayerProgress('survival');
  progress.add('stick', 2);
  assert.equal(progress.craft('stone-axe')?.output, 'tool:stone-axe');
  assert.equal(progress.durability['tool:stone-axe'], 112);
});


test('mining duration reflects block hardness, matching tools, and creative mode', () => {
  const handOnStone = miningDuration(3, null, 'survival');
  const woodPickOnStone = miningDuration(3, 'tool:wood-pickaxe', 'survival');
  const stonePickOnStone = miningDuration(3, 'tool:stone-pickaxe', 'survival');
  const stoneShovelOnStone = miningDuration(3, 'tool:stone-shovel', 'survival');
  assert.ok(handOnStone > woodPickOnStone);
  assert.ok(woodPickOnStone > stonePickOnStone);
  assert.equal(stoneShovelOnStone, handOnStone);
  assert.ok(miningDuration(4, 'tool:stone-shovel', 'survival') < miningDuration(4, null, 'survival'));
  assert.ok(miningDuration(5, 'tool:stone-axe', 'survival') < miningDuration(5, null, 'survival'));
  assert.ok(miningDuration(3, 'tool:stone-sword', 'survival') > handOnStone);
  assert.equal(miningDuration(3, null, 'creative'), 0.12);
});

test('mining stages advance in ten visible steps and clamp at both ends', () => {
  assert.equal(miningStage(-1), 0);
  assert.equal(miningStage(0.49), 4);
  assert.equal(miningStage(1), 9);
  assert.equal(miningStage(2), 9);
});


test('new shovel and sword recipes retain their durability through save restoration', () => {
  const progress = new PlayerProgress('survival');
  progress.add('stick', 8);
  progress.add('block:5', 6);
  progress.add('block:3', 6);
  assert.equal(progress.craft('wood-shovel')?.output, 'tool:wood-shovel');
  assert.equal(progress.craft('wood-sword')?.output, 'tool:wood-sword');
  assert.equal(progress.craft('stone-shovel')?.output, 'tool:stone-shovel');
  assert.equal(progress.craft('stone-sword')?.output, 'tool:stone-sword');
  const restored = new PlayerProgress('survival', progress.toJSON());
  assert.equal(restored.durability['tool:wood-shovel'], 59);
  assert.equal(restored.durability['tool:wood-sword'], 59);
  assert.equal(restored.durability['tool:stone-shovel'], 131);
  assert.equal(restored.durability['tool:stone-sword'], 131);
});
