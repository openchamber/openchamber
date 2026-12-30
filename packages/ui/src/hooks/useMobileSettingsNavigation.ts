import React from 'react';
import {
  connectMobileSettingsNavigation,
  MOBILE_SETTINGS_PAGES,
  type MobileSettingsStage,
} from '@/apps/mobileSettingsNavigation';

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
