'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionIcon,
  AppShell,
  Badge,
  Button,
  Container,
  Group,
  Title,
  Tooltip,
} from '@mantine/core';
import { History, Volume2, VolumeX } from 'lucide-react';
import {
  createHistoryEntry,
  loadHistory,
  prependHistoryEntry,
  removeHistoryEntry,
  restoreHistoryEntry,
  saveHistory,
  updateHistoryInterpretation,
  type DivinationHistoryEntry,
} from '@/domain/history';
import { parseInterpretation } from '@/domain/interpretation';
import {
  buildDivinationResult,
  evaluateToss,
  type YaoResult,
} from '@/domain/liuyao';
import type { TossOutcome } from '@/engine/coinPhysics';
import { requestTurnstileToken } from '@/engine/turnstile';
import type { AiInterpretState } from './AiInterpretationCard';
import { CoinStage } from './CoinStage';
import { HexagramScroll } from './HexagramScroll';
import { HistoryDrawer } from './HistoryDrawer';

interface ServerConfig {
  enabled: boolean;
  turnstileSiteKey: string | null;
}

const IDLE_AI_STATE: AiInterpretState = {
  status: 'idle',
  markdown: '',
  error: null,
};

export function LiuyaoApp() {
  const [phase, setPhase] = useState<'idle' | 'tossing' | 'completed'>('idle');
  const [question, setQuestion] = useState('');
  const [tosses, setTosses] = useState<YaoResult[]>([]);
  const [firstTossAt, setFirstTossAt] = useState<Date | null>(null);
  const [isThrowing, setIsThrowing] = useState(false);
  const [needsRetoss, setNeedsRetoss] = useState(false);
  const [muted, setMuted] = useState(false);
  const [resetToken, setResetToken] = useState(0);
  const [showTranslation, setShowTranslation] = useState(true);

  const [history, setHistory] = useState<DivinationHistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const [viewingHistory, setViewingHistory] = useState(false);

  const [serverConfig, setServerConfig] = useState<ServerConfig | null>(null);
  const [aiState, setAiState] = useState<AiInterpretState>(IDLE_AI_STATE);

  const questionRef = useRef(question);
  questionRef.current = question;
  const tossesRef = useRef<YaoResult[]>(tosses);
  const firstTossAtRef = useRef<Date | null>(firstTossAt);
  const historyRef = useRef<DivinationHistoryEntry[]>(history);
  const activeHistoryIdRef = useRef<string | null>(activeHistoryId);
  activeHistoryIdRef.current = activeHistoryId;
  const aiMarkdownRef = useRef(aiState.markdown);
  aiMarkdownRef.current = aiState.markdown;
  const abortRef = useRef<AbortController | null>(null);

  const stopInterpret = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setAiState((prev) => {
      if (prev.status !== 'verifying' && prev.status !== 'thinking' && prev.status !== 'streaming') {
        return prev;
      }
      return {
        status: prev.markdown.trim() ? 'done' : 'idle',
        markdown: prev.markdown,
        error: null,
      };
    });
  }, []);

  useEffect(() => {
    const loaded = loadHistory();
    historyRef.current = loaded;
    setHistory(loaded);

    let cancelled = false;
    fetch('/api/config', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return { enabled: false, turnstileSiteKey: null };
        const data = (await res.json()) as Partial<ServerConfig>;
        return {
          enabled: data.enabled === true,
          turnstileSiteKey: typeof data.turnstileSiteKey === 'string' ? data.turnstileSiteKey : null,
        };
      })
      .catch(() => ({ enabled: false, turnstileSiteKey: null }))
      .then((cfg) => {
        if (!cancelled) setServerConfig(cfg);
      });

    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, []);

  const isInterpreting =
    aiState.status === 'verifying' ||
    aiState.status === 'thinking' ||
    aiState.status === 'streaming';

  useEffect(() => {
    if (!isInterpreting) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isInterpreting]);

  const result = useMemo(
    () => (tosses.length === 6 ? buildDivinationResult(tosses) : null),
    [tosses],
  );

  const handleStart = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    tossesRef.current = [];
    firstTossAtRef.current = null;
    setTosses([]);
    setFirstTossAt(null);
    setIsThrowing(false);
    setNeedsRetoss(false);
    setActiveHistoryId(null);
    setViewingHistory(false);
    setAiState(IDLE_AI_STATE);
    setPhase('tossing');
  };

  const handleReset = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    tossesRef.current = [];
    firstTossAtRef.current = null;
    if (viewingHistory) {
      questionRef.current = '';
      setQuestion('');
    }
    setPhase('idle');
    setTosses([]);
    setFirstTossAt(null);
    setIsThrowing(false);
    setNeedsRetoss(false);
    setActiveHistoryId(null);
    setViewingHistory(false);
    setAiState(IDLE_AI_STATE);
    setResetToken((n) => n + 1);
  };

  const handleThrowStart = useCallback(() => {
    setNeedsRetoss(false);
    setIsThrowing(true);
    if (!firstTossAtRef.current) {
      const now = new Date();
      firstTossAtRef.current = now;
      setFirstTossAt(now);
    }
  }, []);

  const handleTossOutcome = useCallback((outcome: TossOutcome) => {
    setIsThrowing(false);
    if (outcome.status === 'invalid') {
      setNeedsRetoss(true);
      return;
    }
    setNeedsRetoss(false);
    if (tossesRef.current.length >= 6) return;

    const nextYao = evaluateToss(outcome.faces, tossesRef.current.length);
    const next = [...tossesRef.current, nextYao];
    tossesRef.current = next;
    setTosses(next);

    if (next.length === 6) {
      const startedAt = firstTossAtRef.current ?? new Date();
      firstTossAtRef.current = startedAt;
      setFirstTossAt(startedAt);
      setPhase('completed');

      const entry = createHistoryEntry({
        question: questionRef.current,
        startedAt,
        tosses: next,
      });
      const updated = prependHistoryEntry(historyRef.current, entry);
      historyRef.current = updated;
      setHistory(updated);
      setActiveHistoryId(entry.id);
      setViewingHistory(false);
      setAiState(IDLE_AI_STATE);
      saveHistory(updated);
    }
  }, []);

  const handleStartInterpret = useCallback(async () => {
    const currentTosses = tossesRef.current;
    const currentStartedAt = firstTossAtRef.current;
    if (currentTosses.length !== 6 || !currentStartedAt) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const targetHistoryId = activeHistoryIdRef.current;
    const previousMarkdown = aiMarkdownRef.current;
    const turnstileSiteKey = serverConfig?.turnstileSiteKey ?? null;

    let turnstileToken: string | null = null;
    if (turnstileSiteKey) {
      setAiState({ status: 'verifying', markdown: '', error: null });
      try {
        turnstileToken = await requestTurnstileToken(turnstileSiteKey, controller.signal);
      } catch (err) {
        if (controller.signal.aborted) return;
        setAiState({
          status: 'error',
          markdown: previousMarkdown,
          error: err instanceof Error ? err.message : '人机验证失败，请重试',
        });
        return;
      }
      if (controller.signal.aborted) return;
    }

    setAiState({ status: 'streaming', markdown: '', error: null });

    const payload = {
      question: questionRef.current,
      startedAt: currentStartedAt.getTime(),
      tosses: currentTosses.map((yao) => [yao.coins[0], yao.coins[1], yao.coins[2]]),
      turnstileToken,
    };

    let response: Response;
    try {
      response = await fetch('/api/interpret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) return;
      setAiState({
        status: 'error',
        markdown: previousMarkdown,
        error: '无法连接解卦服务，请稍后重试',
      });
      return;
    }

    if (!response.ok || !response.body) {
      let message = '解卦请求失败，请稍后重试';
      try {
        const data = (await response.json()) as { error?: string };
        if (data.error) message = data.error;
      } catch {
        // 保留默认提示
      }
      if (controller.signal.aborted) return;
      setAiState({ status: 'error', markdown: previousMarkdown, error: message });
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let streamError: string | null = null;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonText = line.slice(5).trim();
          if (!jsonText) continue;

          try {
            const event = JSON.parse(jsonText) as {
              delta?: string;
              thinking?: boolean;
              done?: boolean;
              error?: string;
            };
            if (event.error) {
              streamError = event.error;
            } else if (event.thinking && !accumulated) {
              setAiState({ status: 'thinking', markdown: '', error: null });
            } else if (typeof event.delta === 'string' && event.delta.length > 0) {
              accumulated += event.delta;
              setAiState({ status: 'streaming', markdown: accumulated, error: null });
            }
          } catch {
            // 忽略非 JSON 保活行
          }
        }
      }
    } catch {
      if (controller.signal.aborted) return;
      streamError = '解卦流中断，请重试';
    } finally {
      reader.releaseLock();
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }

    if (controller.signal.aborted) return;

    if (streamError) {
      setAiState({
        status: 'error',
        markdown: accumulated,
        error: streamError,
      });
      return;
    }

    const finalMarkdown = accumulated.trim();
    if (!finalMarkdown) {
      setAiState({
        status: 'error',
        markdown: '',
        error: '未收到解读内容，请重试',
      });
      return;
    }

    setAiState({ status: 'done', markdown: finalMarkdown, error: null });

    if (targetHistoryId) {
      const parsed = parseInterpretation(finalMarkdown);
      const updated = updateHistoryInterpretation(historyRef.current, targetHistoryId, {
        markdown: finalMarkdown,
        verdict: parsed.verdict,
        createdAt: Date.now(),
      });
      historyRef.current = updated;
      setHistory(updated);
      saveHistory(updated);
    }
  }, [serverConfig]);

  const handleSelectHistory = (entry: DivinationHistoryEntry) => {
    abortRef.current?.abort();
    abortRef.current = null;

    const restored = restoreHistoryEntry(entry);
    questionRef.current = restored.question;
    tossesRef.current = restored.tosses;
    firstTossAtRef.current = restored.firstTossAt;

    setQuestion(restored.question);
    setFirstTossAt(restored.firstTossAt);
    setTosses(restored.tosses);
    setIsThrowing(false);
    setNeedsRetoss(false);
    setPhase('completed');
    setActiveHistoryId(entry.id);
    setViewingHistory(true);
    setHistoryOpen(false);
    setAiState(
      entry.interpretation
        ? {
            status: 'done',
            markdown: entry.interpretation.markdown,
            error: null,
          }
        : IDLE_AI_STATE,
    );
    setResetToken((n) => n + 1);
  };

  const handleDeleteHistory = (id: string) => {
    const updated = removeHistoryEntry(historyRef.current, id);
    historyRef.current = updated;
    setHistory(updated);
    saveHistory(updated);
    if (activeHistoryId === id) {
      setActiveHistoryId(null);
    }
  };

  const handleClearHistory = () => {
    historyRef.current = [];
    setHistory([]);
    saveHistory([]);
    setActiveHistoryId(null);
  };

  const lastToss = tosses.length > 0 ? tosses[tosses.length - 1] : null;

  return (
    <AppShell header={{ height: 60 }} padding={0}>
      <AppShell.Header bg="white">
        <Container size="xl" h="100%">
          <Group h="100%" justify="space-between" align="center">
            <Title order={4} style={{ letterSpacing: '0.1em' }}>
              问爻
            </Title>

            <Group gap="xs" align="center">
              <Button
                variant="subtle"
                color="gray"
                size="xs"
                leftSection={<History size={16} />}
                rightSection={
                  history.length > 0 ? (
                    <Badge size="xs" variant="light" color="gray" radius="sm">
                      {history.length}
                    </Badge>
                  ) : undefined
                }
                onClick={() => setHistoryOpen(true)}
              >
                历史记录
              </Button>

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
          </Group>
        </Container>
      </AppShell.Header>

      <AppShell.Main>
        <Container size="xl" py="md">
          <div className="workspace-grid">
            <CoinStage
              phase={phase}
              viewingHistory={viewingHistory}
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
              onThrowStart={handleThrowStart}
              onTossOutcome={handleTossOutcome}
            />

            <HexagramScroll
              key={resetToken}
              phase={phase}
              question={question}
              firstTossAt={firstTossAt}
              tosses={tosses}
              result={result}
              showTranslation={showTranslation}
              onToggleTranslation={setShowTranslation}
              aiAvailable={serverConfig ? serverConfig.enabled : null}
              aiState={aiState}
              onStartInterpret={handleStartInterpret}
              onStopInterpret={stopInterpret}
            />
          </div>
        </Container>
      </AppShell.Main>

      <HistoryDrawer
        opened={historyOpen}
        onClose={() => setHistoryOpen(false)}
        entries={history}
        activeId={activeHistoryId}
        onSelect={handleSelectHistory}
        onDelete={handleDeleteHistory}
        onClearAll={handleClearHistory}
      />
    </AppShell>
  );
}
