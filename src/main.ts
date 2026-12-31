import * as THREE from 'three';
import { BLOCKS, createBlockMaterials, type BlockId } from './blocks.ts';
import { blockIdFromItem, canMineOre, itemDrop, itemLabel, PlayerProgress, RECIPES, type ItemId } from './gameplay.ts';
import { WorldStorage, type SavedWorld } from './storage.ts';
import { Wildlife, type CreatureState, type CreatureTarget } from './creatures.ts';
import { MiningFeedback, type MiningTargetView } from './mining-feedback.ts';
import { miningDuration, miningSoundInterval } from './mining.ts';
import { MiningSounds, readSoundVolume, storeSoundVolume } from './sound.ts';
import { VoxelWorld } from './world.ts';
import './style.css';

const SENSITIVITY_KEY = 'blockworld.mouse-sensitivity.v1';
const PLAYER_RADIUS = 0.31;
const PLAYER_HEIGHT = 1.8;
const EYE_HEIGHT = 1.62;
const REACH = 6;

type GameState = 'title' | 'loading' | 'playing' | 'paused' | 'inventory';

interface TargetBlock extends MiningTargetView { placeX: number; placeY: number; placeZ: number; id: BlockId }

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少必要的界面元素：${id}`);
  return node as T;
}

const canvas = element<HTMLCanvasElement>('world-canvas');
const titleScreen = element<HTMLElement>('title-screen');
const pauseScreen = element<HTMLElement>('pause-screen');
const loadingScreen = element<HTMLElement>('loading-screen');
const hud = element<HTMLElement>('game-hud');
const crosshair = element<HTMLElement>('crosshair');
const targetLabel = element<HTMLElement>('target-label');
const interactionHint = element<HTMLElement>('interaction-hint');
const hotbar = element<HTMLElement>('hotbar');
const toast = element<HTMLElement>('toast');
const seedInput = element<HTMLInputElement>('seed-input');
const createButton = element<HTMLButtonElement>('create-world-button');
const worldList = element<HTMLElement>('world-list');
const worldCount = element<HTMLElement>('world-count');
const importWorldInput = element<HTMLInputElement>('import-world-input');
const restoreWorldsInput = element<HTMLInputElement>('restore-worlds-input');
const saveNotice = element<HTMLElement>('save-notice');
const coordinateLabel = element<HTMLElement>('coordinate-label');
const worldSeedLabel = element<HTMLElement>('world-seed-label');
const clockLabel = element<HTMLElement>('clock-label');
const sensitivityInput = element<HTMLInputElement>('sensitivity-input');
const sensitivityValue = element<HTMLElement>('sensitivity-value');
const pauseSaveStatus = element<HTMLElement>('pause-save-status');
const inventoryScreen = element<HTMLElement>('inventory-screen');
const inventoryItems = element<HTMLElement>('inventory-items');
const recipeList = element<HTMLElement>('recipe-list');
const survivalStatus = element<HTMLElement>('survival-status');
const modeLabel = element<HTMLElement>('mode-label');
const miningProgressBar = element<HTMLElement>('mining-progress');
const miningProgressFill = element<HTMLElement>('mining-progress-fill');
const miningProgressValue = element<HTMLElement>('mining-progress-value');
const soundVolumeInput = element<HTMLInputElement>('sound-volume-input');
const soundVolumeValue = element<HTMLOutputElement>('sound-volume-value');

let renderer: THREE.WebGLRenderer;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let world: VoxelWorld | null = null;
let blockMaterials: THREE.MeshLambertMaterial[] = [];
let player: PlayerController | null = null;
let progress: PlayerProgress | null = null;
let worldStorage: WorldStorage | null = null;
let wildlife: Wildlife | null = null;
let miningFeedback: MiningFeedback | null = null;
const miningSounds = new MiningSounds();
let miningHeld = false;
let miningKey = '';
let miningElapsed = 0;
let miningLastSound = 0;
let miningBlockedKey = '';
let miningMessageKey = '';
let currentWorldId: string | null = null;
let state: GameState = 'title';
let selectedHotbarIndex = 0;
let currentTarget: TargetBlock | null = null;
let currentCreatureTarget: CreatureTarget | null = null;
let toastTimer = 0;
let lastChunk = '';
let lastHudUpdate = 0;
let lastFrameTime = 0;
let fallbackPointerId: number | null = null;
let fallbackPointerX = 0;
let fallbackPointerY = 0;
let fallbackPointerDistance = 0;
let pointerLockAvailable = true;
let elapsed = 0;
let sensitivity = readSensitivity();
const keys = new Set<string>();
const raycaster = new THREE.Raycaster();
raycaster.far = REACH;
const centerScreen = new THREE.Vector2(0, 0);
const selectionOutline = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.012, 1.012, 1.012)),
  new THREE.LineBasicMaterial({ color: 0xf2f1d8, transparent: true, opacity: 0.92 }),
);
selectionOutline.visible = false;

class PlayerController {
  readonly position: THREE.Vector3;
  readonly velocity = new THREE.Vector3();
  yaw: number;
  pitch: number;
  grounded = false;
  private pendingFallDamage = 0;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly voxelWorld: VoxelWorld;

  constructor(camera: THREE.PerspectiveCamera, voxelWorld: VoxelWorld, saved?: SavedWorld['player']) {
    this.camera = camera;
    this.voxelWorld = voxelWorld;
    this.position = new THREE.Vector3(saved?.x ?? 8.5, saved?.y ?? 20, saved?.z ?? 8.5);
    this.yaw = saved?.yaw ?? 0;
    this.pitch = saved?.pitch ?? -0.08;
    this.syncCamera();
  }

  update(delta: number): void {
    const forwardInput = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
    const strafeInput = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const direction = forward.multiplyScalar(forwardInput).add(right.multiplyScalar(strafeInput));
    if (direction.lengthSq() > 1) direction.normalize();
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 7 : 4.8;
    const response = Math.min(1, (this.grounded ? 24 : 9) * delta);
    this.velocity.x += (direction.x * speed - this.velocity.x) * response;
    this.velocity.z += (direction.z * speed - this.velocity.z) * response;
    this.velocity.y = Math.max(-28, this.velocity.y - 24 * delta);
    this.grounded = false;
    this.moveAxis('x', this.velocity.x * delta);
    this.moveAxis('z', this.velocity.z * delta);
    this.moveAxis('y', this.velocity.y * delta);
    this.syncCamera();
  }

  jump(): void {
    if (!this.grounded) return;
    this.velocity.y = 8.5;
    this.grounded = false;
  }

  look(deltaX: number, deltaY: number): void {
    this.yaw -= deltaX * 0.0022 * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - deltaY * 0.0022 * sensitivity, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
    this.syncCamera();
  }

  consumeFallDamage(): number {
    const damage = this.pendingFallDamage;
    this.pendingFallDamage = 0;
    return damage;
  }

  private moveAxis(axis: 'x' | 'y' | 'z', amount: number): void {
    if (amount === 0) return;
    const previous = this.position[axis];
    this.position[axis] += amount;
    if (!this.voxelWorld.collides(this.position, PLAYER_RADIUS, PLAYER_HEIGHT)) return;
    this.position[axis] = previous;
    if (axis === 'y' && amount < 0) {
      this.grounded = true;
      if (this.velocity.y < -13) this.pendingFallDamage = Math.max(this.pendingFallDamage, Math.floor((-this.velocity.y - 13) / 3));
    }
    this.velocity[axis] = 0;
  }

  private syncCamera(): void {
    this.camera.position.set(this.position.x, this.position.y + EYE_HEIGHT, this.position.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }
}

function readSensitivity(): number {
  try {
    const value = Number(localStorage.getItem(SENSITIVITY_KEY));
    return Number.isFinite(value) && value >= 0.4 && value <= 2.4 ? value : 1;
  } catch (error) {
    console.error('读取鼠标灵敏度失败。', error);
    return 1;
  }
}

function storeSensitivity(value: number): void {
  try {
    localStorage.setItem(SENSITIVITY_KEY, String(value));
  } catch (error) {
    showToast('灵敏度已调整，但浏览器不允许保存设置。');
    console.error('保存鼠标灵敏度失败。', error);
  }
}

function randomSeed(): string {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0].toString(36).toUpperCase();
}

function getWorldStorage(): WorldStorage {
  if (!worldStorage) worldStorage = new WorldStorage(window.localStorage);
  return worldStorage;
}

function refreshTitleSaveState(): void {
  try {
    const worlds = getWorldStorage().list();
    worldList.replaceChildren();
    worldCount.textContent = `${worlds.length} 个存档`;
    saveNotice.hidden = true;
    if (worlds.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-world-list';
      empty.textContent = '还没有存档。创建第一个世界开始探索。';
      worldList.append(empty);
      return;
    }
    for (const world of worlds) {
      const card = document.createElement('article');
      card.className = 'world-entry';
      const open = document.createElement('button');
      open.className = 'world-open';
      open.type = 'button';
      open.dataset.worldAction = 'load';
      open.dataset.worldId = world.id;
      const name = document.createElement('b');
      name.textContent = world.name;
      const detail = document.createElement('small');
      detail.textContent = `种子 ${world.seed} · ${new Date(world.updatedAt).toLocaleDateString('zh-CN')}`;
      open.append(name, detail);
      const actions = document.createElement('div');
      actions.className = 'world-actions';
      for (const [action, label] of [['rename', '改名'], ['export', '导出'], ['delete', '删除']] as const) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.worldAction = action;
        button.dataset.worldId = world.id;
        button.textContent = label;
        button.setAttribute('aria-label', `${label} ${world.name}`);
        actions.append(button);
      }
      card.append(open, actions);
      worldList.append(card);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知存档错误';
    saveNotice.textContent = `读取世界存档失败：${message}`;
    saveNotice.hidden = false;
    worldList.replaceChildren();
    console.error('读取世界存档列表失败。', error);
  }
}

function showToast(message: string): void {
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 2400);
}

function setMenuVisibility(menu: 'title' | 'pause' | 'none'): void {
  titleScreen.hidden = menu !== 'title';
  pauseScreen.hidden = menu !== 'pause';
}

function initializeGraphics(): boolean {
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#a9d2d7');
  scene.fog = new THREE.Fog('#a9d2d7', 58, 112);
  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 180);
  camera.position.set(8.5, 20, 8.5);
  scene.add(camera);
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    blockMaterials = createBlockMaterials();
  } catch (error) {
    console.error('初始化 3D 渲染器失败。', error);
    createButton.disabled = true;
    saveNotice.textContent = '当前浏览器无法启动 3D 图形，请启用 WebGL 后重试。';
    saveNotice.hidden = false;
    return false;
  }
  scene.add(new THREE.HemisphereLight(0xd8f2f5, 0x6a5942, 1.45));
  const sunlight = new THREE.DirectionalLight(0xffedc5, 2.2);
  sunlight.position.set(-35, 55, 24);
  scene.add(sunlight);
  scene.add(selectionOutline);
  miningFeedback = new MiningFeedback(scene, camera);
  window.addEventListener('resize', resizeRenderer);
  return true;
}

function resizeRenderer(): void {
  if (!renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function itemName(item: ItemId | null): string {
  if (!item) return '空槽';
  const block = blockIdFromItem(item);
  return block ? BLOCKS[block].name : itemLabel(item);
}

function itemColor(item: ItemId | null): string {
  const block = blockIdFromItem(item);
  if (block) return BLOCKS[block].color;
  if (item?.includes('pickaxe')) return '#c7c9bd';
  if (item?.includes('axe') || item?.includes('shovel') || item?.includes('sword')) return '#b88762';
  if (item === 'berry' || item === 'berry-tart' || item === 'raw-meat') return '#d77667';
  if (item === 'cooked-meat') return '#9b5535';
  if (item === 'plank') return '#aa794e';
  return '#c7d495';
}

function buildHotbar(): void {
  hotbar.replaceChildren();
  for (let index = 0; index < 9; index++) {
    const item = progress?.selectedItem(index) ?? null;
    const count = item && progress?.mode === 'survival' ? progress.count(item) : 0;
    const slot = document.createElement('div');
    slot.className = 'hotbar-slot';
    slot.title = `${index + 1} · ${itemName(item)}${count ? ` ×${count}` : ''}`;
    slot.innerHTML = `<span class="slot-key">${index + 1}</span><span class="block-swatch${item && !blockIdFromItem(item) ? ' item-swatch' : ''}" style="--block-color:${itemColor(item)}"><i></i></span><span class="slot-name">${itemName(item)}</span>${count ? `<span class="slot-count">${count}</span>` : ''}`;
    hotbar.append(slot);
  }
  updateHotbarSelection();
  miningFeedback?.setSelectedItem(progress?.selectedItem(selectedHotbarIndex) ?? null);
}

function updateHotbarSelection(): void {
  hotbar.querySelectorAll<HTMLElement>('.hotbar-slot').forEach((slot, index) => slot.classList.toggle('selected', index === selectedHotbarIndex));
  element<HTMLElement>('selected-slot-label').textContent = String(selectedHotbarIndex + 1);
}

function selectHotbar(index: number): void {
  selectedHotbarIndex = (index + 9) % 9;
  updateHotbarSelection();
  miningFeedback?.setSelectedItem(progress?.selectedItem(selectedHotbarIndex) ?? null);
}

function requestPointerLock(): void {
  if (!pointerLockAvailable) return;
  try {
    const result = canvas.requestPointerLock();
    if (result instanceof Promise) void result.catch((error: unknown) => {
      console.error('请求鼠标锁定失败。', error);
      pointerLockAvailable = false;
      showToast('鼠标锁定不可用：按住鼠标拖动视角，点击方块进行操作。');
    });
  } catch (error) {
    console.error('请求鼠标锁定失败。', error);
    pointerLockAvailable = false;
    showToast('鼠标锁定不可用：按住鼠标拖动视角，点击方块进行操作。');
  }
}

function updateSurvivalHud(): void {
  if (!progress) return;
  survivalStatus.hidden = progress.mode !== 'survival';
  element<HTMLElement>('health-fill').style.width = `${progress.health / 20 * 100}%`;
  element<HTMLElement>('hunger-fill').style.width = `${progress.hunger / 20 * 100}%`;
  element<HTMLElement>('health-value').textContent = String(progress.health);
  element<HTMLElement>('hunger-value').textContent = String(Math.ceil(progress.hunger));
}

function hasNearbyStation(station: 'workbench' | 'campfire'): boolean {
  if (!world || !player) return false;
  const stationBlock: BlockId = station === 'workbench' ? 13 : 14;
  const centerX = Math.floor(player.position.x);
  const centerY = Math.floor(player.position.y);
  const centerZ = Math.floor(player.position.z);
  for (let x = centerX - 2; x <= centerX + 2; x += 1) {
    for (let y = centerY - 2; y <= centerY + 2; y += 1) {
      for (let z = centerZ - 2; z <= centerZ + 2; z += 1) {
        if (world.getBlock(x, y, z) !== stationBlock) continue;
        const dx = x + 0.5 - player.position.x;
        const dy = y + 0.5 - player.position.y;
        const dz = z + 0.5 - player.position.z;
        if (dx * dx + dy * dy + dz * dz <= 10.5) return true;
      }
    }
  }
  return false;
}

function renderInventory(): void {
  if (!progress) return;
  const currentProgress = progress;
  const stations = { workbench: hasNearbyStation('workbench'), campfire: hasNearbyStation('campfire') };
  const entries = Object.entries(currentProgress.inventory) as Array<[ItemId, number]>;
  inventoryItems.innerHTML = entries.length
    ? entries.map(([item, count]) => `<button class="inventory-item" type="button" data-item="${item}"><span class="inventory-item-swatch" style="--block-color:${itemColor(item)}"></span><span>${itemName(item)}</span><b>×${count}</b></button>`).join('')
    : '<p class="empty-inventory">背包还是空的，去采集一些材料吧。</p>';
  recipeList.innerHTML = RECIPES.map((recipe) => {
    const ingredients = Object.entries(recipe.ingredients).map(([item, count]) => `${itemName(item as ItemId)} ×${count}`).join('　');
    const canCraft = currentProgress.mode === 'survival' && currentProgress.canCraft(recipe, stations);
    return `<button class="recipe-card" type="button" data-recipe="${recipe.id}" ${canCraft ? '' : 'disabled'}><span class="recipe-title">${recipe.name}</span><span class="recipe-description">${recipe.description}</span><span class="recipe-ingredients">${ingredients}</span><span class="recipe-output">获得 ${recipe.amount} × ${itemName(recipe.output)}</span></button>`;
  }).join('');
  const stationNote = `${stations.workbench ? '工作台已就绪。' : '石制工具与进阶配方需要工作台。'}${stations.campfire ? '营火已就绪。' : '烤肉配方需要靠近营火。'}`;
  element<HTMLElement>('inventory-mode-note').textContent = currentProgress.mode === 'survival'
    ? `${stationNote} 点击物品可放入当前快捷栏位置；按 E 或 Esc 返回世界。`
    : '创造模式可自由使用方块；背包与合成仅在生存模式中启用。按 E 或 Esc 返回世界。';
  updateHotbarSelection();
}

function openInventory(): void {
  if (state !== 'playing') return;
  stopMining();
  state = 'inventory';
  currentTarget = null;
  selectionOutline.visible = false;
  inventoryScreen.hidden = false;
  renderInventory();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function closeInventory(): void {
  if (state !== 'inventory') return;
  state = 'playing';
  inventoryScreen.hidden = true;
  requestPointerLock();
}

function startWorld(seed: string, saved?: SavedWorld, worldId?: string): void {
  if (state === 'loading') return;
  currentWorldId = worldId ?? null;
  state = 'loading';
  loadingScreen.hidden = false;
  setMenuVisibility('none');
  hud.hidden = true;
  requestPointerLock();
  window.setTimeout(() => {
    try {
      wildlife?.dispose();
      wildlife = null;
      world?.dispose();
      world = new VoxelWorld(scene, blockMaterials, seed, saved?.edits);
      const spawn = saved ? new THREE.Vector3(saved.player.x, saved.player.y, saved.player.z) : new THREE.Vector3(8.5, 20, 8.5);
      world.loadAround(spawn);
      if (!saved) spawn.y = world.topSolidY(Math.floor(spawn.x), Math.floor(spawn.z)) + 1;
      player = new PlayerController(camera, world, saved?.player);
      const selectedMode = document.querySelector<HTMLInputElement>('input[name="game-mode"]:checked')?.value;
      progress = new PlayerProgress(saved?.mode ?? (selectedMode === 'survival' ? 'survival' : 'creative'), saved?.progress);
      if (world.collides(player.position, PLAYER_RADIUS, PLAYER_HEIGHT)) {
        if (saved) showToast('存档位置被方块阻挡，已将你放回安全地面。');
        player.position.y = world.topSolidY(Math.floor(player.position.x), Math.floor(player.position.z)) + 1;
        player.velocity.set(0, 0, 0);
      }
      world.loadAround(player.position);
      wildlife = new Wildlife(scene, world, saved?.creatures as Record<string, CreatureState> | undefined);
      stopMining();
      lastChunk = '';
      lastHudUpdate = 0;
      elapsed = 0;
      worldSeedLabel.textContent = `种子 ${seed}`;
      modeLabel.textContent = progress.mode === 'survival' ? '生存模式' : '创造模式';
      updateSurvivalHud();
      coordinateLabel.textContent = `X ${Math.floor(player.position.x)} · Y ${Math.floor(player.position.y)} · Z ${Math.floor(player.position.z)}`;
      buildHotbar();
      hud.hidden = false;
      crosshair.hidden = false;
      hotbar.hidden = false;
      state = 'playing';
      loadingScreen.hidden = true;
      setMenuVisibility('none');
      selectionOutline.visible = false;
      saveGame(false);
      if (saved) showToast('世界已恢复，祝你探索愉快。');
    } catch (error) {
      state = 'title';
      loadingScreen.hidden = true;
      setMenuVisibility('title');
      const message = error instanceof Error ? error.message : '未知错误';
      showToast(`世界载入失败：${message}`);
      console.error('世界载入失败。', error);
    }
  }, 30);
}

function saveGame(notify = false): boolean {
  if (!world || !player) return false;
  const data: SavedWorld = {
    version: 2,
    seed: world.seed,
    mode: progress?.mode ?? 'creative',
    progress: progress?.toJSON(),
    player: { x: player.position.x, y: player.position.y, z: player.position.z, yaw: player.yaw, pitch: player.pitch },
    edits: world.serializeEdits(),
    creatures: wildlife?.serializeStates() ?? {},
  };
  try {
    const storage = getWorldStorage();
    if (currentWorldId) storage.save(currentWorldId, data);
    else currentWorldId = storage.create(`世界 ${world.seed}`, data);
    pauseSaveStatus.textContent = `已保存 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
    if (notify) showToast('世界已保存到此设备。');
    return true;
  } catch (error) {
    console.error('保存世界失败。', error);
    showToast('保存失败：浏览器存储空间不足或不可用。');
    pauseSaveStatus.textContent = '保存失败，请检查浏览器存储';
    return false;
  }
}

