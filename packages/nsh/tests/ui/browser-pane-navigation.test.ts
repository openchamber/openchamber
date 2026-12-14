import { describe, expect, test } from "nsh/test";

import { nextBrowserNavigation } from "../../src/ui/browser-pane";
import type { BrowserNavigation } from "../../src/ui/browser-pane";

const IDLE: BrowserNavigation = { url: "", canGoBack: false, canGoForward: false, loading: false };
const event = (url: string, loading = false) => ({ url, title: "", loading, canGoBack: false, canGoForward: false });

describe("the browser pane's navigation state, as React's useWebviewNavigation keeps it", () => {
  test("a blank tab whose web view reports about:blank keeps no page address, so the empty state stays", () => {
    expect(nextBrowserNavigation(IDLE, event("about:blank", true)).url).toBe("");
    expect(nextBrowserNavigation(IDLE, event("about:blank")).url).toBe("");
  });

  test("about:blank after a real page keeps that page's address", () => {
    const shown = nextBrowserNavigation(IDLE, event("https://example.invalid/docs"));
    expect(nextBrowserNavigation(shown, event("about:blank")).url).toBe("https://example.invalid/docs");
  });

  test("a real page's address and loading state come through", () => {
    expect(nextBrowserNavigation(IDLE, event("https://example.invalid/docs", true))).toEqual({
      url: "https://example.invalid/docs",
      canGoBack: false,
      canGoForward: false,
      loading: true,
    });
  });
});
