import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import {
  HARNESS_CONTRACT_VERSION,
  type HarnessDiagnostic,
  type HarnessJsonValue,
  type HarnessListResponse,
  type HarnessPromptReceipt,
  type HarnessRequestResponse,
  type HarnessSession,
  type HarnessSnapshot,
  type HarnessTimelinePage,
} from './types';

export class HarnessClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly diagnostic?: string;

  constructor(status: number, code: string, message: string, diagnostic?: string) {
    super(message);
    this.name = 'HarnessClientError';
    this.status = status;
    this.code = code;
    this.diagnostic = diagnostic;
  }
}

const errorPayloadSchema = z.object({
  code: z.string().optional(),
  message: z.string().optional(),
  diagnostic: z.string().optional(),
});

const queryString = (params: Record<string, string | number | boolean | undefined>): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    query.set(key, String(value));
  }
  const text = query.toString();
  return text.length > 0 ? `?${text}` : '';
};

const buildHeaders = (init?: RequestInit): Headers => {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set('Content-Type', 'application/json');
  return headers;
};

const readJson = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await runtimeFetch(path, {
    ...init,
    headers: buildHeaders(init),
  });
  if (!response.ok) {
    const raw: HarnessJsonValue = await response.json().catch(() => null);
    const parsed = errorPayloadSchema.safeParse(raw);
    const payload = parsed.success ? parsed.data : {};
    throw new HarnessClientError(
      response.status,
      payload.code ?? 'HARNESS_REQUEST_FAILED',
      payload.message ?? `Request failed with status ${response.status}`,
      payload.diagnostic,
    );
  }
  if (response.status === 204) {
    // SAFETY: endpoints that return 204 have no body and callers expect void.
    return undefined as T;
  }
  // SAFETY: the response shape is fixed by the harness contract consumed by this client.
  return response.json() as Promise<T>;
};

const readContractVersion = (value: HarnessJsonValue): number | null => {
  const parsed = z.number().safeParse(value);
  return parsed.success ? parsed.data : null;
};

const assertContractVersion = (value: HarnessJsonValue): number => {
  const version = readContractVersion(value);
  if (version === null) {
    throw new HarnessClientError(502, 'HARNESS_CONTRACT_INVALID', 'Harness response has no contract version');
  }
  if (version > HARNESS_CONTRACT_VERSION) {
    throw new HarnessClientError(409, 'HARNESS_CONTRACT_UNSUPPORTED', `This client supports harness contract version ${HARNESS_CONTRACT_VERSION}, but the server returned ${version}`);
  }
  return version;
};

export const listHarnesses = async (directory?: string): Promise<HarnessListResponse> => {
  const response = await readJson<HarnessListResponse>(`/api/harnesses${queryString({ directory })}`);
  assertContractVersion(response.contractVersion);
  return response;
};

export const refreshHarness = async (harnessId: string, directory?: string): Promise<HarnessSnapshot> => {
  return readJson<HarnessSnapshot>(`/api/harnesses/${encodeURIComponent(harnessId)}/refresh`, {
    method: 'POST',
    body: JSON.stringify(directory ? { directory } : {}),
  });
};

export const getHarnessDiagnostic = async (harnessId: string, directory?: string): Promise<HarnessDiagnostic> => {
  return readJson<HarnessDiagnostic>(`/api/harnesses/${encodeURIComponent(harnessId)}/diagnostic${queryString({ directory })}`);
};

export const listHarnessSessions = async (input: { directory?: string; harnessId?: string; includeArchived?: boolean } = {}): Promise<HarnessSession[]> => {
  const response = await readJson<{ sessions: HarnessSession[] }>(`/api/harness/sessions${queryString(input)}`);
  return response.sessions;
};

export const createHarnessSession = async (input: {
  id?: string;
  harnessId: string;
  directory: string;
  title?: string;
  model?: string;
  thinkingOption?: string;
  options?: Record<string, HarnessJsonValue>;
  systemPrompt?: string;
  appendSystemPrompt?: string[];
}): Promise<HarnessSession> => {
  return readJson<HarnessSession>('/api/harness/sessions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
};

export const getHarnessSession = async (sessionId: string): Promise<HarnessSession> => {
  return readJson<HarnessSession>(`/api/harness/sessions/${encodeURIComponent(sessionId)}`);
};

export const configureHarnessSession = async (sessionId: string, changes: {
  title?: string;
  model?: string | null;
  mode?: string | null;
  thinkingOption?: string | null;
  permissionMode?: string | null;
  options?: Record<string, HarnessJsonValue>;
}): Promise<HarnessSession> => {
  return readJson<HarnessSession>(`/api/harness/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  });
};

const getHarnessTimeline = async (sessionId: string, input: { afterSeq?: number; limit?: number } = {}): Promise<HarnessTimelinePage> => {
  return readJson<HarnessTimelinePage>(`/api/harness/sessions/${encodeURIComponent(sessionId)}/timeline${queryString(input)}`);
};

export const getHarnessTimelineAll = async (sessionId: string): Promise<HarnessTimelinePage['entries']> => {
  const entries: HarnessTimelinePage['entries'] = [];
  let afterSeq = 0;
  let hasMore = true;
  while (hasMore) {
    const page = await getHarnessTimeline(sessionId, { afterSeq, limit: 500 });
    entries.push(...page.entries);
    afterSeq = page.nextAfterSeq;
    hasMore = page.hasMore;
  }
  return entries;
};

export type HarnessPromptContentBlock = {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
  name?: string;
  path?: string;
};

export const sendHarnessPrompt = async (sessionId: string, input: {
  content: HarnessPromptContentBlock[];
  clientMessageId?: string;
  delivery?: 'auto' | 'steer';
}): Promise<HarnessPromptReceipt> => {
  return readJson<HarnessPromptReceipt>(`/api/harness/sessions/${encodeURIComponent(sessionId)}/prompt`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
};

export const interruptHarnessSession = async (sessionId: string): Promise<{ settled: true }> => {
  return readJson<{ settled: true }>(`/api/harness/sessions/${encodeURIComponent(sessionId)}/interrupt`, { method: 'POST' });
};

export const respondHarnessRequest = async (sessionId: string, requestId: string, response: HarnessRequestResponse): Promise<{ resolved: true }> => {
  return readJson<{ resolved: true }>(`/api/harness/sessions/${encodeURIComponent(sessionId)}/requests/${encodeURIComponent(requestId)}/respond`, {
    method: 'POST',
    body: JSON.stringify(response),
  });
};

export const archiveHarnessSession = async (sessionId: string, archived: boolean): Promise<HarnessSession> => {
  return readJson<HarnessSession>(`/api/harness/sessions/${encodeURIComponent(sessionId)}/archive`, {
    method: 'POST',
    body: JSON.stringify({ archived }),
  });
};

export const deleteHarnessSession = async (sessionId: string): Promise<void> => {
  await readJson<void>(`/api/harness/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
};
