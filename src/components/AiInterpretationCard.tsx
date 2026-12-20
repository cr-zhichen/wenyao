'use client';

import { Fragment, useMemo } from 'react';
import {
  Alert,
  Box,
  Button,
  CopyButton,
  Divider,
  Group,
  Paper,
  Stack,
  Text,
} from '@mantine/core';
import { Check, Copy, RefreshCw, Sparkles, Square } from 'lucide-react';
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
  aiPrompt: string;
  onStart: () => void;
  onStop: () => void;
}

/** 轻量行内加粗渲染（纯 React 节点，无 HTML 注入风险）。 */
function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <Text key={idx} component="span" fw={600} c="#161513">
          {part.slice(2, -2)}
        </Text>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

/**
 * 列表条目渲染：自动识别「短标题：正文」结构，突出引导词而不堆砌边框。
 */
function renderListItemText(text: string) {
  if (!text.includes('**')) {
    const colonIdx = text.indexOf('：');
    if (colonIdx > 0 && colonIdx <= 22 && colonIdx < text.length - 1) {
      return (
        <>
          <Text component="span" fw={600} c="#161513">
            {text.slice(0, colonIdx + 1)}
          </Text>
          {text.slice(colonIdx + 1)}
        </>
      );
    }
  }
  return renderInlineBold(text);
}

function parseBlocks(body: string) {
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

  return blocks;
}

function SectionBlock({
  section,
  isFirst,
}: {
  section: InterpretationSection;
  isFirst: boolean;
}) {
  const isRisk = section.key === 'risks';
  const isAction = section.key === 'actions';
  const blocks = useMemo(() => parseBlocks(section.body), [section.body]);

  const content =
    blocks.length === 0 ? (
      <Text size="xs" c="dimmed">
        推演书写中…
      </Text>
    ) : (
      <Stack gap={10}>
        {blocks.map((block, bIdx) => {
          if (block.kind === 'paragraph') {
            return (
              <Text key={bIdx} size="sm" lh={1.85} c="#2c2a27">
                {renderInlineBold(block.text)}
              </Text>
            );
          }

          return (
            <Stack key={bIdx} gap={10}>
              {block.items.map((item, iIdx) => (
                <Group key={iIdx} gap={10} align="flex-start" wrap="nowrap">
                  {isAction ? (
                    <Text
                      size="xs"
                      fw={600}
                      c="#8c7355"
                      style={{
                        fontVariantNumeric: 'tabular-nums',
                        lineHeight: '25px',
                        minWidth: 18,
                        flexShrink: 0,
                      }}
                    >
                      {String(iIdx + 1).padStart(2, '0')}
                    </Text>
                  ) : (
                    <Box
                      style={{
                        width: 5,
                        height: 5,
                        borderRadius: 999,
                        backgroundColor: isRisk ? '#9e2b23' : '#9c9488',
                        marginTop: 10,
                        flexShrink: 0,
                      }}
                    />
                  )}
                  <Text size="sm" lh={1.8} c="#2c2a27" style={{ flex: 1, minWidth: 0 }}>
                    {renderListItemText(item)}
                  </Text>
                </Group>
              ))}
            </Stack>
          );
        })}
      </Stack>
    );

  if (isRisk) {
    return (
      <Box
        mt={isFirst ? 0 : 4}
        px="md"
        py="sm"
        style={{
          backgroundColor: '#fcf8f6',
          border: '1px solid #f0e2dd',
          borderRadius: 8,
        }}
      >
        <Group gap={8} align="center" mb={8}>
          <Box
            style={{
              width: 10,
              height: 2,
              backgroundColor: '#9e2b23',
              borderRadius: 1,
            }}
          />
          <Text className="interp-section-title" style={{ color: '#842019' }}>
            {section.title}
          </Text>
        </Group>
        {content}
      </Box>
    );
  }

  return (
    <Box pt={isFirst ? 0 : 14} style={isFirst ? undefined : { borderTop: '1px solid #f0ece4' }}>
      <Group gap={8} align="center" mb={8}>
        <Box
          style={{
            width: 10,
            height: 2,
            backgroundColor: section.key === 'judgment' ? '#1f1e1c' : '#b7a88f',
            borderRadius: 1,
          }}
        />
        <Text className="interp-section-title">{section.title}</Text>
      </Group>
      {content}
    </Box>
  );
}

