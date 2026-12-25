import { z } from 'zod';
import { remoteDirectoryHeaders } from './locations/location';
import { runtimeFetch } from './runtime-fetch';

const errorPayloadSchema = z.object({ error: z.string().min(1) });

export const requestMagicPrompt = async <T>(
  path: string,
  init: { method: 'GET' | 'PUT' | 'DELETE'; query?: Record<string, string>; body?: string; directory?: string | null },
  schema: z.ZodType<T>,
  failureMessage: string,
): Promise<T> => {
  const headers = new Headers(remoteDirectoryHeaders(init.directory) ?? undefined);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await runtimeFetch(path, {
    method: init.method,
    headers,
    body: init.body,
    query: init.query,
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = errorPayloadSchema.safeParse(payload);
    throw new Error(error.data?.error ?? failureMessage);
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new Error(`${failureMessage}: unexpected response`);
  return parsed.data;
};
