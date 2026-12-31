import type {
  FileDownloadProgress,
  FileDownloadResult,
  FileDownloadTransfer,
  FileReadOptions,
  FilesAPI,
} from '@openchamber/ui/lib/api/types';
import {
  FilesystemError,
  type FilesystemErrorReason,
} from '@openchamber/ui/lib/api/files-errors';
import {
  getDesktopFileDownloadBridge,
  type DesktopFileDownloadErrorCode,
} from '@openchamber/ui/lib/desktopFileDownload';
import { locationOf } from '@openchamber/ui/lib/locations/location';
import { isRelayModeActive } from '@openchamber/ui/lib/relay/runtime-tunnel';
import {
  getRuntimeBearerTokenSync,
  getRuntimeExtraHeadersSync,
  refreshRuntimeUrlAuthToken,
} from '@openchamber/ui/lib/runtime-auth';
import { runtimeFetch } from '@openchamber/ui/lib/runtime-fetch';
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from '@openchamber/ui/lib/runtime-switch';
import type { RuntimeUrlResolver } from '@openchamber/ui/lib/runtime-url';

const DOWNLOAD_WRITE_CHUNK_BYTES = 512 * 1024;
const MAX_WRITE_BATCH_BYTES = 2 * 1024 * 1024;
const NGROK_HOST_PATTERN = /(^|\.)ngrok(?:-free)?\.(?:app|dev|io)$/i;

type SaveFilePickerWritable = {
  write: (data: Uint8Array) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
};

type SaveFilePickerHandle = {
  createWritable: () => Promise<SaveFilePickerWritable>;
};

type WindowWithDownloadCapabilities = Window & {
  showSaveFilePicker?: (options?: { suggestedName?: string }) => Promise<SaveFilePickerHandle>;
};

const readDownloadWindow = (): WindowWithDownloadCapabilities | undefined => (
  // SAFETY: Global window may carry browser File System Access globals when present.
  globalThis.window as WindowWithDownloadCapabilities | undefined
);

const createAbortError = (): DOMException => new DOMException('Download canceled', 'AbortError');

const isAbortError = <ErrorValue,>(error: ErrorValue): boolean => (
  (error instanceof DOMException || error instanceof Error) && error.name === 'AbortError'
);

const toDiskFilesystemError = (result: { code: DesktopFileDownloadErrorCode; message: string }): FilesystemError => {
  const reason: FilesystemErrorReason = result.code === 'no-space'
    ? 'no-space'
    : result.code === 'permission'
      ? 'os-permission'
      : 'unknown';
  return new FilesystemError(result.message, { reason });
};

