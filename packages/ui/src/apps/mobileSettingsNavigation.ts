import React from 'react';
import { resolveSettingsSlug, type SettingsPageSlug } from '@/lib/settings/metadata';
import { useUIStore } from '@/stores/useUIStore';

export type MobileSettingsStage = 'nav' | 'page-content';

export const MOBILE_SETTINGS_PAGES: readonly SettingsPageSlug[] = [
  'account',
  'general',
  'isolated-spaces',
  'appearance',
  'chat',
  'notifications',
  'sessions',
  'routing',
  'projects',
  'remote-instances',
  'git',
  'magic-prompts',
  'snippets',
  'behavior',
  'agents',
  'commands',
  'mcp',
  'plugins',
  'skills.installed',
  'skills.catalog',
  'providers',
  'web-search',
  'usage',
  'voice',
  'integrations',
  'extensions',
  'about',
];

export const connectMobileSettingsNavigation = (
  visiblePages: readonly string[],
  openSettings: (stage: MobileSettingsStage) => void,
): (() => void) => {
  const openRequestedSettings = (): void => {
    const ui = useUIStore.getState();
    if (!ui.isSettingsDialogOpen) return;
    ui.setSettingsDialogOpen(false);
    openSettings(visiblePages.includes(resolveSettingsSlug(ui.settingsPage)) ? 'page-content' : 'nav');
  };
  const unsubscribe = useUIStore.subscribe((state, previous) => {
    if (state.isSettingsDialogOpen && !previous.isSettingsDialogOpen) openRequestedSettings();
  });
  openRequestedSettings();
  return unsubscribe;
};

export const useMobileSettingsNavigation = (openSettings: () => void) => {
  const [initialStage, setInitialStage] = React.useState<MobileSettingsStage>('nav');
  const openSettingsSurface = React.useCallback((stage: MobileSettingsStage) => {
    setInitialStage(stage);
    openSettings();
  }, [openSettings]);
  React.useEffect(
    () => connectMobileSettingsNavigation(MOBILE_SETTINGS_PAGES, openSettingsSurface),
    [openSettingsSurface],
  );
  return { openSettingsSurface, initialStage };
};
