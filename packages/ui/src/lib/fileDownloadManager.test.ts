import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import type React from 'react';
import type { Action, ExternalToast } from 'sonner';

import { toast } from '@/components/ui';
import type { FileDownloadResult, FileDownloadTransfer, FileReadOptions } from '@/lib/api/types';
import { FilesystemError } from '@/lib/api/files-errors';
import { fileDownloadsI18n } from '@/lib/i18n/messages/file-downloads.i18n';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import {
  MAX_CONCURRENT_FILE_DOWNLOADS,
  resetFileDownloadManagerForTests,
  startFileDownload,
} from './fileDownloadManager';

type DownloadMessageKey = keyof typeof fileDownloadsI18n.en;
type Translator = Parameters<typeof startFileDownload>[3];

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
};

const isToastAction = (value: Action | React.ReactNode | undefined): value is Action => (
  Boolean(value && value instanceof Object && 'label' in value && 'onClick' in value)
);

const clickToastAction = (action: Action | React.ReactNode | undefined): void => {
  if (!isToastAction(action)) {
    throw new Error('Expected a toast action object');
  }
  const event = new Event('click');
  // SAFETY: Sonner Action.onClick in fileDownloadManager takes no event properties; a base Event satisfies the handler call in tests.
  action.onClick(event as never);
};

const englishTable: ReadonlyMap<string, string> = new Map(Object.entries(fileDownloadsI18n.en));

// SAFETY: Test translator maps keys from fileDownloadsI18n.en with the same call signature as useI18n().t.
const translate = ((key: DownloadMessageKey, params?: Record<string, string>) => {
  let template = englishTable.get(key) ?? String(key);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replaceAll(`{${k}}`, v);
    }
  }
  return template;
}) as Translator;

type RecordedToast = {
  title: string | React.ReactNode;
  data: ExternalToast | undefined;
};

