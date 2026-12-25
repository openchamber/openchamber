import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { getClientPlatform } from "@/lib/platform";

import { heldAnswer } from "../../../host/held-answer";
import { appPage } from "../../../host/page";
import type { PageServiceWorkers, PageWorkerRegistration } from "../../../host/page";
import type { BrowserPush, NotificationPermissionState, PushEnableResult } from "../../../ui/notification-settings";

const heldSubscription = heldAnswer<boolean>();

const REGISTER_TIMEOUT_MS = 10_000;
const STEP_TIMEOUT_MS = 15_000;

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

export function applicationServerKey(base64Url: string): Uint8Array {
  const padded = base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4);
  return Uint8Array.from(atob(padded.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}

async function waitForActive(registration: PageWorkerRegistration): Promise<void> {
  const worker = registration.installing ?? registration.waiting;
  if (registration.active || !worker || worker.state === "activated") return;
  const activated = new Promise<void>((resolve) => {
    const onStateChange = () => {
      if (worker.state !== "activated") return;
      worker.removeEventListener("statechange", onStateChange);
      resolve();
    };
    worker.addEventListener("statechange", onStateChange);
    onStateChange();
  });
  await withTimeout(activated, STEP_TIMEOUT_MS, "Service worker activation timed out");
}

async function workerRegistration(workers: PageServiceWorkers): Promise<PageWorkerRegistration> {
  const existing = await workers.getRegistration();
  if (existing) return existing;
  const registered = await withTimeout(workers.register("/sw.js", { scope: "/" }), REGISTER_TIMEOUT_MS, "Service worker registration timed out");
  await registered.update().catch(() => undefined);
  await waitForActive(registered);
  return registered;
}

async function enable(workers: PageServiceWorkers, requestPermission: () => Promise<NotificationPermissionState>): Promise<PushEnableResult> {
  const push = getRegisteredRuntimeAPIs()?.push;
  if (!push) return { status: "api-unavailable" };
  try {
    const asked = appPage().Notification?.permission;
    const permission = asked === "default" ? await requestPermission() : asked;
    if (permission !== "granted") return { status: "permission-denied" };
    const key = await push.getVapidPublicKey();
    if (!key?.publicKey) return { status: "key-failed" };
    const registration = await workerRegistration(workers);
    await waitForActive(registration);
    const manager = registration.pushManager;
    if (!manager) throw new Error("PushManager unavailable (requires installed PWA + iOS 16.4+)");
    const subscription = await manager.getSubscription() ?? await withTimeout(
      manager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(key.publicKey) }),
      STEP_TIMEOUT_MS,
      "Push subscription timed out",
    );
    const { endpoint, keys } = subscription.toJSON();
    if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error("Push subscription missing keys");
    const saved = await withTimeout(
      push.subscribe({ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, origin: appPage().location.origin, platform: getClientPlatform() }),
      STEP_TIMEOUT_MS,
      "Push subscribe request timed out",
    );
    return saved?.ok ? { status: "enabled" } : { status: "rejected" };
  } catch (error) {
    return { status: "failed", description: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
  }
}

export function browserPush(): BrowserPush {
  const page = appPage();
  const workers = page.navigator.serviceWorker;
  if (!workers || !("PushManager" in page) || !page.Notification) {
    return {
      supported: false,
      isSubscribed: async () => false,
      enable: async () => ({ status: "unsupported" }),
      disable: async () => ({ status: "not-subscribed" }),
    };
  }
  const subscriptionOf = async (registration: PageWorkerRegistration | undefined) => await registration?.pushManager?.getSubscription() ?? null;
  return {
    supported: true,
    held: heldSubscription,
    isSubscribed: async () => Boolean(await subscriptionOf(await workers.getRegistration())),
    enable: (requestPermission) => enable(workers, requestPermission),
    async disable() {
      const push = getRegisteredRuntimeAPIs()?.push;
      if (!push) return { status: "api-unavailable" };
      const subscription = await subscriptionOf(await workerRegistration(workers));
      if (!subscription) return { status: "not-subscribed" };
      await subscription.unsubscribe();
      await push.unsubscribe({ endpoint: subscription.endpoint });
      return { status: "disabled" };
    },
  };
}
