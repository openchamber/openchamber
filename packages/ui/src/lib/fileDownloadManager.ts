import type { ExternalToast } from 'sonner';
import { toast } from '@/components/ui';
import type { FileDownloadProgress, FileReadOptions, FilesAPI } from '@/lib/api/types';
import { isFilesystemError } from '@/lib/api/files-errors';
import { getDesktopFileDownloadBridge, revealDesktopDownloadedFile } from '@/lib/desktopFileDownload';
import { formatFileSize } from '@/lib/fileSize';
import type { useI18n } from '@/lib/i18n';
import { captureRuntimeInstance, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';

export const MAX_CONCURRENT_FILE_DOWNLOADS = 3;
const PROGRESS_TOAST_THROTTLE_MS = 200;

type Translator = ReturnType<typeof useI18n>['t'];
type DownloadFn = NonNullable<FilesAPI['downloadFile']>;

type DownloadFailureSummary = {
  description: string | undefined;
  retryable: boolean;
};

type StartFileDownloadDeps = {
  now?: () => number;
  canRevealLocalPath?: () => boolean;
  revealLocalPath?: (filePath: string) => Promise<boolean>;
};

type Waiter = {
  signal: AbortSignal;
  resolve: () => void;
  reject: (error: DOMException) => void;
  cleanup: () => void;
};

let activeTransfers = 0;
let nextToastSeq = 0;
const queuedWaiters: Waiter[] = [];
const activeControllers = new Set<AbortController>();
const activeRetryToastIds = new Set<string>();
let unsubscribeRuntimeSwitch: (() => void) | null = null;

const createAbortError = (): DOMException => new DOMException('Download canceled', 'AbortError');

const syncRuntimeSwitchSubscription = (): void => {
  if (activeControllers.size > 0 || activeRetryToastIds.size > 0) {
    if (!unsubscribeRuntimeSwitch) {
      unsubscribeRuntimeSwitch = subscribeRuntimeEndpointWillChange((detail) => {
        if (detail.runtimeKey === detail.previousRuntimeKey && detail.apiBaseUrl === detail.previousApiBaseUrl) {
          return;
        }
        for (const controller of [...activeControllers]) {
          controller.abort(createAbortError());
        }
        for (const toastId of [...activeRetryToastIds]) {
          activeRetryToastIds.delete(toastId);
          toast.dismiss(toastId);
        }
        syncRuntimeSwitchSubscription();
      });
    }
    return;
  }
  if (unsubscribeRuntimeSwitch) {
    unsubscribeRuntimeSwitch();
    unsubscribeRuntimeSwitch = null;
  }
};

const isAbortError = <ErrorValue,>(error: ErrorValue): boolean => (
  (error instanceof DOMException || error instanceof Error) && error.name === 'AbortError'
);

const filenameOf = (filePath: string): string => {
  const normalized = filePath.replace(/\\/g, '/');
  return normalized.split('/').pop() || 'file';
};

const formatTransferBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  return formatFileSize(bytes) || `${Math.round(bytes)} B`;
};

const acquireTransferSlot = (signal: AbortSignal, onQueued: () => void): Promise<void> => {
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  if (activeTransfers < MAX_CONCURRENT_FILE_DOWNLOADS) {
    activeTransfers += 1;
    return Promise.resolve();
  }

  onQueued();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      const index = queuedWaiters.indexOf(waiter);
      if (index >= 0) queuedWaiters.splice(index, 1);
      waiter.cleanup();
      reject(createAbortError());
    };
    const waiter: Waiter = {
      signal,
      resolve,
      reject,
      cleanup: () => signal.removeEventListener('abort', onAbort),
    };
    signal.addEventListener('abort', onAbort, { once: true });
    queuedWaiters.push(waiter);
  });
};

const releaseTransferSlot = (): void => {
  if (activeTransfers > 0) activeTransfers -= 1;
  while (queuedWaiters.length > 0 && activeTransfers < MAX_CONCURRENT_FILE_DOWNLOADS) {
    const next = queuedWaiters.shift();
    if (!next) break;
    next.cleanup();
    if (next.signal.aborted) {
      next.reject(createAbortError());
      continue;
    }
    activeTransfers += 1;
    next.resolve();
  }
};

const describeFailure = <ErrorValue,>(error: ErrorValue, t: Translator): DownloadFailureSummary => {
  if (isFilesystemError(error)) {
    if (error.reason === 'interrupted') {
      const received = formatTransferBytes(error.receivedBytes ?? 0);
      const total = error.totalBytes !== undefined && error.totalBytes !== null && error.totalBytes > 0
        ? formatTransferBytes(error.totalBytes)
        : '';
      return {
        description: total
          ? t('fileDownloads.toast.interrupted', { received, total })
          : t('fileDownloads.toast.interruptedUnknown', { received }),
        retryable: true,
      };
    }
    if (error.reason === 'no-space' && error.status === undefined) {
      return { description: t('fileDownloads.toast.noSpace'), retryable: true };
    }
    if (error.reason === 'os-permission' && error.status === undefined) {
      return { description: t('fileDownloads.toast.permissionDenied'), retryable: true };
    }
    if (error.status !== undefined && error.status > 0) {
      const retryable = error.status >= 500 || error.status === 408 || error.status === 429;
      return { description: t('fileDownloads.toast.httpError', { status: String(error.status) }), retryable };
    }
  }
  return { description: undefined, retryable: true };
};

