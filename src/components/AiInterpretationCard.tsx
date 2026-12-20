'use client';

import { Fragment, useMemo } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
} from '@mantine/core';
import {
  AlertTriangle,
  Compass,
  ListChecks,
  RefreshCw,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  parseInterpretation,
  type InterpretationSection,
} from '@/domain/interpretation';

export interface AiInterpretState {
  status: 'idle' | 'verifying' | 'thinking' | 'streaming' | 'done' | 'error';
  markdown: string;
  error: string | null;
}

interface AiInterpretationCardProps {
  available: boolean | null;
  state: AiInterpretState;
  onStart: () => void;
  onStop: () => void;
}

/** 轻量行内加粗渲染（纯 React 节点，无 HTML 注入风险）。 */
function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <Text key={idx} component="span" fw={600} c="dark">
          {part.slice(2, -2)}
        </Text>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function renderSectionBody(body: string) {
  const rawLines = body.split('\n');
  const blocks: Array<
    | { kind: 'paragraph'; text: string }
    | { kind: 'list'; items: string[] }
  > = [];

  let currentList: string[] | null = null;
  const flushList = () => {
    if (currentList && currentList.length > 0) {
      blocks.push({ kind: 'list', items: currentList });
    }
    currentList = null;
  };

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }
    const listMatch = /^(?:[-*•]|\d+[.、)])\s+(.+)$/.exec(line);
    if (listMatch) {
      if (!currentList) currentList = [];
      currentList.push(listMatch[1]);
    } else {
      flushList();
      blocks.push({ kind: 'paragraph', text: line });
    }
  }
  flushList();

  return (
    <Stack gap={6}>
      {blocks.map((block, bIdx) =>
        block.kind === 'paragraph' ? (
          <Text key={bIdx} size="sm" lh={1.7} c="dark.7">
            {renderInlineBold(block.text)}
          </Text>
        ) : (
          <Stack key={bIdx} gap={6}>
            {block.items.map((item, iIdx) => (
              <Group key={iIdx} gap={8} align="flex-start" wrap="nowrap">
                <Text size="xs" c="dimmed" fw={600} style={{ lineHeight: 1.85, flexShrink: 0 }}>
                  ·
                </Text>
                <Text size="sm" lh={1.65} c="dark.7" style={{ flex: 1, minWidth: 0 }}>
                  {renderInlineBold(item)}
                </Text>
              </Group>
            ))}
          </Stack>
        ),
      )}
    </Stack>
  );
}

function SectionCard({ section }: { section: InterpretationSection }) {
  const isRisk = section.key === 'risks';
  const isAction = section.key === 'actions';
  const isJudgment = section.key === 'judgment';

  const icon = isRisk ? (
    <AlertTriangle size={13} color="var(--mantine-color-red-8)" />
  ) : isAction ? (
    <ListChecks size={13} color="var(--mantine-color-dark-6)" />
  ) : (
    <Compass size={13} color="var(--mantine-color-dark-6)" />
  );

  return (
    <Paper
      radius="sm"
      p="sm"
      withBorder={!isRisk}
      bg={isRisk ? 'red.0' : isJudgment ? 'gray.0' : 'white'}
      style={{
        borderLeft: isRisk
          ? '3px solid var(--mantine-color-red-8)'
          : isJudgment
            ? '3px solid var(--mantine-color-dark-7)'
            : undefined,
      }}
    >
      <Group gap={6} align="center" mb={6}>
        {icon}
        <Text size="xs" fw={600} c={isRisk ? 'red.9' : 'dark'}>
          {section.title}
        </Text>
      </Group>
      {section.body ? (
        renderSectionBody(section.body)
      ) : (
        <Text size="xs" c="dimmed">
          生成中…
        </Text>
      )}
    </Paper>
  );
}

