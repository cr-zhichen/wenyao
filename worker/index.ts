import { DurableObject } from 'cloudflare:workers';
import {
  INTERPRETATION_SYSTEM_PROMPT,
  buildInterpretUserMessage,
} from '../src/domain/interpretation';
import { buildDivinationResult, evaluateToss } from '../src/domain/liuyao';
import { normalizeNetwork } from './net';
import {
  DAY_MS,
  QuotaCore,
  type QuotaCheckParams,
  type QuotaCheckResult,
  type QuotaSql,
  type SqlParam,
} from './quota';
import {
  DEFAULT_AI_BASE_URL,
  DEFAULT_AI_MODEL,
  DEFAULT_DAILY_LIMIT_GLOBAL,
  DEFAULT_DAILY_LIMIT_PER_IP,
  buildUpstreamChatBody,
  formatWaitMessage,
  isAllowedOrigin,
  parseInterpretRequest,
  parseNonNegativeInt,
  parseOpenAiSseLine,
  parseOptionalMaxTokens,
  parseReasoningEffort,
} from './validate';

export interface Env {
  ASSETS: Fetcher;
  QUOTA?: DurableObjectNamespace<QuotaLimiter>;
  LIMITER?: RateLimit;
  AI_API_KEY?: string;
  AI_BASE_URL?: string;
  AI_MODEL?: string;
  AI_MAX_TOKENS?: string;
  AI_REASONING_EFFORT?: string;
  DAILY_LIMIT_PER_IP?: string;
  DAILY_LIMIT_GLOBAL?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
}

function wrapDoSql(storage: DurableObjectStorage): QuotaSql {
  return {
    all: <T>(query: string, ...params: SqlParam[]) =>
      storage.sql.exec<T>(query, ...params).toArray(),
    run: (query: string, ...params: SqlParam[]) => {
      storage.sql.exec(query, ...params);
    },
    transaction: <T>(fn: () => T) => storage.transactionSync(fn),
  };
}

export class QuotaLimiter extends DurableObject<Env> {
  private readonly core: QuotaCore;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.core = new QuotaCore(wrapDoSql(ctx.storage), () => Date.now());
  }

  async consume(params: QuotaCheckParams): Promise<QuotaCheckResult> {
    return this.core.consume(params);
  }
}

function jsonError(status: number, message: string, extraHeaders?: Record<string, string>): Response {
  return Response.json(
    { error: message },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
        ...extraHeaders,
      },
    },
  );
}

function getTurnstileConfig(env: Env): { siteKey: string; secretKey: string } | null {
  const siteKey = env.TURNSTILE_SITE_KEY?.trim();
  const secretKey = env.TURNSTILE_SECRET_KEY?.trim();
  if (!siteKey || !secretKey) return null;
  return { siteKey, secretKey };
}

async function verifyTurnstile(
  secretKey: string,
  token: string,
  clientIp: string,
): Promise<boolean> {
  const body = new URLSearchParams({
    secret: secretKey,
    response: token,
  });
  if (clientIp && clientIp !== 'local') {
    body.set('remoteip', clientIp);
  }

  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

function handleConfig(env: Env): Response {
  const turnstile = getTurnstileConfig(env);
  return Response.json(
    {
      enabled: Boolean(env.AI_API_KEY?.trim()),
      turnstileSiteKey: turnstile?.siteKey ?? null,
    },
    {
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}

function createCleanSseStream(upstreamBody: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const sendEvent = (
    controller: ReadableStreamDefaultController<Uint8Array>,
    payload: Record<string, unknown>,
  ) => {
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
  };

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstreamBody.getReader();
      let buffer = '';
      let emittedAny = false;
      let notifiedThinking = false;
      let lastFinishReason: string | undefined;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const parsed = parseOpenAiSseLine(line);
            if (!parsed) continue;
            if (parsed.type === 'thinking') {
              if (!notifiedThinking && !emittedAny) {
                notifiedThinking = true;
                sendEvent(controller, { thinking: true });
              }
              continue;
            }
            if (parsed.type === 'done') {
              if (parsed.finishReason) {
                lastFinishReason = parsed.finishReason;
                continue;
              }
              if (!emittedAny) {
                sendEvent(controller, {
                  error:
                    lastFinishReason === 'length'
                      ? '模型输出超出长度上限，请适当调低思考等级或放宽输出上限'
                      : '模型未返回解读内容，请稍后重试',
                });
              } else {
                sendEvent(controller, { done: true });
              }
              controller.close();
              return;
            }
            emittedAny = true;
            sendEvent(controller, { delta: parsed.text });
          }
        }

        if (buffer.trim()) {
          const parsed = parseOpenAiSseLine(buffer);
          if (parsed?.type === 'delta') {
            emittedAny = true;
            sendEvent(controller, { delta: parsed.text });
          }
        }

        if (!emittedAny) {
          sendEvent(controller, {
            error:
              lastFinishReason === 'length'
                ? '模型输出超出长度上限，请适当调低思考等级或放宽输出上限'
                : '模型未返回解读内容，请稍后重试',
          });
        } else {
          sendEvent(controller, { done: true });
        }
        controller.close();
      } catch {
        sendEvent(controller, { error: '解卦流中断，请重试' });
        controller.close();
      } finally {
        reader.releaseLock();
      }
    },
  });
}