function enterPause(): void {
  if (state !== 'playing') return;
  stopMining();
  state = 'paused';
  selectionOutline.visible = false;
  currentTarget = null;
  pauseScreen.hidden = false;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  saveGame(false);
}

function resumeGame(): void {
  if (state !== 'paused') return;
  state = 'playing';
  pauseScreen.hidden = true;
  requestPointerLock();
}

function returnToTitle(): void {
  stopMining();
  saveGame(false);
  wildlife?.dispose();
  wildlife = null;
  world?.dispose();
  world = null;
  player = null;
  progress = null;
  inventoryScreen.hidden = true;
  state = 'title';
  selectionOutline.visible = false;
  hud.hidden = true;
  crosshair.hidden = true;
  targetLabel.hidden = true;
  interactionHint.hidden = true;
  hotbar.hidden = true;
  pauseScreen.hidden = true;
  titleScreen.hidden = false;
  refreshTitleSaveState();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function updateTarget(): void {
  if (state !== 'playing' || !player) {
    currentTarget = null;
    currentCreatureTarget = null;
    selectionOutline.visible = false;
    targetLabel.hidden = true;
    interactionHint.hidden = true;
    return;
  }
  raycaster.setFromCamera(centerScreen, camera);
  const meshes = scene.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh && !child.userData.ignoreTarget);
  const hit = raycaster.intersectObjects(meshes, false)[0];
  const creatureHit = wildlife?.target(raycaster) ?? null;
  if (creatureHit && (!hit || creatureHit.distance < hit.distance)) {
    currentTarget = null;
    currentCreatureTarget = creatureHit;
    selectionOutline.visible = false;
    targetLabel.textContent = creatureHit.name;
    targetLabel.hidden = false;
    interactionHint.innerHTML = '<span>左键 <b>攻击</b></span><span>G <b>喂养野莓</b></span>';
    interactionHint.hidden = false;
    return;
  }
  currentCreatureTarget = null;
  if (!hit || !hit.face) {
    currentTarget = null;
    selectionOutline.visible = false;
    targetLabel.hidden = true;
    interactionHint.hidden = true;
    return;
  }
  const normal = hit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld)).round();
  const blockPoint = hit.point.clone().addScaledVector(normal, -0.01);
  const x = Math.floor(blockPoint.x);
  const y = Math.floor(blockPoint.y);
  const z = Math.floor(blockPoint.z);
  const id = world?.getBlock(x, y, z) ?? 0;
  if (id === 0) {
    currentTarget = null;
    selectionOutline.visible = false;
    targetLabel.hidden = true;
    interactionHint.hidden = true;
    return;
  }
  currentTarget = { x, y, z, placeX: x + normal.x, placeY: y + normal.y, placeZ: z + normal.z, id, normalX: normal.x, normalY: normal.y, normalZ: normal.z };
  selectionOutline.position.set(x + 0.5, y + 0.5, z + 0.5);
  selectionOutline.visible = true;
  targetLabel.textContent = BLOCKS[id].name;
  targetLabel.hidden = false;
  interactionHint.innerHTML = '<span>按住左键 <b>挖掘</b></span><span>右键 <b>放置</b></span>';
  interactionHint.hidden = false;
}

