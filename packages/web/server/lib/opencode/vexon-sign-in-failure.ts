import { z } from 'zod';

export interface VexonSignInFailure {
  message: string;
  statusCode: number;
  code: string;
  retryAfterSeconds?: number;
}

const failureSchema = z.object({
  message: z.string(),
  statusCode: z.number(),
  code: z.string(),
  retryAfterSeconds: z.number().optional(),
});

export const vexonSignInFailure = (fields: VexonSignInFailure) => Object.assign(new Error(fields.message), fields);

export const readVexonSignInFailure = (error: Error | string) => failureSchema.safeParse(error).data ?? {
  message: error instanceof Error ? error.message : error,
  statusCode: 500,
  code: 'login_failed',
};

export const gatewayErrorSchema = z.object({ error: z.string().trim().min(1) }).passthrough();

const gatewayErrorCodeSchema = z.object({ code: z.string().trim().min(1) }).passthrough();

export const gatewayCheckEmailSchema = z.object({
  valid: z.boolean().optional(),
  exists: z.boolean().optional(),
  code: z.string().trim().min(1).optional(),
  reason: z.string().trim().min(1).optional(),
  error: z.string().trim().min(1).optional(),
}).passthrough();

export const gatewayKeysSchema = z.object({ keys: z.record(z.string(), z.string().trim().min(1)) });

export const readGatewayError = (text: string) => {
  try {
    return gatewayErrorSchema.safeParse(JSON.parse(text)).data?.error ?? null;
  } catch {
    return null;
  }
};

export const readGatewayErrorCode = (text: string) => {
  try {
    return gatewayErrorCodeSchema.safeParse(JSON.parse(text)).data?.code ?? null;
  } catch {
    return null;
  }
};

export const retryAfterSecondsOf = (response: Response) => {
  const raw = Number(response.headers.get('retry-after'));
  return Number.isFinite(raw) && raw > 0 ? Math.ceil(raw) : undefined;
};
