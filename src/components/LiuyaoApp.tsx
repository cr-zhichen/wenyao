'use client';

import { useCallback, useMemo, useState } from 'react';
import { ActionIcon, AppShell, Container, Grid, Group, Title, Tooltip } from '@mantine/core';
import { Volume2, VolumeX } from 'lucide-react';
import {
  buildDivinationResult,
  evaluateToss,
  type YaoResult,
} from '@/domain/liuyao';
import type { TossOutcome } from '@/engine/coinPhysics';
import { CoinStage } from './CoinStage';
import { HexagramScroll } from './HexagramScroll';

export function LiuyaoApp() {
  const [phase, setPhase] = useState<'idle' | 'tossing' | 'completed'>('idle');
  const [question, setQuestion] = useState('');
  const [tosses, setTosses] = useState<YaoResult[]>([]);
  const [firstTossAt, setFirstTossAt] = useState<Date | null>(null);
  const [isThrowing, setIsThrowing] = useState(false);
  const [needsRetoss, setNeedsRetoss] = useState(false);
  const [muted, setMuted] = useState(false);
  const [resetToken, setResetToken] = useState(0);

  const result = useMemo(
    () => (tosses.length === 6 ? buildDivinationResult(tosses) : null),
    [tosses],
  );

  const handleStart = () => {
    setTosses([]);
    setFirstTossAt(null);
    setIsThrowing(false);
    setNeedsRetoss(false);
    setPhase('tossing');
  };

  const handleReset = () => {
    setPhase('idle');
    setTosses([]);
    setFirstTossAt(null);
    setIsThrowing(false);
    setNeedsRetoss(false);
    setResetToken((n) => n + 1);
  };

  const handleTossOutcome = useCallback((outcome: TossOutcome) => {
    setIsThrowing(false);
    if (outcome.status === 'invalid') {
      setNeedsRetoss(true);
      return;
    }
    setNeedsRetoss(false);
    setTosses((prev) => {
      if (prev.length >= 6) return prev;
      const nextYao = evaluateToss(outcome.faces, prev.length);
      const next = [...prev, nextYao];
      if (next.length === 6) {
        setPhase('completed');
      }
      return next;
    });
  }, []);

  const lastToss = tosses.length > 0 ? tosses[tosses.length - 1] : null;

  return (
    <AppShell header={{ height: 60 }} padding={0}>
      <AppShell.Header bg="white">
        <Container size="xl" h="100%">
          <Group h="100%" justify="space-between" align="center">
            <Title order={4} style={{ letterSpacing: '0.1em' }}>
              问爻
            </Title>

            <Tooltip label={muted ? '开启音效' : '关闭音效'} withArrow>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="lg"
                aria-label={muted ? '开启音效' : '关闭音效'}
                onClick={() => setMuted((prev) => !prev)}
              >
                {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </ActionIcon>
            </Tooltip>
          </Group>
        </Container>
      </AppShell.Header>

      <AppShell.Main>
        <Container size="xl" py="lg">
          <Grid gutter="lg" align="stretch">
            <Grid.Col span={{ base: 12, md: 7 }}>
              <CoinStage
                phase={phase}
                question={question}
                onQuestionChange={setQuestion}
                onStart={handleStart}
                onReset={handleReset}
                tossIndex={tosses.length}
                isThrowing={isThrowing}
                needsRetoss={needsRetoss}
                lastToss={lastToss}
                muted={muted}
                resetToken={resetToken}
                onThrowStart={() => {
                  setNeedsRetoss(false);
                  setIsThrowing(true);
                  setFirstTossAt((prev) => prev ?? new Date());
                }}
                onTossOutcome={handleTossOutcome}
              />
            </Grid.Col>

            <Grid.Col span={{ base: 12, md: 5 }}>
              <HexagramScroll
                key={resetToken}
                phase={phase}
                question={question}
                firstTossAt={firstTossAt}
                tosses={tosses}
                result={result}
              />
            </Grid.Col>
          </Grid>
        </Container>
      </AppShell.Main>
    </AppShell>
  );
}