describe('fileDownloadManager', () => {
  let loadingCalls: RecordedToast[] = [];
  let successCalls: RecordedToast[] = [];
  let errorCalls: RecordedToast[] = [];
  let dismissCalls: Array<string | number | undefined> = [];
  let spies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    resetFileDownloadManagerForTests();
    loadingCalls = [];
    successCalls = [];
    errorCalls = [];
    dismissCalls = [];
    const recordLoading: typeof toast.loading = (title, data) => {
      loadingCalls.push({ title: title instanceof Function ? title() : title, data });
      return data?.id ?? 'id';
    };
    const recordSuccess: typeof toast.success = (title, data) => {
      successCalls.push({ title, data });
      return data?.id ?? 'id';
    };
    const recordError: typeof toast.error = (title, data) => {
      errorCalls.push({ title, data });
      return data?.id ?? 'id';
    };
    const recordDismiss: typeof toast.dismiss = (id) => {
      dismissCalls.push(id);
      return id ?? '';
    };
    spies = [
      spyOn(toast, 'loading').mockImplementation(recordLoading),
      spyOn(toast, 'success').mockImplementation(recordSuccess),
      spyOn(toast, 'error').mockImplementation(recordError),
      spyOn(toast, 'dismiss').mockImplementation(recordDismiss),
    ];
  });

  afterEach(() => {
    for (const spy of spies) spy.mockRestore();
    resetFileDownloadManagerForTests();
  });

  test('throttles progress toasts, completes with Show in folder, and reveals local path', async () => {
    let clock = 1000;
    const revealed: string[] = [];
    const downloadFile = async (
      _path: string,
      _options?: FileReadOptions,
      transfer?: FileDownloadTransfer,
    ): Promise<FileDownloadResult> => {
      await transfer?.beforeTransfer?.();
      transfer?.onProgress?.({ receivedBytes: 1024 * 1024, totalBytes: 10 * 1024 * 1024 });
      clock += 50;
      transfer?.onProgress?.({ receivedBytes: 2 * 1024 * 1024, totalBytes: 10 * 1024 * 1024 });
      clock += 200;
      transfer?.onProgress?.({ receivedBytes: 5 * 1024 * 1024, totalBytes: 10 * 1024 * 1024 });
      return { status: 'saved', path: '/home/user/Downloads/archive.tar.gz', bytes: 10 * 1024 * 1024 };
    };

    await startFileDownload(downloadFile, '/remote/archive.tar.gz', undefined, translate, {
      now: () => clock,
      canRevealLocalPath: () => true,
      revealLocalPath: async (p) => { revealed.push(p); return true; },
    });

    expect(loadingCalls.length).toBe(3);
    expect(loadingCalls[0]?.title).toBe('Saving archive.tar.gz');
    expect(loadingCalls[1]?.data?.description).toBe('1.0 MB of 10.0 MB (10%)');
    expect(loadingCalls[2]?.data?.description).toBe('5.0 MB of 10.0 MB (50%)');
    expect(successCalls.length).toBe(1);
    expect(successCalls[0]?.title).toBe('Saved archive.tar.gz');
    expect(successCalls[0]?.data?.description).toBe('10.0 MB');
    expect('cancel' in (successCalls[0]?.data ?? {})).toBe(true);
    expect(successCalls[0]?.data?.cancel).toBeUndefined();
    expect(Number.isFinite(successCalls[0]?.data?.duration)).toBe(true);
    const action = successCalls[0]?.data?.action;
    expect(isToastAction(action) ? action.label : '').toBe('Show in folder');
    clickToastAction(action);
    expect(revealed).toEqual(['/home/user/Downloads/archive.tar.gz']);
    expect(errorCalls.length).toBe(0);
  });

  test('canceling via the toast action aborts the signal and dismisses without an error toast', async () => {
    let aborted = false;
    const started = deferred();
    const canceled = deferred();
    const downloadFile = async (
      _path: string,
      _options?: FileReadOptions,
      transfer?: FileDownloadTransfer,
    ): Promise<FileDownloadResult> => {
      await transfer?.beforeTransfer?.();
      transfer?.signal?.addEventListener('abort', () => {
        aborted = true;
        canceled.resolve();
      });
      started.resolve();
      await canceled.promise;
      return { status: 'canceled' };
    };

    const run = startFileDownload(downloadFile, '/remote/huge.bin', undefined, translate);
    await started.promise;
    expect(loadingCalls.length).toBe(1);
    const cancelAction = loadingCalls[0]?.data?.cancel;
    expect(isToastAction(cancelAction) ? cancelAction.label : '').toBe('Cancel');
    clickToastAction(cancelAction);

    await run;
    expect(aborted).toBe(true);
    expect(dismissCalls.length).toBe(1);
    expect(errorCalls.length).toBe(0);
    expect(successCalls.length).toBe(0);
  });

  test('stops offering Cancel once the save commits and reports the finished save as saved', async () => {
    const committingStarted = deferred();
    const commitGate = deferred();
    let signal: AbortSignal | undefined;
    const downloadFile = async (
      _path: string,
      _options?: FileReadOptions,
      transfer?: FileDownloadTransfer,
    ): Promise<FileDownloadResult> => {
      signal = transfer?.signal;
      await transfer?.beforeTransfer?.();
      transfer?.onProgress?.({ receivedBytes: 4096, totalBytes: 4096 });
      transfer?.onCommitStart?.();
      committingStarted.resolve();
      await commitGate.promise;
      return { status: 'saved', path: '/home/user/done.bin', bytes: 4096 };
    };

    const run = startFileDownload(downloadFile, '/remote/done.bin', undefined, translate, {
      canRevealLocalPath: () => false,
    });
    await committingStarted.promise;

    const lastLoading = loadingCalls[loadingCalls.length - 1];
    expect(lastLoading?.data?.cancel).toBeUndefined();
    // A Cancel button rendered before the commit started does nothing now.
    const staleCancel = loadingCalls.find((call) => call.data?.cancel)?.data?.cancel;
    clickToastAction(staleCancel);
    expect(signal?.aborted).toBe(false);

    commitGate.resolve();
    await run;
    expect(successCalls.length).toBe(1);
    expect(successCalls[0]?.title).toBe('Saved done.bin');
    expect(dismissCalls.length).toBe(0);
  });

  test('surfaces interrupted download progress with a working Retry action', async () => {
    let attempts = 0;
    const retryFinished = deferred();
    const downloadFile = async (
      _path: string,
      _options?: FileReadOptions,
      transfer?: FileDownloadTransfer,
    ): Promise<FileDownloadResult> => {
      attempts += 1;
      await transfer?.beforeTransfer?.();
      if (attempts === 1) {
        throw new FilesystemError('Download interrupted', {
          reason: 'interrupted',
          receivedBytes: 150 * 1024 * 1024,
          totalBytes: 600 * 1024 * 1024,
        });
      }
      queueMicrotask(() => retryFinished.resolve());
      return { status: 'saved', bytes: 600 * 1024 * 1024 };
    };

    await startFileDownload(downloadFile, '/remote/model.bin', undefined, translate, {
      canRevealLocalPath: () => false,
    });

    expect(errorCalls.length).toBe(1);
    expect(errorCalls[0]?.title).toBe('Could not save model.bin');
    expect(errorCalls[0]?.data?.description).toBe('Download stopped at 150.0 MB of 600.0 MB');
    expect('cancel' in (errorCalls[0]?.data ?? {})).toBe(true);
    expect(errorCalls[0]?.data?.cancel).toBeUndefined();
    expect(Number.isFinite(errorCalls[0]?.data?.duration)).toBe(true);
    const retryAction = errorCalls[0]?.data?.action;
    expect(isToastAction(retryAction) ? retryAction.label : '').toBe('Retry');
    clickToastAction(retryAction);
    await retryFinished.promise;
    await Promise.resolve();
    expect(attempts).toBe(2);
    expect(successCalls.length).toBe(1);
  });

  test('queues transfers beyond the concurrency cap and advances when a slot frees', async () => {
    const started: string[] = [];
    const resolvers = new Map<string, () => void>();
    const threeStarted = deferred();
    const fourthStarted = deferred();

    const downloadFile = async (
      filePath: string,
      _options?: FileReadOptions,
      transfer?: FileDownloadTransfer,
    ): Promise<FileDownloadResult> => {
      await transfer?.beforeTransfer?.();
      started.push(filePath);
      if (started.length === MAX_CONCURRENT_FILE_DOWNLOADS) threeStarted.resolve();
      if (started.length === MAX_CONCURRENT_FILE_DOWNLOADS + 1) fourthStarted.resolve();
      await new Promise<void>((resolve) => { resolvers.set(filePath, resolve); });
      return { status: 'saved', bytes: 1024 };
    };

    const runs = Array.from({ length: MAX_CONCURRENT_FILE_DOWNLOADS + 1 }, (_, index) =>
      startFileDownload(downloadFile, `/remote/file-${index + 1}.bin`, undefined, translate, {
        canRevealLocalPath: () => false,
      }),
    );
    await threeStarted.promise;
    await Promise.resolve();

    expect(started).toEqual(['/remote/file-1.bin', '/remote/file-2.bin', '/remote/file-3.bin']);
    expect(loadingCalls.some((call) => call.title === 'Waiting to save file-4.bin')).toBe(true);

    resolvers.get('/remote/file-1.bin')?.();
    await fourthStarted.promise;
    expect(started).toEqual(['/remote/file-1.bin', '/remote/file-2.bin', '/remote/file-3.bin', '/remote/file-4.bin']);

    for (const resolve of resolvers.values()) resolve();
    await Promise.all(runs);
    expect(successCalls.length).toBe(4);
  });

  test('delegated browser downloads produce no duplicate app toasts', async () => {
    const downloadFile = async (): Promise<FileDownloadResult> => ({ status: 'delegated' });
    await startFileDownload(downloadFile, '/remote/doc.pdf', undefined, translate);
    expect(loadingCalls.length).toBe(0);
    expect(successCalls.length).toBe(0);
    expect(errorCalls.length).toBe(0);
  });

  test('reports server HTTP 403 os-permission as HTTP error rather than local folder permission denied', async () => {
    const serverForbidden = async (): Promise<FileDownloadResult> => {
      throw new FilesystemError('Forbidden', { reason: 'os-permission', status: 403 });
    };
    await startFileDownload(serverForbidden, '/remote/secret.env', undefined, translate);
    expect(errorCalls.length).toBe(1);
    expect(errorCalls[0]?.data?.description).toBe('Server returned 403');
    expect(errorCalls[0]?.data?.action).toBeUndefined();

    const localForbidden = async (): Promise<FileDownloadResult> => {
      throw new FilesystemError('Permission denied for the chosen folder', { reason: 'os-permission' });
    };
    await startFileDownload(localForbidden, '/remote/local.bin', undefined, translate);
    expect(errorCalls.length).toBe(2);
    expect(errorCalls[1]?.data?.description).toBe('Permission denied for the chosen folder');
    expect(errorCalls[1]?.data?.action).toBeDefined();

    const ipcFailure = async (): Promise<FileDownloadResult> => {
      throw new Error("Error invoking remote method 'openchamber:invoke': EIO");
    };
    await startFileDownload(ipcFailure, '/remote/ipc.bin', undefined, translate);
    expect(errorCalls.length).toBe(3);
    expect(errorCalls[2]?.data?.description).toBeUndefined();
    expect(errorCalls[2]?.data?.action).toBeDefined();
  });

  test('switching runtime endpoints aborts active and queued transfers and disables stale Retry actions', async () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const previousFetch = globalThis.fetch;
    const runtimeWindow = new EventTarget();
    try {
      globalThis.fetch = Object.assign(async () => new Response(null, { status: 404 }), { preconnect: async () => {} });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: runtimeWindow });

      switchRuntimeEndpoint({ apiBaseUrl: 'http://host-a.test:3000', runtimeKey: 'host:a' });

      const started: string[] = [];
      const aborted: string[] = [];
      const threeStarted = deferred();
      const downloadFile = async (
        filePath: string,
        _options?: FileReadOptions,
        transfer?: FileDownloadTransfer,
      ): Promise<FileDownloadResult> => {
        await transfer?.beforeTransfer?.();
        started.push(filePath);
        if (started.length === MAX_CONCURRENT_FILE_DOWNLOADS) threeStarted.resolve();
        await new Promise<void>((resolve) => {
          transfer?.signal?.addEventListener('abort', () => {
            aborted.push(filePath);
            resolve();
          }, { once: true });
        });
        return { status: 'canceled' };
      };

      const runs = Array.from({ length: MAX_CONCURRENT_FILE_DOWNLOADS + 1 }, (_, index) =>
        startFileDownload(downloadFile, `/remote/f-${index + 1}.bin`, undefined, translate),
      );
      await threeStarted.promise;
      await Promise.resolve();

      // Also create a retryable error toast on Host A.
      let retryAttempts = 0;
      const failingDownload = async (): Promise<FileDownloadResult> => {
        retryAttempts += 1;
        throw new FilesystemError('Download interrupted', { reason: 'interrupted', receivedBytes: 1024, totalBytes: 4096 });
      };
      await startFileDownload(failingDownload, '/remote/retry-me.bin', undefined, translate);
      const retryToast = errorCalls[errorCalls.length - 1];
      expect(retryToast?.data?.action).toBeDefined();

      // Switch to Host B: active + queued transfers abort, and Host A's Retry toast is dismissed.
      switchRuntimeEndpoint({ apiBaseUrl: 'http://host-b.test:3000', runtimeKey: 'host:b' });
      await Promise.all(runs);

      expect(started).toEqual(['/remote/f-1.bin', '/remote/f-2.bin', '/remote/f-3.bin']);
      expect(aborted.length).toBe(3);
      expect(dismissCalls).toContain(retryToast?.data?.id);

      // Invoking the stale Retry callback after the host switch must not start a download on Host B.
      clickToastAction(retryToast?.data?.action);
      await Promise.resolve();
      expect(retryAttempts).toBe(1);
    } finally {
      globalThis.fetch = previousFetch;
      if (previousWindow) {
        Object.defineProperty(globalThis, 'window', previousWindow);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
    }
  });
});
