import { createHash } from 'node:crypto';

export const PREVIEW_COOKIE = '__Host-oc-preview';
export function previewHost(domain: URL, machine: string, port: number) {
  return `${createHash('sha256').update(`${machine}:${port}`).digest('hex').slice(0, 32)}.${domain.host}`;
}

export function previewAppCookies(cookies: readonly string[]) {
  const result: string[] = [];
  for (const cookie of cookies) {
    const [pair, ...attributes] = cookie.split(';');
    if (!pair || pair.split('=', 1)[0]?.trim().toLowerCase() === PREVIEW_COOKIE.toLowerCase()) continue;
    const allowed = attributes.filter(value => !/^\s*(domain|secure|samesite|partitioned)\s*(=|$)/i.test(value));
    result.push([pair, ...allowed, ' Secure', ' SameSite=None', ' Partitioned'].join(';'));
  }
  return result;
}
