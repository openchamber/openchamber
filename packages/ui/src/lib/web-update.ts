import { z } from 'zod';
import { runtimeFetch } from './runtime-fetch';

const installResponse = z.object({
  success: z.literal(true),
  autoRestart: z.boolean().optional(),
  updateOwner: z.string().optional(),
  version: z.string().min(1).optional(),
});
const checkResponse = z.object({
  available: z.boolean(),
  currentVersion: z.string().optional(),
  error: z.string().optional(),
});
const errorResponse = z.object({ error: z.string(), code: z.string().optional(), currentVersion: z.string().optional() });
const npmPermissionResponse = errorResponse.extend({
  code: z.literal('UPDATE_NPM_PERMISSION_DENIED'),
  directory: z.string().min(1),
});

type UpdateTarget = { owner: 'electron'; version: string } | { owner: 'package-manager' };
type InstallResult =
  | { success: true; autoRestart: boolean; target: UpdateTarget }
  | { success: false; error?: string; unwritableDirectory?: string; refusedInContainer?: true };
type AppliedResult =
  | { status: 'applied' }
  | { status: 'timeout' }
  | { status: 'failed'; error: string }
  | { status: 'install-failed'; currentVersion?: string }
  | { status: 'unchanged'; currentVersion: string };

export async function installWebUpdate(fetchUpdate = runtimeFetch): Promise<InstallResult> {
  try {
    const response = await fetchUpdate('/api/openchamber/update-install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const payload = await response.json();
    if (!response.ok) {
      const denied = npmPermissionResponse.safeParse(payload);
      if (denied.success) {
        return { success: false, error: denied.data.error, unwritableDirectory: denied.data.directory };
      }
      const error = errorResponse.safeParse(payload);
      if (error.success && error.data.code === 'CONTAINER_UPDATE_MANUAL') {
        return { success: false, error: error.data.error, refusedInContainer: true };
      }
      return { success: false, error: error.success ? error.data.error : undefined };
    }
    const parsed = installResponse.safeParse(payload);
    if (!parsed.success) return { success: false };
    const data = parsed.data;
    if (data.updateOwner === 'electron-updater') {
      if (!data.version) return { success: false };
      return { success: true, autoRestart: data.autoRestart !== false, target: { owner: 'electron', version: data.version } };
    }
    return { success: true, autoRestart: data.autoRestart !== false, target: { owner: 'package-manager' } };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : undefined };
  }
}

type PollFailure = { code: string | undefined } | { thrown: unknown };

const wasRefused = (failure: PollFailure) => 'thrown' in failure
  && !(failure.thrown instanceof DOMException && (failure.thrown.name === 'TimeoutError' || failure.thrown.name === 'AbortError'));

export const reportedUnreachable = (code: string) => (failure: PollFailure) => 'code' in failure && failure.code === code;

export async function waitForUpdateApplied(
  target: UpdateTarget,
  previousVersion?: string,
  { fetchUpdate = runtimeFetch, maxWaitMs = 10 * 60 * 1000, intervalMs = 2000, wentDownWhen = wasRefused, signal: cancel }: { fetchUpdate?: typeof runtimeFetch; maxWaitMs?: number; intervalMs?: number; wentDownWhen?: (failure: PollFailure) => boolean; signal?: AbortSignal } = {},
): Promise<AppliedResult> {
  const deadline = Date.now() + maxWaitMs;
  let wentDown = false;
  while (Date.now() < deadline && !cancel?.aborted) {
    const signal = AbortSignal.timeout(Math.max(1, Math.min(10_000, deadline - Date.now())));
    try {
      const response = await fetchUpdate('/api/openchamber/update-check?appType=web&reportUsage=false&updateStatus=true', {
        method: 'GET', headers: { Accept: 'application/json' }, signal,
      });
      if (response.ok) {
        const parsed = checkResponse.safeParse(await response.json());
        if (parsed.success && !parsed.data.error) {
          const data = parsed.data;
          const applied = target.owner === 'electron'
            ? data.currentVersion === target.version
            : data.available === false || (previousVersion !== undefined && data.currentVersion !== undefined && data.currentVersion !== previousVersion);
          if (applied) return { status: 'applied' };
          if (wentDown && data.currentVersion !== undefined && data.currentVersion === previousVersion) {
            return { status: 'unchanged', currentVersion: data.currentVersion };
          }
        }
      } else {
        const parsed = errorResponse.safeParse(await response.json().catch(() => null));
        if (wentDownWhen({ code: parsed.success ? parsed.data.code : undefined })) wentDown = true;
        if (parsed.success && (parsed.data.code === 'DESKTOP_UPDATE_RESTART_FAILED' || parsed.data.code === 'UPDATE_RESTART_FAILED')) {
          return { status: 'failed', error: parsed.data.error };
        }
        if (parsed.success && parsed.data.code === 'UPDATE_INSTALL_FAILED') {
          return { status: 'install-failed', currentVersion: parsed.data.currentVersion };
        }
        if (target.owner === 'package-manager' && (response.status === 401 || response.status === 403)) {
          const health = await fetchUpdate('/health', { headers: { Accept: 'application/json' }, signal });
          if (health.ok) return { status: 'applied' };
        }
      }
    } catch (error) {
      // A restarting host can disconnect or time out; retry within the deadline.
      if (wentDownWhen({ thrown: error })) wentDown = true;
    }
    const remaining = deadline - Date.now();
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, Math.min(intervalMs, remaining)));
  }
  return { status: 'timeout' };
}
