import { useState } from "react";

import { SyncAppEffects, SyncRuntimeEffects } from "@/apps/AppEffects";
import { RuntimeAPIProvider } from "@/contexts/RuntimeAPIProvider";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api";

import { appEffectsStates } from "../../../src/ui/app-effects.states";

export function SyncRuntimeEffectsFixture() {
  const [apis] = useState(() => createWebAPIs());
  return (
    <I18nProvider>
      <SyncProvider sdk={opencodeClient.getSdkClient()} directory="">
        <RuntimeAPIProvider apis={apis}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {appEffectsStates.map((state) => (
              <div key={state.id} data-testid={`${state.id}-frame`} style={{ width: 160, height: 4 }}>
                {state.kind === "app"
                  ? <SyncAppEffects backgroundWorkEnabled={state.backgroundWorkEnabled} />
                  : <SyncRuntimeEffects backgroundWorkEnabled={state.backgroundWorkEnabled} />}
              </div>
            ))}
          </div>
        </RuntimeAPIProvider>
      </SyncProvider>
    </I18nProvider>
  );
}
