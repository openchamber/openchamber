import path from 'node:path';

import { createConversationQuota, type ConversationQuota, type ReserveConversationResult } from './quota.js';
import { createLicenseClientRuntime, type LicenseStatus } from './runtime.js';
import type { LicensorRunner } from './runtime.js';

export interface MaduoduoLicenseSnapshot {
  license: LicenseStatus;
  quota: ConversationQuota;
  limit: number;
}

interface CreateMaduoduoLicenseRuntimeOptions {
  stateDir: string;
  executablePath?: string | undefined;
  product?: string | undefined;
  limit?: number | undefined;
  run?: LicensorRunner | undefined;
  now?: (() => number) | undefined;
  onLicenseUpdated?: ((snapshot: MaduoduoLicenseSnapshot) => void) | undefined;
  logger?: Pick<Console, 'warn' | 'info'> | undefined;
}

export const createMaduoduoLicenseRuntime = ({
  stateDir,
  executablePath,
  product = 'maduoduo',
  limit,
  run,
  now,
  onLicenseUpdated = () => {},
  logger = console,
}: CreateMaduoduoLicenseRuntimeOptions) => {
  logger.info('[license] conversation quota is single-instance authoritative: multi-instance deployments do not share or enforce a combined daily quota (F4).');
  const client = createLicenseClientRuntime({ executablePath, product, run, now });

  const quota = createConversationQuota({
    filePath: path.join(stateDir, 'conversation-quota.json'),
    limit,
    now,
    logger,
    onChanged: (nextQuota, nextLimit) => {
      onLicenseUpdated({ license: client.getStatus(), quota: nextQuota, limit: nextLimit });
    },
  });

  const describe = (): MaduoduoLicenseSnapshot => ({
    license: client.getStatus(),
    quota: quota.getQuota(),
    limit: quota.limit,
  });

  const importLicenseContent = (content: string, fileName?: string) => {
    const status = client.importLicenseContent(content, fileName);
    onLicenseUpdated({ license: status, quota: quota.getQuota(), limit: quota.limit });
    return status;
  };

  return {
    limit: quota.limit,
    getStatus: client.getStatus,
    getFingerprint: client.getFingerprint,
    getQuota: quota.getQuota,
    describe,
    importLicense: (filePath: string) => {
      const status = client.importLicense(filePath);
      onLicenseUpdated({ license: status, quota: quota.getQuota(), limit: quota.limit });
      return status;
    },
    importLicenseContent,
    reserveConversation: (sessionID: string, idempotencyKey?: string | null): ReserveConversationResult => (
      quota.reserveConversation(sessionID, idempotencyKey)
    ),
    cancelConversation: quota.cancelConversation,
    processStreamEvent: quota.processStreamEvent,
  };
};

export type MaduoduoLicenseRuntime = ReturnType<typeof createMaduoduoLicenseRuntime>;

export { DAILY_CONVERSATION_LIMIT } from './quota.js';
export type { ConversationQuota, ReserveConversationResult } from './quota.js';
export type { LicenseStatus, LicenseState } from './runtime.js';
