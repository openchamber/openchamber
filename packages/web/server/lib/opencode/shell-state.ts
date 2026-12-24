import { z } from 'zod';

import type { JsonValue } from '../shared/json-values.js';
import { unwrapOpenCodeResponse } from './response-envelope.js';

interface ShellReaderOptions {
  fetchImpl: (url: string | URL, init?: RequestInit) => Promise<Response>;
  buildOpenCodeUrl: (fetchPath: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  timeoutMs: number;
}

const shellSchema = z.object({ status: z.string(), file: z.string().min(1), exit: z.number().optional() });
const shellMissingSchema = z.object({ _tag: z.literal('ShellNotFoundError') });

/** Asks OpenCode's shell route, which starts the directory's location: `gone` when it does not know the command, null when it could not answer. */
export const createShellReader = ({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs }: ShellReaderOptions) =>
  async (shellId: string, directory: string): Promise<z.infer<typeof shellSchema> | 'gone' | null> => {
    const response = await fetchImpl(buildOpenCodeUrl(`/api/shell/${encodeURIComponent(shellId)}`, ''), {
      headers: { Accept: 'application/json', 'x-opencode-directory': encodeURIComponent(directory), ...getOpenCodeAuthHeaders() },
      signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => null);
    if (!response) return null;
    const body: JsonValue = await response.json().catch(() => null);
    if (response.status === 404 && shellMissingSchema.safeParse(body).success) return 'gone';
    if (!response.ok) return null;
    return shellSchema.safeParse(unwrapOpenCodeResponse(body)).data ?? null;
  };
