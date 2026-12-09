import { normalizeAuthEntry } from '../utils/auth.js';
import { asNonEmptyString } from '../utils/transformers.js';

const CODEX_AUTH_ALIASES = ['openai', 'codex', 'chatgpt'];

export interface CodexCredentialEntry {
  access?: unknown;
  token?: unknown;
  accountId?: unknown;
  label?: unknown;
}

export const codexCredentialEntry = <Entry>(auth: Readonly<Record<string, Entry>>): CodexCredentialEntry | null => {
  for (const alias of CODEX_AUTH_ALIASES) {
    const entry: CodexCredentialEntry | null = normalizeAuthEntry(auth[alias]);
    if (asNonEmptyString(entry?.access) || asNonEmptyString(entry?.token)) return entry;
  }
  return null;
};

export const codexAccessToken = (entry: CodexCredentialEntry | null): string | null =>
  asNonEmptyString(entry?.access) ?? asNonEmptyString(entry?.token);