const parseUnencodedContentLength = (response: Response): number | null => {
  const encoding = response.headers.get('content-encoding')?.trim().toLowerCase();
  if (encoding && encoding !== 'identity') return null;
  const raw = response.headers.get('content-length');
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const isNgrokRuntimeUrl = (rawUrl: string): boolean => {
  if (!rawUrl) return false;
  try {
    return NGROK_HOST_PATTERN.test(new URL(rawUrl).hostname);
  } catch {
    return false;
  }
};

const isCrossOriginUrl = (rawUrl: string): boolean => {
  const win = readDownloadWindow();
  if (!rawUrl || !win?.location?.origin) return false;
  try {
    return new URL(rawUrl, win.location.href).origin !== win.location.origin;
  } catch {
    return false;
  }
};

const mergeChunks = (chunks: Uint8Array[], totalLength: number): Uint8Array<ArrayBuffer> => {
  if (chunks.length === 1) {
    const first = chunks[0]!;
    const buffer = first.buffer;
    if (buffer instanceof ArrayBuffer) {
      return new Uint8Array(buffer, first.byteOffset, first.byteLength);
    }
  }
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
};

const writeBoundedBatches = async (
  data: Uint8Array<ArrayBuffer>,
  writeBatch: (chunk: Uint8Array<ArrayBuffer>) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> => {
  if (data.byteLength <= MAX_WRITE_BATCH_BYTES) {
    await writeBatch(data);
    return;
  }
  for (let offset = 0; offset < data.byteLength; offset += MAX_WRITE_BATCH_BYTES) {
    if (signal?.aborted) throw createAbortError();
    const end = Math.min(offset + MAX_WRITE_BATCH_BYTES, data.byteLength);
    await writeBatch(data.subarray(offset, end));
  }
};

const streamResponseChunks = async (
  response: Response,
  options: {
    signal?: AbortSignal;
    expectedTotalBytes: number | null;
    getDisplayTotalBytes: () => number | null;
    onProgress?: (progress: FileDownloadProgress) => void;
    writeBatch: (chunk: Uint8Array<ArrayBuffer>) => Promise<void>;
    batchBytes?: number;
  },
): Promise<number> => {
  const { signal, expectedTotalBytes, getDisplayTotalBytes, onProgress, writeBatch, batchBytes = DOWNLOAD_WRITE_CHUNK_BYTES } = options;
  if (signal?.aborted) throw createAbortError();

  const reportTotalBytes = (receivedBytes: number): number | null => {
    const candidate = getDisplayTotalBytes();
    if (candidate !== null && receivedBytes > candidate) return null;
    return candidate;
  };

  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (signal?.aborted) throw createAbortError();
    if (buffer.byteLength > 0) {
      await writeBoundedBatches(buffer, writeBatch, signal);
    }
    if (expectedTotalBytes !== null && buffer.byteLength < expectedTotalBytes) {
      throw new FilesystemError('Download interrupted', {
        reason: 'interrupted',
        receivedBytes: buffer.byteLength,
        totalBytes: expectedTotalBytes,
      });
    }
    onProgress?.({ receivedBytes: buffer.byteLength, totalBytes: reportTotalBytes(buffer.byteLength) });
    return buffer.byteLength;
  }

  const reader = response.body.getReader();
  const pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let receivedBytes = 0;

  const flushPending = async () => {
    if (pendingBytes === 0) return;
    const batch = mergeChunks(pending, pendingBytes);
    pending.length = 0;
    pendingBytes = 0;
    await writeBoundedBatches(batch, writeBatch, signal);
  };

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    while (true) {
      if (signal?.aborted) throw createAbortError();
      const { done, value } = await reader.read();
      if (signal?.aborted) throw createAbortError();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      receivedBytes += value.byteLength;
      pending.push(value);
      pendingBytes += value.byteLength;
      onProgress?.({ receivedBytes, totalBytes: reportTotalBytes(receivedBytes) });

      if (pendingBytes >= batchBytes) {
        await flushPending();
        if (signal?.aborted) throw createAbortError();
      }
    }

    await flushPending();
    if (signal?.aborted) throw createAbortError();

    if (expectedTotalBytes !== null && receivedBytes < expectedTotalBytes) {
      throw new FilesystemError('Download interrupted', {
        reason: 'interrupted',
        receivedBytes,
        totalBytes: expectedTotalBytes,
      });
    }

    onProgress?.({ receivedBytes, totalBytes: reportTotalBytes(receivedBytes) });
    return receivedBytes;
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) {
      throw createAbortError();
    }
    if (error instanceof FilesystemError) {
      throw error;
    }
    throw new FilesystemError(
      error instanceof Error && error.message ? error.message : 'Download interrupted',
      {
        reason: 'interrupted',
        receivedBytes,
        totalBytes: reportTotalBytes(receivedBytes),
      },
    );
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
};

const triggerAnchorDownload = (href: string, filename: string): void => {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
};

interface DownloadFileDeps {
  resolveDirectory: (override?: string, path?: string) => string | undefined;
  directoryHeaders: (override?: string, path?: string) => Record<string, string> | undefined;
  statFile: NonNullable<FilesAPI['statFile']>;
  resolver: () => RuntimeUrlResolver;
}

