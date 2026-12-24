import { useLayoutEffect, useState } from "react";

import { AccountKeysPanel } from "@/components/sections/account/AccountKeysPanel";
import { I18nProvider } from "@/lib/i18n";
import { useOpenChamberAccountStore } from "@/stores/useOpenChamberAccountStore";

import { ACCOUNT_KEYS_FIXTURE_KIT, accountKeysPanelEmail, accountKeysPanelStates } from "../../../src/ui/account-keys-panel.states";
import { Tagger } from "./tag";

const KEYS_PATH = "/api/openchamber-account/keys";
const SYNC_PATH = "/api/openchamber-account/sync/status";

const allKeys = accountKeysPanelStates.flatMap((state) => (state.keys ? [state.keys] : []));
const selected = new URLSearchParams(location.search).get("case");

const seedAccounts = () => {
  useOpenChamberAccountStore.setState({
    status: {
      available: true,
      apiHost: "https://openchamber.example.com",
      production: true,
      accounts: accountKeysPanelStates.map((state) => ({
        id: state.accountId,
        email: accountKeysPanelEmail(state.accountId),
        firstName: null,
        lastName: null,
        hasAvatar: false,
        managedBy: null,
        siteUrl: "https://openchamber.example.com",
        signedInAt: 0,
        checkedAt: 0,
        owner: true,
      })),
      signIn: null,
      reachable: true,
      machine: null,
    },
    loadFailed: false,
  });
};

const tagControls = (root: HTMLElement) => {
  for (const { id } of accountKeysPanelStates) {
    const panel = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    panel?.setAttribute("data-testid", id);
    const setup = [...(panel?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === "Turn on sync");
    setup?.setAttribute("data-testid", `${id}-setup`);
  }
};

export function AccountKeysPanelFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = window.fetch;
    let keys = allKeys;
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
      if (path === KEYS_PATH || path === `${KEYS_PATH}/refresh`) {
        return Promise.resolve(selected === "load-failed" ? new Response(null, { status: 503 }) : Response.json({ accounts: keys }));
      }
      if (path === SYNC_PATH) return Promise.resolve(Response.json({ configured: true, policy: { accountSync: true, accountSyncSecrets: true }, kinds: {}, status: null }));
      const action = /^\/api\/openchamber-account\/accounts\/([^/]+)\/keys\/(setup|draft)$/.exec(path);
      if (!action) return original(request, init);
      const accountId = decodeURIComponent(action[1] ?? "");
      if (action[2] === "setup") {
        keys = keys.map((entry) => entry.accountId === accountId ? { ...entry, draft: "setup" } : entry);
        return Promise.resolve(Response.json({ kit: ACCOUNT_KEYS_FIXTURE_KIT }));
      }
      const draft = keys.find((entry) => entry.accountId === accountId)?.draft;
      return Promise.resolve(draft ? Response.json({ kind: draft, kit: ACCOUNT_KEYS_FIXTURE_KIT }) : new Response(null, { status: 404 }));
    };
    seedAccounts();
    setReady(true);
    return () => { window.fetch = original; };
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <style>{"#fixture [data-busy-dots] > .invisible { visibility: visible; opacity: 0; }"}</style>
      <Tagger apply={tagControls} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {accountKeysPanelStates.filter(({ id }) => !selected || selected === "load-failed" || selected === id).map(({ id, width, direction, accountId }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <AccountKeysPanel prompt={{ accountId, need: "setup", finish: () => undefined }} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
