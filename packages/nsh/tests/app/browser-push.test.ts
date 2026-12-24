import "../../src/host/install";
import { createWebAPIs } from "@web/api";
import { afterEach, expect, test } from "nsh/test";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";

import { applicationServerKey, browserPush } from "../../src/app/settings-pages/openchamber/browser-push";

type Permission = "default" | "granted" | "denied";

const calls: string[] = [];

function install(options: { permission?: Permission; key?: string | null; saved?: boolean; subscribed?: boolean } = {}) {
  let subscribed = options.subscribed ?? false;
  const subscription = {
    endpoint: "https://push.example.test/1",
    unsubscribe: async () => { subscribed = false; calls.push("unsubscribe"); return true; },
    toJSON: () => ({ endpoint: "https://push.example.test/1", keys: { p256dh: "p", auth: "a" } }),
  };
  const registration = {
    active: { state: "activated" },
    installing: null,
    waiting: null,
    update: async () => undefined,
    pushManager: {
      getSubscription: async () => (subscribed ? subscription : null),
      subscribe: async () => { subscribed = true; calls.push("subscribe"); return subscription; },
    },
  };
  let registered = subscribed;
  Object.assign(navigator, { serviceWorker: {
    getRegistration: async () => (registered ? registration : undefined),
    register: async (url: string) => { registered = true; calls.push(`register ${url}`); return registration; },
  } });
  Object.assign(globalThis, { PushManager: {}, Notification: { permission: options.permission ?? "granted", requestPermission: async () => "granted" } });
  const apis = createWebAPIs();
  const push: typeof apis.push = {
    ...apis.push,
    getVapidPublicKey: async () => (options.key === null ? null : { publicKey: options.key ?? "AQID" }),
    subscribe: async (payload: { endpoint: string }) => { calls.push(`save ${payload.endpoint}`); return options.saved === false ? null : { ok: true as const }; },
    unsubscribe: async (payload: { endpoint: string }) => { calls.push(`forget ${payload.endpoint}`); return { ok: true as const }; },
  };
  registerRuntimeAPIs({ ...apis, push });
}

afterEach(() => {
  calls.length = 0;
  registerRuntimeAPIs(null);
  Reflect.deleteProperty(navigator, "serviceWorker");
  for (const name of ["PushManager", "Notification"]) Reflect.deleteProperty(globalThis, name);
});

test("the server's key is read as base64url without padding", () => {
  expect([...applicationServerKey("-_8")]).toEqual([251, 255]);
});

test("turning on registers the worker, subscribes and tells the server", async () => {
  install();
  const push = browserPush();
  expect(await push.isSubscribed()).toBe(false);
  expect(await push.enable(async () => "granted")).toEqual({ status: "enabled" });
  expect(calls).toEqual(["register /sw.js", "subscribe", "save https://push.example.test/1"]);
  expect(await push.isSubscribed()).toBe(true);
});

test("a refused permission leaves no subscription", async () => {
  install({ permission: "default" });
  expect(await browserPush().enable(async () => "denied")).toEqual({ status: "permission-denied" });
  expect(calls).toEqual([]);
});

test("a missing server key and a refused save are told apart", async () => {
  install({ key: null });
  expect(await browserPush().enable(async () => "granted")).toEqual({ status: "key-failed" });
  install({ saved: false });
  expect(await browserPush().enable(async () => "granted")).toEqual({ status: "rejected" });
});

test("turning off removes the subscription here and on the server", async () => {
  install({ subscribed: true });
  expect(await browserPush().disable()).toEqual({ status: "disabled" });
  expect(calls).toEqual(["unsubscribe", "forget https://push.example.test/1"]);
  expect(await browserPush().disable()).toEqual({ status: "not-subscribed" });
});

test("without a service worker the page reports push as unsupported", () => {
  expect(browserPush().supported).toBe(false);
});
