import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CoinAudioEngine } from './coinAudio';
import {
  COIN_COLLIDER_HALF_HEIGHT,
  COIN_RADIUS,
  COIN_VISUAL_THICKNESS,
  CoinPhysicsWorld,
  DEFAULT_HOLD_HEIGHT,
  DISH_FLAT_RADIUS,
  DISH_INNER_PROFILE,
  DISH_LIP_HEIGHT,
  DISH_LIP_RADIUS,
  initRapier,
  type CoinTransform,
  type ThrowImpulse,
  type TossOutcome,
} from './coinPhysics';
import { createCoinFaceTextures, createMinimalTrayTextures } from './proceduralTextures';

export interface CoinSceneCallbacks {
  onReady: () => void;
  onOutcome: (outcome: TossOutcome) => void;
}

/**
 * 构造外圆内方、带正反面独立 UV 的三维铜钱几何体。
 * 旋转后局部 +Y 为字面（obverse），-Y 为背面（reverse），与物理法线严格一致。
 */
function createSquareHoleCoinGeometry(): THREE.BufferGeometry {
  const outerShape = new THREE.Shape();
  outerShape.absarc(0, 0, COIN_RADIUS, 0, Math.PI * 2, false);

  const holeHalf = COIN_RADIUS * 0.27;
  const holePath = new THREE.Path();
  holePath.moveTo(-holeHalf, -holeHalf);
  holePath.lineTo(holeHalf, -holeHalf);
  holePath.lineTo(holeHalf, holeHalf);
  holePath.lineTo(-holeHalf, holeHalf);
  holePath.closePath();
  outerShape.holes.push(holePath);

  const bevelThickness = 0.013;
  const extrudeDepth = COIN_VISUAL_THICKNESS - bevelThickness * 2;
  const raw = new THREE.ExtrudeGeometry(outerShape, {
    depth: extrudeDepth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize: 0.013,
    bevelSegments: 3,
    curveSegments: 64,
  });

  raw.translate(0, 0, -extrudeDepth / 2);

  const nonIndexed = raw.index ? raw.toNonIndexed() : raw;
  nonIndexed.computeVertexNormals();

  const pos = nonIndexed.getAttribute('position');
  const norm = nonIndexed.getAttribute('normal');
  const uv = nonIndexed.getAttribute('uv');
  const triCount = pos.count / 3;

  const frontIndices: number[] = [];
  const backIndices: number[] = [];
  const sideIndices: number[] = [];

  for (let t = 0; t < triCount; t += 1) {
    const i0 = t * 3;
    const nz = (norm.getZ(i0) + norm.getZ(i0 + 1) + norm.getZ(i0 + 2)) / 3;
    if (nz > 0.85) {
      frontIndices.push(i0, i0 + 1, i0 + 2);
      for (let k = 0; k < 3; k += 1) {
        const vi = i0 + k;
        const u = pos.getX(vi) / (COIN_RADIUS * 2) + 0.5;
        const v = pos.getY(vi) / (COIN_RADIUS * 2) + 0.5;
        uv.setXY(vi, u, v);
      }
    } else if (nz < -0.85) {
      backIndices.push(i0, i0 + 1, i0 + 2);
      for (let k = 0; k < 3; k += 1) {
        const vi = i0 + k;
        const u = 1 - (pos.getX(vi) / (COIN_RADIUS * 2) + 0.5);
        const v = pos.getY(vi) / (COIN_RADIUS * 2) + 0.5;
        uv.setXY(vi, u, v);
      }
    } else {
      sideIndices.push(i0, i0 + 1, i0 + 2);
    }
  }

  const ordered = [...frontIndices, ...backIndices, ...sideIndices];
  nonIndexed.setIndex(ordered);
  nonIndexed.clearGroups();
  nonIndexed.addGroup(0, frontIndices.length, 0);
  nonIndexed.addGroup(frontIndices.length, backIndices.length, 1);
  nonIndexed.addGroup(frontIndices.length + backIndices.length, sideIndices.length, 2);

  nonIndexed.rotateX(-Math.PI / 2);
  uv.needsUpdate = true;

  if (raw !== nonIndexed) {
    raw.dispose();
  }
  return nonIndexed;
}

