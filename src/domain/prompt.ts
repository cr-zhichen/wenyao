import { TRIGRAMS } from '../data/hexagrams';
import type { DivinationResult } from './liuyao';

const HEAVENLY_STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
const EARTHLY_BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;

export interface DivinationTimeInfo {
  solar: string;
  lunar: string;
  dayGanZhi: string;
  hourGanZhi: string;
  shichen: string;
  displayText: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * 以 2024-01-01 为甲子日（六十甲子序号 0）精确推算任意公历日期的日柱干支。
 */
export function getDayGanZhi(date: Date): { stemIndex: number; branchIndex: number; text: string } {
  const utcDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const anchorUtcDay = Date.UTC(2024, 0, 1); // 2024-01-01 = 甲子日
  const diffDays = Math.round((utcDay - anchorUtcDay) / 86_400_000);
  // 23:00 起进入次日子时，传统六爻多按次日干支论日辰
  const effectiveDiff = date.getHours() === 23 ? diffDays + 1 : diffDays;
  const cycleIndex = ((effectiveDiff % 60) + 60) % 60;
  const stemIndex = cycleIndex % 10;
  const branchIndex = cycleIndex % 12;
  return {
    stemIndex,
    branchIndex,
    text: `${HEAVENLY_STEMS[stemIndex]}${EARTHLY_BRANCHES[branchIndex]}日`,
  };
}

/**
 * 依五鼠遁（甲己还加甲，乙庚丙作初……）由日干与小时推算时柱干支。
 */
export function getHourGanZhi(dayStemIndex: number, hour: number): {
  shichen: string;
  text: string;
} {
  const branchIndex = Math.floor(((hour + 1) % 24) / 2);
  const ziStem = (dayStemIndex % 5) * 2;
  const stemIndex = (ziStem + branchIndex) % 10;
  const shichen = `${EARTHLY_BRANCHES[branchIndex]}时`;
  return {
    shichen,
    text: `${HEAVENLY_STEMS[stemIndex]}${shichen}`,
  };
}

function formatChineseLunar(date: Date): string {
  try {
    const raw = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(date);
    // 去掉开头的公历年份数字，保留如「丙午年十一月12」
    return raw.replace(/^\d+/, '');
  } catch {
    return '';
  }
}

export function formatDivinationTime(date: Date): DivinationTimeInfo {
  const solar = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  const lunar = formatChineseLunar(date);
  const day = getDayGanZhi(date);
  const hour = getHourGanZhi(day.stemIndex, date.getHours());
  const ganZhiPart = `${day.text} ${hour.text}`;
  const displayText = lunar ? `${solar}（农历${lunar} · ${ganZhiPart}）` : `${solar}（${ganZhiPart}）`;

  return {
    solar,
    lunar,
    dayGanZhi: day.text,
    hourGanZhi: hour.text,
    shichen: hour.shichen,
    displayText,
  };
}

export interface AiPromptInput {
  result: DivinationResult;
  question: string;
  startedAt: Date | null;
}

export function buildAiDivinationPrompt({
  result,
  question,
  startedAt,
}: AiPromptInput): string {
  const timeInfo = startedAt ? formatDivinationTime(startedAt) : null;
  const primary = result.primary;
  const primaryUpper = TRIGRAMS[primary.upper];
  const primaryLower = TRIGRAMS[primary.lower];

  const tossDetails = result.lines
    .map(
      (line) =>
        `- ${line.positionName}：${line.coinSummary} → ${line.label}${line.isChanging ? '（动爻）' : '（静爻）'}`,
    )
    .join('\n');

  const primaryLinesText = primary.lines
    .map((text, idx) => {
      const mark = result.changingIndices.includes(idx) ? ' [动爻]' : '';
      return `- ${text}${mark}`;
    })
    .join('\n');

  const sections: string[] = [
    '请你作为精通《周易》与传统六爻纳甲的解卦顾问，结合以下起卦信息，为我做清晰、务实、有条理的卦象解读。',
    '',
    '【问卦信息】',
    `- 所问之事：${question.trim() || '未指定具体事项（请做通用趋势解析）'}`,
    `- 起卦时间（首抛）：${timeInfo ? timeInfo.displayText : '未记录'}`,
    '',
    '【六次摇卦记录（自初爻至上爻）】',
    tossDetails,
    '',
    `【本卦】第${primary.number}卦 ${primary.fullName}（${primaryUpper.symbol}上${primaryUpper.name}下${primaryLower.name}${primaryLower.symbol}）`,
    `- 卦辞：${primary.judgment}`,
    '- 六爻爻辞：',
    primaryLinesText,
  ];

  if (primary.allChangingText && result.focus.useAllChangingText) {
    sections.push(`- 特别辞：${primary.allChangingText}`);
  }

  if (result.changed) {
    const changed = result.changed;
    const changedUpper = TRIGRAMS[changed.upper];
    const changedLower = TRIGRAMS[changed.lower];
    sections.push(
      '',
      `【变卦】第${changed.number}卦 ${changed.fullName}（${changedUpper.symbol}上${changedUpper.name}下${changedLower.name}${changedLower.symbol}）`,
      `- 卦辞：${changed.judgment}`,
    );
  } else {
    sections.push('', '【变卦】无动爻，无变卦。');
  }

  sections.push(
    '',
    `【断卦侧重参考】${result.focus.summary}`,
    '',
    '【解卦要求】',
    '1. 先用 2–3 句话直接给出核心判断与整体趋势；',
    '2. 结合起卦时间（月建、日辰、旺衰或旬空）及本卦、动爻、变卦的关系，拆解事情的发展脉络与关键转折；',
    '3. 指出当前最需要注意的阻力或风险点，并给出 2–3 条具体可落地的行动建议；',
    '4. 语言平实客观，少用晦涩套话，直接围绕所问之事展开。',
  );

  return sections.join('\n');
}
