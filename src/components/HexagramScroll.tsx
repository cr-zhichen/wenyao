'use client';

import { useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Divider,
  Group,
  Paper,
  Progress,
  ScrollArea,
  SegmentedControl,
  Stack,
  Switch,
  Tabs,
  Text,
  Title,
} from '@mantine/core';
import { ArrowRight, Clock } from 'lucide-react';
import { TRIGRAMS, type Hexagram } from '@/data/hexagrams';
import {
  POSITION_NAMES,
  type DivinationResult,
  type YaoResult,
} from '@/domain/liuyao';
import { buildAiDivinationPrompt, formatDivinationTime } from '@/domain/prompt';
import { AiInterpretationCard, type AiInterpretState } from './AiInterpretationCard';
import { HexagramGlyph, SingleYaoBar } from './HexagramGlyph';

interface HexagramScrollProps {
  phase: 'idle' | 'tossing' | 'completed';
  question: string;
  firstTossAt: Date | null;
  tosses: readonly YaoResult[];
  result: DivinationResult | null;
  showTranslation: boolean;
  onToggleTranslation: (checked: boolean) => void;
  aiAvailable: boolean | null;
  aiState: AiInterpretState;
  onStartInterpret: () => void;
  onStopInterpret: () => void;
}

function codeToBits(code: string): boolean[] {
  return [...code].map((c) => c === '1');
}

function HexagramDetail({
  hexagram,
  highlightedLines,
  changingLines,
  highlightAllChanging,
  showTranslation,
  onToggleTranslation,
}: {
  hexagram: Hexagram;
  highlightedLines: ReadonlySet<number>;
  changingLines: ReadonlySet<number>;
  highlightAllChanging: boolean;
  showTranslation: boolean;
  onToggleTranslation: (checked: boolean) => void;
}) {
  const upper = TRIGRAMS[hexagram.upper];
  const lower = TRIGRAMS[hexagram.lower];

  return (
    <Stack gap="md" w="100%">
      <Box w="100%">
        <Group justify="space-between" align="center" mb={6} gap="xs" wrap="nowrap">
          <Text size="xs" fw={600} c="dimmed">
            卦辞 · {upper.symbol}上{upper.name}下{lower.name}
            {lower.symbol}
          </Text>
          <Switch
            size="xs"
            color="dark"
            label="白话"
            checked={showTranslation}
            onChange={(e) => onToggleTranslation(e.currentTarget.checked)}
            styles={{ label: { paddingLeft: 6, fontSize: 12, color: 'var(--mantine-color-dimmed)' } }}
          />
        </Group>
        <Paper bg="gray.0" radius="sm" p="sm" withBorder w="100%">
          <Text size="md" lh={1.75} className="classical-text">
            {hexagram.judgment}
          </Text>
          {showTranslation && (
            <Text size="sm" c="dimmed" lh={1.65} mt={6}>
              {hexagram.translation.judgment}
            </Text>
          )}
        </Paper>
      </Box>

      <Box w="100%">
        <Text size="xs" fw={600} c="dimmed" mb={6}>
          六爻爻辞
        </Text>
        <Stack gap={6} w="100%">
          {hexagram.lines.map((lineText, idx) => {
            const isHighlighted = highlightedLines.has(idx);
            const isChanging = changingLines.has(idx);
            return (
              <Paper
                key={idx}
                radius="sm"
                px="sm"
                py="xs"
                w="100%"
                bg={isHighlighted ? 'red.0' : 'gray.0'}
                style={{
                  borderLeft: isHighlighted
                    ? '3px solid var(--mantine-color-red-8)'
                    : '3px solid transparent',
                }}
              >
                <Group justify="space-between" align="flex-start" gap="xs" wrap="nowrap">
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      size="sm"
                      lh={1.7}
                      fw={isHighlighted ? 600 : 400}
                      className="classical-text"
                    >
                      {lineText}
                    </Text>
                    {showTranslation && (
                      <Text size="xs" c="dimmed" lh={1.6} mt={3}>
                        {hexagram.translation.lines[idx]}
                      </Text>
                    )}
                  </Box>
                  {isChanging && (
                    <Badge
                      size="xs"
                      color="red"
                      variant="light"
                      radius="sm"
                      style={{ flexShrink: 0, marginTop: 3 }}
                    >
                      动爻
                    </Badge>
                  )}
                </Group>
              </Paper>
            );
          })}
          {hexagram.allChangingText && (
            <Paper
              radius="sm"
              px="sm"
              py="xs"
              w="100%"
              bg={highlightAllChanging ? 'red.0' : 'gray.0'}
              style={{
                borderLeft: highlightAllChanging
                  ? '3px solid var(--mantine-color-red-8)'
                  : '3px solid transparent',
              }}
            >
              <Group justify="space-between" align="flex-start" gap="xs" wrap="nowrap">
                <Box style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    size="sm"
                    lh={1.7}
                    fw={highlightAllChanging ? 600 : 400}
                    className="classical-text"
                  >
                    {hexagram.allChangingText}
                  </Text>
                  {showTranslation && hexagram.translation.allChangingText && (
                    <Text size="xs" c="dimmed" lh={1.6} mt={3}>
                      {hexagram.translation.allChangingText}
                    </Text>
                  )}
                </Box>
                {highlightAllChanging && (
                  <Badge
                    size="xs"
                    color="red"
                    variant="light"
                    radius="sm"
                    style={{ flexShrink: 0, marginTop: 3 }}
                  >
                    主看
                  </Badge>
                )}
              </Group>
            </Paper>
          )}
        </Stack>
      </Box>
    </Stack>
  );
}

