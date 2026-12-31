import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { renderToStaticMarkup } from "react-dom/server";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { I18nProvider } from "@/lib/i18n";
import { GITHUB_SOURCE_CONTROL_IDENTITY } from "@/lib/source-control/identity";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import type { RuntimeAPIs, SourceControlAPI, SourceControlAuthStatus } from "@/lib/api/types";

import { GitHubComAccountSection } from "./GitHubComAccountSection";

// Static rendering reads the store's server snapshot, which is its initial
// state, so the fixture is written onto that object rather than through
// setState. The key carries the runtime key, so it is computed per write.
const serverAuthState = useSourceControlAuthStore.getInitialState();

const setAuthEntry = (entry: {
  status: SourceControlAuthStatus | null;
  isLoading: boolean;
  hasChecked: boolean;
}) => {
  serverAuthState.entries[getSourceControlAuthKey(GITHUB_SOURCE_CONTROL_IDENTITY)] = entry;
};

const resetAuthState = () => {
  for (const key of Object.keys(serverAuthState.entries)) delete serverAuthState.entries[key];
};

const renderSettings = () =>
  renderToStaticMarkup(
    <I18nProvider>
      <GitHubComAccountSection />
    </I18nProvider>,
  );

describe("GitHubComAccountSection", () => {
  beforeEach(resetAuthState);
  afterEach(resetAuthState);

  test("says it is checking during the initial auth status load", () => {
    setAuthEntry({ status: null, isLoading: true, hasChecked: false });

    expect(renderSettings()).toContain("Checking connection");
  });

  test("stays mounted while a checked status is refreshing, then shows reconnect state", () => {
    setAuthEntry({
      status: {
        ...GITHUB_SOURCE_CONTROL_IDENTITY,
        status: "connected",
        connected: true,
        user: { ...GITHUB_SOURCE_CONTROL_IDENTITY, id: "user-one", username: "octocat" },
        accounts: [{
          id: "account-one",
          credentialId: "account-one",
          credentialRevision: 1,
          providerUserId: "github.com#user-one",
          providerUserStatus: "available",
          user: { ...GITHUB_SOURCE_CONTROL_IDENTITY, id: "user-one", username: "octocat" },
          current: true,
          source: "oauth",
          status: "valid",
        }],
      },
      isLoading: true,
      hasChecked: true,
    });

    const refreshingMarkup = renderSettings();
    expect(refreshingMarkup).toContain("octocat");

    setAuthEntry({
      status: { ...GITHUB_SOURCE_CONTROL_IDENTITY, status: "disconnected", connected: false, accounts: [] },
      isLoading: false,
      hasChecked: true,
    });

    const disconnectedMarkup = renderSettings();
    expect(disconnectedMarkup).toContain("Not connected");
    expect(disconnectedMarkup).toContain("Connect GitHub");
  });
});

describe("reopening the github.com card", () => {
  const cliUser = { ...GITHUB_SOURCE_CONTROL_IDENTITY, id: "user-one", username: "octocat" };
  const connected: SourceControlAuthStatus = {
    ...GITHUB_SOURCE_CONTROL_IDENTITY,
    status: "connected",
    connected: true,
    user: cliUser,
    accounts: [{
      id: "cli-one",
      credentialId: "cli-one",
      credentialRevision: 1,
      providerUserId: "github.com#user-one",
      providerUserStatus: "available",
      user: cliUser,
      current: true,
      source: "cli",
      status: "valid",
    }],
  };
  const unavailable: SourceControlAuthStatus = {
    ...GITHUB_SOURCE_CONTROL_IDENTITY,
    status: "temporarily-unavailable",
    connected: false,
    message: "GitHub did not answer",
  };

  test("re-reads a temporary failure once per opening and a settled status never", async () => {
    const browser = new Window({ url: "http://localhost/" });
    const globals = {
      window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
      Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement,
      Event: browser.Event, CustomEvent: browser.CustomEvent, MutationObserver: browser.MutationObserver,
      getComputedStyle: browser.getComputedStyle.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
    };
    const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, globals);
    const { createRoot } = await import("react-dom/client");
    let answer: SourceControlAuthStatus = unavailable;
    let reads = 0;
    const sourceControl: Partial<SourceControlAPI> = { authStatus: async () => { reads += 1; return answer; } };
    // SAFETY: opening the card calls nothing but sourceControl.authStatus.
    const apis: Partial<RuntimeAPIs> = { sourceControl: sourceControl as SourceControlAPI };
    // SAFETY: the card takes only sourceControl from the registry.
    registerRuntimeAPIs(apis as RuntimeAPIs);
    const host = document.createElement("div");
    document.body.append(host);
    let close = async () => {};
    const open = async () => {
      const root = createRoot(host);
      close = async () => { close = async () => {}; await act(async () => root.unmount()); };
      await act(async () => root.render(<I18nProvider><GitHubComAccountSection /></I18nProvider>));
    };
    const buttons = () => [...host.querySelectorAll("button")].map((button) => button.textContent);

    try {
      // The first check fails while the card is open: one read, then the retry row waits for the user.
      await open();
      expect(reads).toBe(1);
      expect(buttons()).toContain("Retry");
      await close();

      await open();
      expect(reads).toBe(2);
      expect(buttons()).toContain("Retry");
      await close();

      answer = connected;
      await open();
      expect(reads).toBe(3);
      expect(host.textContent).toContain("octocat");
      expect(buttons()).not.toContain("Retry");
      expect(buttons()).not.toContain("Use");
      await close();

      await open();
      expect(reads).toBe(3);
      expect(host.textContent).toContain("octocat");
    } finally {
      await close();
      registerRuntimeAPIs(null);
      useSourceControlAuthStore.getState().resetForRuntimeSwitch();
      browser.close();
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });
});
