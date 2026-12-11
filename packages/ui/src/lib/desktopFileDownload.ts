export type DesktopFileDownloadErrorCode = 'no-space' | 'permission' | 'unknown';

type DesktopFileDownloadOpenResult =
  | { status: 'opened'; id: string; savePath: string }
  | { status: 'canceled' }
  | { status: 'error'; code: DesktopFileDownloadErrorCode; message: string };

type DesktopFileDownloadWriteResult =
  | { status: 'ok'; bytesWritten: number }
  | { status: 'error'; code: DesktopFileDownloadErrorCode; message: string };

type DesktopFileDownloadFinishResult =
  | { status: 'ok'; savePath: string; bytesWritten: number }
  | { status: 'canceled' }
  | { status: 'error'; code: DesktopFileDownloadErrorCode; message: string };

type DesktopFileDownloadBridge = {
  open: (suggestedName: string) => Promise<DesktopFileDownloadOpenResult>;
  write: (id: string, chunk: Uint8Array) => Promise<DesktopFileDownloadWriteResult>;
  finish: (id: string) => Promise<DesktopFileDownloadFinishResult>;
  abort: (id: string) => Promise<boolean>;
  reveal?: (filePath: string) => Promise<null>;
};

type WindowWithDesktopDownload = Window & {
  __OPENCHAMBER_DESKTOP__?: {
    fileDownload?: DesktopFileDownloadBridge;
  };
};

export const getDesktopFileDownloadBridge = (): DesktopFileDownloadBridge | null => {
  // SAFETY: Global window carries __OPENCHAMBER_DESKTOP__ when exposed by Electron preload.
  const host = globalThis.window as WindowWithDesktopDownload | undefined;
  const bridge = host?.__OPENCHAMBER_DESKTOP__?.fileDownload;
  if (!bridge || !bridge.open || !bridge.write || !bridge.finish || !bridge.abort) {
    return null;
  }
  return bridge;
};

export const revealDesktopDownloadedFile = async (filePath: string): Promise<boolean> => {
  const reveal = getDesktopFileDownloadBridge()?.reveal;
  const trimmed = filePath.trim();
  if (!reveal || !trimmed) return false;
  try {
    await reveal(trimmed);
    return true;
  } catch {
    return false;
  }
};
