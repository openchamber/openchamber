import { useEffect, useLayoutEffect, useState } from "react";

import { loadMarkdownRendererModule } from "@/components/chat/markdownRendererLoader";
import { ReferencePickerDialog } from "@/components/references/ReferencePickerDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { RepositoryReferenceQuery } from "@/lib/api/types";
import { formatMessage, useI18nStore, type I18nKey } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import type { SourceControlBindingRead, SourceControlReadContext } from "@/lib/source-control/types";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { linearLikeTrackerDescriptor } from "@/lib/trackers/descriptor.fixture";
import { useTrackerRegistry } from "@/lib/trackers/registry";
import { useTrackerAuthStore } from "@/stores/useTrackerAuthStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { failureMessage, pickerDirectory, pull, pullDetails, readError, referencePickerDialogStates, trackerDetails, tracks, type PickerState } from "../../../src/ui/reference-picker-dialog.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";

const endpoint = "https://github.com/acme/app";
const binding: SourceControlBindingRead = {
  status: "bound", revision: 1,
  repository: { repositoryId: "fixture", configRevision: "fixture", bare: false, remotes: [{ name: "origin", fetch: endpoint, push: endpoint }] },
  binding: {
    repositoryId: "fixture", configRevision: "fixture", revision: 1, state: "bound",
    providers: [{ provider: "github", instance: "github.com", accountId: "fixture", primaryRemote: "origin",
      readiness: "ready", endpoint, repository: { owner: "acme", name: "app" } }],
    remotes: [], auxiliary: [],
  },
};

function fixtureApis(state: PickerState) {
  const web = createWebAPIs();
  const trackers = web.trackers;
  if (!trackers) throw new Error("Tracker API unavailable");
  let reads = 0;
  return {
    ...web,
    trackers: {
      ...trackers,
      list: async (_provider: string, args: { query?: string }) => {
        reads += 1;
        if (state.variant === "loading") return new Promise<never>(() => {});
        if (state.variant === "error" && reads === 1) throw new Error(readError);
        return { connected: true as const, items: tracks(state, args.query), cursor: null, hasMore: false };
      },
      get: async (_provider: string, id: string) => ({ connected: true as const, item: trackerDetails(id) }),
    },
    sourceControl: {
      ...web.sourceControl,
      repositoryBinding: async () => binding,
      references: async (_context: SourceControlReadContext, args: RepositoryReferenceQuery) => ({
        connected: true as const, repo: { owner: "acme", repo: "app", url: endpoint }, items: args.kind === "pull" ? [pull] : [],
        cursor: null, hasMore: false, total: args.kind === "pull" ? 1 : 0,
      }),
      referenceDetail: async () => ({ connected: true as const, detail: pullDetails }),
      referenceLabels: async () => [],
    },
  };
}

function syncRuntime() {
  const childStores = new ChildStoreManager();
  const runtimeKey = getRuntimeKey();
  return {
    childStores,
    runtimeKey,
    sdk: opencodeClient.getSdkClient(),
    currentDirectory: { get: () => "", subscribe: () => () => undefined },
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  };
}

const keyMessage = (key: I18nKey) => formatMessage(useI18nStore.getState().dictionary, key);
const mark = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

