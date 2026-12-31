import { z } from 'zod';
import { ENTERPRISE_MODE_ERROR, isEnterpriseMode } from '../../host-shared/lib/enterprise-mode.js';
import { renewProviderAccount } from '../../host-shared/lib/opencode/login-exchange.js';
import type { BridgeResponse } from './bridge';

const renewAccountPayloadSchema = z.object({ credentialId: z.string().trim().min(1) });

export async function handleRenewProviderAccountBridge(
  id: string,
  type: string,
  payload: unknown,
): Promise<BridgeResponse> {
  if (isEnterpriseMode()) {
    return { id, type, success: false, error: ENTERPRISE_MODE_ERROR };
  }
  const parsed = renewAccountPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return { id, type, success: false, error: 'Credential ID is required' };
  }
  try {
    return { id, type, success: true, data: await renewProviderAccount(parsed.data.credentialId) };
  } catch (error) {
    return { id, type, success: false, error: error instanceof Error ? error.message : String(error) };
  }
}
