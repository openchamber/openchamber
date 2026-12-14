import type { ChatSettingsTab } from "@/components/sections/openchamber/chatSettingsTabs";

export type ChatSettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  tab: ChatSettingsTab;
};

export const CHAT_SETTINGS_STATE_PARAM = "state";

export const CHAT_SETTINGS_INPUT_HISTORY = { scope: "global" as const, entryLimit: 50 };

const MESSAGES: ChatSettingsState = { id: "chat-settings-messages", width: 640, direction: "ltr", tab: "messages" };

export const chatSettingsStates: readonly ChatSettingsState[] = [
  MESSAGES,
  { id: "chat-settings-composer", width: 640, direction: "ltr", tab: "composer" },
  { id: "chat-settings-assistance", width: 640, direction: "ltr", tab: "assistance" },
  { id: "chat-settings-narrow", width: 360, direction: "ltr", tab: "composer" },
  { id: "chat-settings-rtl", width: 640, direction: "rtl", tab: "messages" },
];

export const chatSettingsState = (id: string | null | undefined): ChatSettingsState =>
  chatSettingsStates.find((entry) => entry.id === id) ?? MESSAGES;
