import { effect, platform, untracked, View } from "nsh";
import { z } from "zod";

import { ChatSurfaceContext } from "@/components/chat/chatSurfaceContextValue";
import { useAccountStoreConnection } from "@/hooks/useAccountStoreConnection";
import { usePartLoadFailedNotice } from "@/hooks/usePartLoadFailedNotice";
import { useWindowTitle } from "@/hooks/useWindowTitle";
import { markMiniChatWindow } from "@/lib/miniChatWindow";
import { leaveLastActiveSessionToMainWindow } from "@/sync/last-session-cache";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { requestMessageFocus } from "../../chat/message-focus";
import { desktopBridge } from "../../desktop";
import type { DesktopArgs } from "../../desktop";
import type { MiniChatRequest } from "../../desktop/window-request";
import { invokeShortcutAction, ShortcutBridge } from "../../host/shortcut-bridge";
import { macosMajorOf } from "../../host/title-bar-layout";
import { runZoomCommand } from "../../lib/zoom";
import { followFilesystemHome } from "../../sources/filesystem-home";
import { status } from "../../sources/desktop-data";
import { bridgePackagesUi } from "../../state/app-bridges";
import { readableServer } from "../../state/connection-bridge";
import { provide, provideToEveryHook, useHook } from "../../state/hooks/use-hook";
import { FireworksProvider } from "../../ui/fireworks-context";
import { loadMarkdownRenderer } from "../../ui/markdown-renderer";
import { SharedTrustConfirmHost } from "../../ui/shared-trust-confirm-dialog";
import { Toaster } from "../../ui/sonner";
import { bootLikeReact } from "../boot";
import { CommentsProvider } from "../comments/CommentsProvider";
import { ComposerHost } from "../composer/ComposerHost";
import { followActiveProject } from "../projects/follow-active-project";
import { syncSessionList } from "../session-list-sync";
import { AppQuestions } from "../shell/app-questions";
import { GlobalShortcuts, MINI_CHAT_SHORTCUT_IDS } from "../shell/global-shortcuts";
import { connectSpacesJourney } from "../spaces/spaces-journey";
import { useWorktreeTopology } from "../worktrees/worktree-topology";
import { MiniChatView } from "./MiniChatView";
import type { MiniChatWindowActions } from "./MiniChatView";
import { createNativeMiniChatData } from "./native-mini-chat-data";
import { EngineLayer } from "../../web/page/start/engine-part";

markMiniChatWindow();
leaveLastActiveSessionToMainWindow();
provideToEveryHook(provide(ChatSurfaceContext, () => "mini-chat" as const));

const openSessionSchema = z.object({
  sessionId: z.string().trim().min(1),
  directory: z.string().trim().optional().catch(undefined),
  messageId: z.string().trim().optional().catch(undefined),
});
const zoomSchema = z.enum(["zoom-in", "zoom-out", "zoom-reset"]);
const detailOf = <T,>(event: Event, schema: z.ZodType<T>): T | undefined => schema.safeParse(event instanceof CustomEvent ? event.detail : null).data;

function followShellEvents(): void {
  effect(() => {
    const onOpenSession = (event: Event) => {
      const target = detailOf(event, openSessionSchema);
      if (!target) return;
      if (target.messageId) requestMessageFocus(target.sessionId, target.messageId);
      void useSessionUIStore.getState().setCurrentSession(target.sessionId, target.directory || null);
    };
    const onMenuAction = (event: Event) => {
      if (detailOf(event, z.string()) === "new-session") invokeShortcutAction("new_chat");
    };
    const onZoom = (event: Event) => {
      const command = detailOf(event, zoomSchema);
      if (command) runZoomCommand(command);
    };
    window.addEventListener("openchamber:open-session", onOpenSession);
    window.addEventListener("openchamber:menu-action", onMenuAction);
    window.addEventListener("openchamber:zoom", onZoom);
    return () => {
      window.removeEventListener("openchamber:open-session", onOpenSession);
      window.removeEventListener("openchamber:menu-action", onMenuAction);
      window.removeEventListener("openchamber:zoom", onZoom);
    };
  });
  void desktopBridge()?.invoke("desktop_tray_actions_ready");
}

const answerSchema = z.object({ pinned: z.boolean().optional(), focused: z.boolean().optional() }).catch({});
const ask = async (command: string, args?: DesktopArgs) => answerSchema.parse(await desktopBridge()?.invoke(command, args));

const windowActions: MiniChatWindowActions = {
  readPinned: async () => (await ask("desktop_get_window_pinned")).pinned ?? null,
  setPinned: async (pinned) => { await ask("desktop_set_window_pinned", { pinned }); },
  focusMain: async (request) => (await ask("desktop_focus_main_window", request)).focused === true,
  closeCurrentWindow: () => void desktopBridge()?.invoke("desktop_close_current_window"),
};

export function MiniChatRoot(props: { request: MiniChatRequest }) {
  bridgePackagesUi({ themed: true });
  followFilesystemHome();
  const markChatShown = bootLikeReact("panel");
  useHook(usePartLoadFailedNotice);
  useHook(useAccountStoreConnection);
  useHook(useWindowTitle);
  useHook(() => useWorktreeTopology());
  connectSpacesJourney();
  followActiveProject();
  syncSessionList(() => readableServer() !== null);
  followShellEvents();
  void loadMarkdownRenderer();
  const data = createNativeMiniChatData();
  return (
    <FireworksProvider>
      <CommentsProvider>
        <View class="flex-1 bg-background">
          <ShortcutBridge />
          <GlobalShortcuts ids={MINI_CHAT_SHORTCUT_IDS} />
          <MiniChatView
            testID="mini-chat"
            data={data}
            request={untracked(() => props.request)}
            windowActions={windowActions}
            macosMajor={platform.os === "macos" ? macosMajorOf(platform.version) : undefined}
            onChatShown={markChatShown}
            renderComposer={(input) => (
              <ComposerHost sessionId={input.sessionId()} directory={input.directory() ?? ""} draft={false} btw sessionWorking={input.working} promptReadOnly={input.promptReadOnly}
                scrollToBottomOnSend={input.scrollToBottomOnSend} onFloatingPanelClearance={input.onFloatingPanelClearance}
                revertRow={input.revertRow} requests={input.requests} />
            )}
            renderDraftComposer={() => (
              <ComposerHost
                sessionId={null}
                directory={status().project}
                draft
                onDirectoryChange={(directory) => {
                  if (directory) useSessionUIStore.setState(({ newSessionDraft }) => ({ newSessionDraft: { ...newSessionDraft, directoryOverride: directory } }));
                }}
                onSent={(result) => {
                  if (result.started) void useSessionUIStore.getState().setCurrentSession(result.sessionId, result.directory, { transition: "submitted-draft" });
                }}
              />
            )}
          />
          <SharedTrustConfirmHost />
          <AppQuestions />
          <EngineLayer><Toaster /></EngineLayer>
        </View>
      </CommentsProvider>
    </FireworksProvider>
  );
}
