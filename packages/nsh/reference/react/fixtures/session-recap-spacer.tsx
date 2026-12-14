import { useLayoutEffect, useState } from "react";

import { SessionRecapNote } from "@/components/chat/SessionRecapSpacer";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as dictionary } from "@/lib/i18n/messages/fr";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";
import type { SyncRuntime } from "@/sync/sync-runtime-context";

import { sessionRecapFixtureLocale, sessionRecapSpacerStates } from "../../../src/ui/session-recap-spacer.states";
import { Tag } from "./tag";

function createRuntime(): SyncRuntime {
  const directory = "/recap-fixture";
  const childStores = new ChildStoreManager();
  const sdk = opencodeClient.getSdkClient();
  const runtimeKey = "recap-fixture";
  const sessions = sessionRecapSpacerStates.flatMap(({ props, withheld }): Session[] => {
    if (props.visibleRecap == null && !withheld) return [];
    const idle = withheld === "quiet" ? Date.now() : 1;
    return [{
      id: props.sessionId,
      projectID: runtimeKey,
      directory,
      title: props.sessionId,
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1, idle },
      metadata: {
        openchamber: {
          assist: { recap: props.visibleRecap ?? "Récap en attente.", forMessageID: "previous-message", generatedAt: withheld === "stale" ? 0 : idle },
        },
      },
    }];
  });
  childStores.ensureChild(directory, { bootstrap: false }).setState({ session: sessions, session_status: { busy: { type: "busy" } } });
  return {
    childStores,
    sdk,
    runtimeKey,
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    currentDirectory: { get: () => directory, subscribe: () => () => undefined },
  };
}

export function SessionRecapNoteFixture() {
  const [runtime] = useState(createRuntime);
  const enabled = useUIStore((state) => state.sessionRecapEnabled);
  useLayoutEffect(() => {
    const { locale, dictionary: previousDictionary } = useI18nStore.getState();
    const { sessionRecapEnabled } = useUIStore.getState();
    useI18nStore.setState({ locale: sessionRecapFixtureLocale, dictionary });
    useUIStore.setState({ sessionRecapEnabled: true });
    return () => {
      useI18nStore.setState({ locale, dictionary: previousDictionary });
      useUIStore.setState({ sessionRecapEnabled });
    };
  }, []);

  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={runtime}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          <Button data-testid="recap-enabled" variant="ghost" size="sm" aria-pressed={enabled} onClick={() => useUIStore.setState({ sessionRecapEnabled: !enabled })}>Show recap</Button>
          {sessionRecapSpacerStates.map(({ id, width, direction, props: { sessionId, directory, isMobile } }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}>
                <SessionRecapNote sessionId={sessionId} directory={directory} isMobile={isMobile} />
              </Tag>
            </div>
          ))}
        </div>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