function tag(id: string) {
  const dialog = document.querySelector('[role="dialog"]');
  if (!dialog) return;
  mark(dialog, id);
  mark(dialog.querySelector("input"), `${id}-search-input`);
  const buttons = [...dialog.querySelectorAll("button")];
  const name = (key: I18nKey) => buttons.find((button) => button.textContent?.trim() === keyMessage(key));
  const attach = keyMessage("references.picker.actions.attach");
  mark(name("references.picker.actions.choose") ?? buttons.find((button) => button.textContent?.trim().startsWith(attach)), `${id}-confirm`);
  mark(name("references.picker.actions.back"), `${id}-back`);
  mark(name("references.picker.actions.cancel"), `${id}-cancel`);
  mark(name("references.picker.actions.retry"), `${id}-retry`);
  mark(name("references.picker.actions.openSettings"), `${id}-settings`);
  mark(name("references.picker.actions.select") ?? name("references.picker.actions.unselect"), `${id}-select`);
  const exactDiff = [...dialog.querySelectorAll("label")].find((label) => label.textContent?.trim() === keyMessage("references.picker.preview.includeDiff"));
  mark(exactDiff?.querySelector('[role="checkbox"]'), `${id}-preview-diff`);
  for (const [identifier, key] of [["APP-11", "linear:APP-11"], ["APP-29", "linear:APP-29"], ["#42", "github:acme/app!42"]]) {
    const row = [...dialog.querySelectorAll('[role="option"]')].find((item) => item.textContent?.includes(identifier));
    mark(row, `${id}-list-row-${key}`);
  }
}

function Fixture({ state }: { state: PickerState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [markdown, setMarkdown] = useState<"loading" | "ready" | "failed">("loading");
  const [runtime] = useState(syncRuntime);
  useEffect(() => () => runtime.messageLoader.dispose(), [runtime]);
  useEffect(() => {
    void loadMarkdownRendererModule().then(() => setMarkdown("ready"), () => setMarkdown("failed"));
  }, []);
  const [open, setOpen] = useState(state.open);
  const [api] = useState(() => fixtureApis(state));
  const [confirmation] = useState(() => ({ count: 0 }));
  useLayoutEffect(() => {
    const mobile = useUIStore.getState().isMobile;
    const language = useI18nStore.getState();
    useUIStore.setState({ isMobile: state.mobile });
    if (state.variant === "translated") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    const linear = linearLikeTrackerDescriptor();
    const trackers = state.variant === "unsupported" ? [] : [linear];
    const githubSeed = githubLikeDescriptor();
    const github = { ...githubSeed, features: { ...githubSeed.features, referenceSearch: true, referenceDetail: true } };
    const sc = { ordered: [github], byId: new Map([[github.id, github]]), status: "ready" as const, holdsList: true };
    useTrackerRegistry.setState({ served: trackers, ordered: trackers, byId: new Map(trackers.map((entry) => [entry.id, entry])), status: "ready", holdsList: true });
    useTrackerAuthStore.setState({ entries: { linear: {
      status: { connected: state.variant !== "disconnected" },
      isLoading: false, hasChecked: true,
    } } });
    useSourceControlProviderRegistry.setState(sc);
    setReady(true);
    const observer = new MutationObserver(() => tag(state.id));
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      useUIStore.setState({ isMobile: mobile });
      if (state.variant === "translated") useI18nStore.setState(language);
    };
  }, [state]);
  if (markdown === "failed") return <p>The Markdown renderer did not load</p>;
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={api}>
        <PortalsInFixture />
        <div ref={setFrame} className="relative min-h-[580px] w-screen bg-background" data-testid={`${state.id}-frame`}>
          {ready && frame && markdown === "ready" ? <SyncRuntimeContext.Provider value={runtime}><OverlayContainerContext.Provider value={frame}>
            <ReferencePickerDialog
              open={open}
              onOpenChange={setOpen}
              source={state.source}
              purpose={state.purpose}
              selection={state.selection}
              initialGitHubKind="pull"
              directory={pickerDirectory(state)}
              onConfirm={async () => {
                confirmation.count += 1;
                if (state.variant === "confirming") return new Promise(() => {});
                return state.variant === "partial" && confirmation.count === 1 ? { failedKeys: ["linear:APP-29"], message: failureMessage } : null;
              }}
            />
          </OverlayContainerContext.Provider></SyncRuntimeContext.Provider> : null}
        </div>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}

export function ReferencePickerDialogFixture() {
  return <Fixture state={referencePickerDialogStates[0]} />;
}

export const referencePickerDialogFixtures = referencePickerDialogStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
