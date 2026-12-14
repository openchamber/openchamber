import { cleanup, effect, untracked, View } from "nsh";
import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { MiniChatConfig } from "@/apps/miniChatConfig";
import type { RuntimeAPIs } from "@/lib/api/types";
import { opencodeClient } from "@/lib/opencode/client";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { AppLinkConfirmDialog } from "./app-link-confirm-dialog";
import { SyncRuntimeEffects } from "./app-effects";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { GlobalQuestionDialogs } from "./global-question-dialogs";
import { MiniChatLayout } from "./mini-chat-layout";
import { OpenCodeTrustDialog } from "./open-code-trust-dialog";
import { SnippetQuickCreateDialog } from "./snippet-quick-create-dialog";
import { Toaster } from "./sonner";
import { ThemeStateAttributes } from "./theme-state-attributes";
import { captureRuntimeInstance } from "../state/runtime-switch";

const DEFAULT_CONFIG: MiniChatConfig = { mode: "draft", sessionId: null, projectId: null, directory: null };
const PRIME_MS = 3000;

type Cleanup = () => void;
type ComposerTarget = { sessionId: string | null; working: boolean };

export type ElectronMiniChatAppProps = {
  apis: RuntimeAPIs;
  config?: MiniChatConfig;
  currentDirectory?: string | null;
  sessionUnavailable?: boolean;
  mountProviders?: (apis: RuntimeAPIs) => Cleanup | void;
  mountHostEffects?: (config: MiniChatConfig) => Cleanup | void;
  runtimeEffects?: (backgroundWorkEnabled: boolean) => Cleanup | void;
  resolveComposerTarget?: () => ComposerTarget;
  abortBlocked?: () => boolean;
  interrupt?: (sessionId: string, options: { resume: true }) => void;
  testID?: string;
};

function MiniChatContent(props: ElectronMiniChatAppProps) {
  const config = () => props.config ?? DEFAULT_CONFIG;
  const sessionStore = useSessionUIStore.getState;
  let primed: { id: string; expiresAt: number; runtimeCurrent: () => boolean } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const resetEscape = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const { abortPromptSessionId, abortPromptExpiresAt, clearAbortPrompt } = sessionStore();
    if (primed?.id === abortPromptSessionId && primed?.expiresAt === abortPromptExpiresAt) clearAbortPrompt();
    primed = null;
  };
  cleanup(resetEscape);

  const onComposerEscape = () => {
    const target = props.resolveComposerTarget?.();
    if (!target?.sessionId || !target.working || !props.interrupt || props.abortBlocked?.()) {
      resetEscape();
      return false;
    }
    const id = target.sessionId;
    const now = Date.now();
    if (primed?.id === id && now < primed.expiresAt && primed.runtimeCurrent()) {
      resetEscape();
      props.interrupt(id, { resume: true });
      return true;
    }
    const expiresAt = sessionStore().armAbortPrompt(PRIME_MS, id) ?? now + PRIME_MS;
    if (timer !== undefined) clearTimeout(timer);
    primed = { id, expiresAt, runtimeCurrent: captureRuntimeInstance() };
    timer = setTimeout(resetEscape, Math.max(0, expiresAt - now));
    return true;
  };

  return (
    <>
      <SyncRuntimeEffects backgroundWorkEnabled runtimeEffects={props.runtimeEffects} />
      <MiniChatLayout
        mode={config().mode}
        autoOpenDraft={config().mode === "draft"}
        unavailable={props.sessionUnavailable ?? false}
        onComposerEscape={onComposerEscape}
        onComposerBlur={resetEscape}
        composerTestID={props.testID ? "mini-composer" : undefined}
        unavailableTestID={props.testID ? "mini-unavailable" : undefined}
      />
    </>
  );
}

export function ElectronMiniChatApp(props: ElectronMiniChatAppProps) {
  const config = () => props.config ?? DEFAULT_CONFIG;

  effect(() => {
    const directory = props.currentDirectory || config().directory || undefined;
    untracked(() => opencodeClient.setDirectory(directory));
  });
  effect(() => {
    const apis = props.apis;
    const provide = props.mountProviders;
    const previous = getRegisteredRuntimeAPIs();
    registerRuntimeAPIs(apis);
    const dispose = untracked(() => provide?.(apis));
    return () => {
      dispose?.();
      if (getRegisteredRuntimeAPIs() === apis) registerRuntimeAPIs(previous);
    };
  });
  effect(() => {
    const mount = props.mountHostEffects;
    const launch = config();
    return untracked(() => mount?.(launch));
  });

  return (
    <ErrorBoundary>
      <View testID={props.testID} class="h-full bg-background text-foreground">
        <MiniChatContent {...props} />
        <ThemeStateAttributes />
        <AppLinkConfirmDialog />
        <SnippetQuickCreateDialog />
        <GlobalQuestionDialogs />
        <OpenCodeTrustDialog />
        <Toaster />
      </View>
    </ErrorBoundary>
  );
}