function placementOverlapsPlayer(x: number, y: number, z: number): boolean {
  if (!player) return true;
  const { position } = player;
  return position.x + PLAYER_RADIUS > x && position.x - PLAYER_RADIUS < x + 1
    && position.y + PLAYER_HEIGHT > y && position.y < y + 1
    && position.z + PLAYER_RADIUS > z && position.z - PLAYER_RADIUS < z + 1;
}

function interact(button: number): void {
  if (!world || !player || !progress || !currentTarget) return;
  if (button === 0) { primaryAction(); return; }
  if (button !== 2) return;
  const { placeX, placeY, placeZ } = currentTarget;
  const occupied = world.getBlock(placeX, placeY, placeZ);
  if (occupied !== 0 && occupied !== 9) { showToast('这个位置已经被占用了。'); return; }
  if (placementOverlapsPlayer(placeX, placeY, placeZ)) { showToast('不能把方块放在自己身体里。'); return; }
  const item = progress.selectedItem(selectedHotbarIndex);
  const block = blockIdFromItem(item);
  if (block === null) { showToast('当前快捷栏位置没有可放置的方块。'); return; }
  if (progress.mode === 'survival' && (!item || progress.count(item) < 1)) { showToast('背包中没有这个方块。'); return; }
  if (world.setBlock(placeX, placeY, placeZ, block)) {
    if (progress.mode === 'survival' && item) progress.remove(item, 1);
    buildHotbar();
    saveGame(false);
  }
}

