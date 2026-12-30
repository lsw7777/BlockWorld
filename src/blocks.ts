import * as THREE from 'three';

export type BlockId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export type MiningToolKind = 'pickaxe' | 'shovel' | 'axe' | 'sword';

export interface BlockDefinition {
  id: BlockId;
  name: string;
  color: string;
  solid: boolean;
  material: number;
  hardness: number;
  preferredTool: MiningToolKind | null;
}

export const BLOCKS: Record<BlockId, BlockDefinition> = {
  0: { id: 0, name: '空气', color: '#000000', solid: false, material: -1, hardness: 0, preferredTool: null },
  1: { id: 1, name: '青葱草方块', color: '#69ba58', solid: true, material: 0, hardness: 0.65, preferredTool: 'shovel' },
  2: { id: 2, name: '湿润泥土', color: '#946044', solid: true, material: 2, hardness: 0.55, preferredTool: 'shovel' },
  3: { id: 3, name: '灰岩', color: '#858b8a', solid: true, material: 3, hardness: 1.8, preferredTool: 'pickaxe' },
  4: { id: 4, name: '浅滩细沙', color: '#d8c28c', solid: true, material: 4, hardness: 0.4, preferredTool: 'shovel' },
  5: { id: 5, name: '暖杉木', color: '#a66b42', solid: true, material: 5, hardness: 1.5, preferredTool: 'axe' },
  6: { id: 6, name: '青叶树冠', color: '#518754', solid: true, material: 7, hardness: 0.25, preferredTool: 'sword' },
  7: { id: 7, name: '赤陶砖', color: '#bc6c52', solid: true, material: 8, hardness: 1.7, preferredTool: 'pickaxe' },
  8: { id: 8, name: '淡青玻璃', color: '#9edee0', solid: true, material: 9, hardness: 0.2, preferredTool: null },
  9: { id: 9, name: '清澈水体', color: '#559fd5', solid: false, material: 10, hardness: 0.1, preferredTool: null },
  10: { id: 10, name: '煤晶矿石', color: '#6f716e', solid: true, material: 11, hardness: 2.7, preferredTool: 'pickaxe' },
  11: { id: 11, name: '赤铜矿石', color: '#bb7959', solid: true, material: 12, hardness: 3.1, preferredTool: 'pickaxe' },
  12: { id: 12, name: '萤石灯', color: '#eacb72', solid: true, material: 13, hardness: 0.8, preferredTool: 'pickaxe' },
  13: { id: 13, name: '野外工作台', color: '#9b6946', solid: true, material: 14, hardness: 2.5, preferredTool: 'axe' },
  14: { id: 14, name: '石圈营火', color: '#c76b42', solid: true, material: 16, hardness: 0.6, preferredTool: null },
};

export const HOTBAR_BLOCKS: BlockId[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 14];

interface TextureStyle {
  key: string;
  base: string;
  shade: string;
  accent: string;
}

const TEXTURE_STYLES: TextureStyle[] = [
  { key: 'grass-top', base: '#6ebc5c', shade: '#58a64d', accent: '#91d070' },
  { key: 'grass-side', base: '#936447', shade: '#795038', accent: '#6cba58' },
  { key: 'dirt', base: '#956344', shade: '#7c5039', accent: '#ae7951' },
  { key: 'stone', base: '#858b8a', shade: '#6e7575', accent: '#a1a5a2' },
  { key: 'sand', base: '#d9c58f', shade: '#c4ae77', accent: '#ead9a9' },
  { key: 'wood-top', base: '#b67d4c', shade: '#925d39', accent: '#d19a61' },
  { key: 'wood-side', base: '#a76e42', shade: '#825233', accent: '#c18a57' },
  { key: 'leaves', base: '#568b57', shade: '#42754b', accent: '#75a85e' },
  { key: 'brick', base: '#ba6d52', shade: '#99513e', accent: '#d18a67' },
  { key: 'glass', base: '#a4dfe0', shade: '#6db9c2', accent: '#e1ffff' },
  { key: 'water', base: '#559fd5', shade: '#4388c1', accent: '#8dd0e5' },
  { key: 'coal-ore', base: '#747875', shade: '#383d3b', accent: '#252a29' },
  { key: 'copper-ore', base: '#8b7770', shade: '#b76f50', accent: '#d49a6d' },
  { key: 'lantern', base: '#dfbd68', shade: '#ac773d', accent: '#fff0ad' },
  { key: 'workbench-top', base: '#aa794e', shade: '#754b31', accent: '#d3a36a' },
  { key: 'workbench-side', base: '#8b5a38', shade: '#67412c', accent: '#b67a4c' },
  { key: 'campfire-top', base: '#c76b42', shade: '#753c2e', accent: '#ffd36e' },
  { key: 'campfire-side', base: '#71675a', shade: '#4b4d48', accent: '#d4874d' },
];

