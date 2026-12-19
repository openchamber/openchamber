import { DesktopNative } from "openchamber-native";
import type { FileDownloadResult, FileDownloadTransfer } from "@/lib/api/types";

import { subscribeRuntimeEndpointWillChange } from "../state/runtime-switch";

type FileDownloadSource = (signal: AbortSignal) => Promise<Response>;

export async function saveFileDownload(
  filename: string,
  read: FileDownloadSource,
  windowLifetime: AbortSignal,
  transfer?: FileDownloadTransfer,
): Promise<FileDownloadResult> {
  if (windowLifetime.aborted) throw new Error("The download window closed");

  const controller = new AbortController();
  const signal = transfer?.signal ? AbortSignal.any([controller.signal, transfer.signal]) : controller.signal;
  const stop = subscribeRuntimeEndpointWillChange(() => controller.abort(new Error("The download runtime changed")));
  const onClose = () => controller.abort(new Error("The download window closed"));
  windowLifetime.addEventListener("abort", onClose, { once: true });
  try {
    signal.throwIfAborted();
    const destination = await DesktopNative.beginDownload(filename);
    if (!destination) return { status: "canceled" };
    try {
      signal.throwIfAborted();
      await transfer?.beforeTransfer?.();
      signal.throwIfAborted();
      const response = await read(signal);
      if (response.status !== 200 || !response.body) {
        void response.body?.cancel().catch(() => undefined);
        throw new Error(`Download failed (${response.status})`);
      }
      const contentLength = response.headers.get("content-length");
      const totalBytes = contentLength === null ? null : Number(contentLength);
      const reader = response.body.getReader();
      const cancelRead = () => { void reader.cancel().catch(() => undefined); };
      signal.addEventListener("abort", cancelRead, { once: true });
      let length = 0;
      try {
        signal.throwIfAborted();
        for (;;) {
          const chunk = await reader.read();
          signal.throwIfAborted();
          if (chunk.done) break;
          await destination.append(chunk.value);
          length += chunk.value.byteLength;
          transfer?.onProgress?.({ receivedBytes: length, totalBytes });
        }
        if (totalBytes !== null && length !== totalBytes) throw new Error("Incomplete download");
      } finally {
        signal.removeEventListener("abort", cancelRead);
        cancelRead();
        reader.releaseLock();
      }
      await destination.sync();
      signal.throwIfAborted();
      transfer?.onCommitStart?.();
      destination.commit();
      return { status: "saved", bytes: length };
    } finally {
      destination.cancel();
    }
  } finally {
    stop();
    windowLifetime.removeEventListener("abort", onClose);
  }
}

export const saveHtmlDocument = (filename: string, html: string): Promise<void> => saveBytes(filename, new TextEncoder().encode(html));

export async function saveBytes(filename: string, bytes: Uint8Array): Promise<void> {
  const destination = await DesktopNative.beginDownload(filename);
  if (!destination) return;
  try {
    await destination.append(bytes);
    await destination.sync();
    destination.commit();
  } finally {
    destination.cancel();
  }
}
