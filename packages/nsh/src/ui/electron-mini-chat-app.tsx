import { cleanup, effect, signal, untracked, View } from "nsh";
import type { JSX } from "nsh";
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
import { select } from "../state/bind";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { sessionRecord, subscribeSessionRecords } from "../state/session-records";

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
  renderComposer?: (keys: { onEscape: () => void; onBlur: () => void }) => JSX.Element;
  testID?: string;
};

function MiniChatContent(props: ElectronMiniChatAppProps) {
  const config = () => props.config ?? DEFAULT_CONFIG;
  const sessionStore = useSessionUIStore.getState;
  const currentSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const draftOpen = select(useSessionUIStore, (state) => state.newSessionDraft?.open === true);
  const recordChanges = signal(0);
  cleanup(subscribeSessionRecords(() => recordChanges.update((count) => count + 1)));
  const session = () => {
    recordChanges();
    const id = currentSessionId();
    return id ? sessionRecord(id) : undefined;
  };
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
      return;
    }
    const id = target.sessionId;
    const now = Date.now();
    if (primed?.id === id && now < primed.expiresAt && primed.runtimeCurrent()) {
      resetEscape();
      props.interrupt(id, { resume: true });
      return;
    }
    const expiresAt = sessionStore().armAbortPrompt(PRIME_MS, id) ?? now + PRIME_MS;
    if (timer !== undefined) clearTimeout(timer);
    primed = { id, expiresAt, runtimeCurrent: captureRuntimeInstance() };
    timer = setTimeout(resetEscape, Math.max(0, expiresAt - now));
  };

  return (
    <>
      <SyncRuntimeEffects backgroundWorkEnabled runtimeEffects={props.runtimeEffects} />
      <MiniChatLayout
        mode={config().mode}
        autoOpenDraft={config().mode === "draft"}
        unavailable={props.sessionUnavailable ?? false}
        session={session()}
        currentSessionId={currentSessionId()}
        currentDirectory={config().directory}
        draftOpen={draftOpen()}
        renderChatInput={props.renderComposer && (() => props.renderComposer?.({ onEscape: onComposerEscape, onBlur: resetEscape }) ?? null)}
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
