import { z } from 'zod';
import { unwrapOpenCodeResponse } from './response-envelope.js';
import type { createShellReader as Create } from '../../../contracts/lib/opencode/shell-state.js';

const shell = z.object({ status: z.string(), file: z.string().min(1), exit: z.number().optional() });
const missing = z.object({ _tag: z.literal('ShellNotFoundError') });
export const createShellReader: typeof Create = ({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs }) =>
  async (id, directory) => {
    const response = await fetchImpl(buildOpenCodeUrl(`/api/shell/${encodeURIComponent(id)}`, ''), {
      headers: { Accept: 'application/json', 'x-opencode-directory': encodeURIComponent(directory), ...getOpenCodeAuthHeaders() },
      signal: AbortSignal.timeout(timeoutMs),
    }).catch(() => null);
    if (!response) return null;
    const body = await response.json().catch(() => null);
    if (response.status === 404 && missing.safeParse(body).success) return 'gone';
    return response.ok ? shell.safeParse(unwrapOpenCodeResponse(body)).data ?? null : null;
  };
