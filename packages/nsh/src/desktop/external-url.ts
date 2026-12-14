const ALLOWED_MAILTO_QUERY_KEYS = new Set(["to", "cc", "bcc", "subject", "body", "in-reply-to", "references"]);
const ENCODED_CONTROL_BYTE = /%([01][0-9a-f]|7f)/i;

function hasControlCharacters(value: string, allowLineBreaks = false): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (allowLineBreaks && (code === 0x09 || code === 0x0a || code === 0x0d)) continue;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

const hasUnsafeRawCharacters = (value: string) => /\s/.test(value) || value.includes("\\") || value.includes("\"");

function isValidMailtoUrl(raw: string, parsed: URL): boolean {
  if (/^mailto:\/\//i.test(raw) || hasUnsafeRawCharacters(raw)) return false;
  if (!parsed.pathname.trim() && [...parsed.searchParams.keys()].length === 0) return false;
  if (ENCODED_CONTROL_BYTE.test(parsed.pathname) || ENCODED_CONTROL_BYTE.test(parsed.hash)) return false;
  for (const [key, value] of parsed.searchParams.entries()) {
    const name = key.toLowerCase();
    if (!ALLOWED_MAILTO_QUERY_KEYS.has(name)) return false;
    if (hasControlCharacters(value, name === "body")) return false;
  }
  const serialized = parsed.toString();
  return !hasControlCharacters(serialized) && !hasUnsafeRawCharacters(serialized);
}

export function externalUrl(target: string): string {
  const parsed = new URL(target);
  const scheme = parsed.protocol.slice(0, -1);
  if (scheme === "http" || scheme === "https") return parsed.toString();
  if (scheme === "mailto") {
    if (hasControlCharacters(target) || !isValidMailtoUrl(target.trim(), parsed)) {
      throw new Error("URL cannot be opened externally");
    }
    return parsed.toString();
  }
  throw new Error("URL scheme cannot be opened externally");
}
