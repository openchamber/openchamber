import type { Accessor } from "nsh";

import { chatSettingsTabAnchors, useChatSettingsTabStore } from "@/components/sections/openchamber/chatSettingsTabs";
import { useInputHistoryStore } from "@/stores/useInputHistoryStore";
import { useMessageQueueStore } from "@/stores/messageQueueStore";
import { selectSafetyNetAvailable, useRoutingStore } from "@/stores/useRoutingStore";

import { select } from "../../../state/bind";
import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";

export function chatData(): Accessor<OpenChamberChildSettings> {
  const tab = select(useChatSettingsTabStore, (state) => state.tab);
  const followUp = select(useMessageQueueStore, (state) => state.followUpBehavior);
  const scope = select(useInputHistoryStore, (state) => state.scope);
  const entryLimit = select(useInputHistoryStore, (state) => state.entryLimit);
  const jevAvailable = select(useRoutingStore, selectSafetyNetAvailable);
  return () => ({
    chat: {
      tab: tab(),
      onTabChange: (next) => useChatSettingsTabStore.getState().setTab(next),
      followUpBehavior: followUp(),
      setFollowUpBehavior: (behavior) => useMessageQueueStore.getState().setFollowUpBehavior(behavior),
      inputHistory: {
        scope: scope(),
        entryLimit: entryLimit(),
        applyScope: (next) => useInputHistoryStore.getState().applyScope(next),
        applyEntryLimit: (limit) => useInputHistoryStore.getState().applyEntryLimit(limit),
      },
      jevAvailable: jevAvailable(),
      chatSettingsTabAnchors: (id) => chatSettingsTabAnchors(id),
    },
  });
}
