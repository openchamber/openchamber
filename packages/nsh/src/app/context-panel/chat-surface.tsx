import { untracked, View } from "nsh";
import { Data } from "openchamber-native";

import { useSessionPlace } from "@/components/session/useSessionPlace";
import { isChatDirectoryPath } from "@/lib/chatDirectories";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import { normalizePath } from "@/lib/pathNormalization";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { ReadOnlyPromptBanner } from "../../ui/read-only-prompt-banner";
import { SideChatSessionLine } from "../../ui/side-chat-session-line";
import { SideMessages } from "../btw/LiveBtwBody";
import { claimSideSession } from "../btw/side-session";
import { EngineArea } from "../../web/page/start/engine-part";

export function ChatSurface(props: { sessionId: string; directory: string; panelDirectory: () => string; testID?: string }) {
  const holds = claimSideSession(props.sessionId);
  const session = select(useGlobalSessionsStore, (state) => state.entityById.get(props.sessionId));
  const place = useHook(() => {
    const listed = useGlobalSessionsStore((state) => state.entityById.get(props.sessionId));
    return useSessionPlace({
      sessionId: props.sessionId,
      session: listed,
      fallbackDirectory: props.directory,
      chatContext: isChatDirectoryPath(normalizePath(listed?.directory ?? null)),
      activeProjectFallback: false,
    });
  });
  const bar = (busy: () => boolean) => () => session()?.parentID ? (
    <ReadOnlyPromptBanner
      testID={props.testID ? `${props.testID}-read-only` : undefined}
      text={t(isOperatorChildSession(session()) ? "chat.container.readOnlyOperatorChildPromptBanner" : "chat.container.readOnlySubagentPromptBanner")}
      onStop={busy() ? () => void Data.abort(props.sessionId).catch(() => undefined) : undefined}
      stopLabel={t("chat.chatInput.actions.stopGeneratingAria")}
    />
  ) : null;
  return (
    <View testID={props.testID} role="region" accessibilityLabel={t("contextPanel.iframe.sessionChatTitle", { sessionID: props.sessionId })} class="min-h-0 flex-1 flex-col">
      <SideChatSessionLine sessionId={props.sessionId} directory={props.directory} place={place()} />
      <EngineArea class="min-h-0 flex-1">
      {() => holds() ? untracked(() => (
        <SideMessages fill bar={bar} filePanelDirectory={props.panelDirectory} sessionId={props.sessionId} directory={props.directory} boundaryMessageID={null} working={false} testID={props.testID ? `${props.testID}-messages` : undefined} />
      )) : null}
      </EngineArea>
    </View>
  );
}
