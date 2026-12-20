import { describe, expect, it } from 'vitest';
import { hashNetworkId, normalizeNetwork } from './net';
import { DAY_MS, QuotaCore, type QuotaSql, type SqlParam } from './quota';
import {
  buildUpstreamChatBody,
  parseInterpretRequest,
  parseOpenAiSseLine,
  parseOptionalMaxTokens,
  parseReasoningEffort,
} from './validate';

function createMemoryQuotaSql(): QuotaSql {
  const limits = new Map<string, { count: number; window_start: number }>();
  let secret: string | null = null;

  return {
    all<T>(query: string, ...params: SqlParam[]): T[] {
      if (query.includes('FROM quota_secret')) {
        return (secret ? [{ value: secret }] : []) as T[];
      }
      if (query.includes('FROM quota_limits')) {
        const row = limits.get(String(params[0]));
        return (row ? [{ ...row }] : []) as T[];
      }
      return [];
    },
    run(query: string, ...params: SqlParam[]): void {
      if (query.startsWith('INSERT INTO quota_secret')) {
        secret = String(params[0]);
      } else if (query.startsWith('INSERT OR REPLACE INTO quota_limits')) {
        limits.set(String(params[0]), {
          count: 1,
          window_start: Number(params[1]),
        });
      } else if (query.startsWith('UPDATE quota_limits')) {
        const key = String(params[0]);
        const row = limits.get(key);
        if (row) {
          limits.set(key, { ...row, count: row.count + 1 });
        }
      } else if (query.startsWith('DELETE FROM quota_limits')) {
        const cutoff = Number(params[0]);
        for (const [key, row] of limits.entries()) {
          if (row.window_start <= cutoff) {
            limits.delete(key);
          }
        }
      }
    },
    transaction<T>(fn: () => T): T {
      return fn();
    },
  };
}

describe('网络归一化与 HMAC 配额限流', () => {
  it('IPv4 保持单地址，IPv6 按 /64 前缀归一化', async () => {
    expect(normalizeNetwork('203.0.113.5')).toBe('203.0.113.5');
    expect(normalizeNetwork('2001:0db8:0000:0001:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:0:1');
    expect(normalizeNetwork('2001:db8:0:1::99')).toBe('2001:db8:0:1');

    const a = await hashNetworkId('test-secret', '2001:db8:0:1::1');
    const b = await hashNetworkId('test-secret', '2001:db8:0:1::2');
    const c = await hashNetworkId('test-secret', '2001:db8:0:2::1');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('精确执行单网络限额、全站总限额与窗口重置', async () => {
    let now = Date.UTC(2026, 11, 21, 0, 0, 0);
    const core = new QuotaCore(createMemoryQuotaSql(), () => now);

    // 单 IP 限 2 次，全站限 3 次
    expect(await core.consume({ ip: '1.1.1.1', perIpLimit: 2, globalLimit: 3, windowMs: DAY_MS })).toEqual({
      allowed: true,
    });
    expect(await core.consume({ ip: '1.1.1.1', perIpLimit: 2, globalLimit: 3, windowMs: DAY_MS })).toEqual({
      allowed: true,
    });

    const ipBlocked = await core.consume({
      ip: '1.1.1.1',
      perIpLimit: 2,
      globalLimit: 3,
      windowMs: DAY_MS,
    });
    expect(ipBlocked.allowed).toBe(false);
    if (!ipBlocked.allowed) {
      expect(ipBlocked.scope).toBe('ip');
    }

    // 换 IP 消耗第 3 次（全站满额），第 4 次应触发 global 限额
    expect(await core.consume({ ip: '2.2.2.2', perIpLimit: 2, globalLimit: 3, windowMs: DAY_MS })).toEqual({
      allowed: true,
    });
    const globalBlocked = await core.consume({
      ip: '3.3.3.3',
      perIpLimit: 2,
      globalLimit: 3,
      windowMs: DAY_MS,
    });
    expect(globalBlocked.allowed).toBe(false);
    if (!globalBlocked.allowed) {
      expect(globalBlocked.scope).toBe('global');
    }

    // 窗口过期后恢复可用
    now += DAY_MS + 1000;
    expect(await core.consume({ ip: '1.1.1.1', perIpLimit: 2, globalLimit: 3, windowMs: DAY_MS })).toEqual({
      allowed: true,
    });
  });
});

describe('解卦请求参数校验与 SSE 解析', () => {
  const validTosses = Array.from({ length: 6 }, () => ['obverse', 'reverse', 'obverse']);

  it('校验合法与非法起卦参数', () => {
    const now = Date.UTC(2026, 11, 21, 0, 0, 0);
    const ok = parseInterpretRequest(
      {
        question: '  新项目能否顺利推进  ',
        startedAt: now - 5000,
        tosses: validTosses,
      },
      now,
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.data.question).toBe('新项目能否顺利推进');
    }

    expect(
      parseInterpretRequest({ question: 'x'.repeat(81), startedAt: now, tosses: validTosses }, now).ok,
    ).toBe(false);
    expect(
      parseInterpretRequest({ question: '测试', startedAt: now, tosses: validTosses.slice(0, 5) }, now).ok,
    ).toBe(false);
  });

  it('支持可选 max_tokens、思考等级配置以及思考态 SSE 解析', () => {
    expect(parseOptionalMaxTokens(undefined)).toBeUndefined();
    expect(parseOptionalMaxTokens('0')).toBeUndefined();
    expect(parseOptionalMaxTokens('8192')).toBe(8192);
    expect(parseOptionalMaxTokens('100')).toBe(256);

    expect(parseReasoningEffort(undefined)).toBeUndefined();
    expect(parseReasoningEffort('invalid')).toBeUndefined();
    expect(parseReasoningEffort('Low')).toBe('low');
    expect(parseReasoningEffort('high')).toBe('high');
    expect(parseReasoningEffort('none')).toBe('none');

    const defaultBody = buildUpstreamChatBody({
      model: 'deepseek-flash',
      systemPrompt: 'sys',
      userMessage: 'usr',
    });
    expect('max_tokens' in defaultBody).toBe(false);
    expect('reasoning_effort' in defaultBody).toBe(false);

    const configuredBody = buildUpstreamChatBody({
      model: 'deepseek-v4-pro',
      systemPrompt: 'sys',
      userMessage: 'usr',
      maxTokens: 8192,
      reasoningEffort: 'medium',
    });
    expect(configuredBody.max_tokens).toBe(8192);
    expect(configuredBody.reasoning_effort).toBe('medium');

    expect(parseOpenAiSseLine('data: {"choices":[{"delta":{"reasoning_content":"先看世应"}}]}')).toEqual({
      type: 'thinking',
    });
    expect(parseOpenAiSseLine('data: {"choices":[{"delta":{"reasoning":"thinking..."}}]}')).toEqual({
      type: 'thinking',
    });
    expect(parseOpenAiSseLine('data: {"choices":[{"delta":{"content":"总断："}}]}')).toEqual({
      type: 'delta',
      text: '总断：',
    });
    expect(parseOpenAiSseLine('data: {"choices":[{"delta":{},"finish_reason":"length"}]}')).toEqual({
      type: 'done',
      finishReason: 'length',
    });
    expect(parseOpenAiSseLine('data: [DONE]')).toEqual({ type: 'done' });
    expect(parseOpenAiSseLine(': keepalive')).toBeNull();
  });
});