function primaryAction(): void {
  if (currentCreatureTarget) { attackCreature(currentCreatureTarget); return; }
  startMining();
}

function attackCreature(target: CreatureTarget): void {
  if (!progress || !wildlife || target.distance > 4.2) return;
  const item = progress.selectedItem(selectedHotbarIndex);
  const damage = item?.includes('sword') ? item.includes('stone') ? 4 : 3 : item?.includes('axe') ? 2 : 1;
  if (progress.mode === 'survival' && target.health <= damage && progress.count('raw-meat') >= 64) {
    showToast('生肉堆叠已满，先腾出背包空间。');
    return;
  }
  const result = wildlife.hurt(target.id, damage);
  if (!result) return;
  if (progress.mode === 'survival' && item?.startsWith('tool:') && !progress.useTool(item)) showToast(`${itemName(item)}已损坏。`);
  if (result.killed && progress.mode === 'survival') {
    const received = progress.add('raw-meat', result.meat);
    showToast(`${result.name}离开了草原，你获得 ${received} 块生肉。`);
  } else if (!result.killed) showToast(`${result.name}受到了 ${damage} 点伤害。`);
  buildHotbar();
  updateSurvivalHud();
  saveGame(false);
}

function startMining(): void {
  if (state !== 'playing' || !world || !player || !progress || !currentTarget) return;
  if (currentTarget.y <= 0) { showToast('基岩不可破坏。'); return; }
  miningHeld = true;
  miningKey = '';
  miningElapsed = 0;
  miningLastSound = 0;
  miningMessageKey = '';
  miningSounds.unlock();
  miningSounds.play(currentTarget.id, progress.selectedItem(selectedHotbarIndex));
}

