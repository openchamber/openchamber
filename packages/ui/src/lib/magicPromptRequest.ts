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
  const response = await runtimeFetch(path, {
    method: init.method,
    headers: { ...remoteDirectoryHeaders(init.directory), Accept: 'application/json', ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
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
