'use client';

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      execution?: 'render' | 'execute';
      appearance?: 'always' | 'execute' | 'interaction-only';
      callback?: (token: string) => void;
      'error-callback'?: () => void;
      'expired-callback'?: () => void;
    },
  ): string;
  execute(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('仅支持在浏览器中运行人机验证'));
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        scriptPromise = null;
        reject(new Error('人机验证组件加载失败'));
      }
    };
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('人机验证组件加载失败，请检查网络后重试'));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

/**
 * 按需执行一次 Turnstile 校验并获取一次性 token；
 * Managed / Non-interactive 模式下正常浏览器用户无需交互即可完成。
 */
export async function requestTurnstileToken(
  siteKey: string,
  signal?: AbortSignal,
): Promise<string> {
  const api = await loadTurnstileScript();
  if (signal?.aborted) {
    throw new Error('已取消人机验证');
  }

  return new Promise<string>((resolve, reject) => {
    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.bottom = '16px';
    host.style.right = '16px';
    host.style.zIndex = '1000';
    document.body.appendChild(host);

    let widgetId: string | null = null;
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
      if (widgetId) {
        try {
          api.remove(widgetId);
        } catch {
          // 忽略已移除的 widget
        }
      }
      host.remove();
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('已取消人机验证'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('人机验证超时，请重试'));
    }, 20_000);

    try {
      widgetId = api.render(host, {
        sitekey: siteKey,
        execution: 'execute',
        appearance: 'interaction-only',
        callback: (token) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          cleanup();
          resolve(token);
        },
        'error-callback': () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          cleanup();
          reject(new Error('人机验证失败，请重试'));
        },
        'expired-callback': () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          cleanup();
          reject(new Error('人机验证已过期，请重试'));
        },
      });
      api.execute(widgetId);
    } catch {
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      reject(new Error('人机验证初始化失败'));
    }
  });
}
