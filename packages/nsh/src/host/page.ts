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

export function appPage(): Pick<typeof globalThis, "location" | "navigator" | "Notification"> {
  return platform.os === "web" ? window.parent ?? globalThis : globalThis;
}
