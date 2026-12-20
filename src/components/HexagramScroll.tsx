'use client';

import { useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  CopyButton,
  Divider,
  Group,
  Paper,
  Progress,
  ScrollArea,
  Stack,
  Switch,
  Tabs,
  Text,
  Title,
} from '@mantine/core';
import { ArrowRight, Check, Clock, Copy } from 'lucide-react';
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
  const [activeTab, setActiveTab] = useState<'primary' | 'changed'>('primary');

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

  if (phase === 'completed' && result) {
    const showingChanged = activeTab === 'changed' && result.changed !== null;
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

    return (
      <Paper
        withBorder
        radius="md"
        p="md"
        bg="white"
        className="workspace-panel"
        style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        <Group justify="space-between" align="center" mb={6} wrap="nowrap">
          <Title order={3} size="h4">
            {currentHexagram.unicodeSymbol} 第{currentHexagram.number}卦 · {currentHexagram.fullName}
          </Title>
          <Badge variant="light" color={showingChanged ? 'red' : 'dark'} radius="sm">
            {showingChanged ? '变卦' : '本卦'}
          </Badge>
        </Group>

        <Stack gap={4} mb="md">
          {question && (
            <Text size="sm" c="dimmed">
              所问：{question}
            </Text>
          )}
          {timeInfo && (
            <Group gap={6} align="flex-start" wrap="nowrap">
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
        </Stack>

        {/* 本卦与变卦卦象对照：严格对称居中栅格 */}
        <Paper bg="gray.0" radius="md" py="sm" px="md" mb="md" withBorder>
          <Box
            style={{
              display: 'grid',
              gridTemplateColumns: result.changed ? '1fr auto 1fr' : '1fr',
              alignItems: 'center',
              justifyItems: 'center',
              gap: 12,
            }}
          >
            <Stack gap={6} align="center">
              <Text size="xs" c="dimmed">
                本卦
              </Text>
              <HexagramGlyph
                bits={codeToBits(result.primary.code)}
                changingMap={changingMap}
                width={76}
              />
              <Text size="sm" fw={600} className="classical-text">
                {result.primary.fullName}
              </Text>
            </Stack>

            {result.changed && (
              <>
                <ArrowRight size={18} color="#9e2b23" />
                <Stack gap={6} align="center">
                  <Text size="xs" c="dimmed">
                    变卦
                  </Text>
                  <HexagramGlyph bits={codeToBits(result.changed.code)} width={76} />
                  <Text size="sm" fw={600} className="classical-text">
                    {result.changed.fullName}
                  </Text>
                </Stack>
              </>
            )}
          </Box>
        </Paper>

        {result.changed && (
          <Tabs
            value={activeTab}
            onChange={(val) => setActiveTab((val as 'primary' | 'changed') || 'primary')}
            mb="md"
          >
            <Tabs.List grow>
              <Tabs.Tab value="primary">本卦 · {result.primary.fullName}</Tabs.Tab>
              <Tabs.Tab value="changed">变卦 · {result.changed.fullName}</Tabs.Tab>
            </Tabs.List>
          </Tabs>
        )}

        <Alert
          variant="light"
          color={result.changingIndices.length > 0 ? 'red' : 'gray'}
          radius="sm"
          py={8}
          px="sm"
          mb="md"
        >
          <Text size="xs" lh={1.5}>
            {result.focus.summary}
          </Text>
        </Alert>

        <ScrollArea type="hover" style={{ flex: 1, minHeight: 0 }}>
          <Stack gap="lg" w="100%" pb="xs">
            <AiInterpretationCard
              available={aiAvailable}
              state={aiState}
              onStart={onStartInterpret}
              onStop={onStopInterpret}
            />

            <Divider />

            <HexagramDetail
              hexagram={currentHexagram}
              highlightedLines={highlightedLines}
              changingLines={changingLines}
              highlightAllChanging={!showingChanged && result.focus.useAllChangingText}
              showTranslation={showTranslation}
              onToggleTranslation={onToggleTranslation}
            />

            <Divider />

            <Box w="100%">
              <Group justify="space-between" align="center" mb="xs">
                <Text size="xs" fw={600} c="dimmed">
                  AI 解卦提示词
                </Text>
                <CopyButton value={aiPrompt} timeout={2000}>
                  {({ copied, copy }) => (
                    <Button
                      size="xs"
                      variant={copied ? 'light' : 'default'}
                      color={copied ? 'teal' : 'dark'}
                      leftSection={copied ? <Check size={13} /> : <Copy size={13} />}
                      onClick={copy}
                    >
                      {copied ? '已复制提示词' : '复制提示词'}
                    </Button>
                  )}
                </CopyButton>
              </Group>

              <Paper
                bg="gray.0"
                withBorder
                radius="sm"
                p="sm"
                style={{ maxHeight: 180, overflowY: 'auto' }}
              >
                <Text
                  size="xs"
                  c="dimmed"
                  lh={1.65}
                  style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                >
                  {aiPrompt}
                </Text>
              </Paper>
            </Box>
          </Stack>
        </ScrollArea>
      </Paper>
    );
  }

  return (
    <Paper
      withBorder
      radius="md"
      p="md"
      bg="white"
      className="workspace-panel"
      style={{ display: 'flex', flexDirection: 'column' }}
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

      <Divider my="md" />

      <Group justify="space-between" align="center" gap="xs" wrap="wrap">
        <Text size="xs" c="dimmed">
          金色字面（乾隆通寶）· 青灰背面（古纹）
        </Text>
        <Text size="xs" c="dimmed">
          三背老阳 ○ · 三字老阴 ×
        </Text>
      </Group>
    </Paper>
  );
}
