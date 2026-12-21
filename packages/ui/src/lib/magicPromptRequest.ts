import { z } from 'zod';
import { remoteDirectoryHeaders } from './locations/location';
import { runtimeFetch } from './runtime-fetch';

export class MagicPromptError extends Error {
  constructor(message: string, readonly code: string | null = null) {
    super(message);
    this.name = 'MagicPromptError';
  }
}

const errorPayloadSchema = z.object({ error: z.string().min(1), code: z.string().optional() });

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
    throw new MagicPromptError(error.data?.error ?? failureMessage, error.data?.code ?? null);
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new MagicPromptError(`${failureMessage}: unexpected response`);
  return parsed.data;
};
