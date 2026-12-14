import { useLayoutEffect, useState } from "react";

import { ChatSettings } from "@/components/sections/openchamber/ChatSettings";
import { useChatSettingsTabStore } from "@/components/sections/openchamber/chatSettingsTabs";
import { I18nProvider } from "@/lib/i18n";
import { useInputHistoryStore } from "@/stores/useInputHistoryStore";

import { CHAT_SETTINGS_INPUT_HISTORY, CHAT_SETTINGS_STATE_PARAM, chatSettingsState } from "../../../src/ui/chat-settings.states";
import { Tagger } from "./tag";

const state = chatSettingsState(new URLSearchParams(location.search).get(CHAT_SETTINGS_STATE_PARAM));

const tagRoot = (root: HTMLElement) => {
  root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild?.setAttribute("data-testid", `${state.id}-tabs-row`);
};

export function ChatSettingsFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useChatSettingsTabStore.setState({ tab: state.tab });
    useInputHistoryStore.setState({ scope: CHAT_SETTINGS_INPUT_HISTORY.scope, entryLimit: CHAT_SETTINGS_INPUT_HISTORY.entryLimit });
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <Tagger apply={tagRoot} />
      <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
        <ChatSettings />
      </div>
    </I18nProvider>
  );
}
