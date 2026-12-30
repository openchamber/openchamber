import { registerPlugin } from '@capacitor/core';

type PushSettingsPlugin = {
  open: () => Promise<void>;
};

const PushSettings = registerPlugin<PushSettingsPlugin>('PushSettings');

export const openNativeNotificationSettings = (): Promise<void> => PushSettings.open();