async function handleInterpret(request: Request, env: Env): Promise<Response> {
  if (!isAllowedOrigin(request)) {
    return jsonError(403, '请求来源不被允许');
  }

  const apiKey = env.AI_API_KEY?.trim();
  if (!apiKey) {
    return jsonError(503, '解卦服务暂未开启，可复制提示词自行解读');
  }

  const clientIp = request.headers.get('cf-connecting-ip') ?? 'local';

  // 第 1 层：Cloudflare Workers 原生入口突发限流（按网络每分钟）
  if (env.LIMITER) {
    const { success } = await env.LIMITER.limit({ key: normalizeNetwork(clientIp) });
    if (!success) {
      return jsonError(429, '请求过于频繁，请 60 秒后重试', { 'Retry-After': '60' });
    }
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError(400, '请求内容不是有效的 JSON');
  }

  const validated = parseInterpretRequest(rawBody);
  if (!validated.ok) {
    return jsonError(400, validated.error);
  }

  // 第 2 层：可选 Turnstile 无感人机校验（配齐环境变量即启用）
  const turnstile = getTurnstileConfig(env);
  if (turnstile) {
    if (!validated.data.turnstileToken) {
      return jsonError(403, '请完成人机验证后再试');
    }
    const passed = await verifyTurnstile(
      turnstile.secretKey,
      validated.data.turnstileToken,
      clientIp,
    );
    if (!passed) {
      return jsonError(403, '人机验证未通过，请刷新后重试');
    }
  }

  // 第 3 层：SQLite Durable Object 精确日配额（按网络 HMAC + 全站日上限）
  const perIpLimit = parseNonNegativeInt(env.DAILY_LIMIT_PER_IP, DEFAULT_DAILY_LIMIT_PER_IP);
  const globalLimit = parseNonNegativeInt(env.DAILY_LIMIT_GLOBAL, DEFAULT_DAILY_LIMIT_GLOBAL);
  if (env.QUOTA && (perIpLimit > 0 || globalLimit > 0)) {
    const quota = env.QUOTA.getByName('global');
    const check = await quota.consume({
      ip: clientIp,
      perIpLimit,
      globalLimit,
      windowMs: DAY_MS,
    });
    if (!check.allowed) {
      const retrySeconds = String(Math.ceil(check.retryAfterMs / 1000));
      const message =
        check.scope === 'ip'
          ? `今日解卦次数已达上限，请约 ${formatWaitMessage(check.retryAfterMs)}后再试，也可复制提示词自行解读`
          : '今日解卦额度已用完，请明天再试，或复制提示词自行解读';
      return jsonError(429, message, { 'Retry-After': retrySeconds });
    }
  }

  // 第 4 层：服务端独立排卦并锁死 Prompt 与 max_tokens
  const yaoLines = validated.data.tosses.map((coins, idx) => evaluateToss(coins, idx));
  const result = buildDivinationResult(yaoLines);
  const userMessage = buildInterpretUserMessage({
    result,
    question: validated.data.question,
    startedAt: validated.data.startedAt,
  });

  const baseUrl = (env.AI_BASE_URL?.trim() || DEFAULT_AI_BASE_URL).replace(/\/+$/, '');
  const model = env.AI_MODEL?.trim() || DEFAULT_AI_MODEL;
  const maxTokens = parseOptionalMaxTokens(env.AI_MAX_TOKENS);
  const reasoningEffort = parseReasoningEffort(env.AI_REASONING_EFFORT);

  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(
        buildUpstreamChatBody({
          model,
          systemPrompt: INTERPRETATION_SYSTEM_PROMPT,
          userMessage,
          maxTokens,
          reasoningEffort,
        }),
      ),
    });
  } catch {
    return jsonError(502, '解卦服务连接失败，请稍后重试');
  }

  if (!upstream.ok || !upstream.body) {
    if (upstream.status === 429) {
      return jsonError(429, '当前解卦人数较多，请稍后重试');
    }
    return jsonError(502, '解卦服务暂时不可用，请稍后重试或复制提示词自行解读');
  }

  return new Response(createCleanSseStream(upstream.body), {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

const worker: ExportedHandler<Env> = {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/config') {
      if (request.method !== 'GET') {
        return jsonError(405, '不支持的请求方式');
      }
      return handleConfig(env);
    }

    if (url.pathname === '/api/interpret') {
      if (request.method !== 'POST') {
        return jsonError(405, '不支持的请求方式');
      }
      return handleInterpret(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};

export default worker;
