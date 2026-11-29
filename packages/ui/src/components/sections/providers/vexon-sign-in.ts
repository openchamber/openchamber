import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';

const failureSchema = z.object({
  error: z.string().optional(),
  code: z.string().optional(),
  retryAfterSeconds: z.number().optional(),
});

const signInAnswerSchema = z.object({
  status: z.string(),
  providers: z.array(z.object({
    providerID: z.string().min(1),
    key: z.string().min(1),
  })).default([]),
  failed: z.array(z.object({
    providerID: z.string().min(1),
    error: z.string(),
    reason: z.enum(['missing_key', 'empty_models', 'error']).optional(),
  })).default([]),
});

const readError = (text: string, status: number) => {
  const fields = failureSchema.safeParse(JSON.parse(text)).data;
  return Object.assign(new Error(fields?.error?.trim() ? fields.error : `HTTP ${status}`), {
    name: fields?.code ?? 'login_failed',
    cause: fields?.retryAfterSeconds ?? null,
  });
};

const postSignIn = async (path: string, request: string) => {
  const response = await runtimeFetch(path, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: request,
  });
  const text = await response.text();
  if (!response.ok) throw readError(text, response.status);
  return signInAnswerSchema.parse(JSON.parse(text));
};

export const requestVexonCode = (email: string) => postSignIn('/api/provider/presets/login', JSON.stringify({ email }));

export const verifyVexonCode = (email: string, code: string) => postSignIn('/api/provider/presets/verify', JSON.stringify({ email, code }));
