import { describe, expect, test } from "bun:test";
import * as platform from "@/lib/platform";

// nsh test's headless runtime is iOS, where the window layer installs Capacitor. The
// desktop-browser case repeats tests/support/desktop-browser.ts by hand (Bun cannot load
// the host install): no Capacitor, the desktop surface. In Bun both steps change nothing.
const asDesktopBrowser = (run) => {
  const capacitor = Object.getOwnPropertyDescriptor(globalThis, "Capacitor");
  const surface = globalThis.window ? Object.getOwnPropertyDescriptor(globalThis.window, "__OPENCHAMBER_SURFACE__") : undefined;
  Reflect.deleteProperty(globalThis, "Capacitor");
  if (globalThis.window) Object.defineProperty(globalThis.window, "__OPENCHAMBER_SURFACE__", { value: "desktop", configurable: true, writable: true });
  try {
    return run();
  } finally {
    if (capacitor) Object.defineProperty(globalThis, "Capacitor", capacitor);
    if (globalThis.window) {
      if (surface) Object.defineProperty(globalThis.window, "__OPENCHAMBER_SURFACE__", surface);
      else Reflect.deleteProperty(globalThis.window, "__OPENCHAMBER_SURFACE__");
    }
  }
};

describe("lib/platform", () => {
  test("exports", () => {
    expect(Object.keys(platform).sort());
  });
  test("runtime predicates in a desktop browser host", () => {
    expect(asDesktopBrowser(() => [platform.isCapacitorApp(), platform.isIPadApp(), platform.canKeepScreenAwake()]));
  });
  test("the native-app predicate follows the host's Capacitor identity", () => {
    expect(platform.isCapacitorApp() === (globalThis.Capacitor?.isNativePlatform?.() === true));
  });
});
