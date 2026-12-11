import { describe, expect, test } from "bun:test";
import * as tabs from "@/lib/closeTabTarget";

if (globalThis.window === undefined) {
  const events = new EventTarget();
  globalThis.window = {
    addEventListener: (type, listener, options) => events.addEventListener(type, listener, options),
    removeEventListener: (type, listener, options) => events.removeEventListener(type, listener, options),
    dispatchEvent: (event) => events.dispatchEvent(event),
  };
}

const closeTab = () => { globalThis.window.dispatchEvent(new Event("openchamber:close-tab")); };

describe("lib/closeTabTarget", () => {
  test("exports", () => {
    expect(Object.keys(tabs).sort());
  });

  test("Cmd/Ctrl+W reaches the most recently registered target, then the one before it", () => {
    const closed = [];
    const releaseFirst = tabs.registerCloseTabTarget(() => closed.push("first"), { current: null });
    const releaseSecond = tabs.registerCloseTabTarget(() => closed.push("second"), { current: null });
    closeTab();
    releaseSecond();
    closeTab();
    releaseFirst();
    closeTab();
    expect(closed);
  });

  test("a higher priority wins over a later registration", () => {
    const closed = [];
    const releaseDialog = tabs.registerCloseTabTarget(() => closed.push("dialog"), { current: null }, 1);
    const releaseFile = tabs.registerCloseTabTarget(() => closed.push("file"), { current: null });
    const releaseBrowser = tabs.registerCloseTabTarget(() => closed.push("browser"), { current: null });
    closeTab();
    releaseDialog();
    closeTab();
    releaseBrowser();
    closeTab();
    releaseFile();
    expect(closed);
  });

  test("releasing twice removes only once", () => {
    const closed = [];
    const keep = tabs.registerCloseTabTarget(() => closed.push("kept"), { current: null });
    const release = tabs.registerCloseTabTarget(() => closed.push("released"), { current: null });
    release();
    release();
    closeTab();
    keep();
    closeTab();
    expect(closed);
  });
});
