import { create } from 'zustand';
import { z } from 'zod';
import type { DesktopTransfer, UpdateInfo, UpdateProgress } from '@/lib/desktop';
import type { IdleDesktopUpdate } from '@/lib/idle-desktop-update';
import { getDeviceInfo } from '@/lib/device';
import { useUIStore } from './useUIStore';
import { useEnterprisePolicyStore } from './useEnterprisePolicyStore';
import {
  checkForDesktopUpdates,
  downloadDesktopUpdate,
  restartToApplyUpdate,
  isDesktopLocalOriginActive,
  isElectronShell,
  isVSCodeRuntime,
  isWebRuntime,
} from '@/lib/desktop';
import { cancelIdleDesktopUpdate, queueIdleDesktopUpdate } from '@/lib/idle-desktop-update';
import { formatMessage, useI18nStore } from '@/lib/i18n/store';
import { getUpdateInstallErrorMessage } from '@/lib/updateInstallError';
import { getUpdateCheckErrorMessage } from '@/lib/updateCheckError';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getClientPlatform, isCapacitorApp } from '@/lib/platform';

declare const __APP_VERSION__: string | undefined;

type UpdateState = {
  checking: boolean;
  available: boolean;
  downloading: boolean;
  downloaded: boolean;
  installing: boolean;
  idlePhase: IdleDesktopUpdate['phase'];
  idleReason: string | null;
  idleRemainingMs: number;
  info: UpdateInfo | null;
  progress: UpdateProgress | null;
  transfer: DesktopTransfer | null;
  installFailure: string | null;
  installFailureId: string | null;
  installFailureVersion: string | null;
  error: string | null;
  runtimeType: 'desktop' | 'web' | 'vscode' | 'mobile' | null;
  lastChecked: number | null;
  nextCheckInSec: number | null;
};

interface UpdateStore extends UpdateState {
  checkForUpdates: () => Promise<number | null>;
  downloadUpdate: () => Promise<void>;
  restartToUpdate: () => Promise<void>;
  queueIdleInstall: () => Promise<boolean>;
  cancelIdleInstall: () => Promise<void>;
  applyIdleUpdate: (status: IdleDesktopUpdate) => void;
  markDownloaded: (version: string) => void;
  applyTransfer: (event: DesktopTransfer) => void;
  dismiss: () => void;
  reset: () => void;
}

type ClientRuntime = 'desktop' | 'web' | 'vscode' | 'mobile';

const CLIENT_INSTALL_ID_KEY = 'openchamber.update-install-id';

function getClientInstallId(): string | undefined {
  if (typeof window === 'undefined' || typeof crypto.randomUUID !== 'function') return undefined;

  try {
    const existing = window.localStorage.getItem(CLIENT_INSTALL_ID_KEY)?.trim();
    if (existing) return existing;

    const installId = crypto.randomUUID();
    window.localStorage.setItem(CLIENT_INSTALL_ID_KEY, installId);
    return installId;
  } catch {
    return undefined;
  }
}

function detectDeviceClass(): 'mobile' | 'tablet' | 'desktop' | 'unknown' {
  if (typeof window === 'undefined') return 'unknown';
  try {
    const { deviceType } = getDeviceInfo();
    return deviceType;
  } catch {
    return 'unknown';
  }
}

function detectArch(): 'arm64' | 'x64' | 'unknown' {
  const electronArch = typeof window !== 'undefined'
    ? window.__OPENCHAMBER_ELECTRON__?.arch?.toLowerCase?.()
    : undefined;
  if (electronArch === 'arm64' || electronArch === 'aarch64') return 'arm64';
  if (electronArch === 'x64' || electronArch === 'amd64' || electronArch === 'x86_64') return 'x64';

  const vscodeArch = typeof window !== 'undefined'
    ? (window as { __VSCODE_CONFIG__?: { arch?: string } }).__VSCODE_CONFIG__?.arch?.toLowerCase?.()
    : undefined;
  if (vscodeArch === 'arm64' || vscodeArch === 'aarch64') return 'arm64';
  if (vscodeArch === 'x64' || vscodeArch === 'amd64' || vscodeArch === 'x86_64') return 'x64';

  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { userAgentData?: { architecture?: string } }).userAgentData : undefined;
  const fromUAData = nav?.architecture?.toLowerCase?.();
  if (fromUAData === 'arm' || fromUAData === 'arm64' || fromUAData === 'aarch64') return 'arm64';
  if (fromUAData === 'x86' || fromUAData === 'x64' || fromUAData === 'amd64') return 'x64';

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
  if (ua.includes('aarch64') || ua.includes('arm64') || ua.includes('armv')) return 'arm64';
  if (ua.includes('x86_64') || ua.includes('x64') || ua.includes('amd64') || ua.includes('win64')) return 'x64';
  return 'unknown';
}

