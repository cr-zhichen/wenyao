const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** IPv4 按单地址；IPv6 按 /64 前缀归一化，避免单户换后缀绕过限流。 */
export function normalizeNetwork(ip: string): string {
  const trimmed = ip.trim();
  if (!trimmed.includes(':')) return trimmed;
  const zone = trimmed.split('%')[0].toLowerCase();
  const [head, tail] = zone.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const countGroups = (parts: string[]) =>
    parts.reduce((sum, part) => sum + (part.includes('.') ? 2 : 1), 0);
  const groups = zone.includes('::')
    ? [...left, ...Array(Math.max(0, 8 - countGroups(left) - countGroups(right))).fill('0'), ...right]
    : left;
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':');
}

/** 仅保存网络标识的 HMAC 前 16 字节，不落盘原始 IP。 */
export async function hashNetworkId(secret: string, ip: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(normalizeNetwork(ip))),
  );
  return toBase64Url(mac.slice(0, 16));
}

export function randomSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}
