'use client';

import { useMemo, useState } from 'react';
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Divider,
  Drawer,
  Group,
  Paper,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import { ArrowRight, Clock, Trash2 } from 'lucide-react';
import {
  restoreHistoryEntry,
  type DivinationHistoryEntry,
} from '@/domain/history';
import { formatDivinationTime } from '@/domain/prompt';

interface HistoryDrawerProps {
  opened: boolean;
  onClose: () => void;
  entries: readonly DivinationHistoryEntry[];
  activeId: string | null;
  onSelect: (entry: DivinationHistoryEntry) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

export function HistoryDrawer({
  opened,
  onClose,
  entries,
  activeId,
  onSelect,
  onDelete,
  onClearAll,
}: HistoryDrawerProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  const items = useMemo(
    () =>
      entries.map((entry) => {
        const restored = restoreHistoryEntry(entry);
        const timeInfo = formatDivinationTime(restored.firstTossAt);
        return {
          entry,
          primary: restored.result.primary,
          changed: restored.result.changed,
          changingCount: restored.result.changingIndices.length,
          timeLabel: `${timeInfo.solar.slice(0, 16)} · ${timeInfo.dayGanZhi}`,
        };
      }),
    [entries],
  );

  const handleClose = () => {
    setConfirmClear(false);
    onClose();
  };

  return (
    <Drawer
      opened={opened}
      onClose={handleClose}
      position="right"
      size="sm"
      title={
        <Group gap="xs" align="center">
          <Text fw={600} size="md">
            历史记录
          </Text>
          {entries.length > 0 && (
            <Badge size="xs" variant="light" color="gray" radius="sm">
              {entries.length}
            </Badge>
          )}
        </Group>
      }
      styles={{
        content: { display: 'flex', flexDirection: 'column' },
        body: {
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          paddingTop: 4,
        },
      }}
    >
      {items.length === 0 ? (
        <Box py="xl" ta="center">
          <Text size="sm" c="dimmed">
            暂无起卦记录
          </Text>
        </Box>
      ) : (
        <>
          <ScrollArea type="hover" style={{ flex: 1, minHeight: 0 }} offsetScrollbars>
            <Stack gap="xs" pb="sm">
              {items.map(({ entry, primary, changed, changingCount, timeLabel }) => {
                const isActive = entry.id === activeId;
                return (
                  <Paper
                    key={entry.id}
                    withBorder
                    radius="sm"
                    p="sm"
                    bg={isActive ? 'gray.0' : 'white'}
                    onClick={() => {
                      setConfirmClear(false);
                      onSelect(entry);
                    }}
                    style={{
                      cursor: 'pointer',
                      borderColor: isActive ? 'var(--mantine-color-dark-4)' : undefined,
                      transition: 'border-color 120ms ease, background-color 120ms ease',
                    }}
                  >
                    <Group justify="space-between" align="flex-start" gap="xs" wrap="nowrap">
                      <Group gap={6} align="center" wrap="wrap" style={{ minWidth: 0 }}>
                        <Text size="sm" fw={600} className="classical-text">
                          {primary.unicodeSymbol} {primary.fullName}
                        </Text>
                        {changed && (
                          <>
                            <ArrowRight size={13} color="#9e2b23" style={{ flexShrink: 0 }} />
                            <Text size="sm" fw={600} className="classical-text">
                              {changed.unicodeSymbol} {changed.fullName}
                            </Text>
                          </>
                        )}
                      </Group>

                      <Tooltip label="删除记录" withArrow>
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          size="sm"
                          aria-label="删除记录"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete(entry.id);
                          }}
                        >
                          <Trash2 size={14} />
                        </ActionIcon>
                      </Tooltip>
                    </Group>

                    <Text
                      size="sm"
                      c={entry.question ? 'dark' : 'dimmed'}
                      lineClamp={2}
                      mt={4}
                    >
                      {entry.question || '无题起卦'}
                    </Text>

                    {entry.interpretation?.verdict && (
                      <Text size="xs" c="dimmed" lineClamp={1} mt={4} className="classical-text">
                        总断：{entry.interpretation.verdict}
                      </Text>
                    )}

                    <Group justify="space-between" align="center" mt={8} gap="xs" wrap="nowrap">
                      <Group gap={4} align="center" wrap="nowrap" style={{ minWidth: 0 }}>
                        <Clock
                          size={12}
                          color="var(--mantine-color-dimmed)"
                          style={{ flexShrink: 0 }}
                        />
                        <Text size="xs" c="dimmed" truncate="end">
                          {timeLabel}
                        </Text>
                      </Group>
                      <Badge
                        size="xs"
                        variant="light"
                        color={changingCount > 0 ? 'red' : 'gray'}
                        radius="sm"
                        style={{ flexShrink: 0 }}
                      >
                        {changingCount > 0 ? `${changingCount} 动爻` : '静卦'}
                      </Badge>
                    </Group>
                  </Paper>
                );
              })}
            </Stack>
          </ScrollArea>

          <Divider my="sm" />

          {confirmClear ? (
            <Stack gap="xs">
              <Text size="xs" c="red.8">
                将永久清除本机保存的全部记录，清除后无法恢复。
              </Text>
              <Group justify="flex-end" gap="xs">
                <Button
                  size="xs"
                  variant="default"
                  onClick={() => setConfirmClear(false)}
                >
                  取消
                </Button>
                <Button
                  size="xs"
                  color="red"
                  onClick={() => {
                    setConfirmClear(false);
                    onClearAll();
                  }}
                >
                  清空全部
                </Button>
              </Group>
            </Stack>
          ) : (
            <Group justify="space-between" align="center">
              <Text size="xs" c="dimmed">
                仅保存在当前浏览器本地
              </Text>
              <Button
                size="xs"
                variant="subtle"
                color="red"
                onClick={() => setConfirmClear(true)}
              >
                清空记录
              </Button>
            </Group>
          )}
        </>
      )}
    </Drawer>
  );
}