function stopMining(): void {
  miningHeld = false;
  miningKey = '';
  miningElapsed = 0;
  miningLastSound = 0;
  miningBlockedKey = '';
  miningMessageKey = '';
  miningProgressBar.hidden = true;
  miningProgressFill.style.width = '0%';
  miningProgressValue.textContent = '0%';
  miningProgressBar.setAttribute('aria-valuenow', '0');
  miningFeedback?.hideCracks();
  miningFeedback?.setMining(false);
}

function advanceMining(delta: number): void {
  if (!miningHeld || state !== 'playing' || !world || !player || !progress || !currentTarget) {
    if (miningHeld && !currentTarget) clearMiningAttempt();
    miningFeedback?.setMining(false);
    return;
  }
  const target = currentTarget;
  const selected = progress.selectedItem(selectedHotbarIndex);
  const key = `${target.x},${target.y},${target.z}:${target.id}:${selected ?? 'hand'}`;
  if (key !== miningKey) {
    miningKey = key;
    miningElapsed = 0;
    miningLastSound = 0;
    miningBlockedKey = '';
    miningMessageKey = '';
  }
  if (target.y <= 0) {
    if (miningMessageKey !== key) showToast('基岩不可破坏。');
    miningMessageKey = key;
    clearMiningAttempt(false);
    return;
  }
  if (progress.mode === 'survival' && !canMineOre(target.id, selected)) {
    if (miningBlockedKey !== key) showToast(target.id === 11 ? '赤铜矿需要石镐采集。' : '煤晶矿需要木镐或更好的工具。');
    miningBlockedKey = key;
    clearMiningAttempt(false);
    return;
  }
  const drop = itemDrop(target.id);
  if (progress.mode === 'survival' && drop && progress.count(drop.item) + drop.amount > 64) {
    if (miningMessageKey !== key) showToast(`${itemName(drop.item)}已达到堆叠上限。`);
    miningMessageKey = key;
    clearMiningAttempt(false);
    return;
  }
  miningElapsed += delta;
  const duration = miningDuration(target.id, selected, progress.mode);
  const ratio = Math.min(1, miningElapsed / duration);
  miningProgressBar.hidden = false;
  miningProgressFill.style.width = `${ratio * 100}%`;
  miningProgressValue.textContent = `${Math.floor(ratio * 100)}%`;
  miningProgressBar.setAttribute('aria-valuenow', String(Math.floor(ratio * 100)));
  miningFeedback?.showCracks(target, Math.min(9, Math.floor(ratio * 10)));
  miningFeedback?.setMining(true, miningElapsed / duration);
  if (miningElapsed - miningLastSound >= miningSoundInterval(selected)) {
    miningSounds.play(target.id, selected);
    miningLastSound = miningElapsed;
  }
  if (ratio < 1) return;

  const mined = { ...target };
  if (!world.setBlock(mined.x, mined.y, mined.z, 0)) { clearMiningAttempt(); return; }
  miningSounds.play(mined.id, selected, true);
  miningFeedback?.burst(mined, mined.id);
  if (progress.mode === 'survival' && drop) progress.add(drop.item, drop.amount);
  if (progress.mode === 'survival' && selected?.startsWith('tool:') && !progress.useTool(selected)) showToast(`${itemName(selected)}已损坏。`);
  miningKey = '';
  miningElapsed = 0;
  miningLastSound = 0;
  miningProgressBar.hidden = true;
  miningProgressFill.style.width = '0%';
  miningProgressValue.textContent = '0%';
  miningProgressBar.setAttribute('aria-valuenow', '0');
  miningFeedback?.hideCracks();
  buildHotbar();
  updateSurvivalHud();
  saveGame(false);
}

