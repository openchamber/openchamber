import { useLayoutEffect, useRef, useState } from "react";

import { PhoneDeviceRequests } from "@/components/sections/account/storage/PhoneDeviceRequests";
import { phoneKeysRuntime } from "@/lib/account/phoneKeys";
import { I18nProvider, formatMessage, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";

import { phoneDeviceRequestsChoices, phoneDeviceRequestsLocale, phoneDeviceRequestsStates } from "../../../src/ui/phone-device-requests.states";

const states = phoneDeviceRequestsStates.flat();
const pending = new Promise<never>(() => undefined);

const controls = new Map([
  [dict["settings.account.storage.requests.approve"], "approve"],
  [dict["settings.account.storage.requests.scan"], "scan"],
  [dict["settings.account.storage.requests.match"], "match"],
  [dict["settings.account.storage.requests.deny"], "deny"],
  [dict["settings.account.storage.requests.matchNone"], "match-none"],
  ...phoneDeviceRequestsChoices.map((choice) => [
    `${choice.slice(0, 3)} ${choice.slice(3)}`, `choice-${choice}`,
  ] as const),
]);

function tag(root: HTMLElement) {
  const frames: { state: (typeof states)[number]; frame: HTMLElement; stack: Element | null }[] = [];
  for (const state of states) {
    const frame = root.querySelector<HTMLElement>(`[data-request-frame="${state.id}"]`);
    if (!frame) return;
    const stack = frame.firstElementChild;
    frames.push({ state, frame, stack });
    if (state.busy) {
      const trigger = Array.from(stack?.querySelectorAll("button") ?? [])
        .find((button) => button.textContent === dict["settings.account.storage.requests.match"]);
      if (trigger && !frame.hasAttribute("data-fixture-busy")) {
        frame.setAttribute("data-fixture-busy", "");
        queueMicrotask(() => trigger.click());
      }
    }
  }
  if (!root.hasAttribute("data-requests-ready")) {
    if (frames.some(({ state, stack }) => (stack?.children.length ?? 0) !== (state.shown.length ? state.shown.length + 1 : 0))) return;
    if (frames.some(({ state, stack }) => state.busy && !stack?.querySelector("button:last-child:disabled"))) return;
    root.setAttribute("data-requests-ready", "");
  }
  for (const { state, frame, stack } of frames) {
    frame.setAttribute("data-testid", `${state.id}-frame`);
    if (!stack) continue;
    stack.setAttribute("data-testid", state.id);
    for (const request of state.keys?.flatMap((account) => account.pendingEnrolments) ?? []) {
      const name = request.deviceName ?? dict["settings.account.storage.requests.unnamed"];
      const title = formatMessage(dict, "settings.account.storage.requests.ask", { device: name });
      const row = Array.from(stack.children).find((child) => child.firstElementChild?.textContent === title);
      if (!row) continue;
      const id = `${state.id}-${request.id}`;
      row.setAttribute("data-testid", id);
      row.querySelector("input")?.setAttribute("data-testid", `${id}-code`);
      for (const button of row.querySelectorAll("button")) {
        const part = controls.get(button.textContent ?? "");
        if (part) button.setAttribute("data-testid", `${id}-${part}`);
      }
      const waiting = row.querySelector(":scope > p:nth-child(2)");
      const waitingText = formatMessage(dict, "settings.account.storage.requests.matchWaiting", { device: name });
      if (waiting?.textContent?.startsWith(waitingText)) waiting.setAttribute("data-testid", `${id}-waiting`);
      const error = row.querySelector("form > p");
      if (error?.textContent) error.setAttribute("data-testid", `${id}-error`);
    }
  }
}

function installPhoneHost() {
  const nextRead = states.map((state) => state.keys ?? []);
  const byAccount = new Map(states.flatMap((state) => (state.keys ?? []).map((account) => [account.accountId, state.keys ?? []] as const)));
  const failures = states.map((state) => state.failed === true);
  const setupKey = "openchamber.accountApiUrl";
  const previousApi = localStorage.getItem(setupKey);
  const browser: Window & { Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: { BarcodeScanner?: { scan: () => Promise<{ barcodes: { rawValue: string }[] }> } };
  } } = window;
  const previousCapacitor = browser.Capacitor;
  localStorage.setItem(setupKey, "off");
  browser.Capacitor = {
    ...previousCapacitor,
    isNativePlatform: () => true,
    Plugins: { ...previousCapacitor?.Plugins, BarcodeScanner: { scan: async () => ({ barcodes: [] }) } },
  };
  const runtime = phoneKeysRuntime();
  const original = { ...runtime };
  const remove = (accountId: string, id: string) => {
    const accounts = (byAccount.get(accountId) ?? []).map((account) => ({
      ...account, pendingEnrolments: account.pendingEnrolments.filter((request) => request.id !== id),
    }));
    byAccount.set(accountId, accounts);
    nextRead.push(accounts);
  };

  Object.assign(runtime, {
    accountsChanged: () => undefined,
    refresh: () => pending,
    status: () => {
      const accounts = nextRead.shift() ?? [];
      if (failures.shift()) throw new Error("Fixture storage is unavailable");
      return accounts.map((account) => ({ ...account, safetyCode: null, safetyRoot: null }));
    },
    approveEnrolment: async (accountId: string) => {
      nextRead.push(byAccount.get(accountId) ?? []);
      return { approved: false, attemptsLeft: true };
    },
    denyEnrolment: async (accountId: string, id: string) => {
      remove(accountId, id);
    },
    startMatch: async (accountId: string, id: string) => {
      if (accountId === "busy") return pending;
      const accounts = (byAccount.get(accountId) ?? []).map((account) => ({
        ...account, pendingEnrolments: account.pendingEnrolments.map((request) => request.id === id
          ? { ...request, match: { state: "waiting" } as const }
          : request),
      }));
      byAccount.set(accountId, accounts);
      nextRead.push(accounts);
    },
    confirmMatch: async (accountId: string, id: string) => {
      remove(accountId, id);
      return { approved: true };
    },
  } satisfies Partial<typeof runtime>);

  return () => {
    Object.assign(runtime, original);
    browser.Capacitor = previousCapacitor;
    if (previousApi === null) localStorage.removeItem(setupKey);
    else localStorage.setItem(setupKey, previousApi);
  };
}

export function PhoneDeviceRequestsFixture() {
  const [ready, setReady] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const restore = installPhoneHost();
    const previous = useI18nStore.getState();
    useI18nStore.setState({ locale: phoneDeviceRequestsLocale, dictionary: dict });
    setReady(true);
    return () => {
      restore();
      useI18nStore.setState({ locale: previous.locale, dictionary: previous.dictionary });
    };
  }, []);
  useLayoutEffect(() => {
    const root = frame.current;
    if (!root) return;
    const observer = new MutationObserver(() => tag(root));
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    tag(root);
    return () => observer.disconnect();
  }, []);

  return (
    <I18nProvider>
      <div ref={frame} dir="ltr" className="flex items-start gap-3 bg-background p-4 text-foreground">
        {ready && phoneDeviceRequestsStates.map((column) => (
          <div key={column[0].id} className="flex flex-col items-start gap-3">
            {column.map(({ id, width, direction }) => (
              <div key={id} dir={direction} data-request-frame={id} style={{ width }}>
                <PhoneDeviceRequests />
              </div>
            ))}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
