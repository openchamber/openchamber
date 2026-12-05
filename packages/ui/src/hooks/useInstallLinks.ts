import { useGuestInstallLinks } from './useGuestInstallLinks';
import { useThemeInstallLinks } from './useThemeInstallLinks';

export const useInstallLinks = (): void => {
  useGuestInstallLinks();
  useThemeInstallLinks();
};
