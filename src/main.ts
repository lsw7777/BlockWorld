import * as THREE from 'three';
import { BLOCKS, createBlockMaterials, HOTBAR_BLOCKS, type BlockId } from './blocks.ts';
import { VoxelWorld } from './world.ts';
import './style.css';

const SAVE_KEY = 'blockworld.save.v1';
const SENSITIVITY_KEY = 'blockworld.mouse-sensitivity.v1';
const PLAYER_RADIUS = 0.31;
const PLAYER_HEIGHT = 1.8;
const EYE_HEIGHT = 1.62;
const REACH = 6;

type GameState = 'title' | 'loading' | 'playing' | 'paused';

interface SavedPlayer { x: number; y: number; z: number; yaw: number; pitch: number }
interface SavedWorld { version: 1; seed: string; player: SavedPlayer; edits: Record<string, Record<string, number>> }
interface TargetBlock { x: number; y: number; z: number; placeX: number; placeY: number; placeZ: number; id: BlockId }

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
const continueButton = element<HTMLButtonElement>('continue-button');
const saveNotice = element<HTMLElement>('save-notice');
const coordinateLabel = element<HTMLElement>('coordinate-label');
const worldSeedLabel = element<HTMLElement>('world-seed-label');
const clockLabel = element<HTMLElement>('clock-label');
const sensitivityInput = element<HTMLInputElement>('sensitivity-input');
const sensitivityValue = element<HTMLElement>('sensitivity-value');
const pauseSaveStatus = element<HTMLElement>('pause-save-status');

let renderer: THREE.WebGLRenderer;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let world: VoxelWorld | null = null;
let blockMaterials: THREE.MeshLambertMaterial[] = [];
let player: PlayerController | null = null;
let state: GameState = 'title';
let selectedHotbarIndex = 0;
let currentTarget: TargetBlock | null = null;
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
  private readonly camera: THREE.PerspectiveCamera;
  private readonly voxelWorld: VoxelWorld;

  constructor(camera: THREE.PerspectiveCamera, voxelWorld: VoxelWorld, saved?: SavedPlayer) {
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

  private moveAxis(axis: 'x' | 'y' | 'z', amount: number): void {
    if (amount === 0) return;
    const previous = this.position[axis];
    this.position[axis] += amount;
    if (!this.voxelWorld.collides(this.position, PLAYER_RADIUS, PLAYER_HEIGHT)) return;
    this.position[axis] = previous;
    if (axis === 'y' && amount < 0) this.grounded = true;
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

function readSavedWorld(): SavedWorld | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(SAVE_KEY);
  } catch (error) {
    showToast('无法访问本地存档，请检查浏览器存储权限。');
    console.error('读取本地存档失败。', error);
    return null;
  }
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) throw new Error('存档内容不是有效对象。');
    const candidate = data as Partial<SavedWorld>;
    if (candidate.version !== 1 || typeof candidate.seed !== 'string' || typeof candidate.player !== 'object' || candidate.player === null || typeof candidate.edits !== 'object' || candidate.edits === null) {
      throw new Error('存档版本或字段不受支持。');
    }
    const position = candidate.player as SavedPlayer;
    if (![position.x, position.y, position.z, position.yaw, position.pitch].every(Number.isFinite)) throw new Error('存档中的玩家位置无效。');
    return candidate as SavedWorld;
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知存档错误';
    saveNotice.textContent = `本地存档无法读取：${message}`;
    saveNotice.hidden = false;
    continueButton.hidden = true;
    console.error('本地存档解析失败。', error);
    return null;
  }
}

function refreshTitleSaveState(): void {
  const saved = readSavedWorld();
  if (saved) {
    continueButton.hidden = false;
    saveNotice.textContent = '创建新世界会替换当前本地自动存档。';
    saveNotice.hidden = false;
  } else if (saveNotice.textContent.startsWith('本地存档无法读取')) {
    continueButton.hidden = true;
  } else {
    continueButton.hidden = true;
    saveNotice.hidden = true;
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
    continueButton.disabled = true;
    saveNotice.textContent = '当前浏览器无法启动 3D 图形，请启用 WebGL 后重试。';
    saveNotice.hidden = false;
    return false;
  }
  scene.add(new THREE.HemisphereLight(0xd8f2f5, 0x6a5942, 1.45));
  const sunlight = new THREE.DirectionalLight(0xffedc5, 2.2);
  sunlight.position.set(-35, 55, 24);
  scene.add(sunlight);
  scene.add(selectionOutline);
  window.addEventListener('resize', resizeRenderer);
  return true;
}

