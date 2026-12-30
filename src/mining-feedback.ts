import * as THREE from 'three';
import { BLOCKS, type BlockId } from './blocks.ts';
import { blockIdFromItem, type ItemId } from './gameplay.ts';

export interface MiningTargetView {
  x: number;
  y: number;
  z: number;
  normalX: number;
  normalY: number;
  normalZ: number;
}

interface DebrisParticle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
}

export class MiningFeedback {
  private readonly effectRoot = new THREE.Group();
  private readonly toolRig = new THREE.Group();
  private readonly crackCanvas = document.createElement('canvas');
  private readonly crackContext: CanvasRenderingContext2D;
  private readonly crackTexture: THREE.CanvasTexture;
  private readonly crackMesh: THREE.Mesh;
  private readonly particleGeometry = new THREE.BoxGeometry(0.085, 0.085, 0.085);
  private readonly particles: DebrisParticle[] = [];
  private readonly toolParts: THREE.Mesh[] = [];
  private selectedItem: ItemId | null | undefined;
  private crackKey = '';
  private crackStage = -1;
  private toolKind = '';

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.effectRoot.name = 'mining-feedback';
    scene.add(this.effectRoot);
    this.toolRig.position.set(0.48, -0.43, -0.7);
    this.toolRig.visible = false;
    camera.add(this.toolRig);
    this.crackCanvas.width = 64;
    this.crackCanvas.height = 64;
    const context = this.crackCanvas.getContext('2d');
    if (!context) throw new Error('浏览器无法创建挖掘裂纹画布。');
    this.crackContext = context;
    this.crackTexture = new THREE.CanvasTexture(this.crackCanvas);
    this.crackTexture.colorSpace = THREE.SRGBColorSpace;
    this.crackTexture.magFilter = THREE.NearestFilter;
    this.crackTexture.minFilter = THREE.NearestFilter;
    this.crackTexture.generateMipmaps = false;
    const crackMaterial = new THREE.MeshBasicMaterial({
      map: this.crackTexture,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.crackMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), crackMaterial);
    this.crackMesh.visible = false;
    this.crackMesh.renderOrder = 2;
    this.crackMesh.userData.ignoreTarget = true;
    this.effectRoot.add(this.crackMesh);
  }

  setVisible(visible: boolean): void {
    this.toolRig.visible = visible;
  }

  setSelectedItem(item: ItemId | null): void {
    if (item === this.selectedItem) return;
    this.selectedItem = item;
    this.clearToolParts();
    this.toolRig.visible = true;
    this.toolKind = item?.split('-').at(-1) ?? '';
    this.addPart([0.03, -0.2, 0.1], [0.2, 0.23, 0.42], '#bd8968', [-0.14, 0.16, -0.08]);
    this.addPart([0.03, -0.06, -0.11], [0.2, 0.16, 0.2], '#d6a17d');
    if (!item) return;
    const block = blockIdFromItem(item);
    if (block !== null) {
      this.addPart([0.02, 0.05, -0.3], [0.28, 0.28, 0.28], BLOCKS[block].color);
      return;
    }
    if (item === 'tool:wood-pickaxe' || item === 'tool:stone-pickaxe') {
      const stone = item.includes('stone');
      this.addPart([0.02, 0.03, -0.25], [0.065, 0.065, 0.52], '#9b6946', [0.12, 0.12, -0.1]);
      this.addPart([0.02, 0.25, -0.39], [0.43, 0.09, 0.1], stone ? '#aeb8b3' : '#aa7049', [0.12, 0.12, -0.1]);
      this.addPart([-0.16, 0.2, -0.39], [0.13, 0.07, 0.12], stone ? '#c1c9c4' : '#bd885b', [0.12, 0.12, -0.1]);
    } else if (item === 'tool:wood-axe' || item === 'tool:stone-axe') {
      const stone = item.includes('stone');
      this.addPart([0.02, 0.04, -0.26], [0.065, 0.065, 0.54], '#9b6946', [0.08, 0.1, -0.12]);
      this.addPart([0.17, 0.18, -0.43], [0.2, 0.28, 0.1], stone ? '#aeb8b3' : '#aa7049', [0.08, 0.1, -0.12]);
    } else if (item === 'tool:wood-shovel' || item === 'tool:stone-shovel') {
      const stone = item.includes('stone');
      this.addPart([0.02, 0.03, -0.25], [0.065, 0.065, 0.56], '#9b6946', [0.08, 0.08, -0.06]);
      this.addPart([0.02, 0.2, -0.48], [0.25, 0.11, 0.18], stone ? '#aeb8b3' : '#aa7049', [0.08, 0.08, -0.06]);
    } else if (item === 'tool:wood-sword' || item === 'tool:stone-sword') {
      const stone = item.includes('stone');
      this.addPart([0.02, 0.04, -0.2], [0.075, 0.075, 0.3], '#895a3e');
      this.addPart([0.02, 0.16, -0.46], [0.1, 0.1, 0.48], stone ? '#b7c1bc' : '#bd8758', [0.08, 0.08, -0.08]);
      this.addPart([0.02, -0.04, -0.23], [0.3, 0.07, 0.08], '#895a3e', [0.08, 0.08, -0.08]);
    } else if (item === 'stick') {
      this.addPart([0.02, 0.05, -0.3], [0.055, 0.055, 0.58], '#aa754d', [0.04, 0.08, -0.08]);
    } else if (item === 'berry' || item === 'berry-tart') {
      const geometry = new THREE.SphereGeometry(item === 'berry' ? 0.1 : 0.13, 8, 6);
      this.addMesh(geometry, '#b94f58', [0.02, 0.12, -0.28]);
    } else if (item === 'coal' || item === 'copper') {
      this.addPart([0.02, 0.1, -0.28], [0.19, 0.15, 0.18], item === 'coal' ? '#373e3b' : '#bd7955', [0.16, 0.2, 0.12]);
    }
  }

  setMining(mining: boolean, phase = 0): void {
    const swing = mining ? Math.max(0, Math.sin(phase * Math.PI * 2)) : 0;
    this.toolRig.position.y = -0.43 - swing * 0.075;
    this.toolRig.rotation.x = mining ? -0.12 + swing * 0.5 : 0;
    this.toolRig.rotation.z = mining ? Math.sin(phase * Math.PI * 2) * (this.toolKind === 'sword' ? 0.2 : 0.065) : 0;
    this.toolRig.rotation.y = mining && this.toolKind === 'pickaxe' ? swing * 0.13 : 0;
  }

  showCracks(target: MiningTargetView, stage: number): void {
    const key = `${target.x},${target.y},${target.z}:${target.normalX},${target.normalY},${target.normalZ}`;
    if (key !== this.crackKey) {
      this.crackKey = key;
      this.crackStage = -1;
      const normal = new THREE.Vector3(target.normalX, target.normalY, target.normalZ);
      this.crackMesh.position.set(target.x + 0.5 + normal.x * 0.506, target.y + 0.5 + normal.y * 0.506, target.z + 0.5 + normal.z * 0.506);
      this.crackMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      this.crackMesh.visible = true;
    }
    if (stage === this.crackStage) return;
    this.crackStage = stage;
    const ctx = this.crackContext;
    ctx.clearRect(0, 0, 64, 64);
    const lines: number[][] = [
      [32, 31, 26, 23, 28, 15, 20, 7], [33, 31, 41, 25, 38, 15, 47, 8],
      [31, 33, 22, 38, 17, 32, 8, 45], [34, 34, 43, 40, 50, 36, 57, 48],
      [31, 31, 34, 26, 31, 20, 36, 15], [33, 32, 27, 38, 32, 44, 27, 52],
      [32, 34, 38, 38, 36, 46, 42, 54], [30, 32, 24, 29, 19, 25, 13, 27],
      [35, 32, 39, 28, 45, 28, 50, 22], [28, 38, 22, 43, 20, 51, 13, 56],
    ];
    lines.slice(0, stage + 1).forEach((points) => {
      ctx.beginPath();
      ctx.moveTo(points[0]!, points[1]!);
      for (let index = 2; index < points.length; index += 2) ctx.lineTo(points[index]!, points[index + 1]!);
      ctx.strokeStyle = 'rgba(24, 27, 27, .88)';
      ctx.lineWidth = 3.2;
      ctx.lineJoin = 'bevel';
      ctx.stroke();
      ctx.strokeStyle = 'rgba(235, 239, 226, .42)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    this.crackTexture.needsUpdate = true;
  }

  hideCracks(): void {
    this.crackMesh.visible = false;
    this.crackKey = '';
    this.crackStage = -1;
  }

  burst(target: MiningTargetView, block: BlockId): void {
    const material = new THREE.MeshLambertMaterial({ color: BLOCKS[block].color });
    for (let index = 0; index < 9; index += 1) {
      const mesh = new THREE.Mesh(this.particleGeometry, material);
      mesh.position.set(target.x + 0.2 + Math.random() * 0.6, target.y + 0.2 + Math.random() * 0.6, target.z + 0.2 + Math.random() * 0.6);
      mesh.scale.setScalar(0.45 + Math.random() * 0.9);
      mesh.userData.ignoreTarget = true;
      this.effectRoot.add(mesh);
      this.particles.push({
        mesh,
        velocity: new THREE.Vector3((Math.random() - 0.5) * 3, 0.9 + Math.random() * 2.2, (Math.random() - 0.5) * 3),
        life: 0.42 + Math.random() * 0.18,
      });
    }
  }

  update(delta: number): void {
    for (let index = this.particles.length - 1; index >= 0; index -= 1) {
      const particle = this.particles[index]!;
      particle.life -= delta;
      if (particle.life <= 0) {
        this.effectRoot.remove(particle.mesh);
        this.particles.splice(index, 1);
        if (!this.particles.some((entry) => entry.mesh.material === particle.mesh.material)) {
          const materials = Array.isArray(particle.mesh.material) ? particle.mesh.material : [particle.mesh.material];
          materials.forEach((material) => material.dispose());
        }
        continue;
      }
      particle.velocity.y -= 7.5 * delta;
      particle.mesh.position.addScaledVector(particle.velocity, delta);
      particle.mesh.rotation.x += delta * 7;
      particle.mesh.rotation.y += delta * 5;
      particle.mesh.scale.multiplyScalar(Math.max(0.01, 1 - delta * 1.8));
    }
  }

  private addPart(position: [number, number, number], size: [number, number, number], color: string, rotation?: [number, number, number]): void {
    const geometry = new THREE.BoxGeometry(...size);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, flatShading: true }));
    mesh.position.set(...position);
    if (rotation) mesh.rotation.set(...rotation);
    this.addMeshObject(mesh);
  }

  private addMesh(geometry: THREE.BufferGeometry, color: string, position: [number, number, number]): void {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, flatShading: true }));
    mesh.position.set(...position);
    this.addMeshObject(mesh);
  }

  private addMeshObject(mesh: THREE.Mesh): void {
    this.toolRig.add(mesh);
    this.toolParts.push(mesh);
  }

  private clearToolParts(): void {
    for (const mesh of this.toolParts) {
      this.toolRig.remove(mesh);
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => material.dispose());
    }
    this.toolParts.length = 0;
  }
}
