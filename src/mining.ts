import { BLOCKS, type BlockId, type MiningToolKind } from './blocks.ts';
import type { GameMode, ItemId } from './gameplay.ts';

export interface MiningTool {
  kind: MiningToolKind;
  material: 'wood' | 'stone';
}

export function miningTool(item: ItemId | null): MiningTool | null {
  if (!item?.startsWith('tool:')) return null;
  const match = /^tool:(wood|stone)-(pickaxe|shovel|axe|sword)$/.exec(item);
  return match ? { material: match[1] as MiningTool['material'], kind: match[2] as MiningToolKind } : null;
}

const TOOL_SPEED: Record<MiningToolKind, Record<MiningTool['material'], number>> = {
  pickaxe: { wood: 2.2, stone: 3.35 },
  shovel: { wood: 2.5, stone: 3.8 },
  axe: { wood: 2.7, stone: 3.9 },
  sword: { wood: 1.65, stone: 1.9 },
};

export function miningDuration(block: BlockId, item: ItemId | null, mode: GameMode): number {
  if (mode === 'creative') return 0.12;
  const definition = BLOCKS[block];
  const tool = miningTool(item);
  const speed = tool && tool.kind === definition.preferredTool
    ? TOOL_SPEED[tool.kind][tool.material]
    : tool?.kind === 'sword' ? 0.72 : 1;
  return Math.max(0.12, definition.hardness * 1.25 / speed);
}

export function miningSoundInterval(item: ItemId | null): number {
  const tool = miningTool(item);
  if (tool?.kind === 'sword') return 0.28;
  if (tool?.kind === 'pickaxe') return 0.34;
  if (tool?.kind === 'axe') return 0.36;
  if (tool?.kind === 'shovel') return 0.31;
  return 0.48;
}

export function miningStage(progress: number): number {
  return Math.max(0, Math.min(9, Math.floor(progress * 10)));
}
