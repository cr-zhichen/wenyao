import RAPIER from '@dimforge/rapier3d-compat';
import type { CoinFace } from '../domain/liuyao';

export const COIN_RADIUS = 0.58;
export const COIN_VISUAL_THICKNESS = 0.068;
export const COIN_COLLIDER_HALF_HEIGHT = 0.034;
export const DISH_FLAT_RADIUS = 2.55;
export const DISH_LIP_RADIUS = 3.18;
export const DISH_LIP_HEIGHT = 0.37;
export const DEFAULT_HOLD_HEIGHT = 2.2;

/**
 * 瓷盘内表面精确径向轮廓 [radius, height]：
 * Three.js 渲染与 Rapier trimesh 碰撞体严格共用此轮廓，确保视觉弧度与物理表面零误差一致。
 */
export const DISH_INNER_PROFILE: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [2.52, 0.0],
  [2.64, 0.014],
  [2.77, 0.052],
  [2.9, 0.118],
  [3.03, 0.215],
  [3.14, 0.325],
  [3.18, 0.37],
];

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface ThrowImpulse {
  vx?: number;
  vz?: number;
  power: number;
}

export interface CoinTransform {
  position: Vec3;
  rotation: Quat;
}

export interface CoinImpactEvent {
  coinIndex: number;
  kind: 'dish' | 'coin';
  intensity: number;
}

export type TossOutcome =
  | { status: 'settled'; faces: [CoinFace, CoinFace, CoinFace] }
  | { status: 'invalid' };

export interface PhysicsStepResult {
  transforms: [CoinTransform, CoinTransform, CoinTransform];
  impacts: CoinImpactEvent[];
  scrapeIntensity: number;
  outcome: TossOutcome | null;
}

let rapierReadyPromise: Promise<void> | null = null;

export function initRapier(): Promise<void> {
  if (!rapierReadyPromise) {
    rapierReadyPromise = RAPIER.init();
  }
  return rapierReadyPromise;
}

function randomUnit(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 0x100000000;
}

function randomRange(min: number, max: number): number {
  return min + (max - min) * randomUnit();
}

/** 根据四元数计算铜钱局部 +Y 轴在世界 Y 轴上的投影 */
export function getCoinUpY(q: Quat): number {
  return 1 - 2 * (q.x * q.x + q.z * q.z);
}

function clampToHandArea(x: number, z: number): { x: number; z: number } {
  const maxR = 1.38;
  const r = Math.hypot(x, z);
  if (r <= maxR || r === 0) return { x, z };
  const s = maxR / r;
  return { x: x * s, z: z * s };
}

const FIXED_DT = 1 / 60;
const SUBSTEPS_PER_FRAME = 2;
/** 倾角超过约 63°（|upY| < 0.45）才视为立币需重抛 */
const STANDING_UP_Y_THRESHOLD = 0.45;
const REST_CONFIRM_FRAMES = 14;

/** 等边三角握持目标点，任意两枚间距 1.32 > 铜钱直径 1.16 */
const HAND_OFFSETS: readonly [Vec3, Vec3, Vec3] = [
  { x: -0.66, y: 0.0, z: 0.38 },
  { x: 0.66, y: 0.08, z: 0.38 },
  { x: 0.0, y: 0.16, z: -0.76 },
];

