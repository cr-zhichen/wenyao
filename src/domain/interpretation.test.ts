import { describe, expect, it } from 'vitest';
import {
  buildInterpretUserMessage,
  parseInterpretation,
} from './interpretation';
import { buildDivinationResult, evaluateToss, type CoinFace } from './liuyao';

describe('分节解卦协议解析', () => {
  it('能够解析总断与四个标准分节', () => {
    const sample = [
      '总断：蓄势待发，宜稳不宜急',
      '',
      '## 核心判断',
      '整体趋势向好，但目前仍处蓄力期。',
      '',
      '## 卦象拆解',
      '本卦水雷屯，初九发动化水地比。',
      '',
      '## 风险提示',
      '- 切忌贸然跳槽',
      '- 注意核实团队稳定性',
      '',
      '## 行动建议',
      '- 先完成手头核心交付',
      '- 主动约聊目标团队负责人',
    ].join('\n');

    const parsed = parseInterpretation(sample);
    expect(parsed.verdict).toBe('蓄势待发，宜稳不宜急');
    expect(parsed.sections.map((s) => s.key)).toEqual([
      'judgment',
      'analysis',
      'risks',
      'actions',
    ]);
    expect(parsed.sections[0].body).toContain('整体趋势向好');
    expect(parsed.sections[2].body).toContain('切忌贸然跳槽');
  });

  it('流式半截输出与未分节文本都能安全渲染而不丢内容', () => {
    const partial = '总断：「渐进可成」\n\n## 核心判断\n正在输出中';
    const parsedPartial = parseInterpretation(partial);
    expect(parsedPartial.verdict).toBe('渐进可成');
    expect(parsedPartial.sections).toHaveLength(1);
    expect(parsedPartial.sections[0].body).toBe('正在输出中');

    const plain = '目前局势整体平稳，适合按部就班推进。';
    const parsedPlain = parseInterpretation(plain);
    expect(parsedPlain.verdict).toBe('');
    expect(parsedPlain.sections).toHaveLength(1);
    expect(parsedPlain.sections[0].body).toBe(plain);
  });

  it('能够根据六爻结果构造服务端解卦用户消息', () => {
    const rows: readonly [CoinFace, CoinFace, CoinFace][] = [
      ['reverse', 'reverse', 'reverse'],
      ['reverse', 'reverse', 'obverse'],
      ['reverse', 'reverse', 'obverse'],
      ['reverse', 'reverse', 'obverse'],
      ['obverse', 'obverse', 'reverse'],
      ['reverse', 'reverse', 'obverse'],
    ];
    const result = buildDivinationResult(rows.map((coins, i) => evaluateToss(coins, i)));
    const msg = buildInterpretUserMessage({
      result,
      question: '近期换工作是否合适',
      startedAt: new Date(2026, 11, 20, 14, 30, 0),
    });

    expect(msg).toContain('所问之事：近期换工作是否合适');
    expect(msg).toContain('水雷屯');
    expect(msg).toContain('水地比');
    expect(msg).toContain('[动爻]');
  });
});