function resizeRenderer(): void {
  if (!renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function buildHotbar(): void {
  hotbar.replaceChildren();
  HOTBAR_BLOCKS.forEach((id, index) => {
    const slot = document.createElement('div');
    slot.className = 'hotbar-slot';
    slot.title = `${index + 1} · ${BLOCKS[id].name}`;
    slot.innerHTML = `<span class="slot-key">${index + 1}</span><span class="block-swatch" style="--block-color:${BLOCKS[id].color}"><i></i></span><span class="slot-name">${BLOCKS[id].name}</span>`;
    hotbar.append(slot);
  });
  updateHotbarSelection();
}

function updateHotbarSelection(): void {
  hotbar.querySelectorAll<HTMLElement>('.hotbar-slot').forEach((slot, index) => slot.classList.toggle('selected', index === selectedHotbarIndex));
}

function selectHotbar(index: number): void {
  selectedHotbarIndex = (index + HOTBAR_BLOCKS.length) % HOTBAR_BLOCKS.length;
  updateHotbarSelection();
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

function startWorld(seed: string, saved?: SavedWorld): void {
  if (state === 'loading') return;
  state = 'loading';
  loadingScreen.hidden = false;
  setMenuVisibility('none');
  hud.hidden = true;
  requestPointerLock();
  window.setTimeout(() => {
    try {
      world?.dispose();
      world = new VoxelWorld(scene, blockMaterials, seed, saved?.edits);
      const spawn = saved ? new THREE.Vector3(saved.player.x, saved.player.y, saved.player.z) : new THREE.Vector3(8.5, 20, 8.5);
      world.loadAround(spawn);
      if (!saved) spawn.y = world.topSolidY(Math.floor(spawn.x), Math.floor(spawn.z)) + 1;
      player = new PlayerController(camera, world, saved?.player);
      if (world.collides(player.position, PLAYER_RADIUS, PLAYER_HEIGHT)) {
        if (saved) showToast('存档位置被方块阻挡，已将你放回安全地面。');
        player.position.y = world.topSolidY(Math.floor(player.position.x), Math.floor(player.position.z)) + 1;
        player.velocity.set(0, 0, 0);
      }
      world.loadAround(player.position);
      lastChunk = '';
      lastHudUpdate = 0;
      elapsed = 0;
      worldSeedLabel.textContent = `种子 ${seed}`;
      coordinateLabel.textContent = `X ${Math.floor(player.position.x)} · Y ${Math.floor(player.position.y)} · Z ${Math.floor(player.position.z)}`;
      buildHotbar();
      hud.hidden = false;
      crosshair.hidden = false;
      hotbar.hidden = false;
      state = 'playing';
      loadingScreen.hidden = true;
      setMenuVisibility('none');
      selectionOutline.visible = false;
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
    version: 1,
    seed: world.seed,
    player: { x: player.position.x, y: player.position.y, z: player.position.z, yaw: player.yaw, pitch: player.pitch },
    edits: world.serializeEdits(),
  };
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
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
  saveGame(false);
  world?.dispose();
  world = null;
  player = null;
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
    selectionOutline.visible = false;
    targetLabel.hidden = true;
    interactionHint.hidden = true;
    return;
  }
  raycaster.setFromCamera(centerScreen, camera);
  const meshes = scene.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
  const hit = raycaster.intersectObjects(meshes, false)[0];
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
  currentTarget = { x, y, z, placeX: x + normal.x, placeY: y + normal.y, placeZ: z + normal.z, id };
  selectionOutline.position.set(x + 0.5, y + 0.5, z + 0.5);
  selectionOutline.visible = true;
  targetLabel.textContent = BLOCKS[id].name;
  targetLabel.hidden = false;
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
  if (!world || !player || !currentTarget) return;
  if (button === 0) {
    if (currentTarget.y <= 0) { showToast('基岩不可破坏。'); return; }
    world.setBlock(currentTarget.x, currentTarget.y, currentTarget.z, 0);
    saveGame(false);
    return;
  }
  if (button !== 2) return;
  const { placeX, placeY, placeZ } = currentTarget;
  const occupied = world.getBlock(placeX, placeY, placeZ);
  if (occupied !== 0 && occupied !== 9) { showToast('这个位置已经被占用了。'); return; }
  if (placementOverlapsPlayer(placeX, placeY, placeZ)) { showToast('不能把方块放在自己身体里。'); return; }
  if (world.setBlock(placeX, placeY, placeZ, HOTBAR_BLOCKS[selectedHotbarIndex])) saveGame(false);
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
    const chunk = `${Math.floor(player.position.x / 16)},${Math.floor(player.position.z / 16)}`;
    if (chunk !== lastChunk) { lastChunk = chunk; world.loadAround(player.position); }
    updateTarget();
    updateDaylight(elapsed);
    if (now - lastHudUpdate > 180) {
      coordinateLabel.textContent = `X ${Math.floor(player.position.x)} · Y ${Math.floor(player.position.y)} · Z ${Math.floor(player.position.z)}`;
      lastHudUpdate = now;
    }
    if (Math.floor(elapsed) !== Math.floor(elapsed - delta) && Math.floor(elapsed) % 18 === 0) saveGame(false);
  } else {
    updateTarget();
    updateDaylight(elapsed);
  }
  renderer.render(scene, camera);
}

function attachEvents(): void {
  createButton.addEventListener('click', () => {
    const existing = readSavedWorld();
    if (existing && !window.confirm('创建新世界会替换当前本地自动存档，确定继续吗？')) return;
    const seed = seedInput.value.trim() || randomSeed();
    seedInput.value = seed;
    startWorld(seed);
  });
  continueButton.addEventListener('click', () => {
    const saved = readSavedWorld();
    if (saved) startWorld(saved.seed, saved);
  });
  element<HTMLButtonElement>('random-seed-button').addEventListener('click', () => { seedInput.value = randomSeed(); });
  element<HTMLButtonElement>('resume-button').addEventListener('click', resumeGame);
  element<HTMLButtonElement>('pause-button').addEventListener('click', enterPause);
  element<HTMLButtonElement>('save-button').addEventListener('click', () => saveGame(true));
  element<HTMLButtonElement>('pause-save-button').addEventListener('click', returnToTitle);
  sensitivityInput.addEventListener('input', () => {
    sensitivity = Number(sensitivityInput.value);
    sensitivityValue.textContent = `${sensitivity.toFixed(1)}×`;
    storeSensitivity(sensitivity);
  });
  sensitivityInput.value = String(sensitivity);
  sensitivityValue.textContent = `${sensitivity.toFixed(1)}×`;
  seedInput.value = randomSeed();

  canvas.addEventListener('click', () => { if (state === 'playing' && document.pointerLockElement !== canvas && pointerLockAvailable) requestPointerLock(); });
  canvas.addEventListener('mousedown', (event) => { if (state === 'playing' && document.pointerLockElement === canvas) interact(event.button); });
  canvas.addEventListener('pointerdown', (event) => {
    if (state !== 'playing' || document.pointerLockElement === canvas) return;
    fallbackPointerId = event.pointerId;
    fallbackPointerX = event.clientX;
    fallbackPointerY = event.clientY;
    fallbackPointerDistance = 0;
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
    if (fallbackPointerDistance < 8) interact(event.button);
    fallbackPointerId = null;
  });
  canvas.addEventListener('pointercancel', () => { fallbackPointerId = null; });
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
      if (state === 'playing' && document.pointerLockElement !== canvas) enterPause();
      return;
    }
    if (state !== 'playing') return;
    if (event.code === 'Space') { event.preventDefault(); if (!event.repeat) player?.jump(); }
    if (/^Digit[1-9]$/.test(event.code)) selectHotbar(Number(event.code.slice(-1)) - 1);
    keys.add(event.code);
  });
  document.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());
  window.addEventListener('wheel', (event) => {
    if (state === 'playing') selectHotbar(selectedHotbarIndex + (event.deltaY > 0 ? 1 : -1));
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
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