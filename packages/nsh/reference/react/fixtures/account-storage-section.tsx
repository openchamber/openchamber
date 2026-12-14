import { useLayoutEffect, useState } from "react";

import { AccountStorageSection } from "@/components/sections/account/storage/AccountStorageSection";
import { problemText } from "@/components/sections/account/storage/keysProblem";
import { I18nProvider, useI18n } from "@/lib/i18n";
import type { AccountKeys, SyncStatus } from "@/lib/account/storage";

import { accountStorageSectionStates, fixtureKit, waitingSetupID } from "../../../src/ui/account-storage-section.states";
import { Tagger } from "./tag";

function StorageFrames() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = window.fetch;
    const activeStates = accountStorageSectionStates.filter((state) => state.accounts.length);
    const views = new Map(activeStates.map((state) => [state.id, { ...state }]));
    const offsets = new Map<string, number>();
    let changed: string | undefined;
    const reply = (
      value: SyncStatus | { accounts: AccountKeys[] } | { kit: string; kind?: AccountKeys["draft"] } | { code: string } | null,
      status = 200,
    ) => Promise.resolve(Response.json(value, { status }));
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const prefix = "/api/openchamber-account";
      if (!url.pathname.startsWith(`${prefix}/`)) return original(input, init);
      const route = url.pathname.slice(prefix.length);
      if (route === "/keys" || route === "/keys/refresh" || route === "/sync/status") {
        const offset = offsets.get(route) ?? 0;
        offsets.set(route, offset + 1);
        const id = activeStates[offset]?.id ?? changed;
        const view = id ? views.get(id) : undefined;
        if (!view || view.loadFailed) return reply({ code: "unreachable" }, 503);
        return reply(route === "/sync/status" ? view.sync : { accounts: view.keys ? [view.keys] : [] });
      }
      const [, , id, , action] = route.split("/");
      const view = views.get(id);
      if (!view?.keys) return reply(null, 404);
      changed = id;
      if (action === "setup") {
        if (id === waitingSetupID) return new Promise<Response>(() => {});
        view.keys = { ...view.keys, draft: "setup" };
        return reply({ kit: fixtureKit });
      }
      if (action === "rejoin") {
        view.keys = { ...view.keys, keys: "needs-enrolment" };
        return reply({ accounts: [view.keys] });
      }
      if (action === "draft" && init?.method === "GET") return reply({ kind: view.keys.draft, kit: fixtureKit });
      if (action === "draft" && init?.method === "DELETE") {
        view.keys = { ...view.keys, draft: null };
        return reply({ accounts: [view.keys] });
      }
      return reply(null, 404);
    };
    setReady(true);
    return () => { window.fetch = original; };
  }, []);

  const tag = (root: HTMLElement) => {
    const labels = {
      setup: t("settings.account.storage.setup.action"),
      rejoin: t("settings.account.storage.rejoin"),
      "sign-out": t("settings.account.storage.signOut"),
    };
    for (const state of accountStorageSectionStates) {
      const frame = root.querySelector(`[data-testid="${state.id}"]`);
      if (!frame) continue;
      for (const button of frame.querySelectorAll("button")) {
        const match = Object.entries(labels).find(([, label]) => button.textContent?.trim() === label);
        if (match) button.setAttribute("data-testid", `${state.id}-${match[0]}`);
      }
      const paragraphs = Array.from(frame.querySelectorAll("section:first-child p"));
      const checking = t("settings.account.storage.checking");
      const offline = t("settings.account.storage.offline");
      const problem = state.keys && problemText(t, state.keys.keys);
      const status = paragraphs.find((line) => line.textContent?.startsWith(checking) || line.textContent === offline || line.textContent === problem);
      status?.setAttribute("data-testid", `${state.id}-status`);
      const account = state.accounts.find((entry) => entry.id === state.keys?.accountId);
      if (!account || state.accounts.length < 2) continue;
      const notice = paragraphs.find((line) => line.textContent?.includes(account.email));
      notice?.setAttribute("data-testid", `${state.id}-other-account`);
    }
  };

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {ready && accountStorageSectionStates.map(({ id, width, direction, accounts }) => (
          <div key={id} dir={direction} data-testid={id} style={{ width }}>
            <AccountStorageSection accounts={accounts} />
          </div>
        ))}
      </div>
      <Tagger apply={tag} />
    </>
  );
}

export function AccountStorageSectionFixture() {
  return <I18nProvider><StorageFrames /></I18nProvider>;
}
