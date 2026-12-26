import { effect, View } from "nsh";
import type { JSX } from "nsh";

import type { RuntimeAPIs } from "@/lib/api/types";
import type { BootInjectionStatus, DesktopBootView } from "@/lib/desktopBoot";

import { AboutDialog } from "./about-dialog/about-dialog";
import { SyncAppEffects } from "./app-effects";
import { AppLinkConfirmDialog } from "./app-link-confirm-dialog";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { FireworksProvider } from "./fireworks-context";
import { GlobalQuestionDialogs } from "./global-question-dialogs";
import { InitializationRecovery, type InitialRecovery } from "./initialization-recovery";
import { MemoryDebugPanel } from "./memory-debug/memory-debug-panel";
import { OnboardingScreen } from "./onboarding-screen";
import { OpenCodeCompatibilityGate } from "./open-code-compatibility-gate";
import { OpenCodeTrustDialog } from "./open-code-trust-dialog";
import { OpenCodeUpdateToast } from "./open-code-update-toast";
import { ProjectConfigErrorToast } from "./project-config-error-toast";
import { SnippetQuickCreateDialog } from "./snippet-quick-create-dialog";
import { Toaster } from "./sonner";
import { ConfigUpdateScreen } from "./config-update-overlay";
import { AppStartupOverlay } from "./startup-overlays";
import { WindowLayout } from "./window-layout";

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
        <ConfigUpdateScreen updating={props.configUpdating} testID={props.testID ? `${props.testID}-config-update` : undefined} />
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
