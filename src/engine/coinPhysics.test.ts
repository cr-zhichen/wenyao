import { describe, expect, it } from 'vitest';
import {
  COIN_COLLIDER_HALF_HEIGHT,
  COIN_RADIUS,
  CoinPhysicsWorld,
  DEFAULT_HOLD_HEIGHT,
  DISH_LIP_RADIUS,
  getCoinUpY,
  initRapier,
} from './coinPhysics';

describe('Rapier 铜钱物理仿真', () => {
  it('连续纯物理投掷快速停稳、有效落盘正反均衡且不做强行扶平', async () => {
    await initRapier();
    const physics = new CoinPhysicsWorld();

    const trials = 100;
    let settledTrials = 0;
    let obverseCount = 0;
    let reverseCount = 0;
    let totalFrames = 0;

    try {
      for (let t = 0; t < trials; t += 1) {
        if (t % 2 === 0) {
          // 模拟鼠标在盘面高处抓起（动态刚体牵引）并沿不同方向甩出
          physics.beginHold(Math.cos(t) * 1.1, Math.sin(t) * 1.1, DEFAULT_HOLD_HEIGHT, 0.8);
          for (let h = 0; h < 24; h += 1) {
            physics.step();
          }
          // 校验握持期间三枚铜钱抬升到位且因真实碰撞绝不穿模
          const held = physics.getTransforms();
          for (let i = 0; i < 3; i += 1) {
            expect(held[i].position.y).toBeGreaterThan(1.8);
            for (let j = i + 1; j < 3; j += 1) {
              const dist = Math.hypot(
                held[i].position.x - held[j].position.x,
                held[i].position.z - held[j].position.z,
              );
              expect(dist).toBeGreaterThan(COIN_RADIUS * 1.92);
            }
          }
          physics.throwCoins({
            vx: -Math.cos(t) * 3.2,
            vz: -Math.sin(t) * 3.2,
            power: 0.4 + (t % 5) * 0.14,
          });
        } else {
          // 模拟直接从盘面原位抛起
          physics.throwCoins({
            power: 0.35 + (t % 5) * 0.15,
          });
        }

        let outcome = null;
        let frames = 0;
        while (!outcome && frames < 420) {
          const step = physics.step();
          outcome = step.outcome;
          frames += 1;
        }

        expect(
          outcome,
          `第 ${t + 1} 次抛掷未在 7 秒内自然停稳: ${JSON.stringify(physics.getTransforms().map((c) => ({ pos: c.position, upY: Number(getCoinUpY(c.rotation).toFixed(3)) })))}`,
        ).not.toBeNull();
        totalFrames += frames;

        const transforms = physics.getTransforms();
        for (const coin of transforms) {
          const dist = Math.hypot(coin.position.x, coin.position.z);
          expect(dist).toBeLessThan(DISH_LIP_RADIUS + 0.1);
          // 绝不允许穿入或半嵌进盘底（三币叠压时柔顺接触可能下沉至 0 附近）
          expect(coin.position.y).toBeGreaterThan(-0.01);
        }

        if (outcome!.status === 'settled') {
          settledTrials += 1;
          for (const coin of transforms) {
            expect(Math.abs(getCoinUpY(coin.rotation))).toBeGreaterThanOrEqual(0.45);
          }
          for (const face of outcome!.faces) {
            if (face === 'obverse') obverseCount += 1;
            else reverseCount += 1;
          }
        } else {
          // 判定无效时确实存在立起铜钱
          const hasStanding = transforms.some((c) => Math.abs(getCoinUpY(c.rotation)) < 0.45);
          expect(hasStanding).toBe(true);
        }
      }
    } finally {
      physics.dispose();
    }

    const avgSeconds = totalFrames / trials / 60;
    // 100 轮纯物理里绝大部分自然落平且平均停稳节奏流畅
    expect(settledTrials).toBeGreaterThanOrEqual(92);
    expect(obverseCount).toBeGreaterThan(100);
    expect(reverseCount).toBeGreaterThan(100);
    expect(avgSeconds).toBeLessThan(2.5);
  }, 15000);

  it('铜钱真实立起停稳时返回 invalid 提示重抛', async () => {
    await initRapier();
    const physics = new CoinPhysicsWorld();

    try {
      // 两枚平放，一枚 90° 竖立静止
      physics.setCoinStateForTest(
        0,
        { x: -1.1, y: COIN_COLLIDER_HALF_HEIGHT, z: 0 },
        { x: 0, y: 0, z: 0, w: 1 },
      );
      physics.setCoinStateForTest(
        1,
        { x: 1.1, y: COIN_COLLIDER_HALF_HEIGHT, z: 0 },
        { x: 1, y: 0, z: 0, w: 0 },
      );
      const halfAngle = Math.PI / 4;
      physics.setCoinStateForTest(
        2,
        { x: 0, y: COIN_RADIUS, z: 0 },
        { x: 0, y: 0, z: Math.sin(halfAngle), w: Math.cos(halfAngle) },
      );

      let outcome = null;
      for (let f = 0; f < 30 && !outcome; f += 1) {
        outcome = physics.step().outcome;
      }

      expect(outcome).toEqual({ status: 'invalid' });
    } finally {
      physics.dispose();
    }
  });

  it('铜钱贴在盘沿 33° 斜坡上时正常结算，不误判为立币', async () => {
    await initRapier();
    const physics = new CoinPhysicsWorld();

    try {
      physics.setCoinStateForTest(
        0,
        { x: -0.6, y: COIN_COLLIDER_HALF_HEIGHT, z: 0 },
        { x: 0, y: 0, z: 0, w: 1 },
      );
      physics.setCoinStateForTest(
        1,
        { x: 0.7, y: COIN_COLLIDER_HALF_HEIGHT, z: 0 },
        { x: 1, y: 0, z: 0, w: 0 },
      );
      // 模拟贴在 33° 盘沿斜坡上的铜钱（背面朝上）
      const tilt = (33 * Math.PI) / 180;
      const halfTilt = (Math.PI - tilt) / 2;
      physics.setCoinStateForTest(
        2,
        { x: -2.6, y: 0.22, z: 0 },
        { x: Math.sin(halfTilt), y: 0, z: 0, w: Math.cos(halfTilt) },
      );

      let outcome = null;
      for (let f = 0; f < 30 && !outcome; f += 1) {
        outcome = physics.step().outcome;
      }

      expect(outcome).toEqual({
        status: 'settled',
        faces: ['obverse', 'reverse', 'reverse'],
      });
    } finally {
      physics.dispose();
    }
  });

  it('双币叠放（含半叠与桥接叠压）落下后都能靠纯物理原生休眠，不再永动晃动', async () => {
    await initRapier();

    for (const overlapX of [0.42, 0.7]) {
      const physics = new CoinPhysicsWorld();
      try {
        physics.setCoinStateForTest(
          0,
          { x: 0, y: COIN_COLLIDER_HALF_HEIGHT, z: 0 },
          { x: 0, y: 0, z: 0, w: 1 },
          false,
        );
        physics.setCoinStateForTest(
          1,
          { x: overlapX, y: COIN_COLLIDER_HALF_HEIGHT * 5.5, z: 0.06 },
          { x: 0, y: 0, z: 0, w: 1 },
          false,
        );
        physics.setCoinStateForTest(
          2,
          { x: -1.4, y: COIN_COLLIDER_HALF_HEIGHT, z: 0 },
          { x: 1, y: 0, z: 0, w: 0 },
          false,
        );

        let sleptAtFrame = -1;
        for (let f = 0; f < 240; f += 1) {
          physics.step();
          if (physics.areAllSleeping()) {
            sleptAtFrame = f;
            break;
          }
        }

        expect(
          sleptAtFrame,
          `叠放偏移 ${overlapX} 未在 4 秒内靠纯物理自然休眠`,
        ).toBeGreaterThanOrEqual(0);
      } finally {
        physics.dispose();
      }
    }
  });
});