export function HexagramScroll({
  phase,
  question,
  firstTossAt,
  tosses,
  result,
  showTranslation,
  onToggleTranslation,
  aiAvailable,
  aiState,
  onStartInterpret,
  onStopInterpret,
}: HexagramScrollProps) {
  const [viewMode, setViewMode] = useState<'texts' | 'ai'>(() =>
    aiState.markdown || aiState.status !== 'idle' ? 'ai' : 'texts',
  );
  const [hexTab, setHexTab] = useState<'primary' | 'changed'>('primary');

  const timeInfo = useMemo(
    () => (firstTossAt ? formatDivinationTime(firstTossAt) : null),
    [firstTossAt],
  );

  const aiPrompt = useMemo(
    () =>
      result
        ? buildAiDivinationPrompt({
            result,
            question,
            startedAt: firstTossAt,
          })
        : '',
    [result, question, firstTossAt],
  );

  const handleTriggerInterpret = () => {
    setViewMode('ai');
    onStartInterpret();
  };

  if (phase === 'completed' && result) {
    const showingChanged = hexTab === 'changed' && result.changed !== null;
    const currentHexagram = showingChanged && result.changed ? result.changed : result.primary;

    const changingMap = new Map<number, 'old_yang' | 'old_yin'>();
    result.lines.forEach((line) => {
      if (line.kind === 'old_yang' || line.kind === 'old_yin') {
        changingMap.set(line.index, line.kind);
      }
    });

    const highlightedLines = new Set(
      showingChanged ? result.focus.changedLineIndices : result.focus.primaryLineIndices,
    );
    const changingLines = new Set(showingChanged ? [] : result.changingIndices);

    const isAiBusy =
      aiState.status === 'verifying' ||
      aiState.status === 'thinking' ||
      aiState.status === 'streaming';

    return (
      <Paper
        withBorder
        radius="md"
        p="md"
        bg="white"
        className="workspace-panel"
        style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        {/* 纯净卦象标题与元信息 */}
        <Box mb={10}>
          <Group gap={6} align="center" wrap="wrap">
            <Title order={3} size="h4" className="classical-text">
              {result.primary.unicodeSymbol} 第{result.primary.number}卦 · {result.primary.fullName}
            </Title>
            {result.changed && (
              <>
                <ArrowRight size={14} color="#9e2b23" style={{ flexShrink: 0 }} />
                <Text size="sm" fw={600} className="classical-text" c="dark">
                  {result.changed.unicodeSymbol} {result.changed.fullName}
                </Text>
              </>
            )}
          </Group>

          <Stack gap={2} mt={4}>
            {question && (
              <Text size="xs" c="dark.6" lineClamp={1}>
                所问：{question}
              </Text>
            )}
            {timeInfo && (
              <Group gap={5} align="center" wrap="nowrap">
                <Clock
                  size={12}
                  color="var(--mantine-color-dimmed)"
                  style={{ flexShrink: 0 }}
                />
                <Text size="xs" c="dimmed" truncate="end">
                  {timeInfo.displayText}
                </Text>
              </Group>
            )}
          </Stack>
        </Box>

        {/* 紧凑双卦图示条 */}
        <Paper
          radius="sm"
          py={8}
          px="md"
          mb="sm"
          style={{
            backgroundColor: '#faf8f4',
            border: '1px solid #ece7de',
          }}
        >
          <Box
            style={{
              display: 'grid',
              gridTemplateColumns: result.changed ? '1fr auto 1fr' : '1fr',
              alignItems: 'center',
              justifyItems: 'center',
              gap: 10,
            }}
          >
            <Group gap={10} align="center" wrap="nowrap">
              <HexagramGlyph
                bits={codeToBits(result.primary.code)}
                changingMap={changingMap}
                width={46}
              />
              <Stack gap={0}>
                <Text size="10px" c="dimmed" lh={1.3}>
                  本卦
                </Text>
                <Text size="sm" fw={600} className="classical-text">
                  {result.primary.fullName}
                </Text>
              </Stack>
            </Group>

            {result.changed && (
              <>
                <ArrowRight size={15} color="#9e2b23" />
                <Group gap={10} align="center" wrap="nowrap">
                  <HexagramGlyph bits={codeToBits(result.changed.code)} width={46} />
                  <Stack gap={0}>
                    <Text size="10px" c="dimmed" lh={1.3}>
                      变卦
                    </Text>
                    <Text size="sm" fw={600} className="classical-text">
                      {result.changed.fullName}
                    </Text>
                  </Stack>
                </Group>
              </>
            )}
          </Box>
        </Paper>

        {/* 完整干净的双栏页签：仅在推演中显示脉冲点，完成后保持干净 */}
        <Tabs
          value={viewMode}
          onChange={(val) => setViewMode((val as 'texts' | 'ai') || 'texts')}
          mb="sm"
        >
          <Tabs.List grow>
            <Tabs.Tab value="texts">卦辞爻辞</Tabs.Tab>
            <Tabs.Tab value="ai">
              <Group gap={6} justify="center" align="center" wrap="nowrap">
                <span>AI 解卦</span>
                {isAiBusy && <Box className="interp-pulse-dot" />}
              </Group>
            </Tabs.Tab>
          </Tabs.List>
        </Tabs>

        {/* 宽敞独立的滚动阅读画布（隐藏滚动条，保持左右边距齐整） */}
        <ScrollArea type="never" style={{ flex: 1, minHeight: 0 }}>
          {viewMode === 'ai' ? (
            <Box pb="xs">
              <AiInterpretationCard
                available={aiAvailable}
                state={aiState}
                aiPrompt={aiPrompt}
                onStart={handleTriggerInterpret}
                onStop={onStopInterpret}
              />
            </Box>
          ) : (
            <Stack gap="md" w="100%" pb="xs">
              <Alert
                variant="light"
                color={result.changingIndices.length > 0 ? 'red' : 'gray'}
                radius="sm"
                py={8}
                px="sm"
              >
                <Text size="xs" lh={1.5}>
                  {result.focus.summary}
                </Text>
              </Alert>

              {result.changed && (
                <SegmentedControl
                  fullWidth
                  size="xs"
                  value={hexTab}
                  onChange={(val) => setHexTab(val as 'primary' | 'changed')}
                  data={[
                    { label: `本卦 · ${result.primary.fullName}`, value: 'primary' },
                    { label: `变卦 · ${result.changed.fullName}`, value: 'changed' },
                  ]}
                />
              )}

              <HexagramDetail
                hexagram={currentHexagram}
                highlightedLines={highlightedLines}
                changingLines={changingLines}
                highlightAllChanging={!showingChanged && result.focus.useAllChangingText}
                showTranslation={showTranslation}
                onToggleTranslation={onToggleTranslation}
              />
            </Stack>
          )}
        </ScrollArea>
      </Paper>
    );
  }

  return (
    <Paper
      withBorder
      radius="md"
      bg="white"
      className="workspace-panel"
      style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
    >
      <Box
        px="md"
        pt="md"
        pb="sm"
        style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
      >
        <Group justify="space-between" align="baseline" mb="xs">
          <Title order={3} size="h4">
            六爻排盘
          </Title>
          <Text size="xs" c="dimmed">
            自初爻至上爻 · {tosses.length} / 6
          </Text>
        </Group>

        {timeInfo && (
          <Group gap={6} align="flex-start" mb="xs" wrap="nowrap">
            <Clock
              size={13}
              color="var(--mantine-color-dimmed)"
              style={{ flexShrink: 0, marginTop: 2 }}
            />
            <Text size="xs" c="dimmed" style={{ flex: 1, minWidth: 0 }}>
              首抛时间：{timeInfo.displayText}
            </Text>
          </Group>
        )}

        <Progress value={(tosses.length / 6) * 100} size="xs" color="dark" radius="xl" mb="md" />

        <Stack gap="xs" style={{ flex: 1 }}>
          {[5, 4, 3, 2, 1, 0].map((idx) => {
            const yao = tosses[idx];
            const isNext = phase === 'tossing' && tosses.length === idx;
            return (
              <Paper
                key={idx}
                withBorder
                radius="sm"
                px="xs"
                py={10}
                bg={isNext ? 'gray.0' : 'white'}
                style={{
                  borderColor: isNext ? 'var(--mantine-color-dark-4)' : undefined,
                }}
              >
                <Group justify="space-between" align="center" wrap="nowrap" gap="xs">
                  <Text
                    w={34}
                    size="sm"
                    c={yao || isNext ? 'dark' : 'dimmed'}
                    fw={isNext ? 600 : 400}
                    style={{ flexShrink: 0 }}
                  >
                    {POSITION_NAMES[idx]}
                  </Text>

                  <Box style={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center' }}>
                    {yao ? (
                      <SingleYaoBar yao={yao} />
                    ) : (
                      <Divider variant="dashed" w={76} color="gray.4" />
                    )}
                  </Box>

                  <Group
                    gap={3}
                    align="center"
                    justify="flex-end"
                    wrap="nowrap"
                    miw={104}
                    style={{ flexShrink: 0 }}
                  >
                    {yao ? (
                      <>
                        {yao.coins.map((face, cIdx) => (
                          <Badge
                            key={cIdx}
                            size="xs"
                            circle
                            variant={face === 'obverse' ? 'light' : 'filled'}
                            color={face === 'obverse' ? 'yellow' : 'gray'}
                          >
                            {face === 'obverse' ? '字' : '背'}
                          </Badge>
                        ))}
                        <Text
                          size="sm"
                          w={34}
                          ta="right"
                          fw={yao.isChanging ? 600 : 500}
                          c={yao.isChanging ? 'red.8' : 'dark'}
                          className="classical-text"
                        >
                          {yao.label}
                        </Text>
                      </>
                    ) : (
                      <Text size="xs" c="dimmed">
                        {isNext ? '待抛掷' : '—'}
                      </Text>
                    )}
                  </Group>
                </Group>
              </Paper>
            );
          })}
        </Stack>
      </Box>

      <Divider />

      <Box
        px="md"
        py="sm"
        bg="white"
        style={{ minHeight: 66, display: 'flex', alignItems: 'center' }}
      >
        <Group justify="space-between" align="center" gap="xs" w="100%" wrap="wrap">
          <Text size="xs" c="dimmed">
            金色字面（乾隆通寶）· 青灰背面（古纹）
          </Text>
          <Text size="xs" c="dimmed">
            三背老阳 ○ · 三字老阴 ×
          </Text>
        </Group>
      </Box>
    </Paper>
  );
}
