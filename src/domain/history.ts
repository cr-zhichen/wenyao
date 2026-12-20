import {
  buildDivinationResult,
  evaluateToss,
  type CoinFace,
  type DivinationResult,
  type YaoResult,
} from './liuyao';

export const HISTORY_STORAGE_KEY = 'wenyao:history';
export const MAX_HISTORY_ENTRIES = 100;

export type SixTossCoins = readonly [
  readonly [CoinFace, CoinFace, CoinFace],
  readonly [CoinFace, CoinFace, CoinFace],
  readonly [CoinFace, CoinFace, CoinFace],
  readonly [CoinFace, CoinFace, CoinFace],
  readonly [CoinFace, CoinFace, CoinFace],
  readonly [CoinFace, CoinFace, CoinFace],
];

export interface SavedInterpretation {
  markdown: string;
  verdict: string;
  createdAt: number;
}

export interface DivinationHistoryEntry {
  id: string;
  question: string;
  /** 首抛时间戳（毫秒） */
  startedAt: number;
  /** 自初爻至上爻的 6 次原始铜钱正反面 */
  tosses: SixTossCoins;
  interpretation?: SavedInterpretation;
}

export interface RestoredDivination {
  question: string;
  firstTossAt: Date;
  tosses: YaoResult[];
  result: DivinationResult;
}

function isCoinFace(value: unknown): value is CoinFace {
  return value === 'obverse' || value === 'reverse';
}

function isValidSixTossCoins(value: unknown): value is SixTossCoins {
  if (!Array.isArray(value) || value.length !== 6) {
    return false;
  }
  return value.every(
    (row) => Array.isArray(row) && row.length === 3 && row.every(isCoinFace),
  );
}

function isValidSavedInterpretation(value: unknown): value is SavedInterpretation {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.markdown === 'string' &&
    record.markdown.trim().length > 0 &&
    typeof record.verdict === 'string' &&
    typeof record.createdAt === 'number' &&
    Number.isFinite(record.createdAt)
  );
}

function isValidHistoryEntry(value: unknown): value is DivinationHistoryEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const hasValidInterpretation =
    record.interpretation === undefined || isValidSavedInterpretation(record.interpretation);
  return (
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    typeof record.question === 'string' &&
    typeof record.startedAt === 'number' &&
    Number.isFinite(record.startedAt) &&
    isValidSixTossCoins(record.tosses) &&
    hasValidInterpretation
  );
}

function generateEntryId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createHistoryEntry(params: {
  question: string;
  startedAt: Date;
  tosses: readonly YaoResult[];
}): DivinationHistoryEntry {
  if (params.tosses.length !== 6) {
    throw new Error(`保存历史记录需要 6 爻，当前为 ${params.tosses.length} 爻`);
  }

  const coins = params.tosses.map(
    (yao) => [yao.coins[0], yao.coins[1], yao.coins[2]] as const,
  ) as unknown as SixTossCoins;

  return {
    id: generateEntryId(),
    question: params.question.trim(),
    startedAt: params.startedAt.getTime(),
    tosses: coins,
  };
}

export function parseHistoryJson(raw: string | null): DivinationHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidHistoryEntry).slice(0, MAX_HISTORY_ENTRIES);
  } catch {
    return [];
  }
}

export function loadHistory(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined,
): DivinationHistoryEntry[] {
  if (!storage) return [];
  try {
    return parseHistoryJson(storage.getItem(HISTORY_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveHistory(
  entries: readonly DivinationHistoryEntry[],
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined,
): void {
  if (!storage) return;
  try {
    storage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_HISTORY_ENTRIES)),
    );
  } catch {
    // 隐私模式或存储配额已满时静默跳过，不阻断正常起卦流程
  }
}

export function prependHistoryEntry(
  entries: readonly DivinationHistoryEntry[],
  entry: DivinationHistoryEntry,
): DivinationHistoryEntry[] {
  return [entry, ...entries.filter((item) => item.id !== entry.id)].slice(
    0,
    MAX_HISTORY_ENTRIES,
  );
}

export function removeHistoryEntry(
  entries: readonly DivinationHistoryEntry[],
  id: string,
): DivinationHistoryEntry[] {
  return entries.filter((item) => item.id !== id);
}

export function updateHistoryInterpretation(
  entries: readonly DivinationHistoryEntry[],
  id: string,
  interpretation: SavedInterpretation,
): DivinationHistoryEntry[] {
  return entries.map((item) => (item.id === id ? { ...item, interpretation } : item));
}

export function restoreHistoryEntry(entry: DivinationHistoryEntry): RestoredDivination {
  const tosses = entry.tosses.map((coins, index) => evaluateToss(coins, index));
  return {
    question: entry.question,
    firstTossAt: new Date(entry.startedAt),
    tosses,
    result: buildDivinationResult(tosses),
  };
}
