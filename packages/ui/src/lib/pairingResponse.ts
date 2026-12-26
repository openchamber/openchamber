import { z } from 'zod';

const pairingTokenSchema = z.object({
  clientToken: z.string().trim().min(1),
  serverId: z.string().trim().min(1).optional().catch(undefined),
});
const rejectedPairingSchema = z.object({ error: z.literal('Invalid or expired pairing session') });

type PairingResponse =
  | { kind: 'success'; token: string; serverId?: string }
  | { kind: 'rejected' }
  | { kind: 'http-error'; status: number }
  | { kind: 'server-mismatch' }
  | { kind: 'invalid-response' };

export const readPairingResponse = async (response: Response, expectedServerId?: string): Promise<PairingResponse> => {
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 400 && rejectedPairingSchema.safeParse(body).success) {
      return { kind: 'rejected' };
    }
    return { kind: 'http-error', status: response.status };
  }
  const parsed = pairingTokenSchema.safeParse(body);
  if (!parsed.success) return { kind: 'invalid-response' };
  const { clientToken: token, serverId } = parsed.data;
  if (serverId && expectedServerId && serverId !== expectedServerId) return { kind: 'server-mismatch' };
  return { kind: 'success', token, serverId };
};
