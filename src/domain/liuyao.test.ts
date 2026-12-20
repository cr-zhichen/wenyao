import { describe, expect, it } from 'vitest';
import { HEXAGRAMS, getHexagramByCode } from '../data/hexagrams';
import { buildDivinationResult, evaluateToss, type CoinFace } from './liuyao';

describe('周易六十四卦数据完整性', () => {
  it('包含完整的 64 卦且卦序与六爻编码一一对应', () => {
    expect(HEXAGRAMS).toHaveLength(64);

    const numbers = new Set(HEXAGRAMS.map((h) => h.number));
    const codes = new Set(HEXAGRAMS.map((h) => h.code));
    expect(numbers.size).toBe(64);
    expect(codes.size).toBe(64);

    for (let i = 1; i <= 64; i += 1) {
      expect(numbers.has(i)).toBe(true);
    }
  });

  it('每卦六条爻辞的九/六名称与对应爻位阴阳一致', () => {
    const posChar = ['初', '二', '三', '四', '五', '上'];

    for (const hexagram of HEXAGRAMS) {
      expect(hexagram.judgment.trim().length).toBeGreaterThan(0);
      expect(hexagram.lines).toHaveLength(6);

      for (let i = 0; i < 6; i += 1) {
        const isYang = hexagram.code[i] === '1';
        const expectedPrefix =
          i === 0 || i === 5
            ? `${posChar[i]}${isYang ? '九' : '六'}：`
            : `${isYang ? '九' : '六'}${posChar[i]}：`;
        expect(
          hexagram.lines[i].startsWith(expectedPrefix),
          `${hexagram.number}.${hexagram.fullName} 第 ${i + 1} 爻应以 "${expectedPrefix}" 开头，实际为 "${hexagram.lines[i]}"`,
        ).toBe(true);
      }
    }
  });

  it('每卦的卦辞、六爻爻辞及用九/用六均配有非空白话译文', () => {
    for (const hexagram of HEXAGRAMS) {
      expect(hexagram.translation.judgment.trim().length).toBeGreaterThan(0);
      expect(hexagram.translation.lines).toHaveLength(6);
      for (const lineTranslation of hexagram.translation.lines) {
        expect(lineTranslation.trim().length).toBeGreaterThan(0);
      }
      if (hexagram.allChangingText) {
        expect(hexagram.translation.allChangingText?.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe('六爻铜钱判定与成卦', () => {
  it('按三背老阳、二背一字少阴、二字一背少阳、三字老阴判定', () => {
    const cases: Array<{
      coins: [CoinFace, CoinFace, CoinFace];
      sum: 6 | 7 | 8 | 9;
      isYang: boolean;
      isChanging: boolean;
      changedIsYang: boolean;
    }> = [
      {
        coins: ['reverse', 'reverse', 'reverse'],
        sum: 9,
        isYang: true,
        isChanging: true,
        changedIsYang: false,
      },
      {
        coins: ['reverse', 'reverse', 'obverse'],
        sum: 8,
        isYang: false,
        isChanging: false,
        changedIsYang: false,
      },
      {
        coins: ['obverse', 'reverse', 'obverse'],
        sum: 7,
        isYang: true,
        isChanging: false,
        changedIsYang: true,
      },
      {
        coins: ['obverse', 'obverse', 'obverse'],
        sum: 6,
        isYang: false,
        isChanging: true,
        changedIsYang: true,
      },
    ];

    for (const item of cases) {
      const yao = evaluateToss(item.coins, 0);
      expect(yao.sum).toBe(item.sum);
      expect(yao.isYang).toBe(item.isYang);
      expect(yao.isChanging).toBe(item.isChanging);
      expect(yao.changedIsYang).toBe(item.changedIsYang);
    }
  });

  it('无动爻时只生成本卦且无变卦', () => {
    // 地天泰：下乾 111 + 上坤 000
    const lines = [
      evaluateToss(['obverse', 'obverse', 'reverse'], 0),
      evaluateToss(['obverse', 'obverse', 'reverse'], 1),
      evaluateToss(['obverse', 'obverse', 'reverse'], 2),
      evaluateToss(['reverse', 'reverse', 'obverse'], 3),
      evaluateToss(['reverse', 'reverse', 'obverse'], 4),
      evaluateToss(['reverse', 'reverse', 'obverse'], 5),
    ];

    const result = buildDivinationResult(lines);
    expect(result.primary.name).toBe('泰');
    expect(result.changed).toBeNull();
    expect(result.focus.target).toBe('primary');
  });

  it('乾卦六爻皆动时变坤卦且指向用九', () => {
    const lines = Array.from({ length: 6 }, (_, i) =>
      evaluateToss(['reverse', 'reverse', 'reverse'], i),
    );
    const result = buildDivinationResult(lines);

    expect(result.primary.code).toBe(getHexagramByCode('111111').code);
    expect(result.changed?.name).toBe('坤');
    expect(result.focus.useAllChangingText).toBe(true);
  });

  it('单爻发动时正确计算变卦并高亮对应动爻', () => {
    // 水雷屯 100010 -> 初九动变 000010 水地比
    const lines = [
      evaluateToss(['reverse', 'reverse', 'reverse'], 0), // 1 -> 0
      evaluateToss(['reverse', 'reverse', 'obverse'], 1), // 0
      evaluateToss(['reverse', 'reverse', 'obverse'], 2), // 0
      evaluateToss(['reverse', 'reverse', 'obverse'], 3), // 0
      evaluateToss(['obverse', 'obverse', 'reverse'], 4), // 1
      evaluateToss(['reverse', 'reverse', 'obverse'], 5), // 0
    ];

    const result = buildDivinationResult(lines);
    expect(result.primary.fullName).toBe('水雷屯');
    expect(result.changed?.fullName).toBe('水地比');
    expect(result.changingIndices).toEqual([0]);
    expect(result.focus.primaryLineIndices).toEqual([0]);
  });
});
