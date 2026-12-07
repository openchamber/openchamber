import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import type { QuickPushAPI } from '@maduoduo/shared/quick-push';

export class QuickPushUnavailableError extends Error {
  constructor() {
    super('Quick push is not available in this runtime');
    this.name = 'QuickPushUnavailableError';
  }
}

export const getQuickPushAPI = (): QuickPushAPI | null => getRegisteredRuntimeAPIs()?.quickPush ?? null;
