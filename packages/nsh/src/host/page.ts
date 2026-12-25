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

type FocusedPage = { readonly document?: { hasFocus(): boolean } };

export function pageHasFocus(): boolean | undefined {
  // SAFETY: NSH declares no DOM; on the web the app's frame has the page's window as its parent, and the page's document is a real one.
  const page = window.parent as FocusedPage | undefined;
  return page?.document?.hasFocus();
}

export function appPage(): Pick<typeof globalThis, "location" | "navigator" | "Notification"> {
  return platform.os === "web" ? window.parent ?? globalThis : globalThis;
}