export function AiInterpretationCard({
  available,
  state,
  onStart,
  onStop,
}: AiInterpretationCardProps) {
  const parsed = useMemo(
    () => (state.markdown ? parseInterpretation(state.markdown) : null),
    [state.markdown],
  );

  const isBusy =
    state.status === 'verifying' ||
    state.status === 'thinking' ||
    state.status === 'streaming';
  const hasContent = Boolean(parsed && (parsed.verdict || parsed.sections.length > 0));

  return (
    <Box w="100%">
      <Group justify="space-between" align="center" mb={6} gap="xs" wrap="nowrap">
        <Group gap={6} align="center">
          <Sparkles size={13} color="var(--mantine-color-dark-6)" />
          <Text size="xs" fw={600} c="dimmed">
            AI 解卦
          </Text>
          {isBusy && (
            <Badge size="xs" variant="light" color="dark" radius="sm">
              {state.status === 'verifying'
                ? '校验中'
                : state.status === 'thinking'
                  ? '推演中'
                  : '解读中'}
            </Badge>
          )}
        </Group>

        {isBusy ? (
          <Button
            size="xs"
            variant="default"
            leftSection={<Square size={11} />}
            onClick={onStop}
          >
            停止生成
          </Button>
        ) : hasContent ? (
          <Button
            size="xs"
            variant="subtle"
            color="gray"
            leftSection={<RefreshCw size={12} />}
            disabled={available === false}
            onClick={onStart}
          >
            重新解卦
          </Button>
        ) : (
          <Button
            size="xs"
            color="dark"
            leftSection={<Sparkles size={13} />}
            disabled={available === false}
            onClick={onStart}
          >
            开始解卦
          </Button>
        )}
      </Group>

      {state.status === 'error' && state.error && (
        <Alert
          variant="light"
          color="red"
          radius="sm"
          py={8}
          px="sm"
          mb={hasContent ? 'xs' : 0}
        >
          <Group justify="space-between" align="center" gap="xs" wrap="nowrap">
            <Text size="xs" lh={1.5}>
              {state.error}
            </Text>
            {available !== false && (
              <Button
                size="compact-xs"
                variant="light"
                color="red"
                onClick={onStart}
                style={{ flexShrink: 0 }}
              >
                重试
              </Button>
            )}
          </Group>
        </Alert>
      )}

      {!hasContent && isBusy && (
        <Paper bg="gray.0" radius="sm" p="sm" withBorder>
          <Group gap="xs" align="center">
            <Loader size={14} color="dark" />
            <Text size="xs" c="dimmed">
              {state.status === 'verifying'
                ? '正在校验请求…'
                : state.status === 'thinking'
                  ? '正在推演卦象与动变关系…'
                  : '正在结合本卦、动爻与变卦生成解读…'}
            </Text>
          </Group>
        </Paper>
      )}

      {!hasContent && !isBusy && state.status !== 'error' && (
        <Paper bg="gray.0" radius="sm" px="sm" py="xs" withBorder>
          <Text size="xs" c="dimmed" lh={1.6}>
            {available === false
              ? '当前环境未启用在线解卦，可复制下方提示词到常用 AI 工具解读。'
              : '点击「开始解卦」获取结合所问、本卦与变卦的结构化解读。'}
          </Text>
        </Paper>
      )}

      {hasContent && parsed && (
        <Stack gap="xs" w="100%">
          {parsed.verdict && (
            <Paper
              radius="sm"
              px="sm"
              py="xs"
              withBorder
              bg="#fbf7f0"
              style={{ borderColor: '#e5d9c3' }}
            >
              <Group gap="xs" align="baseline" wrap="wrap">
                <Text size="xs" fw={600} c="dimmed">
                  总断
                </Text>
                <Text size="md" fw={600} className="classical-text" c="dark">
                  {parsed.verdict}
                </Text>
              </Group>
            </Paper>
          )}

          {parsed.sections.map((section, idx) => (
            <SectionCard key={`${section.key}-${idx}`} section={section} />
          ))}
        </Stack>
      )}
    </Box>
  );
}
