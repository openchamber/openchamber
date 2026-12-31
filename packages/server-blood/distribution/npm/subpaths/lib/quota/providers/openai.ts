import { binding } from '../../../native.js';
import { fetchWithOutboundProxy } from '../../outbound-proxy.js';
import { readOpenCodeCredentials } from '../../opencode/auth.js';
import { getAuthEntry, normalizeAuthEntry, buildResult, toUsageWindow } from '../utils/index.js';
import { asAuthFields } from './fields.js';
import type { CodexFields } from './codex-usage.js';
import type { OpenAiQuotaResult } from '../../../../contracts/lib/quota/providers/openai.js';

const windows = binding<(value: CodexFields | null, format: typeof toUsageWindow) => NonNullable<OpenAiQuotaResult['usage']>['windows']>('quota.openai');
export async function fetchQuota() {
  const entry = asAuthFields(normalizeAuthEntry(getAuthEntry(await readOpenCodeCredentials(), ['openai', 'codex', 'chatgpt'])));
  const token = entry?.access ?? entry?.token;
  const info = { providerId: 'openai', providerName: 'OpenAI', configured: Boolean(token) };
  if (!token) return buildResult({ ...info, ok: false, error: 'Not configured' });
  try {
    const response = await fetchWithOutboundProxy('https://chatgpt.com/backend-api/wham/usage', {
      method: 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    if (!response.ok) return buildResult({ ...info, ok: false, error: `API error: ${response.status}` });
    return buildResult({ ...info, ok: true, usage: { windows: windows(await response.json(), toUsageWindow) } });
  } catch (error) {
    return buildResult({ ...info, ok: false, error: error instanceof Error ? error.message : 'Request failed' });
  }
}
