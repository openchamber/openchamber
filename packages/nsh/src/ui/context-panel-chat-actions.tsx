import { cleanup, effect, inputModality, keymap, signal, Text, View } from "nsh";

import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import type { ContextPanelMode } from "@/stores/useUIStore";
import { guardGuestPageLeave } from "@/lib/guests/page-dirty";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { getSessionIDFromDedupeKey } from "../lib/context-session-title-map";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { Icon } from "./icon";
import { Tooltip } from "./tooltip";

type ContextPanelChatTabRef = {
  id: string;
  mode: ContextPanelMode;
  dedupeKey?: string;
  targetDirectory?: string | null;
};

type ChatActionProps = {
  directoryKey: string | null;
  effectiveDirectory: string | null | undefined;
  hidden?: boolean;
  testID?: string;
};

export type ContextPanelOpenChatButtonProps = ChatActionProps & {
  tab: ContextPanelChatTabRef | null | undefined;
};

export type ContextPanelOpenChatMenuItemProps = ChatActionProps & {
  tab: ContextPanelChatTabRef | undefined;
};

const actionLabel = () => t("contextPanel.tab.menu.openInMainChat");

function sessionForTab(tab: ContextPanelChatTabRef | null | undefined) {
  return tab?.mode === "chat" ? getSessionIDFromDedupeKey(tab.dedupeKey) : null;
}

function openInMainChat(props: ContextPanelOpenChatButtonProps) {
  const { tab, directoryKey, effectiveDirectory, hidden } = props;
  const sessionID = sessionForTab(tab);
  if (hidden || !tab || !sessionID) return;

  guardGuestPageLeave(() => {
    const known = useGlobalSessionsStore.getState().entityById.get(sessionID);
    const targetDirectory = tab.targetDirectory || (known ? resolveGlobalSessionDirectory(known) : null) || effectiveDirectory || null;
    let settled = false;
    const stop = () => {
      settled = true;
      unsubscribe();
    };
    const finish = () => {
      if (settled) return;
      stop();
      useUIStore.getState().closeMainSurfaces();
      if (directoryKey) useUIStore.getState().closeContextPanelTab(directoryKey, tab.id);
    };
    const unsubscribe = useSessionUIStore.subscribe((state, previous) => {
      if (state.currentSessionId === sessionID) finish();
      else if (state.currentSessionId !== previous.currentSessionId) stop();
    });
    void Promise.resolve(useSessionUIStore.getState().setCurrentSession(sessionID, targetDirectory)).then(() => {
      if (!settled && useSessionUIStore.getState().currentSessionId === sessionID) finish();
    }, stop);
  });
}

function OpenChatButton(props: ContextPanelOpenChatButtonProps) {
  const keyboardTooltip = signal(false);
  const pointerTooltip = signal(false);
  const dismissed = signal(false);
  effect(() => {
    if (dismissed() || (!keyboardTooltip() && !pointerTooltip())) return;
    cleanup(keymap.bind("escape", () => dismissed.set(true)));
  });
  return (
    <View
      class="self-center shrink-0"
      onFocusIn={() => {
        dismissed.set(false);
        keyboardTooltip.set(inputModality() !== "pointer");
      }}
      onFocusOut={() => keyboardTooltip.set(false)}
      onMouseLeave={() => {
        if (!keyboardTooltip()) dismissed.set(false);
      }}
      onMouseEnter={() => dismissed.set(false)}
    >
      <Tooltip
        testID={props.testID ? `${props.testID}-tooltip` : undefined}
        side="bottom"
        sideOffset={6}
        open={dismissed() ? false : keyboardTooltip() ? true : undefined}
        onOpenChange={(open) => pointerTooltip.set(open)}
        content={<Text>{actionLabel()}</Text>}
      >
        <Button
          testID={props.testID}
          variant="ghost"
          size="sm"
          onPress={() => {
            keyboardTooltip.set(false);
            dismissed.set(true);
            openInMainChat(props);
          }}
          class="h-7 w-7 p-0 focus-visible:bg-btn-ghost-bg-hover"
          accessibilityLabel={actionLabel()}
        >
          <Icon name="chat-forward" />
        </Button>
      </Tooltip>
    </View>
  );
}

export function ContextPanelOpenChatButton(props: ContextPanelOpenChatButtonProps) {
  return () => props.hidden || !sessionForTab(props.tab) ? null : <OpenChatButton {...props} />;
}

export function ContextPanelOpenChatMenuItem(props: ContextPanelOpenChatMenuItemProps) {
  return () => props.hidden || !sessionForTab(props.tab) ? null : (
    <>
      <ContextMenuItem
        testID={props.testID}
        accessibilityLabel={actionLabel()}
        onSelect={() => openInMainChat(props)}
      >
        <Icon name="chat-forward" class="me-2 size-4 text-muted-foreground" />
        <Text>{actionLabel()}</Text>
      </ContextMenuItem>
      <ContextMenuSeparator testID={props.testID ? `${props.testID}-separator` : undefined} />
    </>
  );
}
