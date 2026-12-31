import { z } from 'zod';
import type { SessionDirectoryOptions, SessionDirectoryResolver } from './contracts.js';

const entry = z.object({ location: z.object({ directory: z.string() }) });
const envelope = z.union([z.object({ data: entry }).transform(row => row.data), entry]);

export function createSessionDirectoryResolver({ fetchImpl, buildOpenCodeUrl, getOpenCodeAuthHeaders, now = Date.now }:
  SessionDirectoryOptions): SessionDirectoryResolver {
  const results = new Map<string, { at: number; directory: string }>();
  return async (id, { fresh = false } = {}) => {
    const cached = results.get(id);
    if (!fresh && cached && now() - cached.at < 60_000) return cached.directory;
    const response = await fetchImpl(buildOpenCodeUrl(`/api/session/${encodeURIComponent(id)}`, ''), {
      headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Session lookup answered ${response.status}`);
    const { directory } = envelope.parse(await response.json()).location;
    results.delete(id);
    results.set(id, { at: now(), directory });
    if (results.size > 500) {
      const first = results.keys().next();
      if (!first.done) results.delete(first.value);
    }
    return directory;
  };
}
