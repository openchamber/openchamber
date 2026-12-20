import { createHash } from 'node:crypto';

export const PREVIEW_COOKIE = '__Host-oc-preview';

export const previewHost = (domain: URL, machine: string, port: number) => {
  const label = createHash('sha256').update(`${machine}:${port}`).digest('hex').slice(0, 32);
  return `${label}.${domain.host}`;
};

export const previewAppCookies = (cookies: readonly string[]) => cookies.flatMap((cookie) => {
  const [pair, ...attributes] = cookie.split(';');
  if (!pair || pair.split('=')[0]?.trim().toLowerCase() === PREVIEW_COOKIE.toLowerCase()) return [];
  const kept = attributes.filter((attribute) => !/^\s*(?:domain|secure|samesite|partitioned)\s*(?:=|$)/i.test(attribute));
  return [`${[pair, ...kept].join(';')}; Secure; SameSite=None; Partitioned`];
});
