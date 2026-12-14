export type DirectSocketOpenResult = {
  active?: boolean;
  socketId?: string;
  error?: string;
};

export type DirectDesktopBridge = {
  directAssetUrl?: (url: string) => string | null;
  directDocumentUrl?: (url: string) => string | null;
  directSocketOpen?: (url: string, protocols: string[]) => DirectSocketOpenResult | null;
  directSocketSend?: (socketId: string, data: string | ArrayBuffer | ArrayBufferView) => void;
  directSocketClose?: (socketId: string, code?: number, reason?: string) => void;
};

export const getDirectDesktopBridge = (): DirectDesktopBridge | undefined => {
  if (globalThis.window === undefined) return undefined;
  // SAFETY: The Electron preload installs this property on window before any renderer code runs, and every caller parses the values it reads.
  return (globalThis.window as typeof globalThis.window & { __OPENCHAMBER_DESKTOP__?: DirectDesktopBridge }).__OPENCHAMBER_DESKTOP__;
};
