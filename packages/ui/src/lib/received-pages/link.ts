export type FoundShareLink = { start: number; end: number; url: string; host: string; shareId: string; pin?: string };

const SHARE_LINK = /https:\/\/[^\s<>"'`()]+?\/p\/([A-Za-z0-9_-]{22})#[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g;

const SHARE_LINK_KEY = /(https?:\/\/[^\s<>"'`()]+?\/p\/[A-Za-z0-9_-]{22})#[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g;

const LABELLED_PIN = /[*`]{0,3}\bpin(?:[ -]?code)?[\s:*`=_#：-]*(\d(?:[ \t-]?\d){5})(?!\d)[*`]{0,3}/gi;

export function pinFromPaste(text: string): string | null {
  const digits = text.matchAll(LABELLED_PIN).next().value?.[1] ?? text.trim();
  return /^\d(?:[ \t-]?\d){5}$/.test(digits) ? digits.replace(/\D/g, '') : null;
}

export function withoutShareLinkKeys(text: string): string {
  if (!text.includes('/p/')) return text;
  const cleaned = text.replace(SHARE_LINK_KEY, '$1');
  if (cleaned === text) return text;
  const stripped = cleaned.replace(LABELLED_PIN, '');
  return stripped === cleaned ? cleaned : stripped.trim();
}

export function* findShareLinks(text: string, bases: readonly string[]): Generator<FoundShareLink> {
  if (bases.length === 0 || !text.includes('/p/')) return;
  for (const match of text.matchAll(SHARE_LINK)) {
    const url = match[0];
    const base = url.slice(0, url.lastIndexOf('/p/'));
    if (!bases.includes(base)) continue;
    const start = match.index;
    const end = start + url.length;
    const next = text.indexOf('https://', end);
    const after = text.slice(end, next === -1 ? undefined : next);
    const label = after.matchAll(LABELLED_PIN).next().value
      ?? (text.indexOf('https://') === start ? text.slice(0, start).matchAll(LABELLED_PIN).next().value : undefined);
    const pin = label?.[1].replace(/\D/g, '');
    yield { start, end, url, host: new URL(url).host, shareId: match[1], ...(pin && { pin }) };
  }
}

export function findShareLink(text: string, bases: readonly string[]): FoundShareLink | null {
  return findShareLinks(text, bases).next().value ?? null;
}