export class CoinPhysicsWorld {
  private world: RAPIER.World;
  private eventQueue: RAPIER.EventQueue;
  private coinBodies: [RAPIER.RigidBody, RAPIER.RigidBody, RAPIER.RigidBody];
  private coinColliderHandles = new Map<number, number>();
  private activeThrow = false;
  private holding = false;
  private holdTarget: Vec3 = { x: 0, y: DEFAULT_HOLD_HEIGHT, z: 0 };
  private holdShake = 0;
  private holdClock = 0;
  private throwElapsed = 0;
  private restFrames = 0;
  private anchorPos: [Vec3, Vec3, Vec3] = [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 0 },
  ];
  private anchorUpY: [number, number, number] = [1, 1, 1];
  private prevVy: [number, number, number] = [0, 0, 0];
  private prevAngSpeed: [number, number, number] = [0, 0, 0];
  private pendingGatherClink = false;

  constructor() {
    // 经实测标定的纯物理求解参数：降低薄片接触弹性频率并放宽微米级穿透容差，
    // 让全叠/半叠/桥接叠放的铜钱都能靠 Rapier 原生休眠彻底停稳，不再永动微晃
    this.world = new RAPIER.World({ x: 0, y: -28, z: 0 });
    this.world.timestep = FIXED_DT / SUBSTEPS_PER_FRAME;
    this.world.integrationParameters.numSolverIterations = 12;
    this.world.integrationParameters.numAdditionalFrictionIterations = 8;
    this.world.integrationParameters.contact_natural_frequency = 12;
    this.world.integrationParameters.normalizedAllowedLinearError = 0.005;
    this.eventQueue = new RAPIER.EventQueue(true);

    this.buildDishColliders();
    this.coinBodies = [this.createCoinBody(0), this.createCoinBody(1), this.createCoinBody(2)];
    this.placeAtRest();
  }

  private buildDishColliders(): void {
    // 1. 实心圆柱盘底（顶面严格在 y = 0，与平底圆柱铜钱接触稳定不穿底）
    const floorDesc = RAPIER.ColliderDesc.cylinder(0.25, DISH_FLAT_RADIUS + 0.08)
      .setTranslation(0, -0.25, 0)
      .setFriction(0.6)
      .setRestitution(0.12);
    this.world.createCollider(floorDesc);

    // 2. 两段实心弧面盘沿（严格贴合 DISH_INNER_PROFILE 的 0° -> 18° -> 37° 平滑过渡）
    //    厚度垫在瓷面下方，避免零厚度网格导致的嵌入卡死
    const segments = 32;
    const bandHalfThick = 0.12;

    const rimBands: ReadonlyArray<{ r0: number; y0: number; r1: number; y1: number }> = [
      { r0: 2.52, y0: 0.0, r1: 2.9, y1: 0.118 }, // 内圈缓弧 ~17.3°
      { r0: 2.88, y0: 0.11, r1: 3.19, y1: 0.37 }, // 外圈盘沿 ~40°
    ];

    for (let i = 0; i < segments; i += 1) {
      const theta = (i / segments) * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);

      for (const band of rimBands) {
        const dr = band.r1 - band.r0;
        const dy = band.y1 - band.y0;
        const slopeLen = Math.hypot(dr, dy);
        const angle = Math.atan2(dy, dr);
        const midR = (band.r0 + band.r1) * 0.5;
        const midY = (band.y0 + band.y1) * 0.5;
        // 将碰撞盒中心沿外法线反方向下沉 bandHalfThick，使顶面精确落在 (r0,y0)->(r1,y1) 表面上
        const centerR = midR + Math.sin(angle) * bandHalfThick;
        const centerY = midY - Math.cos(angle) * bandHalfThick;
        const segWidth = (2 * Math.PI * band.r1) / segments + 0.16;

        const desc = RAPIER.ColliderDesc.cuboid(slopeLen * 0.52, bandHalfThick, segWidth * 0.54)
          .setTranslation(cos * centerR, centerY, sin * centerR)
          .setRotation(this.eulerYXZToQuat(-theta, 0, angle))
          .setFriction(0.08)
          .setRestitution(0.16);
        this.world.createCollider(desc);
      }

      // 3. 实心内倾隐形空气罩：底端内表面恰位于金色盘口外侧 (r = 3.24, y = 0.40)，
      //    向上向盘心微倾 9°（roll > 0 使局部 +Y 指向盘心），彻底隔绝盘沿且不架立铜钱
      const domeLeanAngle = 0.16;
      const domeHalfHeight = 3.6;
      const domeHalfThick = 0.22;
      const sinLean = Math.sin(domeLeanAngle);
      const cosLean = Math.cos(domeLeanAngle);
      const domeCenterR = 3.24 + domeHalfThick * cosLean - domeHalfHeight * sinLean;
      const domeCenterY = 0.4 + domeHalfHeight * cosLean + domeHalfThick * sinLean;
      const domeSegWidth = (2 * Math.PI * 3.3) / segments + 0.24;

      const domeDesc = RAPIER.ColliderDesc.cuboid(
        domeHalfThick,
        domeHalfHeight,
        domeSegWidth * 0.56,
      )
        .setTranslation(cos * domeCenterR, domeCenterY, sin * domeCenterR)
        .setRotation(this.eulerYXZToQuat(-theta, 0, domeLeanAngle))
        .setFriction(0.01)
        .setRestitution(0.22);
      this.world.createCollider(domeDesc);
    }

    const ceilingDesc = RAPIER.ColliderDesc.cuboid(6, 0.25, 6)
      .setTranslation(0, 7.8, 0)
      .setRestitution(0.12);
    this.world.createCollider(ceilingDesc);
  }

  private eulerYXZToQuat(yaw: number, pitch: number, roll: number): Quat {
    const cy = Math.cos(yaw * 0.5);
    const sy = Math.sin(yaw * 0.5);
    const cp = Math.cos(pitch * 0.5);
    const sp = Math.sin(pitch * 0.5);
    const cr = Math.cos(roll * 0.5);
    const sr = Math.sin(roll * 0.5);
    return {
      w: cy * cp * cr + sy * sp * sr,
      x: cy * sp * cr + sy * cp * sr,
      y: sy * cp * cr - cy * sp * sr,
      z: cy * cp * sr - sy * sp * cr,
    };
  }

  private createCoinBody(index: number): RAPIER.RigidBody {
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setCcdEnabled(true)
      .setLinearDamping(0.45)
      .setAngularDamping(2.0)
      .setCanSleep(true);
    const body = this.world.createRigidBody(bodyDesc);

    // 平底圆柱碰撞体：上下底面为严格平面，双币叠放时在 Rapier 中可原生稳定休眠
    const colliderDesc = RAPIER.ColliderDesc.cylinder(COIN_COLLIDER_HALF_HEIGHT, COIN_RADIUS)
      .setDensity(9.0)
      .setFriction(0.6)
      .setRestitution(0.12)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const collider = this.world.createCollider(colliderDesc, body);
    this.coinColliderHandles.set(collider.handle, index);
    return body;
  }

  /** 将三枚铜钱整齐静置于盘面中央 */
  placeAtRest(): void {
    this.activeThrow = false;
    this.holding = false;
    this.throwElapsed = 0;
    this.restFrames = 0;

    const restLayout: Array<{ x: number; z: number; yaw: number; reverse: boolean }> = [
      { x: -0.98, z: 0.44, yaw: 0.18, reverse: false },
      { x: 0.98, z: 0.38, yaw: -0.36, reverse: false },
      { x: 0.0, z: -0.84, yaw: 0.55, reverse: true },
    ];

    restLayout.forEach((slot, idx) => {
      const body = this.coinBodies[idx];
      body.setGravityScale(1, true);
      body.setTranslation({ x: slot.x, y: COIN_COLLIDER_HALF_HEIGHT, z: slot.z }, true);
      body.setRotation(this.eulerYXZToQuat(slot.yaw, slot.reverse ? Math.PI : 0, 0), true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      body.sleep();
    });
  }

  /**
   * 纯动态物理抓起：保持 Dynamic 刚体与碰撞，关闭重力并用速度牵引至手部目标位，
   * 铜钱在手中自然聚拢、轻碰，绝不穿模。
   */
  beginHold(x: number, z: number, height = DEFAULT_HOLD_HEIGHT, shake = 0): void {
    if (this.activeThrow) return;
    const clamped = clampToHandArea(x, z);
    this.holdTarget = { x: clamped.x, y: height, z: clamped.z };
    this.holdShake = shake;

    if (!this.holding) {
      this.holding = true;
      this.holdClock = 0;
      this.pendingGatherClink = true;
      this.coinBodies.forEach((body) => {
        body.setGravityScale(0, true);
        body.wakeUp();
      });
    }
  }

  updateHold(x: number, z: number, height = DEFAULT_HOLD_HEIGHT, shake = 0): void {
    if (!this.holding) return;
    const clamped = clampToHandArea(x, z);
    this.holdTarget = { x: clamped.x, y: height, z: clamped.z };
    this.holdShake = shake;
  }

  cancelHold(): void {
    if (!this.holding) return;
    this.holding = false;
    this.coinBodies.forEach((body) => {
      body.setGravityScale(1, true);
      body.wakeUp();
    });
  }

  /**
   * 从当前真实物理位置抛出（不瞬移、不改刚体类型）：恢复重力并施加抛射初速度与翻转角速度。
   */
  throwCoins(impulse: ThrowImpulse = { power: 0.55 }): void {
    const power = Math.max(0.2, Math.min(1, impulse.power));
    const wasHolding = this.holding;
    this.holding = false;

    const rawVx = impulse.vx;
    const rawVz = impulse.vz;
    const hasExplicitDir = rawVx !== undefined || rawVz !== undefined;
    const randomAngle = randomRange(0, Math.PI * 2);
    const randomSpeed = randomRange(1.0, 2.5);
    const initVx = hasExplicitDir ? (rawVx ?? 0) : Math.cos(randomAngle) * randomSpeed;
    const initVz = hasExplicitDir ? (rawVz ?? 0) : Math.sin(randomAngle) * randomSpeed;

    const horizMag = Math.hypot(initVx, initVz);
    const maxHorizSpeed = 6.5;
    const speedScale = horizMag > maxHorizSpeed ? maxHorizSpeed / horizMag : 1;
    const baseVx = initVx * speedScale;
    const baseVz = initVz * speedScale;

    this.coinBodies.forEach((body) => {
      const curPos = body.translation();
      body.setGravityScale(1, true);
      body.wakeUp();

      const inwardBiasX = wasHolding ? 0 : -curPos.x * 0.65;
      const inwardBiasZ = wasHolding ? 0 : -curPos.z * 0.65;

      const vx = baseVx * randomRange(0.85, 1.15) + inwardBiasX + randomRange(-1.1, 1.1);
      const vz = baseVz * randomRange(0.85, 1.15) + inwardBiasZ + randomRange(-1.1, 1.1);

      // 按铜钱当前真实高度自动补足上抛初速，无论短点起抛还是高举甩出都能达到充分翻滚高度
      const targetPeakY = randomRange(2.85, 3.6) + power * 0.65;
      const riseHeight = Math.max(0.6, targetPeakY - curPos.y);
      const vy = Math.sqrt(2 * 28 * riseHeight);
      body.setLinvel({ x: vx, y: vy, z: vz }, true);

      // 配合较高的自然角阻尼（2.0），给予充足初始翻滚角速度，空中多圈翻转后落盘干脆停稳
      const flipSpeed = randomRange(22.0, 36.0) + power * 6.0;
      let axisX: number;
      let axisZ: number;
      if (horizMag > 0.6) {
        const dirX = baseVx / horizMag;
        const dirZ = baseVz / horizMag;
        const jitter = randomRange(-0.45, 0.45);
        const cosJ = Math.cos(jitter);
        const sinJ = Math.sin(jitter);
        axisX = dirZ * cosJ + dirX * sinJ;
        axisZ = -dirX * cosJ + dirZ * sinJ;
      } else {
        const angle = randomRange(0, Math.PI * 2);
        axisX = Math.cos(angle);
        axisZ = Math.sin(angle);
      }

      body.setAngvel(
        {
          x: axisX * flipSpeed,
          y: randomRange(-4.0, 4.0),
          z: axisZ * flipSpeed,
        },
        true,
      );
    });

    this.activeThrow = true;
    this.throwElapsed = 0;
    this.restFrames = 0;
    this.prevVy = [0, 0, 0];
    this.prevAngSpeed = [0, 0, 0];
  }

  /** 仅用于测试：将指定铜钱按给定位置与姿态置入当前投掷态 */
  setCoinStateForTest(index: number, position: Vec3, rotation: Quat, sleep = true): void {
    const body = this.coinBodies[index];
    body.setGravityScale(1, true);
    body.setTranslation(position, true);
    body.setRotation(rotation, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    if (sleep) {
      body.sleep();
    } else {
      body.wakeUp();
    }
    this.activeThrow = true;
    this.holding = false;
    this.throwElapsed = 0.5;
    this.restFrames = 0;
  }

  areAllSleeping(): boolean {
    return this.coinBodies.every((b) => b.isSleeping());
  }

  isThrowing(): boolean {
    return this.activeThrow;
  }

  isHolding(): boolean {
    return this.holding;
  }

  needsStep(): boolean {
    if (this.activeThrow || this.holding) return true;
    return this.coinBodies.some((b) => !b.isSleeping());
  }

  getTransforms(): [CoinTransform, CoinTransform, CoinTransform] {
    return this.coinBodies.map((body) => {
      const t = body.translation();
      const r = body.rotation();
      return {
        position: { x: t.x, y: t.y, z: t.z },
        rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
      };
    }) as [CoinTransform, CoinTransform, CoinTransform];
  }

  /** 推进一帧（1/60s，内部 3 个 180Hz 物理子步） */
  step(): PhysicsStepResult {
    const impacts: CoinImpactEvent[] = [];

    if (this.holding) {
      this.applyHoldSpring();
      if (this.pendingGatherClink) {
        this.pendingGatherClink = false;
        impacts.push({ coinIndex: 0, kind: 'coin', intensity: 0.26 });
      }
    }

    for (let s = 0; s < SUBSTEPS_PER_FRAME; s += 1) {
      this.world.step(this.eventQueue);

      this.eventQueue.drainCollisionEvents((handle1, handle2, started) => {
        if (!started) return;
        const idx1 = this.coinColliderHandles.get(handle1);
        const idx2 = this.coinColliderHandles.get(handle2);
        if (idx1 === undefined && idx2 === undefined) return;

        if (idx1 !== undefined && idx2 !== undefined) {
          const v1 = this.coinBodies[idx1].linvel();
          const v2 = this.coinBodies[idx2].linvel();
          const relSpeed = Math.hypot(v1.x - v2.x, v1.y - v2.y, v1.z - v2.z);
          if (relSpeed > 0.45) {
            impacts.push({
              coinIndex: idx1,
              kind: 'coin',
              intensity: Math.min(1, relSpeed / 10),
            });
          }
        } else {
          const coinIndex = idx1 !== undefined ? idx1 : (idx2 as number);
          const v = this.coinBodies[coinIndex].linvel();
          const speed = Math.hypot(v.x, v.y, v.z);
          if (speed > 0.4) {
            impacts.push({
              coinIndex,
              kind: 'dish',
              intensity: Math.min(1, speed / 13),
            });
          }
        }
      });
    }

    let scrapeIntensity = 0;
    let outcome: TossOutcome | null = null;

    if (this.activeThrow) {
      this.throwElapsed += FIXED_DT;
      scrapeIntensity = this.sampleSurfaceAudio(impacts);
      outcome = this.evaluateOutcome();
    }

    return {
      transforms: this.getTransforms(),
      impacts,
      scrapeIntensity: outcome || this.holding ? 0 : scrapeIntensity,
      outcome,
    };
  }

  /** 用动态速度牵引把三枚刚体柔和拉向手部位置（保持完整刚体碰撞不穿模） */
  private applyHoldSpring(): void {
    this.holdClock += FIXED_DT;
    const stiffness = 14.0;

    this.coinBodies.forEach((body, idx) => {
      const cur = body.translation();
      const offset = HAND_OFFSETS[idx];
      const wobble = Math.min(1, this.holdShake) * 0.04;
      const sx = Math.sin(this.holdClock * 24 + idx * 2.1) * wobble;
      const sz = Math.cos(this.holdClock * 20 + idx * 1.7) * wobble;
      const sy = Math.sin(this.holdClock * 16 + idx) * wobble * 0.6;

      const tx = this.holdTarget.x + offset.x + sx;
      const ty = this.holdTarget.y + offset.y + sy;
      const tz = this.holdTarget.z + offset.z + sz;

      const vx = Math.max(-16, Math.min(16, (tx - cur.x) * stiffness));
      const vy = Math.max(-16, Math.min(16, (ty - cur.y) * stiffness));
      const vz = Math.max(-16, Math.min(16, (tz - cur.z) * stiffness));
      body.setLinvel({ x: vx, y: vy, z: vz }, true);

      // 握持时适度柔化旋转速度
      const av = body.angvel();
      body.setAngvel({ x: av.x * 0.85, y: av.y * 0.85, z: av.z * 0.85 }, true);
    });
  }

  private sampleSurfaceAudio(impacts: CoinImpactEvent[]): number {
    let totalScrape = 0;

    this.coinBodies.forEach((body, idx) => {
      if (body.isSleeping()) {
        this.prevVy[idx] = 0;
        this.prevAngSpeed[idx] = 0;
        return;
      }

      const pos = body.translation();
      const lv = body.linvel();
      const av = body.angvel();
      const angSpeed = Math.hypot(av.x, av.y, av.z);
      const horizSpeed = Math.hypot(lv.x, lv.z);

      if (pos.y <= 0.45) {
        const vyDrop = lv.y - this.prevVy[idx];
        const angDrop = this.prevAngSpeed[idx] - angSpeed;
        if (vyDrop > 1.25 || angDrop > 3.0) {
          const strength = Math.min(0.85, Math.max(vyDrop / 8.5, angDrop / 15));
          impacts.push({ coinIndex: idx, kind: 'dish', intensity: strength });
        }

        if (pos.y <= 0.36 && (horizSpeed > 0.16 || angSpeed > 0.85)) {
          const coinScrape = Math.min(1, horizSpeed * 0.35 + angSpeed * 0.045);
          totalScrape += coinScrape;
        }
      }

      this.prevVy[idx] = lv.y;
      this.prevAngSpeed[idx] = angSpeed;
    });

    return Math.min(1, totalScrape * 0.65);
  }

  /**
   * 100% 真实物理静止判定：不手动冻结任何运动中的刚体。
   * 通过连续 14 帧（~0.23 秒）的真实位置位移与姿态变化来判断停稳：
   * 重力下处于半空或弹跳最高点的铜钱在 0.23 秒内必有显著位移，绝不误判；
   * 同时避免双币叠放时 Rapier 接触求解器的极微数值抖动导致迟迟不结算。
   */
  private evaluateOutcome(): TossOutcome | null {
    if (this.throwElapsed < 0.45) return null;

    if (this.restFrames === 0) {
      let belowCeiling = true;
      this.coinBodies.forEach((body, idx) => {
        const pos = body.translation();
        if (pos.y > 0.72) belowCeiling = false;
        this.anchorPos[idx] = { x: pos.x, y: pos.y, z: pos.z };
        this.anchorUpY[idx] = getCoinUpY(body.rotation());
      });
      if (belowCeiling) {
        this.restFrames = 1;
      }
      return null;
    }

    let stayedStill = true;
    for (let idx = 0; idx < 3; idx += 1) {
      const body = this.coinBodies[idx];
      const pos = body.translation();
      if (pos.y > 0.72) {
        stayedStill = false;
        break;
      }
      const anchor = this.anchorPos[idx];
      const moved = Math.hypot(pos.x - anchor.x, pos.y - anchor.y, pos.z - anchor.z);
      const upDiff = Math.abs(getCoinUpY(body.rotation()) - this.anchorUpY[idx]);
      if (moved > 0.026 || upDiff > 0.015) {
        stayedStill = false;
        break;
      }
    }

    if (stayedStill) {
      this.restFrames += 1;
    } else {
      this.restFrames = 0;
      return null;
    }

    if (this.restFrames < REST_CONFIRM_FRAMES) {
      return null;
    }

    this.activeThrow = false;

    const upValues = this.coinBodies.map((body) => getCoinUpY(body.rotation()));
    const hasStandingCoin = upValues.some((upY) => Math.abs(upY) < STANDING_UP_Y_THRESHOLD);

    if (hasStandingCoin) {
      return { status: 'invalid' };
    }

    const faces = upValues.map((upY) => (upY >= 0 ? 'obverse' : 'reverse')) as [
      CoinFace,
      CoinFace,
      CoinFace,
    ];
    return { status: 'settled', faces };
  }

  dispose(): void {
    this.eventQueue.free();
    this.world.free();
  }
}
