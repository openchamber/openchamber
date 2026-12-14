import { effect, Scroll, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { RuntimeAPIs } from "@/lib/api/types";
import type { BootInjectionStatus, DesktopBootView } from "@/lib/desktopBoot";
import type { getInitRecoveryDescriptionKey, StartupDiagnostics } from "@/lib/startupDiagnostics";

import { t } from "../lib/i18n";
import { AboutDialog } from "./about-dialog/about-dialog";
import { SyncAppEffects } from "./app-effects";
import { AppLinkConfirmDialog } from "./app-link-confirm-dialog";
import { Button } from "./button";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { FireworksProvider } from "./fireworks-context";
import { GlobalQuestionDialogs } from "./global-question-dialogs";
import { MemoryDebugPanel } from "./memory-debug/memory-debug-panel";
import { OnboardingScreen } from "./onboarding-screen";
import { OpenCodeCompatibilityGate } from "./open-code-compatibility-gate";
import { OpenCodeTrustDialog } from "./open-code-trust-dialog";
import { OpenCodeUpdateToast } from "./open-code-update-toast";
import { OutdatedServerNotice } from "./outdated-server-notice";
import { ProjectConfigErrorToast } from "./project-config-error-toast";
import { SnippetQuickCreateDialog } from "./snippet-quick-create-dialog";
import { Toaster } from "./sonner";
import { AppStartupOverlay, ConfigUpdateOverlay } from "./startup-overlays";
import { WindowLayout } from "./window-layout";

type InitialRecovery = {
  descriptionKey: ReturnType<typeof getInitRecoveryDescriptionKey>;
  diagnostics?: StartupDiagnostics | null;
  failureMessage?: string | null;
  outdatedServerVersion?: string | null;
};

export type AppProps = {
  apis: RuntimeAPIs;
  desktop?: boolean;
  bootInjectionStatus?: BootInjectionStatus;
  bootView?: DesktopBootView | null;
  slowStartupText?: string;
  isInitialized?: boolean;
  serverUnavailable?: boolean;
  initRetryExhausted?: boolean;
  initializationRecovery?: InitialRecovery;
  retryInitialization?: () => Promise<void>;
  dismissDesktopBoot?: () => void;
  runtimeEndpointEpoch?: string | number;
  mountApp?: (apis: RuntimeAPIs) => (() => void) | void;
  renderRuntime?: (children: () => JSX.Element) => JSX.Element;
  compatibilityProps?: Partial<Parameters<typeof OpenCodeCompatibilityGate>[0]>;
  windowProps?: Partial<Parameters<typeof WindowLayout>[0]>;
  effectsProps?: Partial<Parameters<typeof SyncAppEffects>[0]>;
  appLinkProps?: Partial<Parameters<typeof AppLinkConfirmDialog>[0]>;
  snippetProps?: Partial<Parameters<typeof SnippetQuickCreateDialog>[0]>;
  trustProps?: Partial<Parameters<typeof OpenCodeTrustDialog>[0]>;
  updateToastProps?: Partial<Parameters<typeof OpenCodeUpdateToast>[0]>;
  projectConfigToastProps?: Partial<Parameters<typeof ProjectConfigErrorToast>[0]>;
  configUpdating?: boolean;
  aboutProps?: Parameters<typeof AboutDialog>[0];
  memoryDebugProps?: Parameters<typeof MemoryDebugPanel>[0];
  testID?: string;
};

function InitializationRecovery(props: {
  recovery?: InitialRecovery;
  retry?: () => Promise<void>;
  testID?: string;
}) {
  const busy = signal(false);
  const retry = async () => {
    if (busy() || !props.retry) return;
    busy.set(true);
    try {
      await props.retry();
    } finally {
      busy.set(false);
    }
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <Scroll testID={props.testID} class="h-full bg-background" contentClass="min-h-full items-center justify-center px-6 py-6">
      {() => {
        const { outdatedServerVersion, diagnostics, failureMessage, descriptionKey } = props.recovery ?? {};
        const issue = diagnostics ? null : failureMessage;
        return (
          <View class="w-full max-w-xl shrink-0 items-center gap-4">
            {outdatedServerVersion ? <OutdatedServerNotice version={outdatedServerVersion} /> : (
              <>
                <View class="items-center gap-2">
                  <Text testID={id("title")} role="header" accessibilityLevel={1} class="typography-h1 text-center text-foreground">{t("startup.initRecovery.title")}</Text>
                  <Text testID={id("description")} class="typography-markdown text-center text-muted-foreground">{t(descriptionKey ?? "startup.initRecovery.unexpected")}</Text>
                </View>
                {issue ? (
                  <View class="w-full min-w-0" accessibilityLiveRegion="polite">
                    <Text class="typography-meta text-muted-foreground">{t("startup.initRecovery.lastError")}</Text>
                    <Scroll class="max-h-56 rounded-md bg-surface-muted" contentClass="px-3 py-2">
                      <Text class="font-mono typography-meta">{issue}</Text>
                    </Scroll>
                  </View>
                ) : null}
                {diagnostics ? (
                  <View class="w-full min-w-0 gap-3" accessibilityLiveRegion="polite">
                    {diagnostics.binary ? (
                      <View>
                        <Text class="typography-meta text-muted-foreground">{t("startup.initRecovery.binary")}</Text>
                        <Text class="font-mono typography-meta">{diagnostics.binary}</Text>
                      </View>
                    ) : null}
                    {diagnostics.error ? (
                      <View>
                        <Text class="typography-meta text-muted-foreground">{t("startup.initRecovery.error")}</Text>
                        <Text class="font-mono typography-meta text-status-error">{diagnostics.error}</Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </>
            )}
            <Button testID={id("retry")} variant={outdatedServerVersion ? "outline" : "default"} onPress={retry} disabled={busy()}>
              <Text>{t(busy() ? "startup.initRecovery.retrying" : "startup.initRecovery.retry")}</Text>
            </Button>
          </View>
        );
      }}
    </Scroll>
  );
}

function MainApp(props: AppProps) {
  const root = () => (
    <FireworksProvider>
      <View testID={props.testID} class={`relative h-full min-h-0 text-foreground ${props.desktop ? "bg-transparent" : "bg-background"}`}>
        <SyncAppEffects {...props.effectsProps} backgroundWorkEnabled />
        <OpenCodeUpdateToast {...(props.updateToastProps ?? {})} />
        <ProjectConfigErrorToast {...(props.projectConfigToastProps ?? {})} />
        <WindowLayout {...(props.windowProps ?? {})} />
        {props.desktop && !(props.bootInjectionStatus === "valid" && props.bootView?.screen === "main") ? (
          <AppStartupOverlay ready={false} slowText={props.slowStartupText} testID={props.testID ? `${props.testID}-splash` : undefined} />
        ) : null}
        <Toaster />
        <AppLinkConfirmDialog {...(props.appLinkProps ?? {})} />
        <SnippetQuickCreateDialog {...(props.snippetProps ?? {})} />
        <GlobalQuestionDialogs />
        <OpenCodeTrustDialog {...(props.trustProps ?? {})} />
        <ConfigUpdateOverlay updating={props.configUpdating ?? false} testID={props.testID ? `${props.testID}-config-update` : undefined} />
        {props.aboutProps ? <AboutDialog {...props.aboutProps} /> : null}
        {props.memoryDebugProps ? <MemoryDebugPanel {...props.memoryDebugProps} /> : null}
      </View>
    </FireworksProvider>
  );
  return props.renderRuntime ? props.renderRuntime(root) : root();
}

function App(props: AppProps) {
  effect(() => props.mountApp?.(props.apis));
  return (
    <ErrorBoundary>
      {() => {
        const boot = props.bootView;
        if (props.desktop && boot && boot.screen !== "main") {
          return (
            <View testID={props.testID} class="h-full text-foreground bg-background">
              <OnboardingScreen
                mode={boot.screen === "chooser" ? "first-launch" : "recovery"}
                recoveryVariant={boot.screen === "recovery" ? boot.variant : undefined}
                recoveryHostUrl={"url" in boot ? boot.url : undefined}
                recoveryHostId={"hostId" in boot ? boot.hostId : undefined}
                localAvailable={boot.localAvailable !== false}
                onCliAvailable={props.dismissDesktopBoot}
              />
            </View>
          );
        }
        const key = props.runtimeEndpointEpoch ?? 0;
        if (props.initRetryExhausted && !props.isInitialized && !props.apis.runtime.isVSCode && !props.serverUnavailable) {
          return <Each of={[key]}>{() => <InitializationRecovery recovery={props.initializationRecovery} retry={props.retryInitialization} testID={props.testID} />}</Each>;
        }
        return <Each of={[key]}>{() => <MainApp {...props} />}</Each>;
      }}
    </ErrorBoundary>
  );
}

export function CompatibleApp(props: AppProps) {
  return <OpenCodeCompatibilityGate {...props.compatibilityProps}><App {...props} /></OpenCodeCompatibilityGate>;
}

export default CompatibleApp;
