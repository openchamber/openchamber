import { platform } from "nsh";

type PushSubscriptionRecord = {
  readonly endpoint: string;
  unsubscribe(): Promise<boolean>;
  toJSON(): { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
};

type ServiceWorkerState = {
  readonly state: string;
  addEventListener(type: "statechange", listener: () => void): void;
  removeEventListener(type: "statechange", listener: () => void): void;
};

export type PageWorkerRegistration = {
  readonly active: ServiceWorkerState | null;
  readonly installing: ServiceWorkerState | null;
  readonly waiting: ServiceWorkerState | null;
  readonly pushManager?: {
    getSubscription(): Promise<PushSubscriptionRecord | null>;
    subscribe(options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }): Promise<PushSubscriptionRecord>;
  };
  update(): Promise<void>;
};

export type PageServiceWorkers = {
  getRegistration(): Promise<PageWorkerRegistration | undefined>;
  register(url: string, options?: { scope?: string; type?: "classic"; updateViaCache?: "none" }): Promise<PageWorkerRegistration>;
};

type PageNotification = {
  readonly permission: "default" | "granted" | "denied";
  requestPermission(): Promise<"default" | "granted" | "denied">;
};

declare global {
  var Notification: PageNotification | undefined;
}

type PageDocument = {
  hasFocus(): boolean;
  querySelector(selector: string): { setAttribute(name: string, value: string): void } | null;
};
type DocumentPage = Partial<Pick<typeof globalThis, "addEventListener" | "removeEventListener">> & { readonly document?: PageDocument };

function pageDocument(): PageDocument | undefined {
  // SAFETY: NSH declares no DOM; on the web the app's frame has the page's window as its parent, and the page's document is a real one.
  const page = window.parent as DocumentPage | undefined;
  return page?.document;
}

export function pageHasFocus(): boolean | undefined {
  return pageDocument()?.hasFocus();
}

export function onPageInput(listener: () => void): () => void {
  if (!globalThis.frameElement) return () => undefined;
  // SAFETY: the app's frame has the page's window as its parent, on the same origin.
  const page = window.parent as DocumentPage | undefined;
  const types = ["pointerdown", "keydown"] as const;
  for (const type of types) page?.addEventListener?.(type, listener, true);
  return () => {
    for (const type of types) page?.removeEventListener?.(type, listener, true);
  };
}

export function readInstallManifestAgain(changed: { appName?: string; orientation?: string }): void {
  pageDocument()?.querySelector('link[rel="manifest"]')?.setAttribute("href", `manifest.webmanifest?${new URLSearchParams(changed)}`);
}

export function appPage(): Pick<typeof globalThis, "location" | "navigator" | "Notification" | "matchMedia"> {
  return platform.os === "web" ? window.parent ?? globalThis : globalThis;
}
