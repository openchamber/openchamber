import { binding } from '../../native.js';

type Options = { secrets?: (string | undefined)[]; maxChars?: number };
const replace = binding<(text: string, url: (value: string) => string, variants: string[], limit: number) => string>('git.redact');
const sensitive = /^(?:access_token|auth|authorization|credential|key|oauth_token|password|private_token|secret|token)$/i;

function url(value: string) {
  const clean = value.replace(/[),.;\]}]+$/, '');
  const parsed = URL.parse(clean);
  if (!parsed) return value;
  parsed.username = '';
  parsed.password = '';
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (sensitive.test(key)) parsed.searchParams.set(key, '[redacted]');
  }
  return parsed.href + value.slice(clean.length);
}

function variants(secret?: string) {
  const raw = String(secret ?? '');
  if (!raw) return [];
  const values = new Set([raw]);
  try {
    values.add(encodeURI(raw));
    values.add(encodeURIComponent(raw));
    values.add(new URLSearchParams({ s: raw }).toString().slice(2));
  } catch {
    return [raw];
  }
  return [...values].sort((a, b) => b.length - a.length);
}

export function redactGitText(value: unknown, { secrets = [], maxChars = 8192 }: Options = {}) {
  const text = value instanceof Error
    ? [value.message, 'stderr' in value && value.stderr, 'stdout' in value && value.stdout].filter(s => typeof s === 'string' && s).join('\n')
    : String(value ?? '');
  return replace(text, url, secrets.flatMap(variants), Number.isInteger(maxChars) && maxChars > 0 ? maxChars : 8192);
}

export function createGitRedactor({ secrets = [], maxChars = 8192 }: Options = {}) {
  const snapshot = { maxChars, secrets: [...secrets] };
  return Object.freeze({
    error: (error: unknown, fallback = 'Git operation failed') => redactGitText(error, snapshot).trim() || fallback,
  });
}
