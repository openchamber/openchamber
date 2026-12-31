import { binding } from '../../native.js';

export function normalizeCandidateUrl(value: unknown) {
  const parsed = typeof value === 'string' && URL.parse(value.trim());
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) return null;
  parsed.hash = '';
  parsed.search = '';
  return parsed.href.replace(/\/+$/, '');
}
export const candidateUrlType = (url: string) => URL.parse(url)?.protocol === 'https:' ? 'tunnel' : 'lan';
export function isLoopbackCandidateUrl(url: string) {
  const parsed = URL.parse(url);
  return !parsed || ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname.toLowerCase());
}
export const isLocalOnlyCandidateSet = binding<(items: readonly { type: string }[]) => boolean>('account.lanOnly');
