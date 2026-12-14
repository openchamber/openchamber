import { useCallback, useLayoutEffect, useState } from "react";

import { LeadDigestRow } from "@/components/chat/column/LeadDigestRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { LEAD_DIGEST_DIRECTORY, leadDigestRowStates, leadDigestSession } from "../../../src/ui/lead-digest-row.states";
import { Tagger } from "./tag";

export function LeadDigestRowFixture() {
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:lead-digest-row";
    const directory = LEAD_DIGEST_DIRECTORY;
    childStores.ensureChild(directory, { bootstrap: false }).setState({ session: leadDigestRowStates.map(leadDigestSession) });
    return {
      childStores,
      runtimeKey,
      directory,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => sync.messageLoader.dispose(), [sync]);
  const apply = useCallback((root: HTMLElement) => {
    for (const { id } of leadDigestRowStates) {
      const trigger = root.querySelector(`[data-testid="${id}-frame"] [data-lead-digest]`);
      if (!trigger) continue;
      trigger.setAttribute("data-testid", id);
      const spans = trigger.querySelectorAll(":scope > span");
      spans[spans.length - 1]?.setAttribute("data-testid", `${id}-age`);
      spans[spans.length - 2]?.setAttribute("data-testid", `${id}-summary`);
    }
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <SyncRuntimeContext.Provider value={sync}>
          <SyncContext.Provider value={sync}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {leadDigestRowStates.map((state) => (
                <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                  <LeadDigestRow sessionId={`ses-${state.id}`} directory={LEAD_DIGEST_DIRECTORY} />
                </div>
              ))}
            </div>
            <Tagger apply={apply} />
          </SyncContext.Provider>
        </SyncRuntimeContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
