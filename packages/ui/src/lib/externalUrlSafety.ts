export const parseUrlSafely = (value: string): URL | null => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

export const isExternalHttpUrl = (url: string): boolean => {
  const parsed = parseUrlSafely(url.trim());
  if (!parsed) {
    return false;
  }
  return parsed.protocol === 'http:' || parsed.protocol === 'https:';
};

const ALLOWED_MAILTO_QUERY_KEYS = new Set(['to', 'cc', 'bcc', 'subject', 'body', 'in-reply-to', 'references']);
const ENCODED_CONTROL_BYTE_RE = /%([01][0-9a-f]|7f)/i;

const hasControlCharacters = (value: string, allowLineBreaks = false): boolean => {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (allowLineBreaks && (code === 0x09 || code === 0x0a || code === 0x0d)) continue;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
};

const hasUnsafeRawCharacters = (value: string): boolean => /\s/.test(value) || value.includes('\\') || value.includes('"');

export const isMailtoUrl = (url: string): boolean => {
  if (hasControlCharacters(url)) return false;
  const trimmed = url.trim();
  if (!trimmed || /^mailto:\/\//i.test(trimmed) || hasUnsafeRawCharacters(trimmed)) return false;
  const parsed = parseUrlSafely(trimmed);
  if (!parsed || parsed.protocol !== 'mailto:') return false;
  if (!parsed.pathname.trim() && parsed.searchParams.size === 0) return false;
  if (ENCODED_CONTROL_BYTE_RE.test(parsed.pathname) || ENCODED_CONTROL_BYTE_RE.test(parsed.hash)) return false;
  for (const [key, value] of parsed.searchParams.entries()) {
    const normalizedKey = key.toLowerCase();
    if (!ALLOWED_MAILTO_QUERY_KEYS.has(normalizedKey)) return false;
    if (hasControlCharacters(value, normalizedKey === 'body')) return false;
  }
  const serialized = parsed.toString();
  return !hasControlCharacters(serialized) && !hasUnsafeRawCharacters(serialized);
};
