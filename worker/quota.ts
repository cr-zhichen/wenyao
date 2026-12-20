import { hashNetworkId, randomSecret } from './net';

export type SqlParam = string | number | null;

export interface QuotaSql {
  all<T>(query: string, ...params: SqlParam[]): T[];
  run(query: string, ...params: SqlParam[]): void;
  transaction<T>(fn: () => T): T;
}

export interface QuotaCheckParams {
  ip: string;
  perIpLimit: number;
  globalLimit: number;
  windowMs: number;
}

export type QuotaCheckResult =
  | { allowed: true }
  | { allowed: false; scope: 'ip' | 'global'; retryAfterMs: number };

interface LimitRow {
  count: number;
  window_start: number;
}

export const DAY_MS = 24 * 60 * 60_000;

/**
 * 固定窗口配额限流（运行在 SQLite Durable Object 内）：
 * 同时支持按网络 HMAC 的日配额和全站总日上限，避免单用户或分布式请求刷爆模型额度。
 */
export class QuotaCore {
  constructor(
    private readonly sql: QuotaSql,
    private readonly now: () => number,
  ) {
    sql.run(
      `CREATE TABLE IF NOT EXISTS quota_limits (
        key TEXT PRIMARY KEY,
        count INTEGER NOT NULL,
        window_start INTEGER NOT NULL
      )`,
    );
    sql.run(
      `CREATE TABLE IF NOT EXISTS quota_secret (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        value TEXT NOT NULL
      )`,
    );
  }

  private getSecret(): string {
    const existing = this.sql.all<{ value: string }>(
      'SELECT value FROM quota_secret WHERE id = 1',
    )[0];
    if (existing) return existing.value;
    const generated = randomSecret();
    this.sql.run('INSERT INTO quota_secret (id, value) VALUES (1, ?)', generated);
    return generated;
  }

  async consume(params: QuotaCheckParams): Promise<QuotaCheckResult> {
    const { ip, perIpLimit, globalLimit, windowMs } = params;
    if (perIpLimit <= 0 && globalLimit <= 0) {
      return { allowed: true };
    }

    const ipKey = perIpLimit > 0 ? `ip:${await hashNetworkId(this.getSecret(), ip)}` : null;
    const globalKey = globalLimit > 0 ? 'global' : null;

    return this.sql.transaction(() => {
      const now = this.now();
      const readActive = (key: string): LimitRow | null => {
        const row = this.sql.all<LimitRow>(
          'SELECT count, window_start FROM quota_limits WHERE key = ?',
          key,
        )[0];
        if (!row || now - row.window_start >= windowMs) {
          return null;
        }
        return row;
      };

      const ipRow = ipKey ? readActive(ipKey) : null;
      if (ipKey && ipRow && ipRow.count >= perIpLimit) {
        return {
          allowed: false,
          scope: 'ip',
          retryAfterMs: Math.max(1000, ipRow.window_start + windowMs - now),
        };
      }

      const globalRow = globalKey ? readActive(globalKey) : null;
      if (globalKey && globalRow && globalRow.count >= globalLimit) {
        return {
          allowed: false,
          scope: 'global',
          retryAfterMs: Math.max(1000, globalRow.window_start + windowMs - now),
        };
      }

      const bump = (key: string, row: LimitRow | null) => {
        if (!row) {
          this.sql.run(
            'INSERT OR REPLACE INTO quota_limits (key, count, window_start) VALUES (?, 1, ?)',
            key,
            now,
          );
        } else {
          this.sql.run('UPDATE quota_limits SET count = count + 1 WHERE key = ?', key);
        }
      };

      if (ipKey) bump(ipKey, ipRow);
      if (globalKey) bump(globalKey, globalRow);

      this.sql.run('DELETE FROM quota_limits WHERE window_start <= ?', now - windowMs * 2);
      return { allowed: true };
    });
  }
}