export class CoinDishScene {
  private container: HTMLElement;
  private callbacks: CoinSceneCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private coinMeshes: [THREE.Mesh, THREE.Mesh, THREE.Mesh];
  private physics: CoinPhysicsWorld | null = null;
  private audio = new CoinAudioEngine();
  private rafId = 0;
  private lastFrameTime = 0;
  private accumulator = 0;
  private resizeObserver: ResizeObserver;
  private lastWidth = 0;
  private lastHeight = 0;
  private disposed = false;
  private raycaster = new THREE.Raycaster();
  private holdPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -DEFAULT_HOLD_HEIGHT);
  private rayHit = new THREE.Vector3();
  private ndc = new THREE.Vector2();

  private disposableResources: Array<{ dispose: () => void }> = [];

  constructor(container: HTMLElement, callbacks: CoinSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#f5f4f0');

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.lastWidth = width;
    this.lastHeight = height;
    this.camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 45);
    this.camera.position.set(0, 11.4, 5.6);
    this.camera.lookAt(0, 0.15, 0.1);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    container.appendChild(this.renderer.domElement);

    // 工作室环境贴图：让铜钱金属倒角和字面产生真实光泽反射
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = envTarget.texture;
    this.scene.environmentIntensity = 0.85;
    roomEnv.dispose();
    pmrem.dispose();
    this.disposableResources.push(envTarget);

    this.setupLights();
    this.buildMinimalTray();
    this.coinMeshes = this.buildCoins();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    void this.bootPhysics();
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight('#ffffff', '#dfd9cc', 0.95);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#fffaf0', 1.65);
    key.position.set(4.4, 12.5, 5.0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 24;
    const d = 4.6;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.015;
    key.shadow.radius = 3.2;
    this.scene.add(key);

    const fill = new THREE.DirectionalLight('#eef2f6', 0.55);
    fill.position.set(-5.2, 6.0, -4.5);
    this.scene.add(fill);
  }

  private buildMinimalTray(): void {
    // 1. 干净无接缝台面（只承接浅盘柔和投影）
    const groundGeo = new THREE.PlaneGeometry(24, 24);
    const groundMat = new THREE.ShadowMaterial({ opacity: 0.12 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.18;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.disposableResources.push(groundGeo, groundMat);

    // 2. 极简石瓷浅盘底面（与物理平面 y = 0 对齐）
    const trayTex = createMinimalTrayTextures();
    this.disposableResources.push(trayTex.map, trayTex.bumpMap);

    const innerDiscGeo = new THREE.CircleGeometry(DISH_FLAT_RADIUS + 0.04, 72);
    const innerDiscMat = new THREE.MeshStandardMaterial({
      map: trayTex.map,
      bumpMap: trayTex.bumpMap,
      bumpScale: 0.008,
      metalness: 0.02,
      roughness: 0.88,
    });
    const innerDisc = new THREE.Mesh(innerDiscGeo, innerDiscMat);
    innerDisc.rotation.x = -Math.PI / 2;
    innerDisc.position.y = 0.001;
    innerDisc.receiveShadow = true;
    this.scene.add(innerDisc);
    this.disposableResources.push(innerDiscGeo, innerDiscMat);

    // 3. 与物理 trimesh 严格共用 DISH_INNER_PROFILE 曲线的圆润盘沿轮廓
    const innerRimPoints = DISH_INNER_PROFILE.slice(1).map(
      ([r, y]) => new THREE.Vector2(r, y),
    );
    const outerProfile: THREE.Vector2[] = [
      new THREE.Vector2(DISH_LIP_RADIUS + 0.09, DISH_LIP_HEIGHT - 0.015),
      new THREE.Vector2(DISH_LIP_RADIUS + 0.11, DISH_LIP_HEIGHT - 0.12),
      new THREE.Vector2(DISH_LIP_RADIUS - 0.09, -0.13),
      new THREE.Vector2(DISH_FLAT_RADIUS - 0.12, -0.175),
      new THREE.Vector2(0, -0.175),
    ];
    const profile: THREE.Vector2[] = [
      new THREE.Vector2(DISH_FLAT_RADIUS - 0.08, -0.015),
      ...innerRimPoints,
      ...outerProfile,
    ];
    const rimGeo = new THREE.LatheGeometry(profile, 84);
    const rimMat = new THREE.MeshStandardMaterial({
      color: '#e6e2d9',
      metalness: 0.04,
      roughness: 0.72,
    });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.castShadow = true;
    rimMesh.receiveShadow = true;
    this.scene.add(rimMesh);
    this.disposableResources.push(rimGeo, rimMat);

    // 极细哑光香槟金盘口线条
    const lipGeo = new THREE.TorusGeometry(DISH_LIP_RADIUS + 0.03, 0.014, 12, 96);
    const lipMat = new THREE.MeshStandardMaterial({
      color: '#c2a673',
      metalness: 0.72,
      roughness: 0.34,
    });
    const lip = new THREE.Mesh(lipGeo, lipMat);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = DISH_LIP_HEIGHT;
    this.scene.add(lip);
    this.disposableResources.push(lipGeo, lipMat);
  }

  private buildCoins(): [THREE.Mesh, THREE.Mesh, THREE.Mesh] {
    const tex = createCoinFaceTextures();
    this.disposableResources.push(tex.obverseMap, tex.obverseBump, tex.reverseMap, tex.reverseBump);

    const coinGeo = createSquareHoleCoinGeometry();
    const obverseMat = new THREE.MeshStandardMaterial({
      map: tex.obverseMap,
      bumpMap: tex.obverseBump,
      bumpScale: 0.026,
      metalness: 0.86,
      roughness: 0.28,
    });
    const reverseMat = new THREE.MeshStandardMaterial({
      map: tex.reverseMap,
      bumpMap: tex.reverseBump,
      bumpScale: 0.024,
      metalness: 0.78,
      roughness: 0.38,
    });
    const edgeMat = new THREE.MeshStandardMaterial({
      color: '#b08e4a',
      metalness: 0.88,
      roughness: 0.3,
    });

    this.disposableResources.push(coinGeo, obverseMat, reverseMat, edgeMat);

    const makeCoin = () => {
      const mesh = new THREE.Mesh(coinGeo, [obverseMat, reverseMat, edgeMat]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      return mesh;
    };

    return [makeCoin(), makeCoin(), makeCoin()];
  }

  private async bootPhysics(): Promise<void> {
    await initRapier();
    if (this.disposed) return;

    this.physics = new CoinPhysicsWorld();
    this.syncMeshes(this.physics.getTransforms());
    this.callbacks.onReady();

    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    const dt = Math.min(0.1, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    if (this.physics && this.physics.needsStep()) {
      this.accumulator += dt;
      const fixedStep = 1 / 60;

      let latestScrape = 0;

      while (this.accumulator >= fixedStep) {
        const result = this.physics.step();
        this.accumulator -= fixedStep;
        this.syncMeshes(result.transforms);
        latestScrape = result.scrapeIntensity;

        for (const impact of result.impacts) {
          this.audio.playImpact(impact);
        }

        if (result.outcome) {
          this.accumulator = 0;
          latestScrape = 0;
          this.callbacks.onOutcome(result.outcome);
          break;
        }
      }

      this.audio.updateScrape(latestScrape);
    } else {
      this.accumulator = 0;
      this.audio.updateScrape(0);
    }

    this.renderer.render(this.scene, this.camera);
    this.rafId = requestAnimationFrame(this.loop);
  };

  private syncMeshes(transforms: [CoinTransform, CoinTransform, CoinTransform]): void {
    const yOffset = COIN_VISUAL_THICKNESS / 2 - COIN_COLLIDER_HALF_HEIGHT;
    for (let i = 0; i < 3; i += 1) {
      const mesh = this.coinMeshes[i];
      const t = transforms[i];
      mesh.position.set(
        t.position.x,
        Math.max(COIN_VISUAL_THICKNESS / 2, t.position.y + yOffset),
        t.position.z,
      );
      mesh.quaternion.set(t.rotation.x, t.rotation.y, t.rotation.z, t.rotation.w);
    }
  }

  /** 将画布内局部像素坐标投射到盘面上方手部平面（y = 0.72）对应的 3D 坐标 */
  projectClientToTray(localX: number, localY: number): { x: number; z: number } | null {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.ndc.set((localX / width) * 2 - 1, -(localY / height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.holdPlane, this.rayHit);
    if (!hit) return null;
    return { x: hit.x, z: hit.z };
  }

  beginHoldAtWorld(x: number, z: number, height = DEFAULT_HOLD_HEIGHT, shake = 0): void {
    if (!this.physics || this.physics.isThrowing()) return;
    this.audio.unlock();
    this.physics.beginHold(x, z, height, shake);
  }

  updateHoldAtWorld(x: number, z: number, height = DEFAULT_HOLD_HEIGHT, shake = 0): void {
    if (!this.physics || !this.physics.isHolding()) return;
    this.physics.updateHold(x, z, height, shake);
  }

  cancelHold(): void {
    this.physics?.cancelHold();
  }

  throwCoins(impulse?: ThrowImpulse): boolean {
    if (!this.physics || this.physics.isThrowing()) return false;
    this.audio.unlock();
    this.physics.throwCoins(impulse);
    return true;
  }

  resetCoins(): void {
    if (!this.physics) return;
    this.physics.placeAtRest();
    this.syncMeshes(this.physics.getTransforms());
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, Math.round(this.container.clientWidth));
    const height = Math.max(1, Math.round(this.container.clientHeight));
    if (width === this.lastWidth && height === this.lastHeight) return;

    this.lastWidth = width;
    this.lastHeight = height;
    this.camera.aspect = width / height;
    const distanceScale = width / height < 0.9 ? 1.18 : 1.0;
    this.camera.position.set(0, 11.4 * distanceScale, 5.6 * distanceScale);
    this.camera.lookAt(0, 0.15, 0.1);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    // setSize 会立即清空 WebGL 缓冲区，同步补绘一帧避免调整窗口宽度时出现白闪
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.physics?.dispose();
    this.audio.dispose();
    this.disposableResources.forEach((res) => res.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
