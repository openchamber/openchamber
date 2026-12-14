import { useLayoutEffect, useState } from "react";

import { MobileSessionMetadataButton } from "@/apps/MobileSessionMetadata";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { quotaScopeKey, useQuotaStore, type QuotaScope } from "@/stores/useQuotaStore";
import { ChildStoreManager } from "@/sync/child-store";
import { useSelectionStore } from "@/sync/selection-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { fixtureMessages, fixtureProviderId, mobileSessionMetadataStates, quotaResult, type MetadataState } from "../../../src/ui/mobile-session-metadata.states";
import { Tagger } from "./tag";

const runtimeKey = "reference:mobile-session-metadata";

function Frame({ state }: { state: MetadataState }) {
  const [open, setOpen] = useState(state.open);
  return (
    <div
      dir={state.direction}
      data-testid={state.id}
      style={{ position: "relative", transform: "translate(0)", width: state.width, height: 160 }}
    >
      <MobileSessionMetadataButton
        open={open}
        onOpenChange={setOpen}
        currentSessionId={state.id}
        effectiveDirectory={state.directory}
        isNewSessionDraftOpen={state.draft === true}
      />
    </div>
  );
}

function tag(root: HTMLElement) {
  for (const { id } of mobileSessionMetadataStates) {
    const frame = root.querySelector(`[data-testid="${id}"]`);
    const trigger = frame?.querySelector("button");
    trigger?.setAttribute("data-testid", `${id}-trigger`);
    trigger?.querySelector('[role="progressbar"]')?.setAttribute("data-testid", `${id}-progress`);
    const panel = frame?.querySelector('[role="dialog"]');
    panel?.setAttribute("data-testid", `${id}-panel`);
    panel?.querySelector('[role="progressbar"]')?.parentElement?.parentElement?.setAttribute("data-testid", `${id}-context`);
  }
}

export function MobileSessionMetadataButtonFixture() {
  const selected = new URLSearchParams(location.search).get("state");
  const [ready, setReady] = useState(false);
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    for (const state of mobileSessionMetadataStates) {
      childStores.ensureChild(state.directory, { bootstrap: false }).setState({ message: { [state.id]: fixtureMessages(state) } });
    }
    const directory = mobileSessionMetadataStates[0]?.directory ?? "/workspace";
    return {
      childStores,
      runtimeKey,
      directory,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => runtime.messageLoader.dispose(), [runtime]);
  useLayoutEffect(() => {
    const previousConfig = useConfigStore.getState();
    const previousQuota = useQuotaStore.getState();
    const previousSelection = useSelectionStore.getState();
    const modelLimits = new Map(mobileSessionMetadataStates.map((state) => [state.id, state.limit]));
    const params = new URLSearchParams(location.search);
    useConfigStore.setState({
      isInitialized: false,
      providers: [],
      getModelMetadata: (providerId, id) => providerId === fixtureProviderId ? { id, providerId, limit: { context: modelLimits.get(id) } } : undefined,
    });
    useSelectionStore.setState({
      sessionModelSelections: new Map(mobileSessionMetadataStates.map((state) => [state.id, { providerId: fixtureProviderId, modelId: state.id }])),
    });
    const scopes = new Map<string, QuotaScope>();
    for (const state of mobileSessionMetadataStates) {
      scopes.set(quotaScopeKey(state.machineId), {
        results: quotaResult(state),
        extensionProviders: [],
        loadedRuntimeKey: runtimeKey,
        isLoading: state.quota === "loading" || state.quota === "stale",
        isFetchingProvider: {},
        lastUpdated: 1,
        error: null,
        refreshErrors: {},
        unavailable: state.quota === "stale" ? "offline" : null,
      });
    }
    useQuotaStore.setState({ scopes: Object.fromEntries(scopes), savedDropdownProviderIds: ["codex"], displayMode: params.get("usageMode") === "remaining" ? "remaining" : "usage" });
    if (params.get("locale") === "ar") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return () => {
      useConfigStore.setState(previousConfig);
      useQuotaStore.setState(previousQuota);
      useSelectionStore.setState(previousSelection);
    };
  }, []);
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={runtime}>
        <SyncContext.Provider value={runtime}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, width: 1180, padding: 16 }}>
            {ready && mobileSessionMetadataStates.filter((state) => !selected || state.id === selected).map((state) => <Frame key={state.id} state={state} />)}
          </div>
          <Tagger apply={tag} />
        </SyncContext.Provider>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
