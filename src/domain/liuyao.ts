import { getHexagramByCode, type Hexagram } from '../data/hexagrams';

/**
 * 铜钱朝上面：
 * - obverse：字面（乾隆通宝，计 2）
 * - reverse：背面（古纹，计 3）
 */
export type CoinFace = 'obverse' | 'reverse';

export type YaoKind = 'old_yin' | 'young_yang' | 'young_yin' | 'old_yang';

export interface YaoResult {
  /** 0 为初爻，5 为上爻 */
  index: number;
  positionName: string;
  coins: readonly [CoinFace, CoinFace, CoinFace];
  sum: 6 | 7 | 8 | 9;
  kind: YaoKind;
  label: string;
  coinSummary: string;
  isYang: boolean;
  isChanging: boolean;
  changedIsYang: boolean;
}

export interface ReadingFocus {
  summary: string;
  target: 'primary' | 'changed' | 'both';
  /** 高亮的本卦爻位索引（0..5） */
  primaryLineIndices: number[];
  /** 高亮的变卦爻位索引（0..5） */
  changedLineIndices: number[];
  /** 乾卦用九 / 坤卦用六 */
  useAllChangingText: boolean;
}

export interface DivinationResult {
  lines: readonly YaoResult[];
  primary: Hexagram;
  changed: Hexagram | null;
  changingIndices: number[];
  focus: ReadingFocus;
}

export const POSITION_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'] as const;

export function evaluateToss(
  coins: readonly [CoinFace, CoinFace, CoinFace],
  index: number,
): YaoResult {
  if (index < 0 || index > 5) {
    throw new Error(`爻位索引超出范围: ${index}`);
  }

  let reverseCount = 0;
  for (const face of coins) {
    if (face === 'reverse') {
      reverseCount += 1;
    }
  }

  // 传统金钱课：背为阳计 3，字为阴计 2
  const sum = (reverseCount * 3 + (3 - reverseCount) * 2) as 6 | 7 | 8 | 9;

  switch (sum) {
    case 9:
      return {
        index,
        positionName: POSITION_NAMES[index],
        coins,
        sum,
        kind: 'old_yang',
        label: '老阳',
        coinSummary: '三背',
        isYang: true,
        isChanging: true,
        changedIsYang: false,
      };
    case 8:
      return {
        index,
        positionName: POSITION_NAMES[index],
        coins,
        sum,
        kind: 'young_yin',
        label: '少阴',
        coinSummary: '二背一字',
        isYang: false,
        isChanging: false,
        changedIsYang: false,
      };
    case 7:
      return {
        index,
        positionName: POSITION_NAMES[index],
        coins,
        sum,
        kind: 'young_yang',
        label: '少阳',
        coinSummary: '二字一背',
        isYang: true,
        isChanging: false,
        changedIsYang: true,
      };
    case 6:
      return {
        index,
        positionName: POSITION_NAMES[index],
        coins,
        sum,
        kind: 'old_yin',
        label: '老阴',
        coinSummary: '三字',
        isYang: false,
        isChanging: true,
        changedIsYang: true,
      };
  }
}

function buildReadingFocus(
  primary: Hexagram,
  changingIndices: number[],
): ReadingFocus {
  const staticIndices = [0, 1, 2, 3, 4, 5].filter((i) => !changingIndices.includes(i));
  const count = changingIndices.length;

  if (count === 0) {
    return {
      summary: '六爻皆静，以本卦卦辞为主。',
      target: 'primary',
      primaryLineIndices: [],
      changedLineIndices: [],
      useAllChangingText: false,
    };
  }

  if (count === 1) {
    return {
      summary: `一爻发动，以本卦${POSITION_NAMES[changingIndices[0]]}爻辞为主。`,
      target: 'primary',
      primaryLineIndices: [changingIndices[0]],
      changedLineIndices: [],
      useAllChangingText: false,
    };
  }

  if (count === 2) {
    return {
      summary: `两爻发动，以本卦两动爻爻辞为主，以上位（${POSITION_NAMES[changingIndices[1]]}）更重。`,
      target: 'primary',
      primaryLineIndices: [...changingIndices],
      changedLineIndices: [],
      useAllChangingText: false,
    };
  }

  if (count === 3) {
    return {
      summary: '三爻发动，本卦与变卦卦辞参看，以本卦为主、变卦为辅。',
      target: 'both',
      primaryLineIndices: [...changingIndices],
      changedLineIndices: [],
      useAllChangingText: false,
    };
  }

  if (count === 4) {
    return {
      summary: `四爻发动，以变卦两静爻爻辞为主，以下位（${POSITION_NAMES[staticIndices[0]]}）更重。`,
      target: 'changed',
      primaryLineIndices: [...changingIndices],
      changedLineIndices: staticIndices,
      useAllChangingText: false,
    };
  }

  if (count === 5) {
    return {
      summary: `五爻发动，以变卦唯一静爻（${POSITION_NAMES[staticIndices[0]]}）爻辞为主。`,
      target: 'changed',
      primaryLineIndices: [...changingIndices],
      changedLineIndices: staticIndices,
      useAllChangingText: false,
    };
  }

  if (primary.allChangingText) {
    return {
      summary: `六爻皆动，看本卦「${primary.name === '乾' ? '用九' : '用六'}」辞。`,
      target: 'primary',
      primaryLineIndices: [0, 1, 2, 3, 4, 5],
      changedLineIndices: [],
      useAllChangingText: true,
    };
  }

  return {
    summary: '六爻皆动，以变卦卦辞为主。',
    target: 'changed',
    primaryLineIndices: [0, 1, 2, 3, 4, 5],
    changedLineIndices: [],
    useAllChangingText: false,
  };
}

export function buildDivinationResult(lines: readonly YaoResult[]): DivinationResult {
  if (lines.length !== 6) {
    throw new Error(`成卦需要 6 爻，当前为 ${lines.length} 爻`);
  }

  const primaryCode = lines.map((line) => (line.isYang ? '1' : '0')).join('');
  const changedCode = lines.map((line) => (line.changedIsYang ? '1' : '0')).join('');
  const primary = getHexagramByCode(primaryCode);
  const changingIndices = lines.filter((line) => line.isChanging).map((line) => line.index);
  const changed = changingIndices.length > 0 ? getHexagramByCode(changedCode) : null;

  return {
    lines,
    primary,
    changed,
    changingIndices,
    focus: buildReadingFocus(primary, changingIndices),
  };
}
