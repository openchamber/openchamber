import { z } from 'zod';
import { fetchQuotaLimitResets } from './usageLimitResets';

const payloadSchema = z.object({ providerId: z.string().min(1) });

export const handleQuotaLimitResetsBridge = async (id: string, type: string, payload: unknown, read = fetchQuotaLimitResets) => {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) return { id, type, success: false, error: 'Provider ID is required' };
  try {
    return { id, type, success: true, data: await read(parsed.data.providerId) };
  } catch (error) {
    return { id, type, success: false, error: error instanceof Error ? error.message : String(error) };
  }
};
