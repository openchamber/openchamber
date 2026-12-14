import { useLayoutEffect, useState } from "react";

import { PullRequestPanelContent } from "@/components/layout/PullRequestPanelContent";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { opencodeClient } from "@/lib/opencode/client";
import { normalizePath } from "@/lib/pathNormalization";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import {
  pullRequestPanelContentFrameHeight,
  pullRequestPanelContentLocale,
  pullRequestPanelContentRows,
  pullRequestPanelContentStates,
} from "../../../src/ui/pull-request-panel-content.states";

export function PullRequestPanelContentFixture() {
  const [api] = useState(createWebAPIs);
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    return {
      childStores,
      runtimeKey,
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => "", subscribe: () => () => {} },
    };
  });
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previousPresence = useFolderPresenceStore.getState();
    const { currentDirectory } = useDirectoryStore.getState();
    const { currentSessionId, newSessionDraft } = useSessionUIStore.getState();
    const { followedDirectory } = useContextWindowStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    const missing = new Set<string>();
    const checkedAt = new Map<string, number>();
    for (const { props } of pullRequestPanelContentStates) {
      const key = normalizePath(props.directory);
      if (!key || props.folderGone === undefined) continue;
      checkedAt.set(key, Date.now());
      if (props.folderGone) missing.add(key);
    }
    useFolderPresenceStore.setState({ runtimeKey: runtime.runtimeKey, missing, checkedAt });
    useDirectoryStore.setState({ currentDirectory: "" });
    useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: { ...newSessionDraft, open: false } });
    useContextWindowStore.setState({ followedDirectory: null });
    useI18nStore.setState({ locale: pullRequestPanelContentLocale, dictionary: arabic });
    setReady(true);
    return () => {
      useFolderPresenceStore.setState(previousPresence);
      useDirectoryStore.setState({ currentDirectory });
      useSessionUIStore.setState({ currentSessionId, newSessionDraft });
      useContextWindowStore.setState({ followedDirectory });
      useI18nStore.setState({ locale, dictionary });
      runtime.messageLoader.dispose();
      runtime.childStores.disposeAll();
    };
  }, [runtime]);

  return ready && (
    <RuntimeAPIContext.Provider value={api}>
      <SyncRuntimeContext.Provider value={runtime}>
        <I18nProvider>
          <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {pullRequestPanelContentRows.map((row) => (
              <div key={row[0]?.id} style={{ display: "flex", gap: 12 }}>
                {row.map(({ id, width, direction, props }) => (
                  <div key={id} dir={direction} data-testid={id} style={{ width, height: pullRequestPanelContentFrameHeight }}>
                    <PullRequestPanelContent directory={props.directory} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </I18nProvider>
      </SyncRuntimeContext.Provider>
    </RuntimeAPIContext.Provider>
  );
}
