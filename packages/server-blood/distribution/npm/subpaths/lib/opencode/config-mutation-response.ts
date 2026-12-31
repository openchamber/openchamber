import { binding } from '../../native.js';
import type { buildExternalManualRestartResponse as Manual } from '../../../contracts/lib/opencode/config-mutation-response.js';

export const buildExternalManualRestartResponse = binding<typeof Manual>('core.manualRestart');
export function buildAppliedResponse<T extends object>(message: string, details?: T | null) {
  return { success: true, message, ...(typeof details === 'object' ? details : null) };
}
