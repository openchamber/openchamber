import { chatSettingsTabForSearchTarget, useChatSettingsTabStore } from '@/components/sections/openchamber/chatSettingsTabs';
import { useVoiceTab, voiceTabForTarget } from '@/components/sections/openchamber/voiceSettingsTabs';
import { themeVariantForSearchTarget, useThemeVariantTabStore } from '@/components/sections/openchamber/themeVariantTab';

export function openSettingsTabFor(itemId: string) {
  const chatTab = chatSettingsTabForSearchTarget(itemId);
  if (chatTab) useChatSettingsTabStore.getState().setTab(chatTab);
  const voiceTab = voiceTabForTarget(itemId);
  if (voiceTab) useVoiceTab.getState().setTab(voiceTab);
  const themeVariant = themeVariantForSearchTarget(itemId);
  if (themeVariant) useThemeVariantTabStore.getState().setVariant(themeVariant);
}
