import "../../src/host/install";
import { host, signal, View } from "nsh";

import type { InputHistoryScope } from "@/lib/inputHistoryScope";

import { bridgeI18n } from "../../src/state/i18n-bridge";
import { ChatSettings } from "../../src/ui/chat-settings";
import { CHAT_SETTINGS_INPUT_HISTORY, CHAT_SETTINGS_STATE_PARAM, chatSettingsState } from "../../src/ui/chat-settings.states";
import { probe } from "../probe";

bridgeI18n();

export function ChatSettingsFixture() {
  const state = chatSettingsState(String(host.params[CHAT_SETTINGS_STATE_PARAM] ?? ""));
  const tab = signal(state.tab);
  const scope = signal<InputHistoryScope>(CHAT_SETTINGS_INPUT_HISTORY.scope);
  const limit = signal(CHAT_SETTINGS_INPUT_HISTORY.entryLimit);
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground">
      <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
        <ChatSettings
          testID={state.id}
          tab={tab()}
          onTabChange={(next) => {
            tab.set(next);
            probe(`${state.id}:tab:${next}`)();
          }}
          jevAvailable={host.params.jev === "true"}
          inputHistory={{
            scope: scope(),
            entryLimit: limit(),
            applyScope: (next) => scope.set(next),
            applyEntryLimit: (next) => limit.set(next),
          }}
        />
      </View>
    </View>
  );
}