function makeTexture(style: TextureStyle, index: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器无法创建方块纹理画布。');
  context.fillStyle = style.base;
  context.fillRect(0, 0, 16, 16);

  let state = (0x9e3779b9 ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
  const random = (): number => {
    state = (Math.imul(state ^ (state >>> 16), 0x45d9f3b) + 0x27100001) >>> 0;
    return state / 0x100000000;
  };

  for (let i = 0; i < 68; i += 1) {
    const x = Math.floor(random() * 16);
    const y = Math.floor(random() * 16);
    const width = random() > 0.86 ? 2 : 1;
    const height = random() > 0.9 ? 2 : 1;
    if (style.key === 'grass-side' && y < 3) context.fillStyle = random() > 0.35 ? style.accent : '#589d4b';
    else if (style.key === 'wood-side' && x % 5 === 0) context.fillStyle = style.shade;
    else if (style.key === 'glass') context.fillStyle = random() > 0.62 ? style.accent : style.shade;
    else context.fillStyle = random() > 0.52 ? style.accent : style.shade;
    context.fillRect(x, y, width, height);
  }
  if (style.key === 'grass-side') {
    context.fillStyle = '#6fbd5c';
    context.fillRect(0, 0, 16, 2);
    context.fillStyle = '#5da94f';
    context.fillRect(0, 2, 16, 1);
  }
  if (style.key === 'wood-top') {
    context.strokeStyle = style.shade;
    context.lineWidth = 1;
    context.strokeRect(3.5, 3.5, 9, 9);
    context.strokeRect(6.5, 6.5, 3, 3);
  }
  if (style.key === 'brick') {
    context.strokeStyle = '#e0a17a';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(0, 7.5); context.lineTo(16, 7.5);
    context.moveTo(5.5, 0); context.lineTo(5.5, 7.5);
    context.moveTo(11.5, 7.5); context.lineTo(11.5, 16);
    context.stroke();
  }
  if (style.key === 'glass') {
    context.strokeStyle = '#e8ffff';
    context.lineWidth = 1;
    context.strokeRect(2.5, 2.5, 11, 11);
    context.fillStyle = '#ffffff';
    context.fillRect(4, 4, 1, 5);
  }
  if (style.key === 'water') {
    context.strokeStyle = '#b2e8ef';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(2, 5.5); context.lineTo(7, 5.5);
    context.moveTo(9, 10.5); context.lineTo(14, 10.5);
    context.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  return texture;
}

export function createBlockMaterials(): THREE.MeshLambertMaterial[] {
  return TEXTURE_STYLES.map((style, index) => {
    const transparent = style.key === 'water' || style.key === 'glass';
    return new THREE.MeshLambertMaterial({
      map: makeTexture(style, index),
      transparent,
      opacity: style.key === 'water' ? 0.76 : style.key === 'glass' ? 0.48 : 1,
      depthWrite: style.key !== 'water',
      emissive: style.key === 'lantern' ? '#e5aa3d' : style.key === 'campfire-top' ? '#d34a1f' : '#000000',
      emissiveIntensity: style.key === 'lantern' ? 0.45 : style.key === 'campfire-top' ? 0.34 : 0,
      side: THREE.DoubleSide,
    });
  });
}

export function isTransparentBlock(id: BlockId): boolean {
  return id === 8 || id === 9;
}

export function materialForFace(id: BlockId, normalY: number): number {
  if (id === 1) return normalY > 0 ? 0 : normalY < 0 ? 2 : 1;
  if (id === 5) return normalY === 0 ? 6 : 5;
  if (id === 13) return normalY > 0 ? 14 : 15;
  if (id === 14) return normalY > 0 ? 16 : 17;
  return BLOCKS[id].material;
}