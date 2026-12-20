import type { CoinFace } from '../src/domain/liuyao';

export type SixTossCoins = readonly [
  readonly [CoinFace, CoinFace, CoinFace],
  readonly [CoinFace, CoinFace, CoinFace],
  readonly [CoinFace, CoinFace, CoinFace],
  readonly [CoinFace, CoinFace, CoinFace],
  readonly [CoinFace, CoinFace, CoinFace],
  readonly [CoinFace, CoinFace, CoinFace],
];

export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

const VALID_REASONING_EFFORTS = new Set<string>([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

export interface ValidatedInterpretRequest {
  question: string;
  startedAt: Date;
  tosses: SixTossCoins;
  turnstileToken: string | null;
}

export const DEFAULT_AI_BASE_URL = 'https://api.deepseek.com/v1';
export const DEFAULT_AI_MODEL = 'deepseek-flash';
export const DEFAULT_DAILY_LIMIT_PER_IP = 20;
export const DEFAULT_DAILY_LIMIT_GLOBAL = 500;
export const MAX_QUESTION_LENGTH = 80;

const MIN_VALID_TIMESTAMP = Date.UTC(2000, 0, 1);

function isCoinFace(value: unknown): value is CoinFace {
  return value === 'obverse' || value === 'reverse';
}

export function parseInterpretRequest(
  raw: unknown,
  nowMs: number = Date.now(),
): { ok: true; data: ValidatedInterpretRequest } | { ok: false; error: string } {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, error: '请求格式无效' };
  }

  const record = raw as Record<string, unknown>;

  const rawQuestion = record.question;
  if (rawQuestion !== undefined && typeof rawQuestion !== 'string') {
    return { ok: false, error: '所问内容格式无效' };
  }
  const question = (rawQuestion ?? '').trim();
  if (question.length > MAX_QUESTION_LENGTH) {
    return { ok: false, error: `所问内容不能超过 ${MAX_QUESTION_LENGTH} 字` };
  }

  const rawStartedAt = record.startedAt;
  if (
    typeof rawStartedAt !== 'number' ||
    !Number.isFinite(rawStartedAt) ||
    rawStartedAt < MIN_VALID_TIMESTAMP ||
    rawStartedAt > nowMs + 24 * 60 * 60_000
  ) {
    return { ok: false, error: '起卦时间无效' };
  }

  const rawTosses = record.tosses;
  if (
    !Array.isArray(rawTosses) ||
    rawTosses.length !== 6 ||
    !rawTosses.every((row) => Array.isArray(row) && row.length === 3 && row.every(isCoinFace))
  ) {
    return { ok: false, error: '六爻数据不完整或格式无效' };
  }

  const rawToken = record.turnstileToken;
  if (rawToken !== undefined && rawToken !== null && typeof rawToken !== 'string') {
    return { ok: false, error: '人机校验凭证无效' };
  }

  return {
    ok: true,
    data: {
      question,
      startedAt: new Date(rawStartedAt),
      tosses: rawTosses as unknown as SixTossCoins,
      turnstileToken: typeof rawToken === 'string' && rawToken.trim() ? rawToken.trim() : null,
    },
  };
}

/**
 * 可选 max_tokens：未设置或设为 0 时不传给上游，避免带思维链的模型因上限偏低而截断正文。
 */
export function parseOptionalMaxTokens(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.max(256, parsed);
}

/**
 * 可选思考等级（reasoning_effort）：未设置时不传该字段，避免非思考模型报错。
 */
export function parseReasoningEffort(raw: string | undefined): ReasoningEffort | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (!VALID_REASONING_EFFORTS.has(normalized)) return undefined;
  return normalized as ReasoningEffort;
}

export function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return parsed;
}

export function buildUpstreamChatBody(params: {
  model: string;
  systemPrompt: string;
  userMessage: string;
  maxTokens?: number;
  reasoningEffort?: ReasoningEffort;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: params.model,
    stream: true,
    messages: [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.userMessage },
    ],
  };

  if (params.maxTokens !== undefined) {
    body.max_tokens = params.maxTokens;
  }
  if (params.reasoningEffort !== undefined) {
    body.reasoning_effort = params.reasoningEffort;
  }

  return body;
}

export function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const reqUrl = new URL(request.url);
    return origin === reqUrl.origin;
  } catch {
    return false;
  }
}

export function formatWaitMessage(retryAfterMs: number): string {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} 小时`;
}

export type SseChunk =
  | { type: 'delta'; text: string }
  | { type: 'thinking' }
  | { type: 'done'; finishReason?: string }
  | null;

/** 解析 OpenAI 兼容流式响应的一行 SSE 数据，区分思考过程与正文增量。 */
export function parseOpenAiSseLine(line: string): SseChunk {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return null;
  const payload = trimmed.slice(5).trim();
  if (!payload) return null;
  if (payload === '[DONE]') return { type: 'done' };

  try {
    const json = JSON.parse(payload) as {
      choices?: Array<{
        delta?: {
          content?: unknown;
          reasoning_content?: unknown;
          reasoning?: unknown;
        };
        finish_reason?: unknown;
      }>;
    };
    const choice = json.choices?.[0];
    const delta = choice?.delta;
    if (typeof delta?.content === 'string' && delta.content.length > 0) {
      return { type: 'delta', text: delta.content };
    }
    if (
      (typeof delta?.reasoning_content === 'string' && delta.reasoning_content.length > 0) ||
      (typeof delta?.reasoning === 'string' && delta.reasoning.length > 0)
    ) {
      return { type: 'thinking' };
    }
    if (typeof choice?.finish_reason === 'string' && choice.finish_reason.length > 0) {
      return { type: 'done', finishReason: choice.finish_reason };
    }
    return null;
  } catch {
    return null;
  }
}
