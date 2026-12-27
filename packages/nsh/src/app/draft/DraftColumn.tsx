import { View, windowSize } from "nsh";
import type { Accessor, JSX } from "nsh";

import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import type { NewSessionDraftState } from "@/sync/session-ui-store";

import { memo } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { createWorkStatusCard } from "../chat/work-status-card";
import { rememberChatColumn } from "../composer/composer-key-redirect";
import { trackDraftColumn } from "./draft-exit";

type DraftColumnProps = {
  draft: Accessor<NewSessionDraftState>;
  effectiveDirectory: Accessor<string | undefined>;
  children: JSX.Element;
  testID?: string;
};

export function DraftColumn(props: DraftColumnProps) {
  const managedChat = memo(() => props.draft().target === "chat");
  const panelDirectory = useHook(() => useEffectiveDirectory() ?? null);
  const directory = memo(() => {
    if (managedChat()) return null;
    const draft = props.draft();
    return draft.bootstrapPendingDirectory ?? draft.directoryOverride ?? props.effectiveDirectory() ?? null;
  });
  const card = createWorkStatusCard({
    sessionId: () => null,
    directory,
    panelDirectory,
    working: () => false,
    repositoryEnabled: () => !managedChat(),
    testID: props.testID,
  });
  return (
    <View ref={trackDraftColumn} onTouchStartCapture={() => rememberChatColumn(null)} onFocusIn={() => rememberChatColumn(null)} class="group/chat-text relative flex-1" style={{ paddingBottom: windowSize().height * 0.06 }} onLayout={({ bounds }) => card.measure(bounds.size.width, bounds.size.height)}>
      {props.children}
      {card.overlay()}
    </View>
  );
}
