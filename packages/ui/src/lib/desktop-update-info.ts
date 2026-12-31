import { z } from 'zod';

export const transferSchema = z.object({
  version: z.string().min(1),
  status: z.enum(['downloading', 'ready', 'failed']),
  reason: z.string().max(96).optional().catch(undefined),
  progress: z.object({ downloaded: z.number().nonnegative(), total: z.number().nonnegative() }).optional(),
});
export type DesktopTransfer = z.infer<typeof transferSchema>;

export type UpdateInfo = {
  available: boolean;
  deferred?: boolean;
  transfer?: DesktopTransfer;
  downloaded?: boolean;
  installFailure?: string | null;
  installFailureId?: string | null;
  installFailureVersion?: string | null;
  version?: string;
  currentVersion: string;
  body?: string;
  date?: string;
  releaseUrl?: string;
  downloadUrl?: string;
  nextSuggestedCheckInSec?: number;
  packageManager?: string;
  updateCommand?: string;
  installBlocked?: 'service-manager' | 'container' | 'manual-install' | 'desktop-host' | 'opencode-version';
  requiredOpenCodeVersion?: string;
  openCodeVersion?: string;
};

export type UpdateProgress = {
  downloaded: number;
  total?: number;
};
