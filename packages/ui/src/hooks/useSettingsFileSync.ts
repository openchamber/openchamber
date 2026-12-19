import { useEffect } from 'react';
import { followSettingsFile } from '@/lib/settingsFileSync';

export const useSettingsFileSync = (): void => {
  useEffect(() => followSettingsFile(), []);
};
