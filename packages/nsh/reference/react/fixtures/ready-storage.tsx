import { useState } from "react";

import { ReadyStorage } from "@/components/sections/account/storage/ReadyStorage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { readyStorageState } from "../../../src/ui/ready-storage.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const state = readyStorageState(new URLSearchParams(location.search).get("state") ?? "");
const noop = () => undefined;

export function ReadyStorageFixture() {
  const [invitation, setInvitation] = useState(state.keys.invitation ?? null);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ padding: 16 }}>
          <div dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.width }}>
            <Tag id={state.id}>
              <ReadyStorage keys={{ ...state.keys, invitation }} sync={state.sync} busy={state.busy} withSync={state.withSync}
                requestActions={{ onApprove: async () => null, onDeny: noop, onStartMatch: noop, onConfirmMatch: noop, onScan: null }}
                kindActions={{ onToggle: noop, onConfirmDeletes: noop, onRetire: noop, onResolve: noop }}
                onOpenInvitation={() => setInvitation({ link: "https://example.test/invite/fixture", expiresAt: Date.UTC(2099, 0, 1) })}
                onCloseInvitation={() => setInvitation(null)} onFirstSync={noop} onSyncNow={noop} onNewKit={noop} />
            </Tag>
          </div>
          <Tagger apply={(root) => {
            const labels = useI18nStore.getState().dictionary;
            const buttons = [...root.querySelectorAll(`[data-testid="${state.id}"] button`)];
            for (const [id, label] of [
              ["sync-now", labels["settings.account.storage.syncNow"]], ["choose-account", labels["settings.account.storage.firstSync.account"]],
              ["choose-local", labels["settings.account.storage.firstSync.local"]], ["new-kit", labels["settings.account.storage.newKit"]],
            ]) buttons.find((button) => button.textContent?.trim() === label)?.setAttribute("data-testid", `${state.id}-${id}`);
          }} />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
