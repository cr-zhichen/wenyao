import { describe, expect, it } from 'vitest';
import {
  HISTORY_STORAGE_KEY,
  MAX_HISTORY_ENTRIES,
  createHistoryEntry,
  loadHistory,
  parseHistoryJson,
  prependHistoryEntry,
  removeHistoryEntry,
  restoreHistoryEntry,
  saveHistory,
  updateHistoryInterpretation,
  type DivinationHistoryEntry,
} from './history';
import { evaluateToss, type CoinFace } from './liuyao';

function makeSampleTosses() {
  const rows: readonly [CoinFace, CoinFace, CoinFace][] = [
    ['reverse', 'reverse', 'reverse'], // 老阳 -> 1 变 0
    ['reverse', 'reverse', 'obverse'], // 少阴 -> 0
    ['reverse', 'reverse', 'obverse'], // 少阴 -> 0
    ['reverse', 'reverse', 'obverse'], // 少阴 -> 0
    ['obverse', 'obverse', 'reverse'], // 少阳 -> 1
    ['reverse', 'reverse', 'obverse'], // 少阴 -> 0
  ];
  return rows.map((coins, idx) => evaluateToss(coins, idx));
}

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('起卦历史记录持久化与还原', () => {
  it('能够创建记录并无损还原六爻排盘与本变卦', () => {
    const startedAt = new Date(2026, 11, 20, 14, 30, 0);
    const tosses = makeSampleTosses();
    const entry = createHistoryEntry({
      question: '  近期换工作是否合适  ',
      startedAt,
      tosses,
    });

    expect(entry.question).toBe('近期换工作是否合适');
    expect(entry.startedAt).toBe(startedAt.getTime());

    const restored = restoreHistoryEntry(entry);
    expect(restored.question).toBe('近期换工作是否合适');
    expect(restored.firstTossAt.getTime()).toBe(startedAt.getTime());
    expect(restored.result.primary.fullName).toBe('水雷屯');
    expect(restored.result.changed?.fullName).toBe('水地比');
    expect(restored.result.changingIndices).toEqual([0]);
  });

  it('解析损坏或含非法字段的 JSON 时只保留合法条目', () => {
    const valid = createHistoryEntry({
      question: '测试',
      startedAt: new Date(2026, 0, 1, 9, 0, 0),
      tosses: makeSampleTosses(),
    });

    expect(parseHistoryJson(null)).toEqual([]);
    expect(parseHistoryJson('not-json')).toEqual([]);
    expect(parseHistoryJson('{"a":1}')).toEqual([]);

    const mixed = JSON.stringify([
      valid,
      { id: '', question: '无 ID', startedAt: 1, tosses: valid.tosses },
      { id: 'bad-tosses', question: '少一爻', startedAt: 1, tosses: valid.tosses.slice(0, 5) },
      { id: 'bad-face', question: '非法币面', startedAt: 1, tosses: [['head', 'obverse', 'reverse'], ...valid.tosses.slice(1)] },
    ]);

    const parsed = parseHistoryJson(mixed);
    expect(parsed).toEqual([valid]);
  });

  it('支持写入读取、去重追加、删除与条数上限裁剪', () => {
    const storage = createMemoryStorage();
    const tosses = makeSampleTosses();

    const first = createHistoryEntry({
      question: '第一卦',
      startedAt: new Date(2026, 0, 1, 9, 0, 0),
      tosses,
    });
    const second = createHistoryEntry({
      question: '第二卦',
      startedAt: new Date(2026, 0, 2, 10, 0, 0),
      tosses,
    });

    let list = prependHistoryEntry([], first);
    list = prependHistoryEntry(list, second);
    list = prependHistoryEntry(list, first); // 重复 ID 应提前并去重
    expect(list.map((item) => item.id)).toEqual([first.id, second.id]);

    saveHistory(list, storage);
    expect(storage.getItem(HISTORY_STORAGE_KEY)).toBeTruthy();
    expect(loadHistory(storage)).toEqual(list);

    const afterDelete = removeHistoryEntry(list, first.id);
    expect(afterDelete).toEqual([second]);

    const withInterpretation = updateHistoryInterpretation(list, second.id, {
      markdown: '总断：渐进可成\n\n## 核心判断\n稳步推进即可。',
      verdict: '渐进可成',
      createdAt: 1700000000000,
    });
    saveHistory(withInterpretation, storage);
    const reloaded = loadHistory(storage);
    expect(reloaded.find((item) => item.id === second.id)?.interpretation?.verdict).toBe('渐进可成');

    const overflow: DivinationHistoryEntry[] = Array.from(
      { length: MAX_HISTORY_ENTRIES + 5 },
      (_, idx) => ({
        ...first,
        id: `entry-${idx}`,
        question: `第 ${idx} 卦`,
      }),
    );
    const trimmed = prependHistoryEntry(overflow, { ...first, id: 'newest' });
    expect(trimmed).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(trimmed[0].id).toBe('newest');
  });
});
