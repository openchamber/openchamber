import { z } from 'zod';
import type { OpenCodeTrust } from '../../host-shared/lib/opencode-trust/index.js';
import type { BridgeContext, BridgeRequest, BridgeResponse } from './bridge';
import { resolveWorkingDirectory } from './bridge-config-runtime';

const mcpWriteSchema = z.object({
  method: z.string().trim().toUpperCase().pipe(z.enum(['PATCH', 'POST'])),
  name: z.string().trim().min(1),
  body: z.record(z.string(), z.json()).nullish(),
  directory: z.string().optional(),
});

export const withMcpWriteTrust = async (
  { id, type, payload }: BridgeRequest,
  ctx: BridgeContext | undefined,
  trust: Pick<OpenCodeTrust, 'refusalForMcpUpdate' | 'trackMcpWrite'>,
  handle: () => Promise<BridgeResponse | null>,
): Promise<BridgeResponse | null> => {
  const write = type === 'api:config/mcp' ? mcpWriteSchema.safeParse(payload) : null;
  const directory = write?.success ? resolveWorkingDirectory(ctx, write.data.directory) : null;
  if (!write?.success || !directory) return handle();
  const { method, name, body } = write.data;
  const refusal = method === 'PATCH' ? await trust.refusalForMcpUpdate(directory, name, body) : null;
  if (refusal) return { id, type, success: false, status: refusal.status, ...refusal.body };
  const recordWrite = await trust.trackMcpWrite(directory, name, body);
  const response = await handle();
  if (response?.success) await recordWrite?.();
  return response;
};
