import { describe, expect, it } from 'vitest';
import { buildDivinationResult, evaluateToss } from './liuyao';
import { buildAiDivinationPrompt, formatDivinationTime, getDayGanZhi, getHourGanZhi } from './prompt';

describe('起卦时间与干支计算', () => {
  it('按 2024-01-01 甲子日基准准确计算日柱与五鼠遁时柱', () => {
    const jan1 = new Date(2024, 0, 1, 12, 0, 0);
    const day = getDayGanZhi(jan1);
    expect(day.text).toBe('甲子日');
    // 甲日午时：甲己还加甲 -> 子甲 丑乙 寅丙 卯丁 辰戊 巳己 午庚
    expect(getHourGanZhi(day.stemIndex, 12).text).toBe('庚午时');

    const y2000 = new Date(2000, 0, 1, 9, 30, 0);
    expect(getDayGanZhi(y2000).text).toBe('戊午日');
    // 戊日巳时：戊癸起壬子 -> 子壬 丑癸 寅甲 卯乙 辰丙 巳丁
    expect(getHourGanZhi(getDayGanZhi(y2000).stemIndex, 9).text).toBe('丁巳时');
  });

  it('23 点晚子时归入次日干支', () => {
    const lateZi = new Date(2024, 0, 1, 23, 15, 0);
    const day = getDayGanZhi(lateZi);
    expect(day.text).toBe('乙丑日');
    expect(getHourGanZhi(day.stemIndex, 23).text).toBe('丙子时');
  });

  it('格式化起卦时间包含公历与干支信息', () => {
    const info = formatDivinationTime(new Date(2026, 11, 20, 12, 5, 27));
    expect(info.solar).toBe('2026-12-20 12:05:27');
    expect(info.shichen).toBe('午时');
    expect(info.displayText).toContain('2026-12-20 12:05:27');
    expect(info.displayText).toContain(info.dayGanZhi);
    expect(info.displayText).toContain(info.hourGanZhi);
  });
});

describe('AI 解卦提示词生成', () => {
  it('包含所问之事、首抛时间、本卦、动爻与变卦完整信息', () => {
    // 水雷屯初九动变水地比
    const lines = [
      evaluateToss(['reverse', 'reverse', 'reverse'], 0),
      evaluateToss(['reverse', 'reverse', 'obverse'], 1),
      evaluateToss(['reverse', 'reverse', 'obverse'], 2),
      evaluateToss(['reverse', 'reverse', 'obverse'], 3),
      evaluateToss(['obverse', 'obverse', 'reverse'], 4),
      evaluateToss(['reverse', 'reverse', 'obverse'], 5),
    ];
    const result = buildDivinationResult(lines);
    const prompt = buildAiDivinationPrompt({
      result,
      question: '近期换工作是否合适',
      startedAt: new Date(2026, 11, 20, 12, 5, 27),
    });

    expect(prompt).toContain('近期换工作是否合适');
    expect(prompt).toContain('2026-12-20 12:05:27');
    expect(prompt).toContain('水雷屯');
    expect(prompt).toContain('水地比');
    expect(prompt).toContain('[动爻]');
    expect(prompt).toContain('初爻：三背 → 老阳（动爻）');
  });
});
