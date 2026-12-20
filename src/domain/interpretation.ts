import { TRIGRAMS } from '../data/hexagrams';
import type { DivinationResult } from './liuyao';
import { formatDivinationTime } from './prompt';

export type InterpretationSectionKey = 'judgment' | 'analysis' | 'risks' | 'actions' | 'other';

export interface InterpretationSection {
  key: InterpretationSectionKey;
  title: string;
  body: string;
}

export interface ParsedInterpretation {
  verdict: string;
  sections: InterpretationSection[];
}

export const INTERPRETATION_SYSTEM_PROMPT = [
  '你是精通《周易》与传统六爻断法的解卦顾问。请紧扣用户所问之事，用平实、客观、有条理的现代中文解读卦象，少用晦涩套话，不编造与输入无关的细节。',
  '',
  '你必须严格按以下分节格式输出，不要输出 HTML、代码块围栏或多余开场白：',
  '',
  '总断：<12字以内的凝练结论，例如「时机未熟，宜守待变」>',
  '',
  '## 核心判断',
  '<2 到 3 句话直接给出核心结论与整体趋势>',
  '',
  '## 卦象拆解',
  '<结合起卦时间、本卦、动爻与变卦关系，清晰拆解事情的发展脉络与关键转折>',
  '',
  '## 风险提示',
  '- <当前最需要注意的阻力、盲点或忌讳>',
  '- <第二条风险点，按需 2 到 3 条>',
  '',
  '## 行动建议',
  '- <具体可落地的行动建议>',
  '- <第二条建议，按需 2 到 3 条>',
].join('\n');

export function buildInterpretUserMessage(params: {
  result: DivinationResult;
  question: string;
  startedAt: Date;
}): string {
  const { result, question, startedAt } = params;
  const timeInfo = formatDivinationTime(startedAt);
  const primary = result.primary;
  const primaryUpper = TRIGRAMS[primary.upper];
  const primaryLower = TRIGRAMS[primary.lower];

  const tossDetails = result.lines
    .map(
      (line) =>
        `- ${line.positionName}：${line.coinSummary} → ${line.label}${line.isChanging ? '（动爻）' : '（静爻）'}`,
    )
    .join('\n');

  const primaryLines = primary.lines
    .map((text, idx) => {
      const mark = result.changingIndices.includes(idx) ? ' [动爻]' : '';
      return `- ${text}${mark}`;
    })
    .join('\n');

  const blocks: string[] = [
    '【问卦信息】',
    `- 所问之事：${question.trim() || '未指定具体事项（请做通用趋势解析）'}`,
    `- 起卦时间（首抛）：${timeInfo.displayText}`,
    '',
    '【六次摇卦记录（自初爻至上爻）】',
    tossDetails,
    '',
    `【本卦】第${primary.number}卦 ${primary.fullName}（${primaryUpper.symbol}上${primaryUpper.name}下${primaryLower.name}${primaryLower.symbol}）`,
    `- 卦辞：${primary.judgment}`,
    '- 六爻爻辞：',
    primaryLines,
  ];

  if (primary.allChangingText && result.focus.useAllChangingText) {
    blocks.push(`- 特别辞：${primary.allChangingText}`);
  }

  if (result.changed) {
    const changed = result.changed;
    const changedUpper = TRIGRAMS[changed.upper];
    const changedLower = TRIGRAMS[changed.lower];
    blocks.push(
      '',
      `【变卦】第${changed.number}卦 ${changed.fullName}（${changedUpper.symbol}上${changedUpper.name}下${changedLower.name}${changedLower.symbol}）`,
      `- 卦辞：${changed.judgment}`,
    );
    if (result.focus.changedLineIndices.length > 0) {
      blocks.push('- 重点静爻爻辞：');
      for (const idx of result.focus.changedLineIndices) {
        blocks.push(`- ${changed.lines[idx]}`);
      }
    }
  } else {
    blocks.push('', '【变卦】无动爻，无变卦。');
  }

  blocks.push('', `【断卦侧重参考】${result.focus.summary}`);
  return blocks.join('\n');
}

function classifyHeading(title: string): InterpretationSectionKey {
  const normalized = title.replace(/[\s#*【】[\]]/g, '');
  if (normalized.includes('核心判断') || normalized.includes('核心结论')) return 'judgment';
  if (normalized.includes('卦象拆解') || normalized.includes('卦象分析') || normalized.includes('发展脉络')) {
    return 'analysis';
  }
  if (normalized.includes('风险') || normalized.includes('注意') || normalized.includes('阻力')) {
    return 'risks';
  }
  if (normalized.includes('建议') || normalized.includes('行动')) return 'actions';
  return 'other';
}

const VERDICT_LINE_RE = /^\s*(?:\*\*|__)?总断(?:\*\*|__)?\s*[：:]\s*(.+?)\s*$/;
const HEADING_LINE_RE = /^\s*#{2,3}\s+(.+?)\s*$/;

/**
 * 将流式或完整的分节 Markdown 实时解析为「总断 + 结构化区块」，供前端卡片渲染。
 */
export function parseInterpretation(markdown: string): ParsedInterpretation {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let verdict = '';
  const sections: InterpretationSection[] = [];
  const preambleLines: string[] = [];

  let current: { key: InterpretationSectionKey; title: string; lines: string[] } | null = null;

  const flush = () => {
    if (!current) return;
    const body = current.lines.join('\n').trim();
    sections.push({
      key: current.key,
      title: current.title,
      body,
    });
    current = null;
  };

  for (const line of lines) {
    const headingMatch = HEADING_LINE_RE.exec(line);
    if (headingMatch) {
      flush();
      const title = headingMatch[1].replace(/\*\*/g, '').trim();
      current = {
        key: classifyHeading(title),
        title,
        lines: [],
      };
      continue;
    }

    if (!current) {
      const verdictMatch = VERDICT_LINE_RE.exec(line);
      if (verdictMatch && !verdict) {
        verdict = verdictMatch[1].replace(/^[「『"']|[」』"']$/g, '').trim();
        continue;
      }
      if (line.trim().length > 0) {
        preambleLines.push(line);
      }
      continue;
    }

    current.lines.push(line);
  }

  flush();

  // 模型偶发未按 ## 分节直接输出正文时，兜底展示在「解卦正文」中，避免丢内容
  if (sections.length === 0 && preambleLines.length > 0) {
    sections.push({
      key: 'judgment',
      title: '解卦解读',
      body: preambleLines.join('\n').trim(),
    });
  }

  return { verdict, sections };
}