export function AiInterpretationCard({
  available,
  state,
  aiPrompt,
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
    <Box w="100%" className="interp-sheet">
      {state.status === 'error' && state.error && (
        <Alert
          variant="light"
          color="red"
          radius="sm"
          py={8}
          px="sm"
          mb={hasContent ? 'md' : 'sm'}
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

      {/* 未解卦的空态：把开始解卦和复制提示词居中放在这里 */}
      {!hasContent && !isBusy && (
        <Paper
          radius="md"
          p="xl"
          ta="center"
          style={{
            backgroundColor: '#faf8f4',
            border: '1px solid #ece7de',
          }}
        >
          <Stack gap="sm" align="center">
            <Text size="sm" fw={500} className="classical-text" c="dark">
              {available === false ? '当前环境未启用在线解卦' : '依本卦、动爻与变卦推演解读'}
            </Text>
            <Text size="xs" c="dimmed" lh={1.65} maw={300}>
              {available === false
                ? '可复制结构化提示词，粘贴到常用 AI 工具中继续解读。'
                : '结合所问之事与首抛干支，给出总断、卦象脉络、风险提示与行动建议。'}
            </Text>
            <Group gap="xs" justify="center" mt={4}>
              {available !== false && (
                <Button
                  size="sm"
                  color="dark"
                  radius="sm"
                  leftSection={<Sparkles size={14} />}
                  onClick={onStart}
                >
                  开始解卦
                </Button>
              )}
              <CopyButton value={aiPrompt} timeout={2000}>
                {({ copied, copy }) => (
                  <Button
                    size="sm"
                    variant={copied ? 'light' : 'default'}
                    color={copied ? 'teal' : 'dark'}
                    radius="sm"
                    leftSection={copied ? <Check size={14} /> : <Copy size={14} />}
                    onClick={copy}
                  >
                    {copied ? '已复制提示词' : '复制提示词'}
                  </Button>
                )}
              </CopyButton>
            </Group>
          </Stack>
        </Paper>
      )}

      {/* 校验中 / 思考推演中（尚未出现正文前） */}
      {!hasContent && isBusy && (
        <Paper
          radius="md"
          p="lg"
          style={{
            backgroundColor: '#faf8f4',
            border: '1px solid #ece7de',
          }}
        >
          <Group justify="space-between" align="center" gap="sm" wrap="nowrap">
            <Group gap={10} align="center" wrap="nowrap">
              <Box className="interp-pulse-dot" />
              <Stack gap={2}>
                <Text size="sm" fw={500} className="classical-text" c="dark">
                  {state.status === 'verifying'
                    ? '正在校验请求'
                    : state.status === 'thinking'
                      ? '推演卦象中'
                      : '起笔解卦中'}
                </Text>
                <Text size="xs" c="dimmed">
                  {state.status === 'verifying'
                    ? '请稍候片刻…'
                    : '正在结合本卦、动爻与时辰梳理脉络…'}
                </Text>
              </Stack>
            </Group>
            <Button
              size="xs"
              variant="default"
              leftSection={<Square size={11} />}
              onClick={onStop}
              style={{ flexShrink: 0 }}
            >
              停止
            </Button>
          </Group>
        </Paper>
      )}

      {/* 已有解读内容（流式或已完成）：整张笺纸式排印 + 底部轻量操作条 */}
      {hasContent && parsed && (
        <Stack gap="md" w="100%">
          {parsed.verdict && (
            <Box
              px="md"
              py="md"
              style={{
                backgroundColor: '#faf7f0',
                border: '1px solid #ebe2d0',
                borderRadius: 8,
              }}
            >
              <Group justify="space-between" align="center" mb={8} gap="xs" wrap="nowrap">
                <span className="interp-seal">总断</span>
                {isBusy && (
                  <Group gap={6} align="center">
                    <Box className="interp-pulse-dot" />
                    <Text size="xs" c="dimmed">
                      解读中
                    </Text>
                  </Group>
                )}
              </Group>
              <Text
                size="lg"
                fw={600}
                lh={1.45}
                className="classical-text"
                c="#1a1816"
              >
                {parsed.verdict}
              </Text>
            </Box>
          )}

          {parsed.sections.length > 0 && (
            <Stack gap="md" px={2}>
              {parsed.sections.map((section, idx) => (
                <SectionBlock
                  key={`${section.key}-${idx}`}
                  section={section}
                  isFirst={idx === 0}
                />
              ))}
            </Stack>
          )}

          <Divider color="#f0ece4" />

          {isBusy ? (
            <Group justify="space-between" align="center" gap="xs">
              <Text size="xs" c="dimmed">
                内容流式生成中…
              </Text>
              <Button
                size="xs"
                variant="default"
                leftSection={<Square size={11} />}
                onClick={onStop}
              >
                停止生成
              </Button>
            </Group>
          ) : (
            <Group justify="space-between" align="center" gap="xs" wrap="nowrap">
              <Group gap="xs" wrap="nowrap">
                <CopyButton value={state.markdown} timeout={2000}>
                  {({ copied, copy }) => (
                    <Button
                      size="xs"
                      variant={copied ? 'light' : 'default'}
                      color={copied ? 'teal' : 'dark'}
                      leftSection={copied ? <Check size={13} /> : <Copy size={13} />}
                      onClick={copy}
                    >
                      {copied ? '已复制解读' : '复制解读'}
                    </Button>
                  )}
                </CopyButton>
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

              <Button
                size="xs"
                variant="subtle"
                color="gray"
                px="xs"
                leftSection={<RefreshCw size={12} />}
                disabled={available === false}
                onClick={onStart}
                style={{ flexShrink: 0 }}
              >
                重新解卦
              </Button>
            </Group>
          )}
        </Stack>
      )}
    </Box>
  );
}