function clearMiningAttempt(resetKey = true): void {
  miningElapsed = 0;
  miningLastSound = 0;
  if (resetKey) miningKey = '';
  miningProgressBar.hidden = true;
  miningProgressFill.style.width = '0%';
  miningProgressValue.textContent = '0%';
  miningProgressBar.setAttribute('aria-valuenow', '0');
  miningFeedback?.hideCracks();
  miningFeedback?.setMining(false);
}

function updateDaylight(time: number): void {
  const day = (time / 230 + 0.22) % 1;
  const sunHeight = Math.sin(day * Math.PI * 2);
  const blend = THREE.MathUtils.clamp(sunHeight * 1.35 + 0.24, 0.08, 1);
  const sky = new THREE.Color('#17283a').lerp(new THREE.Color('#a9d2d7'), blend);
  scene.background = sky;
  if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(sky);
  const sunlight = scene.children.find((child): child is THREE.DirectionalLight => child instanceof THREE.DirectionalLight);
  if (sunlight) {
    sunlight.position.set(Math.cos(day * Math.PI * 2) * 55, sunHeight * 64, 24);
    sunlight.intensity = 0.18 + blend * 2.15;
  }
  const hour = Math.floor(day * 24);
  const minute = Math.floor((day * 24 - hour) * 60);
  clockLabel.textContent = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function animate(now: number): void {
  requestAnimationFrame(animate);
  const delta = lastFrameTime === 0 ? 0 : Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
  lastFrameTime = now;
  if (state === 'playing' && player && world) {
    elapsed += delta;
    player.update(delta);
    const fallDamage = player.consumeFallDamage();
    const diedFromFall = progress?.damage(fallDamage) ?? false;
    const diedFromHunger = progress?.updateNeeds(delta, Math.hypot(player.velocity.x, player.velocity.z) > 0.4) ?? false;
    if (fallDamage > 0 && progress?.mode === 'survival' && !diedFromFall) showToast(`坠落受伤：-${fallDamage} 生命。`);
    if ((diedFromFall || diedFromHunger) && progress && world) {
      stopMining();
      progress.respawn();
      player.position.set(8.5, world.topSolidY(8, 8) + 1, 8.5);
      player.velocity.set(0, 0, 0);
      player.grounded = false;
      world.loadAround(player.position);
      buildHotbar();
      showToast('你倒下了，已返回出生点并失去一半物资。');
      saveGame(false);
    }
    const chunk = `${Math.floor(player.position.x / 16)},${Math.floor(player.position.z / 16)}`;
    if (chunk !== lastChunk) { lastChunk = chunk; world.loadAround(player.position); }
    wildlife?.update(player.position, delta, elapsed, progress?.selectedItem(selectedHotbarIndex) === 'berry');
    updateTarget();
    advanceMining(delta);
    updateDaylight(elapsed);
    if (now - lastHudUpdate > 180) {
      coordinateLabel.textContent = `X ${Math.floor(player.position.x)} · Y ${Math.floor(player.position.y)} · Z ${Math.floor(player.position.z)}`;
      updateSurvivalHud();
      lastHudUpdate = now;
    }
    if (Math.floor(elapsed) !== Math.floor(elapsed - delta) && Math.floor(elapsed) % 18 === 0) saveGame(false);
  } else {
    updateTarget();
    advanceMining(delta);
    updateDaylight(elapsed);
  }
  renderer.render(scene, camera);
}

function attachEvents(): void {
  createButton.addEventListener('click', () => {
    const seed = seedInput.value.trim() || randomSeed();
    seedInput.value = seed;
    startWorld(seed);
  });
  worldList.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-world-action]');
    const id = button?.dataset.worldId;
    const action = button?.dataset.worldAction;
    if (!id || !action) return;
    try {
      const storage = getWorldStorage();
      if (action === 'load') {
        const saved = storage.load(id);
        startWorld(saved.seed, saved, id);
      } else if (action === 'rename') {
        const existing = storage.list().find((entry) => entry.id === id);
        const name = window.prompt('输入新的世界名称（最多 36 个字符）', existing?.name ?? '');
        if (name !== null) { storage.rename(id, name); refreshTitleSaveState(); }
      } else if (action === 'delete') {
        const existing = storage.list().find((entry) => entry.id === id);
        if (window.confirm(`确定删除“${existing?.name ?? '这个世界'}”吗？此操作无法撤销。`)) {
          storage.delete(id);
          if (currentWorldId === id) currentWorldId = null;
          refreshTitleSaveState();
        }
      } else if (action === 'export') {
        const file = new Blob([storage.exportJSON(id)], { type: 'application/json' });
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${storage.list().find((entry) => entry.id === id)?.name ?? 'BlockWorld'}.json`;
        link.click();
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知存档错误';
      showToast(`世界管理失败：${message}`);
      console.error('世界管理操作失败。', error);
    }
  });
  element<HTMLButtonElement>('import-world-button').addEventListener('click', () => importWorldInput.click());
  importWorldInput.addEventListener('change', async () => {
    const file = importWorldInput.files?.[0];
    if (!file) return;
    try {
      getWorldStorage().importJSON(await file.text());
      refreshTitleSaveState();
      showToast('世界存档已导入。');
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知存档错误';
      showToast(`导入失败：${message}`);
      console.error('导入世界存档失败。', error);
    } finally {
      importWorldInput.value = '';
    }
  });
  element<HTMLButtonElement>('backup-worlds-button').addEventListener('click', () => {
    try {
      const file = new Blob([getWorldStorage().exportCatalogJSON()], { type: 'application/json' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = `BlockWorld-世界备份-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      showToast('全部世界目录已导出为备份文件。');
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知存档错误';
      showToast(`备份失败：${message}`);
    }
  });
  element<HTMLButtonElement>('restore-worlds-button').addEventListener('click', () => restoreWorldsInput.click());
  restoreWorldsInput.addEventListener('change', async () => {
    const file = restoreWorldsInput.files?.[0];
    if (!file) return;
    try {
      if (!window.confirm('恢复备份会替换此设备上的全部世界目录。是否继续？')) return;
      const count = getWorldStorage().importCatalogJSON(await file.text());
      currentWorldId = null;
      refreshTitleSaveState();
      showToast(`已恢复 ${count} 个世界存档。`);
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知存档错误';
      showToast(`恢复失败：${message}`);
      console.error('恢复世界目录备份失败。', error);
    } finally {
      restoreWorldsInput.value = '';
    }
  });
  element<HTMLButtonElement>('random-seed-button').addEventListener('click', () => { seedInput.value = randomSeed(); });
  element<HTMLButtonElement>('resume-button').addEventListener('click', resumeGame);
  element<HTMLButtonElement>('pause-button').addEventListener('click', enterPause);
  element<HTMLButtonElement>('save-button').addEventListener('click', () => saveGame(true));
  element<HTMLButtonElement>('close-inventory-button').addEventListener('click', closeInventory);
  inventoryItems.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-item]');
    const item = button?.dataset.item;
    if (!progress || !item) return;
    progress.assignHotbar(selectedHotbarIndex, item as ItemId);
    buildHotbar();
    renderInventory();
    showToast(`${itemName(item as ItemId)}已放入快捷栏 ${selectedHotbarIndex + 1}。`);
  });
  recipeList.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-recipe]');
    const recipeId = button?.dataset.recipe;
    const recipe = RECIPES.find((entry) => entry.id === recipeId);
    const stations = { workbench: hasNearbyStation('workbench'), campfire: hasNearbyStation('campfire') };
    const crafted = recipeId ? progress?.craft(recipeId, stations) : null;
    if (!crafted) {
      const missingStation = recipe?.station === 'workbench' && !stations.workbench
        ? '这项配方需要靠近已放置的工作台。'
        : recipe?.station === 'campfire' && !stations.campfire
          ? '这项配方需要靠近已放置的营火。'
          : '材料不足或背包空间不足，无法合成。';
      showToast(missingStation);
      return;
    }
    buildHotbar();
    renderInventory();
    updateSurvivalHud();
    showToast(`合成完成：${crafted.name}`);
  });
  element<HTMLButtonElement>('pause-save-button').addEventListener('click', returnToTitle);
  sensitivityInput.addEventListener('input', () => {
    sensitivity = Number(sensitivityInput.value);
    sensitivityValue.textContent = `${sensitivity.toFixed(1)}×`;
    storeSensitivity(sensitivity);
  });
  soundVolumeInput.addEventListener('input', () => {
    const volume = Number(soundVolumeInput.value);
    miningSounds.setVolume(volume);
    soundVolumeValue.textContent = `${Math.round(volume * 100)}%`;
    storeSoundVolume(volume);
  });
  sensitivityInput.value = String(sensitivity);
  sensitivityValue.textContent = `${sensitivity.toFixed(1)}×`;
  soundVolumeInput.value = String(readSoundVolume());
  soundVolumeValue.textContent = `${Math.round(readSoundVolume() * 100)}%`;
  seedInput.value = randomSeed();

  canvas.addEventListener('click', () => { if (state === 'playing' && document.pointerLockElement !== canvas && pointerLockAvailable) requestPointerLock(); });
  canvas.addEventListener('mousedown', (event) => {
    if (state !== 'playing' || document.pointerLockElement !== canvas) return;
    if (event.button === 0) primaryAction();
    else interact(event.button);
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (state !== 'playing' || document.pointerLockElement === canvas) return;
    fallbackPointerId = event.pointerId;
    fallbackPointerX = event.clientX;
    fallbackPointerY = event.clientY;
    fallbackPointerDistance = 0;
    if (event.button === 0) primaryAction();
    if (event.isTrusted) canvas.setPointerCapture(event.pointerId);
  });
  document.addEventListener('pointermove', (event) => {
    if (document.pointerLockElement === canvas) { player?.look(event.movementX, event.movementY); return; }
    if (fallbackPointerId !== event.pointerId || state !== 'playing') return;
    const dx = event.clientX - fallbackPointerX;
    const dy = event.clientY - fallbackPointerY;
    fallbackPointerDistance += Math.abs(dx) + Math.abs(dy);
    fallbackPointerX = event.clientX;
    fallbackPointerY = event.clientY;
    player?.look(dx, dy);
  });
  canvas.addEventListener('pointerup', (event) => {
    if (fallbackPointerId !== event.pointerId) return;
    if (event.button === 0) stopMining();
    else if (fallbackPointerDistance < 8) interact(event.button);
    fallbackPointerId = null;
  });
  canvas.addEventListener('pointercancel', () => { fallbackPointerId = null; stopMining(); });
  document.addEventListener('mouseup', (event) => { if (event.button === 0 && document.pointerLockElement === canvas) stopMining(); });
  document.addEventListener('contextmenu', (event) => event.preventDefault());
  // Pointer-lock motion is handled with the fallback pointer-drag listener above.
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) {
      if (state === 'paused') { state = 'playing'; pauseScreen.hidden = true; }
      return;
    }
    if (state === 'playing') enterPause();
  });
  document.addEventListener('pointerlockerror', () => {
    if (state === 'playing') {
      pointerLockAvailable = false;
      showToast('鼠标锁定不可用：按住鼠标拖动视角，点击方块进行操作。');
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.code === 'Escape') {
      if (state === 'inventory') closeInventory();
      else if (state === 'playing' && document.pointerLockElement !== canvas) enterPause();
      return;
    }
    if (state === 'inventory' && event.code === 'KeyE') { closeInventory(); return; }
    if (state !== 'playing') return;
    if (event.code === 'KeyE') { event.preventDefault(); openInventory(); return; }
    if (event.code === 'KeyF') {
      if (!progress || progress.hunger >= 20) { showToast('当前不需要进食。'); return; }
      const restored = progress.eatSelected(selectedHotbarIndex);
      if (restored > 0) {
        buildHotbar();
        updateSurvivalHud();
        showToast(`恢复 ${restored} 点饱食度。`);
      } else showToast('当前手持物品不能食用。');
      return;
    }
    if (event.code === 'KeyG') {
      if (progress?.mode !== 'survival' || progress.selectedItem(selectedHotbarIndex) !== 'berry' || progress.count('berry') < 1) {
        showToast('手持野莓才能喂养野生动物。');
        return;
      }
      const animalName = player ? wildlife?.feedNearest(player.position) : null;
      if (!animalName) { showToast('附近没有愿意接近的动物。'); return; }
      progress.remove('berry', 1);
      buildHotbar();
      updateSurvivalHud();
      saveGame(false);
      showToast(`${animalName}开始跟随你，远离后也会努力追上。`);
      return;
    }
    if (event.code === 'Space') { event.preventDefault(); if (!event.repeat) player?.jump(); }
    if (/^Digit[1-9]$/.test(event.code)) selectHotbar(Number(event.code.slice(-1)) - 1);
    keys.add(event.code);
  });
  document.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => { keys.clear(); stopMining(); });
  window.addEventListener('wheel', (event) => {
    if (state === 'playing') selectHotbar(selectedHotbarIndex + (event.deltaY > 0 ? 1 : -1));
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'inventory') {
      inventoryScreen.hidden = true;
      state = 'paused';
      pauseScreen.hidden = false;
      saveGame(false);
    }
    if (document.hidden && state === 'playing') {
      saveGame(false);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      else enterPause();
    }
  });
  window.addEventListener('beforeunload', () => { saveGame(false); });
}

if (initializeGraphics()) {
  attachEvents();
  refreshTitleSaveState();
  requestAnimationFrame(animate);
}