export const downloadRuntimeFile = async (
  target: string,
  options: FileReadOptions | undefined,
  transfer: FileDownloadTransfer | undefined,
  deps: DownloadFileDeps,
): Promise<FileDownloadResult> => {
  const isCurrentRuntime = captureRuntimeInstance();
  const resolvedDirectory = deps.resolveDirectory(options?.directory, target);
  const resolvedHeaders = deps.directoryHeaders(resolvedDirectory, target);
  const statOptions: FileReadOptions | undefined = resolvedDirectory
    ? { ...options, directory: resolvedDirectory }
    : options;
  const filename = target.split('/').pop() || 'file';
  const params = new URLSearchParams({ path: target, download: 'true' });
  if (options?.allowOutsideWorkspace) {
    params.set('allowOutsideWorkspace', 'true');
  }
  if (options?.outsideFileGrant) {
    params.set('outsideFileGrant', options.outsideFileGrant);
  }

  const fetchRawStream = async () => {
    if (!isCurrentRuntime()) {
      throw createAbortError();
    }
    const response = await runtimeFetch('/api/fs/raw', {
      query: params,
      headers: resolvedHeaders,
      signal: transfer?.signal,
    });
    if (!response.ok) {
      throw new FilesystemError(`Download failed (${response.status})`, { status: response.status });
    }
    const expectedTotalBytes = parseUnencodedContentLength(response);
    let displayTotalBytes = expectedTotalBytes;
    if (displayTotalBytes === null && transfer?.onProgress) {
      void deps.statFile(target, statOptions).then((stat) => {
        if (stat.size > 0 && displayTotalBytes === null) {
          displayTotalBytes = stat.size;
        }
      }).catch(() => {});
    }
    return {
      response,
      expectedTotalBytes,
      getDisplayTotalBytes: () => displayTotalBytes,
    };
  };

  const desktopSink = getDesktopFileDownloadBridge();
  if (desktopSink) {
    const opened = await desktopSink.open(filename);
    if (opened.status === 'canceled') return { status: 'canceled' };
    if (opened.status === 'error') throw toDiskFilesystemError(opened);

    let finishing = false;
    try {
      if (!isCurrentRuntime()) return { status: 'canceled' };
      await transfer?.beforeTransfer?.();
      if (transfer?.signal?.aborted || !isCurrentRuntime()) return { status: 'canceled' };
      const { response, expectedTotalBytes, getDisplayTotalBytes } = await fetchRawStream();
      const receivedBytes = await streamResponseChunks(response, {
        signal: transfer?.signal,
        expectedTotalBytes,
        getDisplayTotalBytes,
        onProgress: transfer?.onProgress,
        writeBatch: async (batch) => {
          const written = await desktopSink.write(opened.id, batch);
          if (written.status === 'error') throw toDiskFilesystemError(written);
        },
      });
      if (transfer?.signal?.aborted || !isCurrentRuntime()) return { status: 'canceled' };
      finishing = true;
      transfer?.onCommitStart?.();
      const finished = await desktopSink.finish(opened.id);
      if (finished.status === 'canceled') return { status: 'canceled' };
      if (finished.status === 'error') throw toDiskFilesystemError(finished);
      return { status: 'saved', path: finished.savePath, bytes: receivedBytes };
    } catch (error) {
      if (!finishing && (transfer?.signal?.aborted || isAbortError(error) || !isCurrentRuntime())) {
        return { status: 'canceled' };
      }
      throw error;
    } finally {
      if (!finishing) {
        await desktopSink.abort(opened.id).catch(() => {});
      }
    }
  }

  const runtimeWindow = readDownloadWindow();
  const activeResolver = deps.resolver();
  const apiBaseUrl = getRuntimeApiBaseUrl();
  const resolvedBase = activeResolver.api('/api/fs/raw');
  const crossOrigin = isCrossOriginUrl(resolvedBase);
  const crossOriginUpstream = crossOrigin && locationOf(resolvedDirectory ?? target).kind !== 'local';
  const hasDocument = Boolean(globalThis.document);
  const canDelegateToBrowser = hasDocument
    && !isRelayModeActive()
    && Object.keys(getRuntimeExtraHeadersSync()).length === 0
    && !isNgrokRuntimeUrl(apiBaseUrl || resolvedBase)
    && !crossOriginUpstream;

  if (canDelegateToBrowser) {
    const stat = await deps.statFile(target, statOptions);
    if (!stat.isFile) {
      throw new FilesystemError('Specified path is not a file', { status: 400 });
    }
    if (transfer?.signal?.aborted || !isCurrentRuntime()) return { status: 'canceled' };
    const downloadParams = new URLSearchParams(params);
    if (resolvedDirectory) {
      downloadParams.set('directory', resolvedDirectory);
    }
    if (getRuntimeBearerTokenSync() || crossOrigin) {
      await refreshRuntimeUrlAuthToken(apiBaseUrl || undefined, { signal: transfer?.signal });
    }
    if (transfer?.signal?.aborted || !isCurrentRuntime()) return { status: 'canceled' };
    const downloadUrl = activeResolver.authenticatedAsset('/api/fs/raw', downloadParams);
    triggerAnchorDownload(downloadUrl, filename);
    return { status: 'delegated' };
  }

  const savePicker = runtimeWindow?.showSaveFilePicker;
  if (savePicker) {
    let handle: SaveFilePickerHandle;
    try {
      handle = await savePicker.call(runtimeWindow, { suggestedName: filename });
    } catch (error) {
      if (isAbortError(error)) return { status: 'canceled' };
      throw error;
    }
    if (transfer?.signal?.aborted || !isCurrentRuntime()) return { status: 'canceled' };
    const writable = await handle.createWritable();
    let closing = false;
    let closed = false;
    try {
      await transfer?.beforeTransfer?.();
      if (transfer?.signal?.aborted || !isCurrentRuntime()) return { status: 'canceled' };
      const { response, expectedTotalBytes, getDisplayTotalBytes } = await fetchRawStream();
      const receivedBytes = await streamResponseChunks(response, {
        signal: transfer?.signal,
        expectedTotalBytes,
        getDisplayTotalBytes,
        onProgress: transfer?.onProgress,
        writeBatch: async (batch) => {
          await writable.write(batch);
        },
      });
      if (transfer?.signal?.aborted || !isCurrentRuntime()) return { status: 'canceled' };
      closing = true;
      transfer?.onCommitStart?.();
      await writable.close();
      closed = true;
      return { status: 'saved', bytes: receivedBytes };
    } catch (error) {
      if (!closing && (transfer?.signal?.aborted || isAbortError(error) || !isCurrentRuntime())) {
        return { status: 'canceled' };
      }
      throw error;
    } finally {
      if (!closed) {
        await writable.abort().catch(() => {});
      }
    }
  }

  try {
    if (!isCurrentRuntime()) return { status: 'canceled' };
    await transfer?.beforeTransfer?.();
    if (transfer?.signal?.aborted || !isCurrentRuntime()) return { status: 'canceled' };
    const { response, expectedTotalBytes, getDisplayTotalBytes } = await fetchRawStream();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    const receivedBytes = await streamResponseChunks(response, {
      signal: transfer?.signal,
      expectedTotalBytes,
      getDisplayTotalBytes,
      onProgress: transfer?.onProgress,
      writeBatch: async (batch) => {
        chunks.push(batch);
      },
    });
    const blob = new Blob(chunks, { type: response.headers.get('content-type') || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    triggerAnchorDownload(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
    return { status: 'saved', bytes: receivedBytes };
  } catch (error) {
    if (transfer?.signal?.aborted || isAbortError(error) || !isCurrentRuntime()) return { status: 'canceled' };
    throw error;
  }
};
