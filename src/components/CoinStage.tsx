'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Divider,
  Group,
  LoadingOverlay,
  Paper,
  Text,
  TextInput,
} from '@mantine/core';
import { RotateCcw } from 'lucide-react';
import { POSITION_NAMES, type YaoResult } from '@/domain/liuyao';
import { DEFAULT_HOLD_HEIGHT, type ThrowImpulse, type TossOutcome } from '@/engine/coinPhysics';
import { CoinDishScene } from '@/engine/coinScene';

interface CoinStageProps {
  phase: 'idle' | 'tossing' | 'completed';
  viewingHistory: boolean;
  question: string;
  onQuestionChange: (value: string) => void;
  onStart: () => void;
  onReset: () => void;
  tossIndex: number;
  isThrowing: boolean;
  needsRetoss: boolean;
  lastToss: YaoResult | null;
  muted: boolean;
  resetToken: number;
  onThrowStart: () => void;
  onTossOutcome: (outcome: TossOutcome) => void;
}

interface PointerSample {
  x: number;
  z: number;
  t: number;
}

export function CoinStage({
  phase,
  viewingHistory,
  question,
  onQuestionChange,
  onStart,
  onReset,
  tossIndex,
  isThrowing,
  needsRetoss,
  lastToss,
  muted,
  resetToken,
  onThrowStart,
  onTossOutcome,
}: CoinStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<CoinDishScene | null>(null);
  const outcomeCallbackRef = useRef(onTossOutcome);
  outcomeCallbackRef.current = onTossOutcome;

  const [ready, setReady] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [chargeLevel, setChargeLevel] = useState(0);

  const dragSamplesRef = useRef<PointerSample[]>([]);
  const dragStartPosRef = useRef<{ x: number; z: number } | null>(null);
  const chargeStartRef = useRef<number | null>(null);
  const chargeHoldStartedRef = useRef(false);
  const chargeRafRef = useRef<number>(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new CoinDishScene(host, {
      onReady: () => setReady(true),
      onOutcome: (outcome) => outcomeCallbackRef.current(outcome),
    });
    sceneRef.current = scene;

    return () => {
      scene.dispose();
      sceneRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    if (resetToken > 0) {
      sceneRef.current?.resetCoins();
    }
  }, [resetToken]);

  const canThrow = ready && phase === 'tossing' && !isThrowing && tossIndex < 6;

  const triggerThrow = (impulse?: ThrowImpulse) => {
    if (!canThrow || !sceneRef.current) return;
    if (sceneRef.current.throwCoins(impulse)) {
      onThrowStart();
    }
  };

  // 空格键快捷抛掷（直接从盘面原位抛起）
  useEffect(() => {
    if (!canThrow) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        if (sceneRef.current?.throwCoins({ power: 0.58 })) {
          onThrowStart();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canThrow, onThrowStart]);

  // 按钮短点直接高抛随机翻滚；长按超过 140ms 后平滑抬高蓄力再向前上方抛入盘中
  const startCharge = () => {
    if (!canThrow || !sceneRef.current) return;
    chargeStartRef.current = performance.now();
    chargeHoldStartedRef.current = false;

    const tick = () => {
      if (chargeStartRef.current === null || !sceneRef.current) return;
      const elapsed = performance.now() - chargeStartRef.current;
      if (elapsed >= 140) {
        const chargeElapsed = elapsed - 140;
        const level = Math.min(1, chargeElapsed / 700);
        setChargeLevel(level);
        if (!chargeHoldStartedRef.current) {
          chargeHoldStartedRef.current = true;
          sceneRef.current.beginHoldAtWorld(0, 1.15, 1.95, 0.25);
        } else {
          sceneRef.current.updateHoldAtWorld(
            0,
            1.15 + level * 0.2,
            1.95 + level * 0.65,
            0.25 + level * 0.75,
          );
        }
      }
      chargeRafRef.current = requestAnimationFrame(tick);
    };
    chargeRafRef.current = requestAnimationFrame(tick);
  };

  const releaseCharge = () => {
    if (chargeStartRef.current === null) return;
    const elapsed = performance.now() - chargeStartRef.current;
    const wasCharging = chargeHoldStartedRef.current;
    chargeStartRef.current = null;
    chargeHoldStartedRef.current = false;
    cancelAnimationFrame(chargeRafRef.current);
    setChargeLevel(0);

    if (!wasCharging) {
      // 短点：不传固定水平方向，由物理引擎生成随机水平扰动并高抛充分翻滚
      triggerThrow({ power: 0.65 + Math.random() * 0.25 });
      return;
    }

    const power = Math.max(0.45, Math.min(1, 0.45 + ((elapsed - 140) / 700) * 0.55));
    // 长按蓄力松手：向前上方抛向盘心，并带一点自然左右偏角
    const sideDrift = (Math.random() - 0.5) * 1.4;
    triggerThrow({ vx: sideDrift, vz: -(2.4 + power * 2.0), power });
  };

  const cancelCharge = () => {
    if (chargeStartRef.current === null) return;
    const wasCharging = chargeHoldStartedRef.current;
    chargeStartRef.current = null;
    chargeHoldStartedRef.current = false;
    cancelAnimationFrame(chargeRafRef.current);
    setChargeLevel(0);
    if (wasCharging) {
      sceneRef.current?.cancelHold();
    }
  };

  // 在铜盘上直接抓起铜钱并跟随指针甩出
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canThrow || !sceneRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = sceneRef.current.projectClientToTray(e.clientX - rect.left, e.clientY - rect.top);
    if (!pt) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    const now = performance.now();
    dragStartPosRef.current = pt;
    dragSamplesRef.current = [{ x: pt.x, z: pt.z, t: now }];
    setIsDragging(true);
    sceneRef.current.beginHoldAtWorld(pt.x, pt.z, DEFAULT_HOLD_HEIGHT, 0.18);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !sceneRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = sceneRef.current.projectClientToTray(e.clientX - rect.left, e.clientY - rect.top);
    if (!pt) return;

    const now = performance.now();
    const samples = dragSamplesRef.current;
    samples.push({ x: pt.x, z: pt.z, t: now });
    // 只保留最近 100ms 内的轨迹用于计算松手瞬时甩出速度
    while (samples.length > 2 && now - samples[0].t > 100) {
      samples.shift();
    }

    const prev = samples[0];
    const dtSec = Math.max(0.016, (now - prev.t) / 1000);
    const speed = Math.hypot(pt.x - prev.x, pt.z - prev.z) / dtSec;
    const lift = Math.min(2.65, DEFAULT_HOLD_HEIGHT + speed * 0.03);
    sceneRef.current.updateHoldAtWorld(pt.x, pt.z, lift, Math.min(0.65, speed * 0.04));
  };

  const handlePointerUp = () => {
    if (!isDragging) return;
    setIsDragging(false);
    const samples = dragSamplesRef.current;
    const startPos = dragStartPosRef.current;
    dragSamplesRef.current = [];
    dragStartPosRef.current = null;

    if (samples.length < 2 || !startPos) {
      // 轻点盘面：直接原地向上抛起
      triggerThrow({ vx: 0, vz: 0, power: 0.55 });
      return;
    }

    const first = samples[0];
    const last = samples[samples.length - 1];
    const dtSec = Math.max(0.02, (last.t - first.t) / 1000);
    const vx = (last.x - first.x) / dtSec;
    const vz = (last.z - first.z) / dtSec;
    const flickSpeed = Math.hypot(vx, vz);

    if (flickSpeed < 0.8) {
      // 拖动幅度很小或停住松手：从当前手部位置向盘心自然抛出
      triggerThrow({
        vx: -last.x * 0.9,
        vz: -last.z * 0.9,
        power: 0.52,
      });
      return;
    }

    const power = Math.min(1, Math.max(0.35, flickSpeed / 12));
    triggerThrow({
      vx: vx * 0.65,
      vz: vz * 0.65,
      power,
    });
  };

  const handlePointerCancel = () => {
    if (!isDragging) return;
    setIsDragging(false);
    dragSamplesRef.current = [];
    dragStartPosRef.current = null;
    sceneRef.current?.cancelHold();
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart();
  };

  return (
    <Paper
      withBorder
      radius="md"
      bg="white"
      className="workspace-panel"
      style={{
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* 顶栏：所问之事与当前进度 */}
      <Group justify="space-between" align="center" px="md" py="sm" wrap="nowrap" gap="sm">
        <Text size="sm" fw={500} truncate="end" c={phase === 'idle' ? 'dimmed' : 'dark'}>
          {phase === 'idle'
            ? '静心默念所问之事'
            : question
              ? `所问：${question}`
              : '无题起卦'}
        </Text>
        <Badge
          variant="light"
          color={phase === 'completed' ? 'teal' : 'gray'}
          size="md"
          radius="sm"
          style={{ flexShrink: 0 }}
        >
          {phase === 'idle'
            ? '待起卦'
            : phase === 'completed'
              ? viewingHistory
                ? '历史记录'
                : '六爻已成'
              : `第 ${tossIndex + 1} / 6 爻 · ${POSITION_NAMES[tossIndex]}`}
        </Badge>
      </Group>

      <Divider />

      {/* 三维物理铜盘画布 */}
      <Box
        className="stage-canvas-box"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        style={{
          cursor: isDragging ? 'grabbing' : canThrow ? 'grab' : 'default',
        }}
      >
        <div ref={hostRef} className="stage-canvas-host" />

        {phase !== 'idle' && !isThrowing && needsRetoss && (
          <Paper
            withBorder
            shadow="xs"
            radius="xl"
            px="md"
            py={6}
            bg="rgba(255, 245, 245, 0.96)"
            style={{
              position: 'absolute',
              left: '50%',
              bottom: 16,
              transform: 'translateX(-50%)',
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
              borderColor: 'var(--mantine-color-red-4)',
            }}
          >
            <Text size="sm" fw={500} c="red.8">
              铜钱立起，请重抛本爻
            </Text>
          </Paper>
        )}

        {phase !== 'idle' && lastToss && !isThrowing && !needsRetoss && !viewingHistory && (
          <Paper
            withBorder
            shadow="xs"
            radius="xl"
            px="md"
            py={6}
            bg="rgba(255, 255, 255, 0.92)"
            style={{
              position: 'absolute',
              left: '50%',
              bottom: 16,
              transform: 'translateX(-50%)',
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            <Group gap={8} align="center" wrap="nowrap">
              <Text size="sm" fw={500} className="classical-text">
                {lastToss.positionName}
              </Text>
              <Text size="xs" c="dimmed">
                ·
              </Text>
              <Text size="sm" c="dimmed">
                {lastToss.coinSummary}
              </Text>
              <Text size="xs" c="dimmed">
                ·
              </Text>
              <Text
                size="sm"
                fw={600}
                c={lastToss.isChanging ? 'red.8' : 'dark'}
                className="classical-text"
              >
                {lastToss.label}
                {lastToss.isChanging ? '（动）' : ''}
              </Text>
            </Group>
          </Paper>
        )}

        <LoadingOverlay
          visible={!ready}
          zIndex={10}
          overlayProps={{ backgroundOpacity: 0.7, blur: 1 }}
          loaderProps={{ color: 'dark', size: 'sm' }}
        />
      </Box>

      <Divider />

      {/* 底部操作栏：各阶段固定高度，避免切换时引发上方三维画布跳动 */}
      <Box
        px="md"
        py="sm"
        bg="white"
        style={{ minHeight: 66, display: 'flex', alignItems: 'center' }}
      >
        {phase === 'idle' ? (
          <form onSubmit={handleFormSubmit} className="stage-action-row" style={{ width: '100%' }}>
            <TextInput
              style={{ flex: 1, minWidth: 0 }}
              size="md"
              maxLength={80}
              value={question}
              onChange={(e) => onQuestionChange(e.currentTarget.value)}
              placeholder="输入心中所问之事，如：近期换工作是否合适"
            />
            <Button type="submit" size="md" color="dark" className="stage-action-btn" disabled={!ready}>
              开始起卦
            </Button>
          </form>
        ) : phase === 'tossing' ? (
          <div className="stage-action-row" style={{ width: '100%' }}>
            <Text size="sm" c={needsRetoss ? 'red.8' : 'dimmed'} truncate="end" style={{ minWidth: 0, flex: 1 }}>
              {isThrowing
                ? '静候铜钱落定…'
                : needsRetoss
                  ? '有铜钱立起，请重新抛掷本爻'
                  : '盘面按住甩出，或点按下方按钮抛掷'}
            </Text>
            <Button
              size="md"
              color="dark"
              className="stage-action-btn"
              disabled={!canThrow}
              onPointerDown={startCharge}
              onPointerUp={releaseCharge}
              onPointerLeave={cancelCharge}
              onPointerCancel={cancelCharge}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  triggerThrow({ power: 0.58 });
                }
              }}
              style={{ position: 'relative', overflow: 'hidden', minWidth: 116 }}
            >
              {chargeLevel > 0 && (
                <Box
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: `${Math.round(chargeLevel * 100)}%`,
                    backgroundColor: 'rgba(255, 255, 255, 0.22)',
                    pointerEvents: 'none',
                  }}
                />
              )}
              <span>{isThrowing ? '落盘中…' : needsRetoss ? '重抛铜钱' : '抛掷铜钱'}</span>
            </Button>
          </div>
        ) : (
          <div className="stage-action-row" style={{ width: '100%' }}>
            <Text size="sm" c="dimmed" truncate="end" style={{ minWidth: 0, flex: 1 }}>
              {viewingHistory
                ? '正在查阅历史记录，右侧可看卦辞与解卦。'
                : '六爻已落盘，请在右侧查阅卦辞与解卦。'}
            </Text>
            <Button
              variant="default"
              size="md"
              className="stage-action-btn"
              leftSection={<RotateCcw size={15} />}
              onClick={onReset}
            >
              重起一卦
            </Button>
          </div>
        )}
      </Box>
    </Paper>
  );
}