function detectPlatform(): 'macos' | 'windows' | 'linux' | 'web' | 'android' | 'ios' {
  const clientPlatform = getClientPlatform();
  if (clientPlatform === 'android' || clientPlatform === 'ios') return clientPlatform;
  if (typeof navigator === 'undefined') return 'web';
  const platform = (navigator.platform || '').toLowerCase();
  if (platform.includes('mac')) return 'macos';
  if (platform.includes('win')) return 'windows';
  if (platform.includes('linux')) return 'linux';
  return 'web';
}

function mapRuntimeParams(runtime: ClientRuntime): URLSearchParams {
  const policy = useEnterprisePolicyStore.getState();
  const shouldReportUsage = useUIStore.getState().reportUsage && !policy.enterpriseMode && !policy.doNotTrack;

  const params = new URLSearchParams({ reportUsage: shouldReportUsage ? 'true' : 'false' });
  params.set('deviceClass', detectDeviceClass());
  params.set('arch', detectArch());
  params.set('platform', detectPlatform());
  if (shouldReportUsage && (runtime === 'desktop' || runtime === 'mobile')) {
    const installId = getClientInstallId();
    if (installId) params.set('installId', installId);
  }
  if (runtime === 'desktop') {
    params.set('appType', 'desktop-electron');
    params.set('instanceMode', isDesktopLocalOriginActive() ? 'local' : 'remote');
    return params;
  }

  if (runtime === 'vscode') {
    params.set('appType', 'vscode');
    params.set('instanceMode', 'local');
    return params;
  }

  if (runtime === 'mobile') {
    params.set('appType', 'mobile-capacitor');
    params.set('instanceMode', 'remote');
    return params;
  }

  params.set('appType', 'web');
  params.set('instanceMode', 'unknown');
  return params;
}

export function parseUpdateCheckResponse(data: {
  available?: boolean;
  version?: string;
  currentVersion?: string;
  body?: string;
  releaseUrl?: string;
  downloadUrl?: string;
  nextSuggestedCheckInSec?: number;
  packageManager?: string;
  updateCommand?: string;
  installBlocked?: string;
  requiredOpenCodeVersion?: string;
  openCodeVersion?: string;
}): UpdateInfo {
  const hasOpenCodeVersions = Boolean(data.requiredOpenCodeVersion && data.openCodeVersion);
  const openCodeTooOld = data.installBlocked === 'opencode-version' && hasOpenCodeVersions;
  const showsOpenCodeVersions = openCodeTooOld || (data.installBlocked === 'container' && hasOpenCodeVersions);
  return {
    available: data.available ?? false,
    version: data.version,
    currentVersion: data.currentVersion ?? 'unknown',
    body: data.body,
    releaseUrl: data.releaseUrl,
    downloadUrl: data.downloadUrl,
    nextSuggestedCheckInSec:
      typeof data.nextSuggestedCheckInSec === 'number' && Number.isFinite(data.nextSuggestedCheckInSec)
        ? data.nextSuggestedCheckInSec
        : undefined,
    packageManager: data.packageManager,
    updateCommand: data.updateCommand,
    installBlocked: openCodeTooOld ? 'opencode-version' : data.installBlocked === 'service-manager'
      || data.installBlocked === 'container'
      || data.installBlocked === 'manual-install'
      || data.installBlocked === 'desktop-host'
      ? data.installBlocked
      : undefined,
    requiredOpenCodeVersion: showsOpenCodeVersions ? data.requiredOpenCodeVersion : undefined,
    openCodeVersion: showsOpenCodeVersions ? data.openCodeVersion : undefined,
  };
}

