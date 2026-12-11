import { isDesktopShell, isVSCodeRuntime } from '@/lib/desktop';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { isExternalHttpUrl, openExternalUrl, registerBrowserPanelLinkOpener } from '@/lib/url';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useUIStore } from '@/stores/useUIStore';
import { attachExternalLinkClicks } from './externalLinkClicks';

const browserPanelDirectory = (): string | null => {
  if (!isDesktopShell() || isVSCodeRuntime() || isMobileSurfaceRuntime()) return null;
  if (!useUIStore.getState().openLinksInBrowserPanel) return null;
  return resolveEffectiveDirectory() ?? null;
};

const openInBuiltInBrowser = (url: string): boolean => {
  const target = url.trim();
  if (!target || !isExternalHttpUrl(target)) return false;
  const directory = browserPanelDirectory();
  if (!directory) return false;
  useUIStore.getState().openContextPreview(directory, target);
  return true;
};

export const startExternalLinkRouting = (): void => {
  registerBrowserPanelLinkOpener(openInBuiltInBrowser);
  attachExternalLinkClicks((url) => {
    void openExternalUrl(url);
  });
};
