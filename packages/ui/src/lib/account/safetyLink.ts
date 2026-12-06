const PREFIX = 'openchamber://safety/';

export type SafetyIdentity = { accountId: string; root: string };

export const safetyLink = ({ accountId, root }: SafetyIdentity): string => `${PREFIX}${encodeURIComponent(accountId)}/${encodeURIComponent(root)}`;

export function parseSafetyLink(text: string): SafetyIdentity | null {
  if (!text.startsWith(PREFIX)) return null;
  const parts = text.slice(PREFIX.length).split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  try {
    return { accountId: decodeURIComponent(parts[0]), root: decodeURIComponent(parts[1]) };
  } catch {
    return null;
  }
}

export type SafetyScanOutcome = 'match' | 'mismatch' | 'invalid';

export function compareSafetyScan(text: string, shown: { accountId: string | null; root: string }): SafetyScanOutcome {
  const scanned = parseSafetyLink(text);
  if (!scanned) return 'invalid';
  if (scanned.root !== shown.root) return 'mismatch';
  return shown.accountId === null || scanned.accountId === shown.accountId ? 'match' : 'mismatch';
}