const updateCheckFailure = z.object({ error: z.string().trim().min(1) });
const optionalText = z.string().nullish().transform((value) => value ?? undefined);
const updateCheckResult = z.object({
  available: z.boolean(),
  version: optionalText,
  currentVersion: optionalText,
  body: optionalText,
  releaseUrl: optionalText,
  downloadUrl: optionalText,
  nextSuggestedCheckInSec: z.number().nullish().transform((value) => value ?? undefined),
  packageManager: optionalText,
  updateCommand: optionalText,
  installBlocked: optionalText,
  requiredOpenCodeVersion: optionalText,
  openCodeVersion: optionalText,
});

async function readUpdateCheckResponse(response: Response): Promise<UpdateInfo> {
  const payload = await response.json().catch(() => null);
  const failure = updateCheckFailure.safeParse(payload);
  if (failure.success) throw new Error(failure.data.error);
  if (!response.ok) throw new Error(`Server responded with ${response.status}`);
  const result = updateCheckResult.safeParse(payload);
  if (!result.success) {
    throw new Error(formatMessage(useI18nStore.getState().dictionary, 'updateDialog.error.checkInvalidAnswer'));
  }
  return parseUpdateCheckResponse(result.data);
}

async function checkForWebUpdates(runtime: ClientRuntime, currentVersion?: string): Promise<UpdateInfo | null> {
  try {
    const params = mapRuntimeParams(runtime);
    const vscodeVersion = typeof window !== 'undefined'
      ? (window as { __VSCODE_CONFIG__?: { extensionVersion?: string } }).__VSCODE_CONFIG__?.extensionVersion
      : undefined;
    if (currentVersion) params.set('currentVersion', currentVersion);
    else if (runtime === 'vscode' && vscodeVersion) params.set('currentVersion', vscodeVersion);
    const response = await runtimeFetch(`/api/openchamber/update-check?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      priority: 'low',
    });
    return await readUpdateCheckResponse(response);
  } catch (error) {
    if (runtime === 'web') throw error;
    console.warn('Failed to check for updates:', error);
    return null;
  }
}

function connectedServerParams(): URLSearchParams {
  const params = mapRuntimeParams('web');
  params.set('reportUsage', 'false');
  return params;
}

export async function checkConnectedServerForUpdates(params = connectedServerParams()): Promise<UpdateInfo> {
  const response = await runtimeFetch(`/api/openchamber/update-check?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  return readUpdateCheckResponse(response);
}

const projectInstallFailure = (desktopInfo: UpdateInfo) => ({
  installFailure: desktopInfo.installFailure ? getUpdateInstallErrorMessage(new Error(desktopInfo.installFailure)) : null,
  installFailureId: desktopInfo.installFailure ? desktopInfo.installFailureId ?? null : null,
  installFailureVersion: desktopInfo.installFailure ? desktopInfo.installFailureVersion ?? null : null,
});

function detectRuntimeType(): 'desktop' | 'web' | 'vscode' | 'mobile' | null {
  if (isCapacitorApp()) {
    return 'mobile';
  }
  if (isElectronShell()) {
    return 'desktop';
  }
  if (isVSCodeRuntime()) return 'vscode';
  if (isWebRuntime()) return 'web';
  return null;
}

export function getUpdateCheckInstallId(): string | null {
  const runtime = detectRuntimeType();
  if (runtime === 'mobile' || (runtime === 'desktop' && isDesktopLocalOriginActive())) return getClientInstallId() ?? null;
  return null;
}

let lastDownloadedDesktopVersion: string | null = null;
let newestWebCheck: Promise<number | null> | null = null;

const initialState: UpdateState = {
  checking: false,
  available: false,
  downloading: false,
  downloaded: false,
  installing: false,
  idlePhase: 'idle',
  idleReason: null,
  idleRemainingMs: 0,
  info: null,
  progress: null,
  transfer: null,
  installFailure: null,
  installFailureId: null,
  installFailureVersion: null,
  error: null,
  runtimeType: null,
  lastChecked: null,
  nextCheckInSec: null,
};

export const useUpdateStore = create<UpdateStore>()((set, get) => ({
  ...initialState,

  checkForUpdates: async () => {
    const runtime = detectRuntimeType();
    if (!runtime) return null;

    set({ checking: true, error: null, runtimeType: runtime });

    if (runtime === 'web') {
      const publish = (state: Partial<UpdateState>) => {
        if (newestWebCheck === check) set({ checking: false, ...state });
      };
      const check: Promise<number | null> = checkForWebUpdates('web').then((info) => {
        const nextCheckInSec = info?.nextSuggestedCheckInSec ?? null;
        publish({ available: info?.available ?? false, info, lastChecked: Date.now(), nextCheckInSec });
        return nextCheckInSec;
      }).catch((error) => {
        publish({
          available: false,
          info: null,
          error: error instanceof Error ? getUpdateCheckErrorMessage(error) : 'Failed to check for updates',
        });
        return null;
      });
      newestWebCheck = check;
      let awaited: typeof newestWebCheck;
      let suggestedSec: number | null;
      do {
        awaited = newestWebCheck;
        suggestedSec = await awaited;
      } while (awaited !== newestWebCheck);
      return suggestedSec;
    }

    try {
      let info: UpdateInfo | null = null;
      let suggestedSec: number | null = null;

      if (runtime === 'desktop') {
        const previousTransfer = get().transfer;
        const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : undefined;
        const [desktopResult, apiResult] = await Promise.allSettled([
          checkForDesktopUpdates(),
          checkForWebUpdates('desktop', appVersion),
        ]);
        const desktopInfo = desktopResult.status === 'fulfilled' ? desktopResult.value : null;
        if (desktopResult.status === 'rejected') throw desktopResult.reason;
        if (!desktopInfo) {
          throw new Error(formatMessage(useI18nStore.getState().dictionary, 'updateDialog.error.restartUnavailable'));
        }
        suggestedSec = apiResult.status === 'fulfilled'
          ? (apiResult.value?.nextSuggestedCheckInSec ?? null)
          : null;
        const previousVersion = get().info?.version ?? null;
        const offeredVersion = desktopInfo.version ?? null;
        const versionChanged =
          previousVersion !== null &&
          offeredVersion !== null &&
          previousVersion !== offeredVersion;
        if (!desktopInfo.available || (offeredVersion && lastDownloadedDesktopVersion && lastDownloadedDesktopVersion !== offeredVersion)) {
          lastDownloadedDesktopVersion = null;
        }
        const live = get().transfer;
        const transfer = live !== previousTransfer && live?.version === offeredVersion ? live : desktopInfo.transfer;
        const currentTransfer = desktopInfo.available && transfer?.version === offeredVersion ? transfer : null;
        const isDownloaded = desktopInfo.available && (
          currentTransfer?.status === 'ready' ||
          desktopInfo.downloaded === true
          || (offeredVersion !== null && lastDownloadedDesktopVersion === offeredVersion)
          || (!versionChanged && get().downloaded)
        );
        set({
          checking: false,
          available: desktopInfo.available,
          info: desktopInfo,
          lastChecked: Date.now(),
          nextCheckInSec: suggestedSec,
          downloaded: isDownloaded,
          transfer: isDownloaded ? null : currentTransfer,
          ...projectInstallFailure(desktopInfo),
          ...(!desktopInfo.available || versionChanged
            ? { progress: null }
            : {}),
        });

        return suggestedSec;
      } else if (runtime === 'vscode') {
        const vscodeInfo = await checkForWebUpdates('vscode');
        suggestedSec = vscodeInfo?.nextSuggestedCheckInSec ?? null;
      } else if (runtime === 'mobile') {
        const appVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : undefined;
        info = await checkForWebUpdates('mobile', appVersion);
        suggestedSec = info?.nextSuggestedCheckInSec ?? null;
      }

      set({
        checking: false,
        available: runtime === 'vscode' ? false : (info?.available ?? false),
        info: runtime === 'vscode' ? null : info,
        lastChecked: Date.now(),
        nextCheckInSec: suggestedSec,
      });
      return suggestedSec;
    } catch (error) {
      set({
        checking: false,
        error: error instanceof Error ? getUpdateCheckErrorMessage(error) : 'Failed to check for updates',
      });
      return null;
    }
  },

  downloadUpdate: async () => {
    const { available, runtimeType, downloading } = get();

    if (runtimeType !== 'desktop' || !available || downloading) {
      return;
    }

    set({ downloading: true, error: null, progress: null, transfer: null });

    try {
      const desktopInfo = await checkForDesktopUpdates();
      if (!desktopInfo?.available) {
        throw new Error('Update detected, but desktop package is not ready yet. Retry in a moment.');
      }

      set((state) => ({
        ...projectInstallFailure(desktopInfo),
        info: state.info
          ? {
            ...state.info,
            ...desktopInfo,
            body: state.info.version === desktopInfo.version ? desktopInfo.body || state.info.body : desktopInfo.body,
            available: state.info.available,
          }
          : desktopInfo,
      }));

      const ok = await downloadDesktopUpdate((progress) => {
        if (get().info?.version === desktopInfo.version && get().available) set({ progress });
      });
      if (!ok) {
        throw new Error('Desktop update only works on Local instance');
      }
      const stillOffered = get().available && get().info?.version === desktopInfo.version;
      set({ downloading: false, downloaded: stillOffered, ...(stillOffered ? { transfer: null } : { progress: null }) });
    } catch (error) {
      set({
        downloading: false,
        error: error instanceof Error ? error.message : 'Failed to download update',
      });
    }
  },

  restartToUpdate: async () => {
    const { downloaded, installing, runtimeType } = get();

    if (runtimeType !== 'desktop' || !downloaded || installing) {
      return;
    }

    set({ error: null, installing: true, installFailure: null, installFailureId: null, installFailureVersion: null });

    try {
      const ok = await restartToApplyUpdate();
      if (!ok) {
        throw new Error(formatMessage(useI18nStore.getState().dictionary, 'updateDialog.error.restartUnavailable'));
      }
    } catch (error) {
      set({ installing: false, error: getUpdateInstallErrorMessage(error instanceof Error ? error : new Error(String(error))) });
    }
  },

  applyIdleUpdate: (status) => {
    const current = get();
    const attemptRan = status.phase === 'installing' || status.reason === 'install-failed';
    let installing = current.installing;
    let error = current.error;
    if (status.phase === 'installing') {
      installing = true;
      error = null;
    }
    if (status.reason === 'install-failed') installing = false;
    set({
      runtimeType: 'desktop',
      idlePhase: status.phase,
      idleReason: status.reason,
      idleRemainingMs: status.remainingMs,
      installing,
      error,
      installFailure: attemptRan ? null : current.installFailure,
      installFailureId: attemptRan ? null : current.installFailureId,
      installFailureVersion: attemptRan ? null : current.installFailureVersion,
    });
  },

  queueIdleInstall: async () => {
    const { downloaded, installing, runtimeType, idlePhase } = get();
    if (runtimeType !== 'desktop' || !downloaded || installing) return false;
    if (idlePhase === 'waiting' || idlePhase === 'counting' || idlePhase === 'installing') return false;
    set({ error: null });
    try {
      const status = await queueIdleDesktopUpdate();
      if (!status) {
        throw new Error(formatMessage(useI18nStore.getState().dictionary, 'updateDialog.error.restartUnavailable'));
      }
      get().applyIdleUpdate(status);
      return status.phase === 'waiting' || status.phase === 'counting';
    } catch (error) {
      set({ error: getUpdateInstallErrorMessage(error instanceof Error ? error : new Error(String(error))) });
      return false;
    }
  },

  cancelIdleInstall: async () => {
    if (get().runtimeType !== 'desktop' || get().idlePhase === 'installing') return;
    try {
      const status = await cancelIdleDesktopUpdate();
      if (status) get().applyIdleUpdate(status);
    } catch (error) {
      set({ error: getUpdateInstallErrorMessage(error instanceof Error ? error : new Error(String(error))) });
    }
  },

  applyTransfer: (event) => {
    const state = get();
    if (state.runtimeType !== 'desktop' || (!state.checking && (!state.available || state.info?.version !== event.version))) return;
    if (event.status === 'ready') {
      state.markDownloaded(event.version);
      return;
    }
    if (state.downloaded && state.info?.version === event.version) return;
    set({ transfer: event });
  },

  markDownloaded: (version) => {
    lastDownloadedDesktopVersion = version;
    set((state) => (
      state.runtimeType === 'desktop' && state.available && state.info?.version === version
        ? { downloaded: true, downloading: false, progress: null, transfer: null }
        : {}
    ));
  },

  dismiss: () => {
    lastDownloadedDesktopVersion = null;
    set({ available: false, downloading: false, downloaded: false, transfer: null, progress: null, installing: false, installFailure: null, installFailureId: null, installFailureVersion: null, idlePhase: 'idle', idleReason: null, idleRemainingMs: 0, info: null });
  },

  reset: () => {
    lastDownloadedDesktopVersion = null;
    set(initialState);
  },
}));
