// why: a 401 on a classifiable path starts a probe through runtimeFetch, and installAuthSessionFocusWatch needs document; the cases cover only the paths that return before both.
import { describe, expect, test } from "bun:test";
import * as m from "@/lib/runtime-auth-expiry";

const state = () => m.useAuthSessionStore.getState().state;

const signal = (aborted) => {
  const listeners = [];
  return {
    aborted,
    listeners,
    addEventListener: (type, fn) => listeners.push([type, fn]),
    removeEventListener: (type, fn) => {
      const index = listeners.findIndex(([t, f]) => t === type && f === fn);
      if (index >= 0) listeners.splice(index, 1);
    },
    abort() {
      this.aborted = true;
      for (const [, fn] of listeners.slice()) fn();
    },
  };
};

describe("lib/runtime-auth-expiry", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("state transitions", () => {
    const seen = [state()];
    const store = m.useAuthSessionStore.getState();
    store.markExpired();
    seen.push(state());
    const expired = m.useAuthSessionStore.getState();
    store.markExpired();
    seen.push(m.useAuthSessionStore.getState() === expired);
    store.markReauthenticating();
    seen.push(state());
    store.markAuthenticated();
    seen.push(state());
    expect(seen);
  });
  test("waitForAuthSession resolves at once when ok or aborted", async () => {
    expect(await m.waitForAuthSession(signal(false)).then(() => "resolved"));
    m.useAuthSessionStore.getState().markExpired();
    expect(await m.waitForAuthSession(signal(true)).then(() => "resolved"));
    m.useAuthSessionStore.getState().markAuthenticated();
  });
  test("waitForAuthSession waits for ok and detaches", async () => {
    m.useAuthSessionStore.getState().markExpired();
    const s = signal(false);
    const order = [];
    const done = m.waitForAuthSession(s).then(() => order.push("resolved"));
    order.push(["listeners", s.listeners.length]);
    m.useAuthSessionStore.getState().markReauthenticating();
    await Promise.resolve();
    order.push(["after reauth", state()]);
    m.useAuthSessionStore.getState().markAuthenticated();
    await done;
    order.push(["listeners", s.listeners.length]);
    expect(order);
  });
  test("waitForAuthSession resolves on abort", async () => {
    m.useAuthSessionStore.getState().markExpired();
    const s = signal(false);
    const done = m.waitForAuthSession(s).then(() => "resolved");
    s.abort();
    expect([await done, s.listeners.length, state()]);
    m.useAuthSessionStore.getState().markAuthenticated();
  });
  test("observeRuntimeAuthResponse ignores what it cannot classify", () => {
    m.observeRuntimeAuthResponse("/api/session", 200);
    m.observeRuntimeAuthResponse("/api/session", 500);
    m.observeRuntimeAuthResponse("/auth/session", 401);
    m.observeRuntimeAuthResponse("/api/client-auth/token", 401);
    m.observeRuntimeAuthResponse("/static/app.js", 401);
    m.observeRuntimeAuthResponse("not a url", 401);
    m.observeRuntimeAuthResponse("https://host.example/assets/x", 401);
    expect(state());
    m.useAuthSessionStore.getState().markExpired();
    m.observeRuntimeAuthResponse("/api/session", 401);
    expect(state());
    m.useAuthSessionStore.getState().markAuthenticated();
  });
});
