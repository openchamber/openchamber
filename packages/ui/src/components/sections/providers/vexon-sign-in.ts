import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';

const VEXON_EMAIL_LOCAL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const VEXON_EMAIL_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const VEXON_EMAIL_TLD_RE = /^[a-z]{2,63}$/;

export const normalizeVexonEmail = (email: string): string => email.trim().toLowerCase();

export const isValidVexonEmail = (email: string): boolean => {
  const address = normalizeVexonEmail(email);
  if (!address || address.length > 254 || /\s/.test(address)) return false;
  const atIndex = address.indexOf('@');
  if (atIndex <= 0 || atIndex !== address.lastIndexOf('@')) return false;
  const local = address.slice(0, atIndex);
  const domain = address.slice(atIndex + 1);
  if (local.length > 64 || domain.length > 253) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!VEXON_EMAIL_LOCAL_RE.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!VEXON_EMAIL_LABEL_RE.test(label)) return false;
  }
  const tld = labels[labels.length - 1];
  return VEXON_EMAIL_TLD_RE.test(tld);
};

const failureSchema = z.object({
  error: z.string().optional(),
  code: z.string().optional(),
  retryAfterSeconds: z.number().optional(),
});

const signInAnswerSchema = z.object({
  status: z.string(),
  email: z.string().optional(),
  created: z.boolean().optional(),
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
  let fields: z.infer<typeof failureSchema> | undefined;
  try {
    fields = failureSchema.safeParse(JSON.parse(text)).data;
  } catch {
    fields = undefined;
  }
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

export const requestVexonCode = (email: string) => postSignIn('/api/provider/presets/login', JSON.stringify({ email: normalizeVexonEmail(email) }));

export const registerVexonAccount = (email: string) => postSignIn('/api/provider/presets/register', JSON.stringify({ email: normalizeVexonEmail(email) }));

export const verifyVexonCode = (email: string, code: string) => postSignIn('/api/provider/presets/verify', JSON.stringify({ email: normalizeVexonEmail(email), code }));