export const startFileDownload = async (
  downloadFile: DownloadFn | undefined,
  filePath: string,
  options: FileReadOptions | undefined,
  t: Translator,
  deps: StartFileDownloadDeps = {},
): Promise<void> => {
  const name = filenameOf(filePath);
  if (!downloadFile) {
    toast.error(t('fileDownloads.toast.failedTitle', { name }));
    return;
  }

  const now = deps.now ?? Date.now;
  const canRevealLocalPath = deps.canRevealLocalPath ?? (() => Boolean(getDesktopFileDownloadBridge()?.reveal));
  const revealLocalPath = deps.revealLocalPath ?? revealDesktopDownloadedFile;
  const isCurrentRuntime = captureRuntimeInstance();
  const toastId = `file-download-${++nextToastSeq}`;
  const controller = new AbortController();
  let slotAcquired = false;
  let toastShown = false;
  let lastProgressRenderAt = 0;
  let committing = false;
  let lastLoadingToast: { title: string; description: string } | null = null;

  activeControllers.add(controller);
  syncRuntimeSwitchSubscription();

  const cancel = () => {
    if (committing) return;
    controller.abort(createAbortError());
  };

  const renderLoadingToast = (title: string, description: string) => {
    toastShown = true;
    lastLoadingToast = { title, description };
    toast.loading(title, {
      id: toastId,
      description,
      duration: Number.POSITIVE_INFINITY,
      cancel: committing
        ? undefined
        : {
          label: t('fileDownloads.toast.actionCancel'),
          onClick: cancel,
        },
    });
  };

  const renderProgress = ({ receivedBytes, totalBytes }: FileDownloadProgress, force = false) => {
    if (controller.signal.aborted || committing) return;
    const current = now();
    if (!force && lastProgressRenderAt > 0 && current - lastProgressRenderAt < PROGRESS_TOAST_THROTTLE_MS) {
      return;
    }
    lastProgressRenderAt = current;
    const received = formatTransferBytes(receivedBytes);
    const description = totalBytes !== null && totalBytes > 0
      ? t('fileDownloads.toast.progressKnown', {
        received,
        total: formatTransferBytes(totalBytes),
        percent: String(Math.min(100, Math.round((receivedBytes / totalBytes) * 100))),
      })
      : receivedBytes > 0
        ? t('fileDownloads.toast.progressUnknown', { received })
        : t('fileDownloads.toast.starting');
    renderLoadingToast(t('fileDownloads.toast.savingTitle', { name }), description);
  };

  try {
    const result = await downloadFile(filePath, options, {
      signal: controller.signal,
      beforeTransfer: async () => {
        if (!isCurrentRuntime()) throw createAbortError();
        await acquireTransferSlot(controller.signal, () => {
          renderLoadingToast(
            t('fileDownloads.toast.queuedTitle', { name }),
            t('fileDownloads.toast.queuedDescription'),
          );
        });
        slotAcquired = true;
        if (!isCurrentRuntime()) throw createAbortError();
        renderLoadingToast(
          t('fileDownloads.toast.savingTitle', { name }),
          t('fileDownloads.toast.starting'),
        );
      },
      onProgress: (progress) => {
        renderProgress(progress, lastProgressRenderAt === 0);
      },
      onCommitStart: () => {
        if (committing) return;
        committing = true;
        if (lastLoadingToast) renderLoadingToast(lastLoadingToast.title, lastLoadingToast.description);
      },
    });

    if (result?.status !== 'saved' && (result?.status === 'canceled' || controller.signal.aborted || !isCurrentRuntime())) {
      if (toastShown) toast.dismiss(toastId);
      return;
    }
    if (result?.status === 'delegated') {
      if (toastShown) toast.dismiss(toastId);
      return;
    }
    if (result?.status === 'saved') {
      const savedPath = result.path;
      const successData: ExternalToast = {
        id: toastId,
        description: formatTransferBytes(result.bytes),
        cancel: undefined,
        duration: 5_000,
      };
      if (savedPath && canRevealLocalPath()) {
        successData.action = {
          label: t('fileDownloads.toast.actionShowInFolder'),
          onClick: () => {
            void revealLocalPath(savedPath);
          },
        };
      }
      toast.success(t('fileDownloads.toast.savedTitle', { name }), successData);
    }
  } catch (error) {
    if (!committing && (controller.signal.aborted || isAbortError(error) || !isCurrentRuntime())) {
      if (toastShown) toast.dismiss(toastId);
      return;
    }
    console.error('Download failed:', error);
    const { description, retryable } = describeFailure(error, t);
    const clearRetryTracking = () => {
      if (activeRetryToastIds.delete(toastId)) {
        syncRuntimeSwitchSubscription();
      }
    };
    const errorData: ExternalToast = {
      id: toastId,
      description,
      cancel: undefined,
      duration: 8_000,
    };
    if (retryable) {
      activeRetryToastIds.add(toastId);
      errorData.onDismiss = clearRetryTracking;
      errorData.onAutoClose = clearRetryTracking;
      errorData.action = {
        label: t('fileDownloads.toast.actionRetry'),
        onClick: () => {
          clearRetryTracking();
          if (!isCurrentRuntime()) {
            toast.dismiss(toastId);
            return;
          }
          void startFileDownload(downloadFile, filePath, options, t, deps);
        },
      };
    }
    toast.error(t('fileDownloads.toast.failedTitle', { name }), errorData);
  } finally {
    activeControllers.delete(controller);
    if (slotAcquired) {
      releaseTransferSlot();
    }
    syncRuntimeSwitchSubscription();
  }
};

export const resetFileDownloadManagerForTests = (): void => {
  activeTransfers = 0;
  nextToastSeq = 0;
  activeControllers.clear();
  activeRetryToastIds.clear();
  while (queuedWaiters.length > 0) {
    const waiter = queuedWaiters.shift();
    waiter?.cleanup();
  }
  syncRuntimeSwitchSubscription();
};
