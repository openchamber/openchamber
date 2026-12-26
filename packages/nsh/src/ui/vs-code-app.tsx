import { effect, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs } from "@/lib/api/types";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { setSessionOpener } from "@/sync/session-navigation";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { select } from "../state/bind";
import { AppLinkConfirmDialog } from "./app-link-confirm-dialog";
import { SyncAppEffects } from "./app-effects";
import { ConfigUpdateOverlay } from "./config-update-overlay";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { FireworksProvider } from "./fireworks-context";
import { GlobalQuestionDialogs } from "./global-question-dialogs";
import { OpenCodeTrustDialog } from "./open-code-trust-dialog";
import { OpenCodeUpdateToast } from "./open-code-update-toast";
import { SettingsView } from "./settings-view";
import { SnippetQuickCreateDialog } from "./snippet-quick-create-dialog";
import { Toaster } from "./sonner";
import { toast } from "./toast";
import { VSCodeLayout } from "./vs-code-layout";
import { PageRoot } from "../web/page/page-root";

type Cleanup = () => void;

export type VSCodeAppProps = {
  apis: RuntimeAPIs;
  panelType?: "chat" | "settings";
  currentDirectory?: string | null;
  screenWidth?: number;
  settingsReady?: boolean;
  mountRuntime?: (input: { apis: RuntimeAPIs; pollGlobalSessions: boolean }) => Cleanup | void;
  mountChatListeners?: (input: { apis: RuntimeAPIs; onFailure: (error: Error) => void }) => Cleanup | void;
  mountSettingsShortcuts?: () => Cleanup | void;
  refreshSourceControl?: (api: RuntimeAPIs["sourceControl"]) => void;
  renderSync?: (input: { directory: string; children: () => JSX.Element }) => JSX.Element;
  testID?: string;
};

const reportError = (error: Error) => toast.error(error.message);

function VSCodeSettings(props: Pick<VSCodeAppProps, "apis" | "screenWidth" | "settingsReady" | "mountSettingsShortcuts">) {
  const close = () => {
    void props.apis.vscode?.executeCommand("openchamber.closeSettings").catch(reportError);
  };
  effect(() => props.mountSettingsShortcuts?.());
  effect(() => {
    const vscode = props.apis.vscode;
    useUIStore.getState().setSettingsDialogOpen(true);
    void useConfigStore.getState().loadSessionDefaults();
    const unsubscribe = useUIStore.subscribe((state, previous) => {
      if (!state.isSettingsDialogOpen && previous.isSettingsDialogOpen) close();
    });
    void vscode?.executeCommand("openchamber.settingsReady").catch(reportError);
    setSessionOpener((sessionId) => {
      void vscode?.executeCommand("openchamber.internal.openSession", sessionId).catch(reportError);
    });
    return () => {
      unsubscribe();
      setSessionOpener(null);
    };
  });
  return () => props.settingsReady !== false ? <PageRoot surface="settings">{() => <SettingsView onClose={close} forceMobile={(props.screenWidth ?? windowSize().width) < 550} isWindowed />}</PageRoot> : null;
}

export function VSCodeApp(props: VSCodeAppProps) {
  const settings = () => props.panelType === "settings";
  const error = select(useSessionUIStore, (state) => state.error);
  effect(() => {
    const apis = props.apis;
    const previous = getRegisteredRuntimeAPIs();
    registerRuntimeAPIs(apis);
    return () => {
      if (getRegisteredRuntimeAPIs() === apis) registerRuntimeAPIs(previous);
    };
  });
  effect(() => props.mountRuntime?.({ apis: props.apis, pollGlobalSessions: !settings() }));
  effect(() => settings() ? undefined : props.mountChatListeners?.({ apis: props.apis, onFailure: reportError }));
  effect(() => props.refreshSourceControl?.(props.apis.sourceControl));
  effect(() => {
    if (!error()) return;
    const timeout = setTimeout(() => useSessionUIStore.getState().clearError(), 5000);
    return () => clearTimeout(timeout);
  });
  const content = () => (
    <FireworksProvider>
      <View testID={props.testID} class="h-full bg-background text-foreground">
        {settings() ? (
          <VSCodeSettings apis={props.apis} screenWidth={props.screenWidth} settingsReady={props.settingsReady} mountSettingsShortcuts={props.mountSettingsShortcuts} />
        ) : (
          <>
            <SyncAppEffects backgroundWorkEnabled />
            <VSCodeLayout />
          </>
        )}
        <AppLinkConfirmDialog />
        <SnippetQuickCreateDialog />
        <GlobalQuestionDialogs />
        <OpenCodeTrustDialog />
        <OpenCodeUpdateToast />
        <Toaster position="top-center" />
        <ConfigUpdateOverlay />
      </View>
    </FireworksProvider>
  );
  const root = () => props.renderSync
    ? props.renderSync({ directory: settings() ? "" : props.currentDirectory ?? "", children: content })
    : content();
  return <ErrorBoundary>{root()}</ErrorBoundary>;
}
